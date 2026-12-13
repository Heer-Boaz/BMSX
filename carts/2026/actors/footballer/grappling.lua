local field_kit<const> = require('content/footballer_poses')
local timing<const> = require('content/action_timing')
local moves<const> = require('content/grapples')
local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
local reaction<const> = require('actors/footballer/hit_reactions')
local opponents<const> = require('game/relations')
local poses<const> = require('actors/footballer/pose')
local signed16<const> = require('game/words').signed16
local sound<const> = require('game/sound')
local next_tick<const> = coroutine.yield

-- C3FC/C432: report at release, before the first shove moves the opponent.
local stagger_from_shove<const> = function(match,opponent,challenger)
	local direction<const> = opponent.facing==0 and 1 or -1
	sound.play(cues.body_hit)
	opponent.face=2
	match.referee:judge_contact(match,challenger,opponent)
	opponent.x=signed16(opponent.x+direction*96)
	opponent.kick_graphic=(direction>0 and moves.east or moves.west).lunge.shoved
	for tick=1,moves.shove_stagger_ticks do next_tick() end
	opponent.x=signed16(opponent.x+direction*128)
	opponent.kick_graphic=0
	poses.start(opponent,field_kit.get_up,timing.stand_back_up)
	repeat next_tick();poses.advance(opponent) until opponent.action==0
	opponent.duel=nil;opponent.reaction=false;opponent.face=0;opponent.z=0
	opponent.target=opponent.facing;opponent.hit_flags=0
end

-- B566/CC2E: publish the reach at its moving X first. Contact is tested
-- AFTER yielding that pose. Only a successful grip moves the opponent.
local lunge_and_shove<const> = function(match,challenger)
	local direction<const> = challenger.facing==0 and 1 or -1
	local move<const> = (direction>0 and moves.east or moves.west).lunge
	local speed,sliding_x=moves.lunge_speed,challenger.x
	local opponent
	for index=1,#move.reach do
		local pose<const> = move.reach[index]
		for tick=1,pose.ticks do
			sliding_x=signed16(sliding_x+direction*speed)
			speed=math.max(0,speed-moves.lunge_braking)
			challenger.air_x,challenger.kick_graphic=sliding_x,pose.pose
			next_tick()
			if pose.can_grab then
				opponent=opponents.opponent_at(match,challenger,sliding_x+direction*moves.grab_reach,challenger.y)
				if opponent then break end
			end
		end
		if opponent then break end
	end
	challenger.x=sliding_x
	if opponent then
		match.ball:drop(match.owner,opponent)
		reaction.interrupt(opponent,challenger)
		challenger.gripped,opponent.held_by=opponent,challenger
		speed=opponent.command&15==15 and 0 or moves.lunge_speed
		for index=1,#move.carry do
			local pose<const> = move.carry[index]
			challenger.kick_graphic,challenger.pair_graphic=pose.holder,pose.opponent
			for tick=1,pose.ticks do
				sliding_x=signed16(sliding_x+direction*speed)
				speed=math.max(0,speed-moves.lunge_braking)
				challenger.air_x=sliding_x
				next_tick()
			end
		end
		challenger.x=sliding_x
		challenger.gripped,opponent.held_by=nil,nil
		opponent.hit_flags=contact.shoved
		opponent.x,opponent.y,opponent.facing=sliding_x,challenger.y,challenger.facing
		opponent.duel=coroutine.wrap(stagger_from_shove)
	end
	challenger.air_x=nil
	challenger.kick_graphic=move.recovery
	for tick=1,moves.lunge_recovery_ticks do next_tick() end
	challenger.kick_graphic,challenger.duel=0,nil
end

local start_lunge<const> = function(match,challenger)
	challenger.facing=(challenger.target+64)&128
	challenger.target=challenger.facing
	challenger.pursuing=false
	challenger.duel=coroutine.wrap(lunge_and_shove)
	challenger.duel(match,challenger)
end
return {start_lunge=start_lunge}
