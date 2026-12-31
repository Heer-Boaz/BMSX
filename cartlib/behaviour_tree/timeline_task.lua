local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local result<const> = require('cartlib/behaviour_tree/result')

-- Timeline playback is an externally completed latent task. Its slot holds the
-- playback for as long as the task is active; the end of the timeline schedules
-- tree execution, so the behaviour-tree system does not poll playback.
local timeline_task<const> = {}
local result_waiting<const> = result.waiting
local result_success<const> = result.success

local wake<const> = function(_owner, execution)
	execution:request_execution()
end

function timeline_task.compile(definition)
	local timeline_id<const> = definition.timeline_id
	local play_options<const> = definition.play_options
	local layout<const> = execution_layout.new(1)
	layout.is_event_driven = true
	local reset<const> = function(target, _execution, execution_state, base)
		if execution_state[base] then
			execution_state[base] = false
			target.timelines:stop(timeline_id)
		end
	end
	return function(target, execution, execution_state, base)
		local playback<const> = execution_state[base]
		if not playback then
			-- Its first frame may already abort the tree, and must find it active.
			local timelines<const> = target.timelines
			execution_state[base] = timelines:get(timeline_id)
			timelines:play(timeline_id, play_options, wake, execution)
			return result_waiting
		end
		if playback.playing then
			return result_waiting
		end
		execution_state[base] = false
		return result_success
	end, reset, layout
end

return timeline_task
