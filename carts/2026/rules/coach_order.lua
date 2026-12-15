local relations<const> = require('game/relations')
local flags<const> = require('rules/ball_flags')

-- A player mid-duel, in flight or carrying the ball keeps that action.
local free<const> = function(match, player)
	return player ~= match.owner and not player.is_goalkeeper and relations.available(player)
		and not player.duel.active_frame_work and not player.footwork.active_frame_work
		and not player.attack.active_frame_work
end

-- Keep the kickoff pair until the other roles have left, then take
-- the partner and finally the captain. Only the keeper is exempt.
local opponent<const> = function(match, controller)
	local caller<const> = controller.actor
	if not caller or match.special or match.ball.flags & flags.power_mask ~= 0 then return end
	if match.score.minutes == 0 and match.score.seconds == 0 then return end
	local side<const> = 1 - controller.side
	local count<const> = match.teams[side].outfield_count
	if count == 0 then return end
	if count <= 2 then
		local player<const> = match.players[side * 11 + count]
		if free(match, player) then return player end
		return
	end
	local nearest, distance
	for index = side * 11 + 3, side * 11 + 10 do
		local player<const> = match.players[index]
		if free(match, player) then
			local dx<const>, dy<const> = player.x - caller.x, player.y - caller.y
			local d<const> = dx * dx + dy * dy
			if not nearest or d < distance then nearest, distance = player, d end
		end
	end
	return nearest
end

return { opponent = opponent, free = free }
