local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local result<const> = require('cartlib/behaviour_tree/result')

-- Blackboard selectors and operations are resolved while a tree is admitted.
-- Evaluators retain only dense slots and specialized comparison closures; the
-- frame path performs no string lookup or authored-definition dispatch.

local blackboard_program<const> = {}
local result_success<const> = result.success
local stateless<const> = execution_layout.stateless
local compile_test_by_operation<const> = {}

compile_test_by_operation.equal = function(slot, value)
	return function(_target, execution)
		return execution.blackboard._values[slot] == value
	end
end

compile_test_by_operation.not_equal = function(slot, value)
	return function(_target, execution)
		return execution.blackboard._values[slot] ~= value
	end
end

compile_test_by_operation.less = function(slot, value)
	return function(_target, execution)
		return execution.blackboard._values[slot] < value
	end
end

compile_test_by_operation.less_or_equal = function(slot, value)
	return function(_target, execution)
		return execution.blackboard._values[slot] <= value
	end
end

compile_test_by_operation.greater = function(slot, value)
	return function(_target, execution)
		return execution.blackboard._values[slot] > value
	end
end

compile_test_by_operation.greater_or_equal = function(slot, value)
	return function(_target, execution)
		return execution.blackboard._values[slot] >= value
	end
end

compile_test_by_operation.is_set = function(slot)
	return function(_target, execution)
		return execution.blackboard._values[slot] ~= nil
	end
end

compile_test_by_operation.is_not_set = function(slot)
	return function(_target, execution)
		return execution.blackboard._values[slot] == nil
	end
end

function blackboard_program.compile_test(definition, compilation)
	local slot<const> = compilation.blackboard_layout.slots_by_selector[definition.key]
	return compile_test_by_operation[definition.operation](slot, definition.value)
end

function blackboard_program.compile_set(node, compilation)
	local slot<const> = compilation.blackboard_layout.slots_by_selector[node.key]
	local value<const> = node.value
	return function(_target, execution)
		execution.blackboard:_set_slot(slot, value)
		return result_success
	end, nil, stateless
end

function blackboard_program.compile_add(node, compilation)
	local slot<const> = compilation.blackboard_layout.slots_by_selector[node.key]
	local value<const> = node.value
	return function(_target, execution)
		local board<const> = execution.blackboard
		local values<const> = board._values
		board:_set_slot(slot, values[slot] + value)
		return result_success
	end, nil, stateless
end

return blackboard_program
