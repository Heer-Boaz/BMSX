local clock<const> = require('cartlib/timeline/clock_source')

-- One sample selects a complete set of rows in the stadium atlas.
-- During a celebration the ordinary strip keeps its place under the cheer.
local watching<const> = {
	phase = 'presentation', clock_source = clock.manual, playback_mode = 'loop',
	frames = {0, 1, 2, 3},
	apply = function(match, frame)
		local crowd<const> = match.crowd
		if not crowd.cheer.playing then crowd.frame = frame end
	end,
}

local cheering<const> = {
	phase = 'presentation', clock_source = clock.manual, playback_mode = 'loop',
	frames = {4, 5, 6, 7, 8, 9, 10, 11},
	apply = function(match, frame)
		match.crowd.frame = frame
	end,
}

return { watching = watching, cheering = cheering, hold = 8 }
