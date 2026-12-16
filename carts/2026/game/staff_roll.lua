local actions<const> = require('game/switches').actions
local clips<const> = require('content/credits')
local film<const> = require('game/ending_film')
local random<const> = require('game/random').advance
local next_turn<const> = { snap_to_start = false }

-- 27220 accepts all three actions, but only from a participating seat.
local skip<const> = function(match)
	local scene<const> = match.result
	if scene.pressed & scene.skip_buttons == 0 then return end
	local delay = 0
	if not scene.camera then
		delay = clips.hold - 1
	elseif scene.field_light < clips.levels then
		local elapsed<const> = match.timelines:get('post_match').head % clips.hold
		delay = clips.hold - 1 - elapsed
	end
	scene.cut_light, scene.cut = scene.field_light, clips.cut[delay]
	return '/credits_roll/rolling/skip'
end

-- A skip replaces the exposure before this turn can advance the old one.
local watch_fade<const> = function(match)
	local cut<const> = skip(match)
	if cut then return cut end
	match.timelines:advance('post_match')
end

-- Both exits share the same playback. Only the automatic cut resets the
-- exposure and waits one turn before the first drop in credit brightness.
local closing<const> = function(options)
	return {
		timelines = { post_match = {
			def = clips.dim_both, play_options = options,
			on_finished = function(match)
				if match.result.camera then film.stop(match) end
				return '/credits_roll/rolling/black'
			end,
		} },
		update = function(match) match.timelines:advance('post_match') end,
	}
end

return {
	initial = 'opening',
	entering_state = function(match)
		local scene<const> = match.result
		scene.ending = 1 + random(match) % 3
		scene.skip_buttons = 0
		for port = 0, 1 do
			local pad<const> = match.cup.pads[port]
			if pad.actor then scene.skip_buttons = scene.skip_buttons | actions[port] end
		end
		scene.age, scene.field_light, scene.credit_light = 0, clips.levels, 0
		film.begin(match, scene, clips.lead_in[scene.ending].frame_count)
	end,
	states = {
		opening = {
			timelines = { post_match = {
				def = clips.opening,
				play_options = function(match) return clips.lead_in[match.result.ending] end,
				on_finished = '/credits_roll/rolling',
			} },
			update = function(match) match.timelines:advance('post_match') end,
		},
		rolling = {
			initial = 'watching',
			entering_state = function(match) match.result.credit_light = clips.levels end,
			timelines = { credits = { def = clips.roll, on_finished = '/credits_roll/rolling/timeout' } },
			update = function(match)
				-- The score runs through a manual cut, including its black
				-- exposure. A natural timeout has already finished the roll.
				if match.timelines:get('credits').playing then match.timelines:advance('credits') end
			end,
			states = {
				watching = {
					on = {
						leave_field = '/credits_roll/rolling/dimming',
						medals_presented = '/credits_roll/rolling/medal_hold',
					},
					update = skip,
				},
				medal_hold = {
					timelines = { post_match = {
						def = clips.medal_hold, on_finished = '/credits_roll/rolling/dimming',
					} },
					update = watch_fade,
				},
				dimming = {
					timelines = { post_match = {
						def = clips.dim_field, play_options = next_turn,
						on_finished = function(match)
							film.stop(match)
							return '/credits_roll/rolling/credits_only'
						end,
					} },
					update = watch_fade,
				},
				credits_only = { update = skip },
				skip = closing(function(match) return match.result.cut end),
				timeout = closing(function(match)
					match.result.cut_light = 0
					return clips.cut[1]
				end),
				-- 25db2 resumes one turn after the final exposure.
				black = { update = function() return '/game_over' end },
			},
		},
	},
	update = function(match)
		local scene<const> = match.result
		scene.age = scene.age + 1
		if scene.camera then film.step(match, scene) end
	end,
	exiting_state = function(match)
		match:emit('credits_finished')
		match.score.caption = 0
	end,
}
