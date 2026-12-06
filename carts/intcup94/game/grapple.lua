local reaction<const> = require('game/reaction')
local relations<const> = require('game/relations')
local poses<const> = require('game/poses')
local lunge_strip<const>: *u16 = poses.program+604 -- b61e through b660
local s16<const> = require('game/words').signed16
local drop<const> = require('game/ball').drop
local sound<const> = require('game/sound')
local notice<const> = require('game/referee').notice
local wait<const> = coroutine.yield

-- b490/c8c0: the holder submits both kits at HIS anchor. The victim's
-- task is suspended until the third paired composite has finished.
local thrown<const> = function(m,v,a)
	sound.play(0x1e);v.face=2
	notice(m,a,v) -- c450: at release, before moving the victim
	local sign<const> = v.facing==0 and 1 or -1
	local base<const> = sign>0 and 0x30e or 0x314
	local y<const> = v.y
	local x,z,dz=v.x+sign*128,0,40
	local n=0
	while true do
		x=x+sign*8;z=z+dz
		if z<0 then break end
		dz=dz-3
		-- ca18 publishes the projection from its live D2/D3/D4; the
		-- stored impact position is not committed until c524.
		v.air_x=x;v.draw_z=z;v.kick_graphic=base+math.min(2,n//12)
		wait();n=n+1
	end
	sound.play(0x25) -- ca78, before the common landing
	v.x=x+sign*128;v.y=y;v.facing=v.facing~128
	reaction.land(m,v,a,sign)
end

local hold<const> = function(m,a,v)
	local base<const> = a.facing==0 and 0x301 or 0x306
	local other<const> = a.facing==0 and 0x30b or 0x311
	a.gripped=v;v.held_by=a
	for i=0,2 do
		a.kick_graphic=base+i;a.pair_graphic=other+i
		for j=1,5 do wait() end
	end
	sound.play(0x2b);a.gripped=nil;v.held_by=nil
	v.x,v.y,v.facing=a.x,a.y,a.facing;v.hit_flags=10;v.duel=coroutine.wrap(thrown);v.attacker=a
	for i=3,4 do
		a.kick_graphic=base+i
		for j=1,(i==3 and 20 or 6) do wait() end
	end
	a.kick_graphic=0;a.duel=nil
end

-- b490: the nearest opponent must be available and in front of the hold.
local attempt<const> = function(m,a,x)
	local v<const> = a.mark
	if not relations.available(v) then return false end
	local h<const> = (a.target+64)&128
	a.target,a.facing=h,h
	if (x<=v.x)~=(h==0) then return false end
	drop(m,v)
	reaction.interrupt(v,a);a.pursuing=false
	a.duel=coroutine.wrap(hold);a.duel(m,a,v)
	return true
end
-- b566/cc2e: slide toward an opponent, but only the marked third pose
-- tests the hit box, AFTER its yield. The actor record stays put until cc82.
local pushed<const> = function(m,v,a)
	local sign<const> = v.facing==0 and 1 or -1
	sound.play(0x1e);v.face=2;notice(m,a,v) -- c3fc, before the victim moves
	v.x=s16(v.x+sign*96);v.kick_graphic=sign>0 and 0x322 or 0x326
	for i=0,40 do wait() end -- c432 DBRA
	v.x=s16(v.x+sign*128);v.kick_graphic=0
	poses.start(v,0x2c9,13)
	repeat wait();poses.advance(v) until v.action==0
	v.duel=nil;v.reaction=false;v.face=0;v.z=0;v.target=v.facing;v.hit_flags=0
end

local reach_hold<const> = function(m,a)
	local sign<const> = a.facing==0 and 1 or -1
	local speed,x=48,a.x
	local pc=sign>0 and 0 or 7
	local v
	while lunge_strip[pc]~=65535 and not v do
		local raw<const> = lunge_strip[pc+1]
		for i=0,lunge_strip[pc] do
			x=s16(x+sign*speed);speed=math.max(0,speed-4)
			a.air_x=x;a.kick_graphic=raw&0x7fff;wait()
			if raw&0x8000~=0 then
				v=relations.opponent_at(m,a,x+sign*256,a.y)
				if v then break end
			end
		end
		pc=pc+2
	end
	a.x=x
	if v then
		drop(m,v);reaction.interrupt(v,a);a.gripped=v;v.held_by=a
		speed=v.command&15==15 and 0 or 48;pc=sign>0 and 14 or 24
		while lunge_strip[pc]~=65535 do
			a.kick_graphic=lunge_strip[pc+1];a.pair_graphic=lunge_strip[pc+2]
			for i=0,lunge_strip[pc] do
				x=s16(x+sign*speed);speed=math.max(0,speed-4);a.air_x=x;wait()
			end
			pc=pc+3
		end
		a.x=x;a.gripped=nil;v.held_by=nil;v.hit_flags=11
		v.x,v.y,v.facing=x,a.y,a.facing;v.duel=coroutine.wrap(pushed)
	end
	a.air_x=nil;a.kick_graphic=sign>0 and 0x31a or 0x31e
	for i=0,30 do wait() end -- b662
	a.kick_graphic=0;a.duel=nil
end

local lunge<const> = function(m,a)
	a.facing=(a.target+64)&128;a.target=a.facing;a.pursuing=false
	a.duel=coroutine.wrap(reach_hold);a.duel(m,a)
end
return {attempt=attempt,lunge=lunge}
