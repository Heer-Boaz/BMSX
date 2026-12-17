local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local slide<const> = require('content/announcements').slide
local camera<const> = require('video/camera')

-- 3be6/3c34: tick zero is the first field turn, during the round sign.
-- Timeline frames start earlier, on admission of the match scene.
local entry_tick<const> = -69
local round_sign<const> = 3
local camera_start<const> = round_sign + 1 -- 6CBC: wait one turn before the tilt
local kickoff_sign<const> = 118 - entry_tick
local release_tick<const> = entry_tick + kickoff_sign + 124
local sign_length<const> = 121
local voice_delay<const> = 40 -- 23cd2: call the sign once centred

return {
	entry_tick = entry_tick,
	flags_tick = entry_tick + round_sign + 2,
	order_tick = entry_tick + kickoff_sign,
	lineup_tick = entry_tick + kickoff_sign - 60, -- 3bec: stop play before the sign
	release_tick = release_tick,
	presentation = {
		phase = 'physical', clock_source = clock.manual,
		frames = timeline.range(release_tick - entry_tick),
		tracks = {
			{ kind = 'event', keys = {
				{ frame = round_sign, event = 'opening_crowd', direction = 'forward' },
				-- 3C00: finish the lineup before offering orders, not the kickoff sign.
				{ frame = kickoff_sign - 1, event = 'opening_orders', direction = 'forward' },
				{ frame = kickoff_sign + voice_delay, event = 'kickoff_voice', direction = 'forward' },
				-- 9c4: the official starts his own whistle motion.
				{ frame = kickoff_sign + 79, event = 'signal_kickoff', direction = 'forward' },
			} },
		},
		apply = function(match, frame)
			if frame >= camera_start and frame <= camera_start + 64 then
				camera.opening(match, frame - camera_start)
			end
			local score<const> = match.score
			if frame >= round_sign and frame < round_sign + sign_length then
				score.caption, score.slide = 1, slide(frame - round_sign)
				if frame == round_sign + voice_delay then match:emit('round_voice', match) end
			elseif frame >= kickoff_sign and frame < kickoff_sign + sign_length then
				score.caption, score.slide = 2, slide(frame - kickoff_sign)
			else
				score.caption = 0
			end
		end,
	},
}
