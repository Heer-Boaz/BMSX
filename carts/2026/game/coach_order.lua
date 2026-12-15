local rules<const> = require('rules/coach_order')
local roster<const> = require('services/roster')
local relations<const> = require('game/relations')
local info<const> = require('game/player_info')
local departure<const> = require('content/spain_trip')

local request<const> = function(match, _, port)
	local player<const> = rules.opponent(match, match.cup.pads[port])
	if not player then return end
	match.departure.player = player
	info.publish(match, player)
	return '/send_to_spain'
end

-- Only a completed trip costs the other team a player. No foul, new
-- possession or referee restart. Re-rank before the next controller turn.
local depart<const> = function(match)
	roster.remove(match, match.departure.player)
	local ball<const> = match.ball
	relations.rank(match, match.ranks, ball.x // 65536, ball.y // 65536, true)
	return '/open_play'
end

local trip<const> = {
	tags = {'coach_cutaway', 'defer_whistle'},
	timelines = {
		coach_order = { target_path = {'departure'}, def = departure, on_finished = depart },
	},
	update = function(match) match.timelines:advance('coach_order') end,
	exiting_state = function(match)
		match.score.info.name = nil
		match.departure.player = nil
	end,
}

return { request = request, trip = trip }
