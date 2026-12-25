local blackboard_program<const> = require('cartlib/behaviour_tree/blackboard_program')
local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local result<const> = require('cartlib/behaviour_tree/result')

-- Decorators are lowered at tree admission. A `condition` asks a function of the
-- cart, a `blackboard` decorator compares one key; from there on they are the same
-- kind of test. Every decorator has to admit a branch before it starts. What a
-- decorator does after that is up to its `observer_aborts`:
-- * none (the default): nothing. It only counted at the start.
-- * self: it breaks off its own branch as soon as it stops holding.
-- * lower_priority: it breaks off a branch further on in the selector as soon as
--   it starts to hold. Only a selector with a fixed order has such branches.
-- * both.
-- A blackboard decorator with `notify_observer = 'value_change'` that observes its
-- own branch starts that branch again for each new value.
-- Tests are asked while the tree is evaluated, on the way to the running task. A
-- tree that sleeps until a latent task completes is woken by a new value of an
-- observed key; a branch with an observing `condition` keeps its tree awake.
-- Loop decorators restart the complete decorated branch, including its admission
-- conditions and Services. Finite loops can complete synchronous iterations
-- in one search; infinite loops admit at most one iteration per behaviour
-- update.

local decorator_program<const> = {}
local result_waiting<const> = result.waiting
local result_running<const> = result.running
local result_success<const> = result.success
local result_failure<const> = result.failure
local allocate_flag<const> = execution_layout.allocate_flag
local allocate_slot<const> = execution_layout.allocate_slot

local observes_self<const> = { self = true, both = true }
local observes_lower_priority<const> = { lower_priority = true, both = true }

local compile_test<const> = function(definition, layout)
	if definition.type == 'blackboard' then
		return blackboard_program.compile_test(definition, layout)
	end
	return definition.decorator.evaluate
end

local compile_tests<const> = function(definitions, layout)
	local count<const> = #definitions
	local tests<const> = {}
	for index = 1, count do
		tests[index] = compile_test(definitions[index], layout)
	end
	if count < 2 then
		return tests[1]
	end
	return function(target, execution)
		for index = 1, count do
			if not tests[index](target, execution) then
				return false
			end
		end
		return true
	end
end

-- The test of the decorators that observe, and whether the tree must stay awake
-- for them.
local compile_observers<const> = function(definitions, layout, observes)
	local observers<const> = {}
	local is_polled = false
	for index = 1, #definitions do
		local definition<const> = definitions[index]
		if observes[definition.observer_aborts] then
			observers[#observers + 1] = definition
			if definition.type == 'blackboard' then
				execution_layout.observe_blackboard(layout, definition.key)
			else
				is_polled = true
			end
		end
	end
	return compile_tests(observers, layout), is_polled
end

local compile_restarts<const> = function(definitions, layout)
	local value_slots<const>, seen_slots<const> = {}, {}
	for index = 1, #definitions do
		local definition<const> = definitions[index]
		if definition.notify_observer == 'value_change' and observes_self[definition.observer_aborts] then
			value_slots[#value_slots + 1] = layout.blackboard_layout.slots_by_selector[definition.key]
			seen_slots[#seen_slots + 1] = allocate_slot(layout)
		end
	end
	local count<const> = #value_slots
	if count == 0 then
		return nil
	end
	return function(execution, execution_state)
		local values<const> = execution.blackboard._values
		local is_new = false
		for index = 1, count do
			local value<const>, seen_slot<const> = values[value_slots[index]], seen_slots[index]
			if execution_state[seen_slot] ~= value then
				execution_state[seen_slot] = value
				is_new = true
			end
		end
		return is_new
	end
end

-- The evaluator also returns whether the branch was admitted, for a loop around it.
local compile_conditions<const> = function(definitions, layout, evaluate_child, operand, reset_child)
	local admits<const> = compile_tests(definitions, layout)
	local still_holds<const>, is_polled<const> = compile_observers(definitions, layout, observes_self)
	local takes_new_values<const> = compile_restarts(definitions, layout)
	local active_slot<const> = allocate_flag(layout)
	local reset<const> = function(target, execution, execution_state)
		if execution_state[active_slot] then
			execution_state[active_slot] = false
			if reset_child ~= nil then
				reset_child(target, execution, execution_state)
			end
		end
	end
	return function(target, execution)
		local execution_state<const> = execution._execution_state
		if still_holds ~= nil and execution_state[active_slot] then
			if takes_new_values ~= nil and takes_new_values(execution, execution_state) then
				reset(target, execution, execution_state)
			elseif not still_holds(target, execution) then
				reset(target, execution, execution_state)
				return result_failure, false
			end
		end
		if not execution_state[active_slot] then
			if not admits(target, execution) then
				return result_failure, false
			end
			execution_state[active_slot] = true
			if takes_new_values ~= nil then
				takes_new_values(execution, execution_state)
			end
		end
		local status<const> = evaluate_child(target, execution, operand)
		if status >= result_success then
			execution_state[active_slot] = false
		elseif is_polled and status == result_waiting then
			return result_running, true
		end
		return status, true
	end, nil, reset, admits
end

local compile_infinite_loop<const> = function(evaluate_child, operand, reset_child, tracks_admission)
	if tracks_admission then
		return function(target, execution)
			local status<const>, admitted<const> = evaluate_child(target, execution, operand)
			if not admitted or status < result_success then
				return status
			end
			if reset_child ~= nil then
				reset_child(target, execution, execution._execution_state)
			end
			return result_running
		end, nil, reset_child
	end
	return function(target, execution)
		local status<const> = evaluate_child(target, execution, operand)
		if status < result_success then
			return status
		end
		if reset_child ~= nil then
			reset_child(target, execution, execution._execution_state)
		end
		return result_running
	end, nil, reset_child
end

local compile_finite_loop<const> = function(
	definition,
	layout,
	evaluate_child,
	operand,
	reset_child,
	tracks_admission
)
	local completed_slot<const> = allocate_slot(layout)
	local num_loops<const> = definition.num_loops
	local reset<const> = function(target, execution, execution_state)
		execution_state[completed_slot] = nil
		if reset_child ~= nil then
			reset_child(target, execution, execution_state)
		end
	end
	if tracks_admission then
		return function(target, execution)
			local execution_state<const> = execution._execution_state
			local completed = execution_state[completed_slot] or 0
			while completed < num_loops do
				local status<const>, admitted<const> = evaluate_child(target, execution, operand)
				if not admitted then
					execution_state[completed_slot] = nil
					return status
				end
				if status < result_success then
					execution_state[completed_slot] = completed
					return status
				end
				completed = completed + 1
				if completed < num_loops then
					execution_state[completed_slot] = completed
					if reset_child ~= nil then
						reset_child(target, execution, execution_state)
					end
				else
					execution_state[completed_slot] = nil
					return status
				end
			end
		end, nil, reset
	end
	return function(target, execution)
		local execution_state<const> = execution._execution_state
		local completed = execution_state[completed_slot] or 0
		while completed < num_loops do
			local status<const> = evaluate_child(target, execution, operand)
			if status < result_success then
				execution_state[completed_slot] = completed
				return status
			end
			completed = completed + 1
			if completed < num_loops then
				execution_state[completed_slot] = completed
				if reset_child ~= nil then
					reset_child(target, execution, execution_state)
				end
			else
				execution_state[completed_slot] = nil
				return status
			end
		end
	end, nil, reset
end

local compile_loop_decorator<const> = function(
	definition,
	layout,
	evaluate_child,
	operand,
	reset_child,
	tracks_admission
)
	if definition.infinite_loop then
		return compile_infinite_loop(evaluate_child, operand, reset_child, tracks_admission)
	end
	return compile_finite_loop(
		definition,
		layout,
		evaluate_child,
		operand,
		reset_child,
		tracks_admission
	)
end

-- The branch that a selector gets to see. `takes_over` is the test of the
-- decorators that observe lower priorities.
local compile_branch<const> = function(definitions, layout, admits, has_lower_priorities)
	local takes_over<const>, is_polled<const> = compile_observers(definitions, layout, observes_lower_priority)
	if takes_over ~= nil and not has_lower_priorities then
		error('observer_aborts lower_priority and both need a selector with a fixed order as parent')
	end
	return { admits = admits, takes_over = takes_over, is_polled = is_polled }
end

function decorator_program.compile(
	definitions,
	layout,
	evaluate_child,
	operand,
	reset_child,
	has_lower_priorities
)
	local loop_definition
	local conditions<const> = {}
	for index = 1, #definitions do
		local definition<const> = definitions[index]
		if definition.type == 'loop' then
			loop_definition = definition
		else
			conditions[#conditions + 1] = definition
		end
	end
	local is_conditional<const> = #conditions > 0
	local evaluate, reset, branch = evaluate_child, reset_child, nil
	if is_conditional then
		local admits
		evaluate, operand, reset, admits = compile_conditions(conditions, layout, evaluate, operand, reset)
		branch = compile_branch(conditions, layout, admits, has_lower_priorities)
	end
	if loop_definition ~= nil then
		evaluate, operand, reset = compile_loop_decorator(
			loop_definition,
			layout,
			evaluate,
			operand,
			reset,
			is_conditional
		)
	end
	return evaluate, operand, reset, branch
end

return decorator_program
