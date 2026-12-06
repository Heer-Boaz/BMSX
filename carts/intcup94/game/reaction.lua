local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local poses<const> = require('game/poses')
local drop<const> = require('game/ball').drop
local notice<const> = require('game/referee').notice
local wait<const> = coroutine.yield
local flight<const>: *u16 = poses.program+588 -- c58a
local s16<const> = require('game/words').signed16
local program<const>: *u16 = poses.program+124

-- c51a: a thrown or struck player asks the official on landing. A
-- same-tick attempted second call cannot award the same contact twice.
local land<const> = function(m,v,a,sign)
	sound.play(0x25);v.air_x=nil;v.draw_z=0
	notice(m,a,v)
	local down<const> = sign>0 and 0x2f4 or 0x2fc
	for i=0,4 do
		v.kick_graphic=down+i
		for j=1,(i==0 and 71 or 6) do wait() end
	end
	v.duel=nil;v.reaction=false;v.kick_graphic=0;v.target=v.facing
	v.task,v.play,v.remaining=0,0,0
	v.face=0;v.z=0;v.hit_flags=0
end

-- Bit 9 at bee4 -> c4aa. The kick sends the victim backwards even
-- without possession. Projection moves in the air; the record moves at c524.
local knocked<const> = function(m,v,a)
	sound.play(0x1e);v.face=2;drop(m,v)
	v.facing=(v.target+64)&128;v.target=v.facing
	local sign<const> = v.facing==0 and -1 or 1
	local x,z,vz,pc=v.x,0,24,0
	while true do
		for i=0,flight[pc] do
			x=s16(x+sign*32);z=z+vz
			if z<0 then v.x=x;land(m,v,a,sign);return end
			vz=vz-3;v.air_x=x;v.draw_z=z;v.kick_graphic=flight[pc+1]+(sign<0 and 8 or 0)
			wait()
		end
		pc=pc+2
	end
end

-- 7658/0af4 diverts the holder's field task to bee4. C674 jumps to
-- 9d9e, which discards the old stack (MOVEA.L A6,A7). A slide which
-- just won the ball is a legal victim, but its old pose PC never resumes.
local interrupt<const> = function(v,a)
	v.hit_step=0;v.attacker=a;v.reaction=true
	v.sliding=false;v.aerial=0;v.pivot_left=0;v.turn_graphic=0
	v.play=0;v.task=0;v.remaining=0;v.action=0;v.kick_graphic=0;v.pose_stride=8;v.draw_z=0
end

local hit<const> = function(v,a,effect)
	interrupt(v,a)
	if effect&0x8000==0 then v.facing=(a.facing+128)&255;v.target=v.facing end
	v.hit_flags=effect&15
	if effect==9 then v.duel=coroutine.wrap(knocked) end
end

-- Both knockdowns pass c684/9dc4/9dce: restore the field heading
-- and clear the actor record's Z only now, not on the impact tick.
local recover<const> = function(a)
	a.reaction=false;a.pursuing=false;a.face=0;a.target=a.facing;a.z=0
	return false
end

-- bee4 dispatches the pending effect, not the tackle's graphic. Bit 8
-- enters c646; the captain's signed 8005 at b3c2 instead enters c028.
local advance<const> = function(m,a)
	if a.hit_flags==8 then
		if a.action==0 then drop(m,a);sound.play(0x1e);a.face=1;poses.start(a,0x2b1,9)
		else
			local pc<const> = a.pose_pc
			poses.advance(a)
			if a.action==0 then
				if pc==12 then poses.start(a,0x2c9,13)
				else return recover(a) end
			end
		end
		return true
	end

	-- c028..c09e: the direction BEFORE impact decides whether the
	-- player skids on the ground or flies backwards. cb0c keeps its
	-- altitude on the task stack; it does not write actor-record Z.
	if a.hit_step==3 then
		poses.advance(a)
		if a.action==0 then return recover(a) end
		return true
	end
	if a.hit_step==0 then
		sound.play(0x1b);a.face=2
		local h<const> = a.attacker.facing
		local airborne<const> = ((a.facing-h+64)&128)~=0
		a.hit_heading=h;a.facing=h
		if airborne then
			a.facing=(h+128)&255;a.hit_step=1;a.hit_speed=48;a.hit_dz=32;a.pose_pc=13
		else a.hit_step=2;a.hit_speed=112;a.pose_pc=0 end
		a.pose_wait=program[a.pose_pc]
	elseif a.pose_wait==0 then
		a.pose_pc=a.pose_pc+2;a.pose_wait=program[a.pose_pc]
		if a.hit_step==2 and a.pose_wait==65535 then
			a.hit_step=3;poses.start(a,0x2e1,86);return true
		end
	else a.pose_wait=a.pose_wait-1 end
	if a.hit_step==1 then
		a.draw_z=a.draw_z+a.hit_dz
		if a.draw_z<0 then
			a.draw_z=0;a.hit_step=2;a.pose_pc=21;a.pose_wait=program[21]
		else a.hit_dz=a.hit_dz-3 end
	end
	a.action=program[a.pose_pc+1]&0x3fff
	local dx<const>,dy<const> = geo.vector(a.hit_heading,a.hit_speed)
	a.x=s16(a.x+dx//0x20000);a.y=s16(a.y+dy//0x20000)
	if a.hit_step==2 then a.hit_speed=math.max(0,a.hit_speed-4) end
	return true
end
return {interrupt=interrupt,hit=hit,land=land,advance=advance}
