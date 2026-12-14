local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

-- All contact states play on one physical channel per footballer. The
-- flight, not the last drawing, determines when an airborne move ends.
local compile<const> = function(poses, publish, arc)
	local frames<const> = timeline.build_frame_sequence(poses)
	local count<const> = arc and #arc or #frames
	local last<const> = #frames
	for i = last + 1, count do frames[i] = frames[last] end
	return { frame_count = count, params = { frames = frames, arc = arc, publish = publish } }
end

local sample<const> = function(self, tick, clip)
	local pose<const> = clip.frames[tick + 1]
	if clip.arc then self.draw_z = clip.arc[tick + 1] end
	if clip.publish then clip.publish(self, pose, tick)
	else self.action = pose end
end

local advance<const> = function(self)
	self.timelines:advance('contact')
end

local channel<const> = function(duration)
	return {
		autoplay = false,
		def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(duration), apply = sample },
	}
end

return { compile = compile, channel = channel, advance = advance }
