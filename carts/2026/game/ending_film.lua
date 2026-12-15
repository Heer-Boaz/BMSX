local camera<const> = require('video/camera')
local opening<const> = { 'film_lap', 'film_medals', 'film_exchange' }
local places_turn<const> = 17

local begin<const> = function(match, scene, credits_turn)
	local ending<const> = scene.ending
	scene.camera = match.state_machines:get_machine('ending_camera')
	scene.presenter = match.state_machines:get_machine('medal_presenter')
	scene.opening_turn = ending == 1 and places_turn or 19
	scene.cast_turn = credits_turn + (ending == 1 and 30 or 0)
	scene.waiting, scene.posing = 11, 11
	scene.traded = {}
	scene.marshal = { x=0, y=0, slot=0, kit=0, film_model=0 }
	match.ball.x, match.ball.y = 0, 0xe80 << 16
	match.tracking = camera.new()
	match.tracking.lock, match.tracking.locked = match.ball, false
	match.scroll_x = ending == 2 and (match.cup.side == 0 and 416 or -416) or 0
	match.scroll_y = ending == 2 and 0x110 or (ending == 3 and 368 or 0)
	scene.pending_x, scene.pending_y = match.scroll_x, match.scroll_y
	for i=1,22 do
		local player<const> = match.players[i]
		player.film_director = player.state_machines:get_machine('celebration')
		player.scene_step, player.scene_frac, player.film_model = 0, 0, 0
		player.film_prop, player.film_shirt, player.film_ready = 0, 0, false
		player.draw_z, player.layer2, player.layer3 = 0, 0, 0
	end
end

local stop<const> = function(match)
	match.state_machines:dispatch('end_film')
	for i=1,22 do match.players[i].state_machines:dispatch('end_film') end
	match.result.camera, match.result.presenter = nil, nil
end

-- The camera samples the previous positions. The presenter can release a
-- recipient before his turn, and winners draw their random offsets first.
local step<const> = function(match, scene)
	local age<const> = scene.age
	if age < places_turn then return end
	if age == scene.opening_turn then
		match.state_machines:dispatch(opening[scene.ending])
	elseif scene.camera.active_frame_work then
		scene.camera:update()
	end
	-- 68e4 uses the current zoom. The PF2 page origin and the
	-- 6a26 pitch/terrace split trail the vertical scroll by one turn.
	-- Advance with film turns, not presentations; actors use the live pan.
	scene.field_x, scene.field_y = scene.pending_x, scene.pending_y
	scene.pending_x, scene.pending_y = match.scroll_x, match.scroll_y
	camera.follow(match)
	camera.latch(match.tracking)
	if scene.presenter.active_frame_work then scene.presenter:update() end

	-- Neither eleven needs an update while holding the opening tableau.
	local cue
	if age == places_turn then cue = 'take_places'
	elseif age == scene.cast_turn then cue = 'begin_ceremony'
	elseif age < scene.cast_turn then return end
	for team=0,1 do
		local base<const> = (match.cup.side ~ team) * 11
		for i=1,11 do
			local player<const> = match.players[base+i]
			if cue then
				player.state_machines:dispatch(cue)
			elseif player.film_director.active_frame_work then
				player.film_director:update()
			end
		end
	end
end
return { begin=begin, step=step, stop=stop }
