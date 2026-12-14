local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

-- All keeper actions share one physical playhead. The keeper's field turn
-- advances it, including when a catch or a restart is outside the camera.
local strip<const> = function(poses, publish, finished)
	return {
		handling = {
			def = {
				phase = 'physical', clock_source = clock.manual,
				frames = timeline.build_frame_sequence(poses), apply = publish,
			},
			on_finished = finished,
		},
	}
end

local advance<const> = function(keeper)
	keeper.timelines:advance('handling')
end

return { strip = strip, advance = advance }
