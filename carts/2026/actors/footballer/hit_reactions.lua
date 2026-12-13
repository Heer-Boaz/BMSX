local grapples<const> = require('content/grapples')
local field_kit<const> = require('content/footballer_poses')
local timing<const> = require('content/action_timing')
local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local poses<const> = require('actors/footballer/pose')
local wait<const> = coroutine.yield
local moves<const> = require('content/contact_poses')
local s16<const> = require('game/words').signed16
local hit_start<const>,airborne_hit<const>,skidding<const>,getting_up<const> = 0,1,2,3

-- c51a: a thrown or struck player asks the official on landing. A
-- same-tick attempted second call cannot award the same contact twice.
local land<const> = function(match,opponent,challenger,sign)
	sound.play(cues.body_lands);opponent.air_x=nil;opponent.draw_z=0
	match.referee:judge_contact(match,challenger,opponent)
	local down<const> = sign>0 and moves.knocked_down_east or moves.knocked_down_west
	for i=0,moves.rise_frames do
		opponent.kick_graphic=down+i
		for j=1,(i==0 and moves.prone_ticks or moves.rise_ticks) do wait() end
	end
	opponent.duel=nil;opponent.reaction=false;opponent.kick_graphic=0;opponent.target=opponent.facing
	opponent.task,opponent.play,opponent.remaining=0,0,0
	opponent.face=0;opponent.z=0;opponent.hit_flags=0
end

-- C442/CA18: the referee sees the release. The picture moves through the air
-- but the official position stays at the thrower's feet right up to landing.
local fly_from_throw<const> = function(match,opponent,thrower)
	sound.play(cues.body_hit)
	opponent.face=2
	match.referee:judge_contact(match,thrower,opponent)
	local direction<const> = opponent.facing==0 and 1 or -1
	local flight_poses<const> = (direction>0 and grapples.east or grapples.west).throw.airborne
	local release_y<const> = opponent.y
	local flight_x,height,vertical_speed=opponent.x+direction*128,0,40
	local air_ticks=0
	while true do
		flight_x=flight_x+direction*8
		height=height+vertical_speed
		if height<0 then break end
		vertical_speed=vertical_speed-3
		opponent.air_x,opponent.draw_z=flight_x,height
		opponent.kick_graphic=flight_poses[1+math.min(#flight_poses-1,air_ticks//grapples.throw_pose_ticks)]
		wait()
		air_ticks=air_ticks+1
	end
	sound.play(cues.body_lands) -- CA78 before the separate C51A landing cue
	opponent.x,opponent.y,opponent.facing=flight_x+direction*128,release_y,opponent.facing~128
	land(match,opponent,thrower,direction)
end

-- Bit 9 at bee4 -> c4aa. The kick sends the victim backwards even
-- without possession. Projection moves in the air; the record moves at c524.
local knocked<const> = function(match,opponent,challenger)
	sound.play(cues.body_hit);opponent.face=2;match.ball:drop(match.owner,opponent)
	opponent.facing=(opponent.target+64)&128;opponent.target=opponent.facing
	local sign<const> = opponent.facing==0 and -1 or 1
	local x,height,vertical_speed=opponent.x,0,24
	for index=1,#moves.knocked_back do
		local pose<const> = moves.knocked_back[index]
		local elapsed=0
		repeat
			x=s16(x+sign*32);height=height+vertical_speed
			if height<0 then opponent.x=x;land(match,opponent,challenger,sign);return end
			vertical_speed=vertical_speed-3
			opponent.air_x,opponent.draw_z=x,height
			opponent.kick_graphic=pose.pose+(sign<0 and 8 or 0)
			wait();elapsed=elapsed+1
		until elapsed==pose.ticks -- the last pose has no timer; it lands
	end
end

-- 7658/0af4 diverts the holder's field task to bee4. C674 jumps to
-- 9d9e, which discards the old stack (MOVEA.L A6,A7). A slide which
-- just won the ball is a legal victim, but its old pose PC never resumes.
local interrupt<const> = function(opponent,challenger)
	opponent.hit_step=hit_start;opponent.attacker=challenger;opponent.reaction=true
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
		if opponent.action==0 then match.ball:drop(match.owner,opponent);sound.play(cues.body_hit);opponent.face=1;poses.start(opponent,field_kit.knockdown,timing.knockdown)
		else
			poses.advance(opponent)
			if opponent.action==0 then
				if opponent.hit_step~=getting_up then opponent.hit_step=getting_up;poses.start(opponent,field_kit.get_up,timing.stand_back_up)
				else return recover(opponent) end
			end
		end
		return true
	end

	-- c028..c09e: the direction BEFORE impact decides whether the
	-- player skids on the ground or flies backwards. cb0c keeps its
	-- altitude on the task stack; it does not write actor-record Z.
	if opponent.hit_step==getting_up then
		poses.advance(opponent)
		if opponent.action==0 then return recover(opponent) end
		return true
	end
	if opponent.hit_step==hit_start then
		sound.play(cues.sweep);opponent.face=2
		local heading<const> = opponent.attacker.facing
		local goes_airborne<const> = ((opponent.facing-heading+64)&128)~=0
		opponent.hit_heading=heading;opponent.facing=heading;opponent.sweep_cell=1
		if goes_airborne then
			opponent.facing=(heading+128)&255
			opponent.hit_step=airborne_hit;opponent.hit_speed=48;opponent.hit_dz=32
			opponent.sweep_strip=moves.sweep_air
		else opponent.hit_step=skidding;opponent.hit_speed=112;opponent.sweep_strip=moves.sweep_skid end
		opponent.pose_wait=opponent.sweep_strip[1].ticks-1
	elseif opponent.pose_wait==0 then
		opponent.sweep_cell=opponent.sweep_cell+1
		local frame<const> = opponent.sweep_strip[opponent.sweep_cell]
		if not frame then
			opponent.hit_step=getting_up;poses.start(opponent,field_kit.skid_recovery,timing.skid_recovery);return true
		end
		opponent.pose_wait=frame.ticks and frame.ticks-1 -- final airborne frame lasts until landing
	elseif opponent.pose_wait then opponent.pose_wait=opponent.pose_wait-1 end
	if opponent.hit_step==airborne_hit then
		opponent.draw_z=opponent.draw_z+opponent.hit_dz
		if opponent.draw_z<0 then
			opponent.draw_z=0;opponent.hit_step=skidding;opponent.sweep_strip=moves.sweep_landed
			opponent.sweep_cell=1;opponent.pose_wait=moves.sweep_landed[1].ticks-1
		else opponent.hit_dz=opponent.hit_dz-3 end
	end
	opponent.action=opponent.sweep_strip[opponent.sweep_cell].pose
	local dx<const>,dy<const> = geo.vector(opponent.hit_heading,opponent.hit_speed)
	opponent.x=s16(opponent.x+dx//0x20000);opponent.y=s16(opponent.y+dy//0x20000)
	if opponent.hit_step==skidding then opponent.hit_speed=math.max(0,opponent.hit_speed-4) end
	return true
end
return {interrupt=interrupt,hit=hit,fly_from_throw=fly_from_throw,advance=advance}
