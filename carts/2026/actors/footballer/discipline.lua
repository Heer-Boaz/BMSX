local formation<const> = require('game/formation')
local motion<const> = require('game/celebration_motion')
local rng<const> = require('game/random').advance
local reactions<const> = require('content/card_reactions')
local exit<const> = require('actors/footballer/card_exit')

local release<const> = function(player)
	player.protest = nil
	player.place, player.target = 0, player.facing
	player.state_machines:dispatch('leave_position')
	if not player.assignment.red or player~=player.assignment.offender then
		local match<const> = player.scene.members.match
		formation.settle(player)
		formation.regroup(match,player)
		player:publish_pose()
	end
end

local clear_layers<const> = function(player)
	player.layer2, player.layer3 = 0, 0
end

-- 24448: the offender turns on his next field turn, not when the official
-- announces the decision. The raised card, not the caption, starts the pose.
local face_official<const> = function(player)
	if player.facing ~= player.target then
		motion.turn(player, player.target)
		player:stand(((player.facing + 16) & 255) >> 5)
	elseif not player.assignment.raised then
		player:stand(player.target >> 5)
	elseif player.assignment.release_actor then
		return player.assignment.red and '/card/exit' or '/available'
	else
		return player.assignment.red and '/card/red' or '/card/yellow'
	end
end

local receive<const> = function(player)
	-- 1af90: don't resume a challenge after the referee releases the player.
	if player.duel.active_frame_work or player.footwork.active_frame_work or player.attack.active_frame_work then
		player.state_machines:dispatch('interrupted')
	end
	player.action, player.pose_stride, player.z = 0, 8, 0
	player.target = player.y < player.scene.members.match.referee.y // 65536 and 64 or 192
	player.facing = player.facing & 0xf8
	return '/card/facing'
end

local react<const> = function(player)
	if player.assignment.release_actor then
		return player.assignment.red and '/card/exit' or '/available'
	end
	player.timelines:advance('reaction')
end

rodata protest_offset: u16[] = {256,112,128,224,272,272}
rodata protest_face: u8[] = {160,224,96,32}

-- 24542: take the official's position when this player's turn arrives.
local approach<const> = function(player)
	local match<const> = player.scene.members.match
	local official<const> = match.referee
	local x<const>, y<const> = official.x // 65536, official.y // 65536
	local index<const> = player.protest * 2
	player.scene_step, player.scene_frac = 0, 0
	motion.travel(player, x + protest_offset[index] * (x < player.x and 1 or -1),
		y + protest_offset[index + 1] * (official.facing >= 128 and -1 or 1), 24)
	motion.advance(player, match)
end

local arrive<const> = function(player)
	local match<const> = player.scene.members.match
	if motion.advance(player, match) then return end
	local group<const>, official<const> = player.assignment, match.referee
	group.protesters = group.protesters - 1
	local quadrant<const> = (player.x < official.x // 65536 and 1 or 0)
		+ (player.y < official.y // 65536 and 2 or 0)
	player.facing = protest_face[quadrant]
	return '/card/choose'
end

local advance_gesture<const> = function(player)
	player.timelines:advance('reaction')
end

local gestures<const> = {}
local states<const> = {
	summoned = { update = receive },
	facing = { entering_state = face_official, update = face_official },
	yellow = {
		entering_state = clear_layers,
		timelines = { reaction = { def = reactions.caution, on_finished = '/card/wait' } },
		update = react,
	},
	wait = {
		timelines = { reaction = { def = reactions.caution_idle } },
		update = react,
	},
	red = {
		entering_state = clear_layers,
		timelines = { reaction = { def = reactions.dismissal, on_finished = '/card/hold' } },
		update = react,
	},
	hold = {
		update = function(player)
			if player.assignment.release_actor then return '/card/exit' end
		end,
	},
	exit = exit,
	joining = { update = function() return '/card/approach' end },
	approach = { entering_state = approach, update = arrive },
	choose = {
		entering_state = function(player)
			clear_layers(player)
			return gestures[1 + ((rng(player.scene.members.match) & 6) >> 1)]
		end,
	},
}

-- Protesters finish their current gesture even if the group has dispersed.
-- A fresh choice may repeat the previous gesture.
local finish_gesture<const> = function(player)
	return player.assignment.leave_group and '/available' or '/card/choose'
end
for i = 1, #reactions.protests do
	local id<const> = 'protest_' .. i
	gestures[i] = '/card/' .. id
	states[id] = {
		timelines = { reaction = { def = reactions.protests[i], on_finished = finish_gesture } },
		update = advance_gesture,
	}
end

return { states = states, release = release }
