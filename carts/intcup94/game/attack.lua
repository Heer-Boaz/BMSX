local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local kick<const> = require('game/kick')
local poses<const> = require('game/poses')
local aerial<const> = require('game/aerial')
local challenge<const> = require('game/challenge')
local player<const> = require('game/player')
local scan<const> = require('game/relations').scan
local fast_program<const>: *u16 = poses.program+204

-- 2e8ec: one cursor per team, not one random receiver per tick.
local choose<const> = function(m,a)
	local choices<const>: *u8 = a.receivers
	local cursor=m.pass_cursor[a.side]
	if (m.history&3)==1 or (m.history&3)==2 then cursor=cursor+1 end
	a.receiver=nil
	for i=0,3 do
		cursor=cursor&7
		local slot<const> = choices[cursor]
		local candidate<const> = m.players[a.side*11+slot+1]
		if candidate~=a and not candidate.reaction and not candidate.sent_off then a.receiver=candidate;break end
		cursor=cursor+1
	end
	m.pass_cursor[a.side]=cursor&7
	a.held_ticks=0;a.new_turn=false
end

-- 2eb9c is five stationary turns; a7a0 is a moving-input pivot with
-- the simulated joystick released. Neither kicks the ball at issue time.
local pass_wait<const>,straight<const>,heel<const>,fast<const> = 1,2,3,4
local resume<const> = function(m,a)
	local b<const> = m.ball
	if a.play==fast then
		if a.play_wait==0 then
			if fast_program[a.play_pc]==65535 then a.play=0;a.kick_graphic=0;return false end
			a.play_wait=fast_program[a.play_pc]+1;a.play_pc=a.play_pc+2
		end
		local dx<const>,dy<const> = geo.vector(a.target,a.dribble)
		a.x,a.y=a.x+dx//65536,a.y+dy//65536
		a.kick_graphic=fast_program[a.play_pc-1]+(((a.facing+16)&255)>>5)
		a.play_wait=a.play_wait-1
		return true
	end
	if a.play==pass_wait then
		if a.play_wait>0 then
			scan(m,a,a.x,a.y);player.turn(a,a.target);a.last_face=a.facing
			a.play_wait=a.play_wait-1;return true
		end
		if m.owner==a then kick.pass(m,a,a.x,a.y,32+m.round,a.pass_reach) end
		poses.start(a,0x159,5)
	elseif a.play==heel then
		local face<const> = a.facing
		if m.owner==a then kick.pass(m,a,a.x,a.y,32+m.round,a.pass_reach) end
		sound.play(0x30);sound.play(0x07) -- a6f6/a700: SUPER TECH, FINE PLAY
		a.facing=face;poses.start(a,a.heel_base+3,100,1)
	else
		if m.owner==a then b.z=b.z&65535;kick.launch(m,a,a.target,63,0x220000) end
		poses.start(a,0x171,0)
	end
	a.play=0
	return true
end

local shot<const> = function(m,a,t,h,weight)
	local prev<const> = a.target
	local turn<const> = (prev-h)&65535
	a.facing=prev;a.target=h
	if a.held_ticks==0 and (t&7)<=weight+m.skill+m.round then
		aerial.begin(m,a,t,prev,((m.history&3)==0 or (m.history&3)==3) and (m.ball.z>>16)>=24)
	elseif ((turn&0xff00)|((turn+32)&255))>64 then
		-- 2fbd4..2fbde: SUB.W, ADDI.B, then CMP.W (the pass uses CMP.B).
		a.command=63;a.play=straight;challenge.pivot(a,prev,false)
	elseif a.held_ticks<16 then
		a.facing=h;a.play=straight;resume(m,a)
	else
		-- a606 / cdd8, unlike a66a: continue moving throughout the
		-- kick and follow-through. The ROM supplies duration/graphic pairs.
		a.facing=h;m.ball.z=m.ball.z&65535;kick.launch(m,a,h,63,0x220000)
		a.play=fast;a.play_wait=0;a.play_pc=0;resume(m,a)
	end
end

local pass<const> = function(m,a,t,h,reach)
	local prev<const> = a.target
	if reach>=0x1500 then reach=0x1500 end
	a.facing=prev;a.target=h;a.pass_reach=reach
	if reach>=0x1000 and (t&15)+1<m.round+m.skill+(math.abs(m.ball.x//65536)>0x1000 and 3 or 0) then
		if a.held_ticks==0 then aerial.begin(m,a,t,prev,m.ball.speed>=16 and (m.ball.z>>16)>=16)
		elseif ((prev-h+32)&255)>64 then
			a.command=63;a.play=straight;challenge.pivot(a,prev,false)
		else a.facing=h;a.play=straight;resume(m,a) end
	elseif reach<=0x800 and (h&127)==0 and ((prev-h+0x90)&255)<=0x20 then
		-- a6a8 locks the ball to the boot before the backheel.
		sound.play(0x3a) -- a6b2
		local b<const> = m.ball
		b.flags=b.flags|0x800;b.x=(a.x<<16)|(b.x&65535);b.y=(a.y<<16)|(b.y&65535);b.vx,b.vy=0,0
		a.heel_base=0x693+(((h+64)&128)~=0 and 0 or 4)
		a.play=heel;poses.start(a,a.heel_base,96,1)
	elseif ((prev-h+32)&255)>64 then
		a.command=63;a.play=pass_wait;a.play_wait=0;challenge.pivot(a,prev,false)
	else
		a.play=pass_wait;a.play_wait=5;resume(m,a)
	end
end

-- 2f80c..2fbf8, first-round USA/FRA. The carrier first checks pressure
-- in midfield, then the keeper's actual lane and distance in the box.
local decide<const> = function(m,a,t)
	if a.new_turn then choose(m,a) end
	local r<const> = a.receiver
	local x<const> = a.side==0 and -a.x or a.x
	if x+(m.rng&255)<0x1200 then
		if a.held_ticks==0 or not r or r.role==a.last_receiver then return false end
		local opp<const> = m.ranks[1-a.side][1]
		local threshold=math.min(0x430,0x70+8*((t&7)+m.difficulty+4*(2*m.round+m.skill)))
		if ((opp.bearing-a.target+64)&255)>128 then threshold=math.min(0x280,threshold) end
		if opp.reaction or opp.distance>threshold then
			if a.role<=3 then return false end
			local dx<const>,dy<const> = a.aim_x-m.ball.x//65536,a.aim_y-m.ball.y//65536
			if dx*dx+dy*dy<=0x640000 and r.distance>0xa00+8*(m.difficulty+m.round+m.skill) then return false end
		end
	else
		local k<const> = m.players[(1-a.side)*11+11]
		local row<const> = (math.max(0xb00,math.min(0x10ff,k.y))-0xb00)>>9
		local y<const> = ((row==0 or (row==1 and a.y>=0xe80)) and 0x1004 or 0xbfc)+(m.rng&511)-256
		local h<const> = geo.polar((a.side==0 and -0x1ac0 or 0x1ac0)-a.x,y-a.y)
		local bearing<const>,d<const> = geo.polar(k.x-a.x,k.y-a.y)
		local middle<const> = a.y>0x800 and a.y<0x1200
		local committed<const> = k.mode>=2 and k.mode<=4
		if committed or ((bearing-h+16)&255)>32 or d<0x400 or
			(middle and ((x>=0x1380 and a.held_ticks==0) or (t&127)>=0x70)) then
			local weight=d
			if committed then
				-- 733c leaves its octant flag byte in D1 when the keeper
				-- is committed; 7416 otherwise replaces it with distance.
				local dx<const>,dy<const> = (a.side==0 and -0x1ac0 or 0x1ac0)-a.x,y-a.y
				weight=(dx<0 and 16 or 0)|(dy<0 and 8 or 0)|(math.abs(dy)>math.abs(dx) and 4 or 0)
			end
			shot(m,a,t,h,weight);return true
		end
		if (not middle or (t&127)<32) and x<0x1300+(t&0x2ff) then return false end
		if not r or (m.rng&3)~=0 or r.role==a.last_receiver then
			a.last_receiver=-1
			local dest<const> = (m.rng&0x2ff)+0xf80
			local down<const> = a.y<=0xe80
			pass(m,a,t,down and 64 or 192,math.max(0x800,(2*(down and dest-a.y or a.y-dest))&65535))
			return true
		end
	end
	a.last_receiver=r.role
	pass(m,a,t,(r.bearing+0x90)&0xe0,math.max(0x600,math.min(0x1400,r.distance*2)))
	return true
end
return {decide=decide,resume=resume}
