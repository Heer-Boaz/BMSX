local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

local sample<const> = function(player, pose, motion, evaluation)
	if motion.arc then player.draw_z = motion.arc[evaluation.frame + 1] end
	if motion.publish then motion.publish(player, pose, evaluation.frame)
	else player.action = pose end
end

-- The flight, not the last drawing, determines when an airborne move ends.
local definition<const> = function(poses, publish, arc)
	local frames<const> = timeline.build_frame_sequence(poses)
	if arc then
		local last<const> = #frames
		for i = last + 1, #arc do frames[i] = frames[last] end
		for i = last, #arc + 1, -1 do frames[i] = nil end
	end
	return {
		phase = 'physical', clock_source = clock.manual,
		frames = frames, apply = sample, params = { arc = arc, publish = publish },
	}
end

local advance<const> = function(player)
	player.timelines:advance('contact')
end

return { definition = definition, advance = advance }
