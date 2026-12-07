local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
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
local land<const> = function(match,opponent,challenger,sign)
	sound.play(cues.body_lands);opponent.air_x=nil;opponent.draw_z=0
	notice(match,challenger,opponent)
	local down<const> = sign>0 and 0x2f4 or 0x2fc
	for i=0,4 do
		opponent.kick_graphic=down+i
		for j=1,(i==0 and 71 or 6) do wait() end
	end
	opponent.duel=nil;opponent.reaction=false;opponent.kick_graphic=0;opponent.target=opponent.facing
	opponent.task,opponent.play,opponent.remaining=0,0,0
	opponent.face=0;opponent.z=0;opponent.hit_flags=0
end

-- Bit 9 at bee4 -> c4aa. The kick sends the victim backwards even
-- without possession. Projection moves in the air; the record moves at c524.
local knocked<const> = function(match,opponent,challenger)
	sound.play(cues.body_hit);opponent.face=2;drop(match,opponent)
	opponent.facing=(opponent.target+64)&128;opponent.target=opponent.facing
	local sign<const> = opponent.facing==0 and -1 or 1
	local x,z,vz,pc=opponent.x,0,24,0
	while true do
		for i=0,flight[pc] do
			x=s16(x+sign*32);z=z+vz
			if z<0 then opponent.x=x;land(match,opponent,challenger,sign);return end
			vz=vz-3;opponent.air_x=x;opponent.draw_z=z;opponent.kick_graphic=flight[pc+1]+(sign<0 and 8 or 0)
			wait()
		end
		pc=pc+2
	end
end

-- 7658/0af4 diverts the holder's field task to bee4. C674 jumps to
-- 9d9e, which discards the old stack (MOVEA.L A6,A7). A slide which
-- just won the ball is a legal victim, but its old pose PC never resumes.
local interrupt<const> = function(opponent,challenger)
	opponent.hit_step=0;opponent.attacker=challenger;opponent.reaction=true
	opponent.sliding=false;opponent.aerial=0;opponent.pivot_left=0;opponent.turn_graphic=0
	opponent.play=0;opponent.task=0;opponent.remaining=0;opponent.action=0;opponent.kick_graphic=0;opponent.pose_stride=8;opponent.draw_z=0
end

local hit<const> = function(opponent,challenger,effect)
	interrupt(opponent,challenger)
	if effect&contact.keep_facing==0 then opponent.facing=(challenger.facing+128)&255;opponent.target=opponent.facing end
	opponent.hit_flags=effect&contact.kind_mask
	if effect==contact.knock_back then opponent.duel=coroutine.wrap(knocked) end
end

-- Both knockdowns pass c684/9dc4/9dce: restore the field heading
-- and clear the actor record's Z only now, not on the impact tick.
local recover<const> = function(opponent)
	opponent.reaction=false;opponent.pursuing=false;opponent.face=0;opponent.target=opponent.facing;opponent.z=0
	return false
end

-- bee4 dispatches the pending effect, not the tackle's graphic. Bit 8
-- enters c646; the captain's signed 8005 at b3c2 instead enters c028.
local advance<const> = function(match,opponent)
	if opponent.hit_flags==contact.knockdown then
		if opponent.action==0 then drop(match,opponent);sound.play(cues.body_hit);opponent.face=1;poses.start(opponent,0x2b1,9)
		else
			local pc<const> = opponent.pose_pc
			poses.advance(opponent)
			if opponent.action==0 then
				if pc==12 then poses.start(opponent,poses.get_up_sprite,poses.get_up_program)
				else return recover(opponent) end
			end
		end
		return true
	end

	-- c028..c09e: the direction BEFORE impact decides whether the
	-- player skids on the ground or flies backwards. cb0c keeps its
	-- altitude on the task stack; it does not write actor-record Z.
	if opponent.hit_step==3 then
		poses.advance(opponent)
		if opponent.action==0 then return recover(opponent) end
		return true
	end
	if opponent.hit_step==0 then
		sound.play(cues.sweep);opponent.face=2
		local h<const> = opponent.attacker.facing
		local airborne<const> = ((opponent.facing-h+64)&128)~=0
		opponent.hit_heading=h;opponent.facing=h
		if airborne then
			opponent.facing=(h+128)&255;opponent.hit_step=1;opponent.hit_speed=48;opponent.hit_dz=32;opponent.pose_pc=13
		else opponent.hit_step=2;opponent.hit_speed=112;opponent.pose_pc=0 end
		opponent.pose_wait=program[opponent.pose_pc]
	elseif opponent.pose_wait==0 then
		opponent.pose_pc=opponent.pose_pc+2;opponent.pose_wait=program[opponent.pose_pc]
		if opponent.hit_step==2 and opponent.pose_wait==65535 then
			opponent.hit_step=3;poses.start(opponent,0x2e1,86);return true
		end
	else opponent.pose_wait=opponent.pose_wait-1 end
	if opponent.hit_step==1 then
		opponent.draw_z=opponent.draw_z+opponent.hit_dz
		if opponent.draw_z<0 then
			opponent.draw_z=0;opponent.hit_step=2;opponent.pose_pc=21;opponent.pose_wait=program[21]
		else opponent.hit_dz=opponent.hit_dz-3 end
	end
	opponent.action=program[opponent.pose_pc+1]&0x3fff
	local dx<const>,dy<const> = geo.vector(opponent.hit_heading,opponent.hit_speed)
	opponent.x=s16(opponent.x+dx//0x20000);opponent.y=s16(opponent.y+dy//0x20000)
	if opponent.hit_step==2 then opponent.hit_speed=math.max(0,opponent.hit_speed-4) end
	return true
end
return {interrupt=interrupt,hit=hit,land=land,advance=advance}
