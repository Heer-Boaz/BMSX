local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

local zoom_age<const> = function(cabinet, frame)
	cabinet.age = frame
end

-- 1bc68 / 1bce0 / 1bd06. The two boards are 512 pixels apart.
-- Sum the velocity ramp from the playhead, not the last rendered frame.
local slide<const> = function(cabinet, frame)
	local steps<const> = math.max(0, frame - 14)
	local rise<const> = math.min(50, steps)
	local fall<const> = steps - rise
	cabinet.scroll = 0x3465 * (rise * (rise + 1) + fall * (99 - fall)) >>> 1
end

return {
	opening = {
		phase = 'physical', clock_source = clock.manual,
		frames = timeline.range(66), apply = zoom_age,
	},
	change_board = {
		phase = 'physical', clock_source = clock.manual,
		frames = timeline.range(112), apply = slide,
	},
	hold = {
		phase = 'physical', clock_source = clock.manual,
		frames = timeline.range(29),
	},
	exit_zoom = {
		phase = 'physical', clock_source = clock.manual,
		frames = timeline.range(95), apply = zoom_age,
	},
}
