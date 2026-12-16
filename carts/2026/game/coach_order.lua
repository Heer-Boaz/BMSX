local rules<const> = require('rules/coach_order')
local roster<const> = require('services/roster')
local relations<const> = require('game/relations')
local polar<const> = require('game/geometry').polar
local info<const> = require('game/player_info')
local panels<const> = require('game/coach_panels')
local reactions<const> = require('content/coach_reactions')
local trip<const> = require('content/spain_trip')
local views<const> = require('content/field_views')
local camera<const> = require('video/camera')
local touchline<const> = require('game/touchline')
local goal_line<const> = require('game/goal_line')

local request<const> = function(match, _, port)
	local player<const> = rules.opponent(match, match.cup.pads[port])
	if not player then return end
	match.piet:approach(player)
	return '/send_to_spain'
end

local summon<const> = function(match)
	local player<const>, lens<const> = match.piet.player, match.tracking
	lens.lock, lens.locked, lens.offset_y, lens.lens_target = player, true, 28, views.close_up
	panels.cue(match, 1-player.side, reactions.summon)
	panels.cue(match, player.side, reactions.protest)
end

local return_to_play<const> = function(match)
	local lens<const> = match.tracking
	lens.lock, lens.locked, lens.offset_y, lens.lens_target = nil, false, 0, views.play
	panels.reset_benches(match)
end

-- Publish the spectators' stance without steering them or changing their
-- first direction of travel when the ball comes back into play.
local watch<const> = function(match)
	local piet<const> = match.piet
	local subject<const> = piet.player.held_by or piet.player
	for i=1,22 do
		local player<const> = match.players[i]
		if player~=piet.player and rules.free(match,player) then
			local heading<const> = polar(subject.x-player.x,subject.y-player.y)
			player:stand(((heading+16)&255)>>5)
		end
	end
end

-- The field stays on screen. Run the sidelines and reproject the whole
-- formation through the moving lens, but leave possession and the clock alone.
local advance<const> = function(match)
	panels.advance(match)
	if match.timelines:advance('coach_order').ended then return end
	local zooming<const> = match.tracking.lens_target
	local x<const>, y<const> = match.scroll_x, match.scroll_y
	camera.track_field(match)
	touchline.advance(match)
	goal_line.advance(match)
	match.piet:perform()
	if zooming or match.scroll_x~=x or match.scroll_y~=y then
		for i=1,22 do
			local player<const> = match.players[i]
			if not player.sent_off then camera.publish_actor(match, player) end
		end
	else
		camera.publish_actor(match, match.piet.player)
	end
end

local depart<const> = function(match)
	local player<const> = match.piet.player
	player.held_by, match.piet.player, match.score.info.name = nil, nil, nil
	roster.remove(match, player)
	local ball<const> = match.ball
	relations.rank(match, match.ranks, ball.x // 65536, ball.y // 65536, true)
	return '/open_play'
end

return {
	request = request,
	trip = {
		tags = {'coach_intervention', 'defer_whistle'},
		entering_state = summon,
		listen = {
			show_coaches = panels.show,
			hide_coaches = panels.hide,
			watch_piet = watch,
			into_sack = function(match) match.piet.player.held_by = match.piet end,
			show_passenger = function(match) info.publish(match, match.piet.player) end,
			back_to_ball = return_to_play,
		},
		timelines = {coach_order = {def = trip, on_finished = depart}},
		update = advance,
	},
}
