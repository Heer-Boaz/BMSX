local blackboard<const> = require('cartlib/behaviour_tree/blackboard')
local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local node_program<const> = require('cartlib/behaviour_tree/node_program')
local result<const> = require('cartlib/behaviour_tree/result')
local service_program<const> = require('cartlib/behaviour_tree/service_program')

-- A compiled tree program owns the root scheduling policy. Node lowering has
-- already produced the retained evaluator graph; this boundary gives it the
-- component's slots, and adds what its Services and latent tasks need.

local program<const> = {}
local result_waiting<const> = result.waiting
local root_base<const> = execution_layout.root_base

-- Authored definitions are admission input. The retained program contains
-- only the evaluator graph, its reset path and a factory for component-owned
-- evaluator slots and node-memory records.
function program.compile(tree_id, definition)
	local blackboard_definition<const> = definition.blackboard
	local blackboard_layout<const> = blackboard_definition and blackboard.compile(blackboard_definition)
	local compilation<const> = {
		blackboard_layout = blackboard_layout,
		observed_blackboard_slots = {},
		code_by_node = {},
	}
	blua32.trace(program, 'bt.compile.begin', compilation)
	local evaluate_root<const>, reset_root<const>, layout<const> = node_program.compile(definition.root, compilation)
	local is_event_driven<const>, tick_services<const> = layout.is_event_driven, service_program.compile_ticks(layout)
	if is_event_driven and next(compilation.observed_blackboard_slots) ~= nil then
		blackboard_layout.observed_slots = compilation.observed_blackboard_slots
	end
	local evaluate<const> = function(target, execution)
		local execution_state<const> = execution._execution_state
		if tick_services ~= nil then
			tick_services(target, execution, execution_state)
		end
		if not is_event_driven then
			return evaluate_root(target, execution, execution_state, root_base)
		end
		if execution._execution_waiting then
			return result_waiting
		end
		execution._execution_request_pending = false
		local status<const> = evaluate_root(target, execution, execution_state, root_base)
		if status == result_waiting then
			execution:_wait_for_latent_task()
		end
		return status
	end
	local reset<const> = reset_root and function(target, execution)
		reset_root(target, execution, execution._execution_state, root_base)
	end
	local compiled<const> = {
		id = tree_id,
		blackboard_layout = blackboard_layout,
		evaluate = evaluate,
		reset = reset,
		create_execution_state = execution_layout.compile_state_factory(layout),
	}
	blua32.trace(compilation, 'bt.compile.end', compiled, layout)
	return compiled
end

return program
