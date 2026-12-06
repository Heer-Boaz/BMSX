local scan<const> = require('game/relations').scan
local sound<const> = require('game/sound')
local notice<const> = require('game/referee').notice
local wait<const> = coroutine.yield

-- b490/c8c0: the holder submits both kits at HIS anchor. The victim's
-- task is suspended until the third paired composite has finished.
local thrown<const> = function(m,v,a)
	sound.play(0x1e)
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
	sound.play(0x25);sound.play(0x25) -- ca78, then c51a
	v.x=x+sign*128;v.y=y;v.facing=v.facing~128;v.air_x=nil;v.draw_z=0
	notice(m,a,v) -- c53e: a missed release can still be seen on landing
	local down<const> = sign>0 and 0x2f4 or 0x2fc
	for i=0,4 do
		v.kick_graphic=down+i
		for j=1,(i==0 and 71 or 6) do wait() end
	end
	v.duel=nil;v.reaction=false;v.kick_graphic=0;v.target=v.facing
	v.task,v.play,v.remaining=0,0,0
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
	v.x,v.y,v.facing=a.x,a.y,a.facing;v.duel=coroutine.wrap(thrown);v.attacker=a
	for i=3,4 do
		a.kick_graphic=base+i
		for j=1,(i==3 and 20 or 6) do wait() end
	end
	a.kick_graphic=0;a.duel=nil
end

-- a3de -> bece completes all ten opponent scans on the B edge; the
-- previous tick's published mark is not sufficient for this dispatch.
local attempt<const> = function(m,a,x,y)
	for i=1,10 do scan(m,a,x,y) end
	if a.mark_dist>=0x9000 then return false end
	local v<const> = a.mark
	if v.reaction or v.action~=0 or v.sliding or v.duel or v.aerial~=0 or v.set_task or v.sent_off then return false end
	local h<const> = (a.target+64)&128
	a.target,a.facing=h,h
	if (x<=v.x)~=(h==0) then return false end
	if v.has_ball then
		m.ball.flags=m.ball.flags&0x7fff;m.ball.p1_kick=v==m.selected;v.has_ball=false
	end
	v.reaction=true;v.turn_graphic=0;v.pivot_left=0;v.play=0
	a.x,a.y=x,y;a.pursuing=false
	a.duel=coroutine.wrap(hold);a.duel(m,a,v)
	return true
end
return {attempt=attempt}
