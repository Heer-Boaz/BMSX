local blackboard<const> = require('cartlib/behaviour_tree/blackboard')
local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local node_program<const> = require('cartlib/behaviour_tree/node_program')
local result<const> = require('cartlib/behaviour_tree/result')
local service_program<const> = require('cartlib/behaviour_tree/service_program')

-- A compiled tree program owns the root scheduling policy. Node lowering has
-- already produced the retained evaluator graph; this boundary fuses the
-- Service and latent-task capabilities used by that graph.

local program<const> = {}
local result_waiting<const> = result.waiting

-- Authored definitions are admission input. The retained program contains
-- only the evaluator graph, immutable operands, its reset path and a factory
-- for component-owned evaluator slots and node-memory records.
function program.compile(tree_id, definition)
	local blackboard_definition<const> = definition.blackboard
	local blackboard_layout<const> = blackboard_definition and blackboard.compile(blackboard_definition)
	local layout<const> = execution_layout.new(blackboard_layout)
	blua32.trace(program, 'bt.compile.begin', layout)
	local evaluate, operand, reset<const> = node_program.compile(definition.root, layout)
	local tick_active_services<const> = service_program.compile_runtime(layout)
	-- Service and latent capabilities never become feature branches on the
	-- execution path.
	if layout.event_driven_task_count > 0 then
		if blackboard_layout ~= nil and next(layout.observed_blackboard_slots) ~= nil then
			blackboard_layout.observed_slots = layout.observed_blackboard_slots
		end
		local evaluate_root<const> = evaluate
		local root_operand<const> = operand
		local evaluate_unless_waiting<const> = function(target, execution)
			if execution._execution_waiting then
				return result_waiting
			end
			execution._execution_request_pending = false
			local status<const> = evaluate_root(target, execution, root_operand)
			if status == result_waiting then
				execution:_wait_for_latent_task()
			end
			return status
		end
		evaluate = evaluate_unless_waiting
		operand = nil
	end
	if tick_active_services ~= nil then
		local evaluate_tree<const> = evaluate
		local tree_operand<const> = operand
		local evaluate_with_services<const> = function(target, execution)
			tick_active_services(target, execution)
			return evaluate_tree(target, execution, tree_operand)
		end
		evaluate = evaluate_with_services
		operand = nil
	end
	local compiled<const> = {
		id = tree_id,
		blackboard_layout = blackboard_layout,
		evaluate = evaluate,
		operand = operand,
		reset = reset,
		create_execution_state = execution_layout.compile_state_factory(layout),
	}
	blua32.trace(layout, 'bt.compile.end', compiled)
	return compiled
end

return program
