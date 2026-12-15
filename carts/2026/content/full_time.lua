local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local slide<const> = require('content/announcements').slide

return {
	time_up = {
		phase = 'physical', clock_source = clock.manual, frames = timeline.range(131),
		tracks = {
			{ kind = 'event', keys = {
				{ frame = 4, event = 'silence_stands', direction = 'forward' },
				{ frame = 47, event = 'time_up_voice', direction = 'forward' },
			} },
		},
		apply = function(match, frame)
			if frame >= 8 and frame < 129 then
				match.score.caption = 6
				match.score.slide = slide(frame - 8)
			end
		end,
	},
	-- 281c8 to 3eac: the field hands off sooner than the ending film.
	stadium_delay = {
		phase = 'physical', clock_source = clock.manual, frames = timeline.range(26),
	},
	from_field = { frame_count = 18 },
	game_over = {
		phase = 'physical', clock_source = clock.manual, frames = timeline.range(343),
		tracks = {
			{ kind = 'event', keys = {
				{ frame = 0, event = 'stadium_farewell', direction = 'forward' },
				{ frame = 42, event = 'game_over_voice', direction = 'forward' },
			} },
		},
		apply = function(match, frame)
			match.result.redraw = frame >= 2 and frame <= 42
			if match.result.redraw then
				match.score.caption = 7
				match.score.slide = 320 - 8 * (frame - 2)
			end
		end,
	},
}
