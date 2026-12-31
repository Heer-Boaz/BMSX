local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local result<const> = require('cartlib/behaviour_tree/result')

-- Wait is a built-in Task type. Its authored duration is lowered to one
-- component-owned counter; a random duration is selected once when the Task is
-- admitted and retained until completion. Neither path reads the definition or
-- allocates on the frame path.

local wait_task<const> = {}
local result_running<const> = result.running
local result_success<const> = result.success

local reset<const> = function(_target, _execution, execution_state, base)
	execution_state[base] = false
end

function wait_task.compile(node)
	local duration_ticks<const> = node.duration_ticks
	local layout<const> = execution_layout.new(1)
	if duration_ticks == nil then
		local minimum_duration_ticks<const> = node.minimum_duration_ticks
		local maximum_duration_ticks<const> = node.maximum_duration_ticks
		return function(_target, _execution, execution_state, base)
			local remaining<const> = execution_state[base] or math.random(minimum_duration_ticks, maximum_duration_ticks)
			if remaining > 0 then
				execution_state[base] = remaining - 1
				return result_running
			end
			execution_state[base] = false
			return result_success
		end, reset, layout
	end
	return function(_target, _execution, execution_state, base)
		local elapsed<const> = execution_state[base] or 0
		if elapsed < duration_ticks then
			execution_state[base] = elapsed + 1
			return result_running
		end
		execution_state[base] = false
		return result_success
	end, reset, layout
end

return wait_task
