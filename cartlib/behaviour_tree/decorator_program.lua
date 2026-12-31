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

local observes_self<const> = { self = true, both = true }
local observes_lower_priority<const> = { lower_priority = true, both = true }

local compile_test<const> = function(definition, compilation)
	if definition.type == 'blackboard' then
		return blackboard_program.compile_test(definition, compilation)
	end
	return definition.decorator.evaluate
end

local compile_tests<const> = function(definitions, compilation)
	local count<const> = #definitions
	local tests<const> = {}
	for index = 1, count do
		tests[index] = compile_test(definitions[index], compilation)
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
local compile_observers<const> = function(definitions, compilation, observes)
	local observers<const> = {}
	local is_polled = false
	for index = 1, #definitions do
		local definition<const> = definitions[index]
		if observes[definition.observer_aborts] then
			observers[#observers + 1] = definition
			if definition.type == 'blackboard' then
				local blackboard_layout<const> = compilation.blackboard_layout
				compilation.observed_blackboard_slots[blackboard_layout.slots_by_selector[definition.key]] = true
			else
				is_polled = true
			end
		end
	end
	return compile_tests(observers, compilation), is_polled
end

-- `seen_offset` is how far the slots with the values that the branch began with are from its base.
local compile_restarts<const> = function(definitions, compilation, layout)
	local value_slots<const> = {}
	for index = 1, #definitions do
		local definition<const> = definitions[index]
		if definition.notify_observer == 'value_change' and observes_self[definition.observer_aborts] then
			value_slots[#value_slots + 1] = compilation.blackboard_layout.slots_by_selector[definition.key]
		end
	end
	local count<const> = #value_slots
	if count == 0 then
		return nil
	end
	local seen_offset<const> = execution_layout.enclose(layout, execution_layout.new(count)) - 1
	return function(execution, execution_state, base)
		local values<const> = execution.blackboard._values
		local is_new = false
		for index = 1, count do
			local value<const>, seen_slot<const> = values[value_slots[index]], base + seen_offset + index
			if execution_state[seen_slot] ~= value then
				execution_state[seen_slot] = value
				is_new = true
			end
		end
		return is_new
	end
end

-- Whether the branch is active is in its first slot. The evaluator also returns whether the branch was
-- admitted, for a loop around it.
local compile_conditions<const> = function(definitions, compilation, evaluate_child, reset_child, child_layout)
	local layout<const> = execution_layout.new(1)
	execution_layout.enclose(layout, child_layout)
	local admits<const> = compile_tests(definitions, compilation)
	local still_holds<const>, is_polled<const> = compile_observers(definitions, compilation, observes_self)
	local takes_new_values<const> = compile_restarts(definitions, compilation, layout)
	local reset<const> = function(target, execution, execution_state, base)
		if execution_state[base] then
			execution_state[base] = false
			if reset_child ~= nil then
				reset_child(target, execution, execution_state, base + 1)
			end
		end
	end
	return function(target, execution, execution_state, base)
		if still_holds ~= nil and execution_state[base] then
			if takes_new_values ~= nil and takes_new_values(execution, execution_state, base) then
				reset(target, execution, execution_state, base)
			elseif not still_holds(target, execution) then
				reset(target, execution, execution_state, base)
				return result_failure, false
			end
		end
		if not execution_state[base] then
			if not admits(target, execution) then
				return result_failure, false
			end
			execution_state[base] = true
			if takes_new_values ~= nil then
				takes_new_values(execution, execution_state, base)
			end
		end
		local status<const> = evaluate_child(target, execution, execution_state, base + 1)
		if status >= result_success then
			execution_state[base] = false
		elseif is_polled and status == result_waiting then
			return result_running, true
		end
		return status, true
	end, reset, layout, admits
end

local compile_infinite_loop<const> = function(evaluate_child, reset_child, layout, tracks_admission)
	if tracks_admission then
		return function(target, execution, execution_state, base)
			local status<const>, admitted<const> = evaluate_child(target, execution, execution_state, base)
			if not admitted or status < result_success then
				return status
			end
			if reset_child ~= nil then
				reset_child(target, execution, execution_state, base)
			end
			return result_running
		end, reset_child, layout
	end
	return function(target, execution, execution_state, base)
		local status<const> = evaluate_child(target, execution, execution_state, base)
		if status < result_success then
			return status
		end
		if reset_child ~= nil then
			reset_child(target, execution, execution_state, base)
		end
		return result_running
	end, reset_child, layout
end

-- How many times it has been round is in the first slot.
local compile_finite_loop<const> = function(num_loops, evaluate_child, reset_child, child_layout, tracks_admission)
	local layout<const> = execution_layout.new(1)
	execution_layout.enclose(layout, child_layout)
	local reset<const> = function(target, execution, execution_state, base)
		execution_state[base] = false
		if reset_child ~= nil then
			reset_child(target, execution, execution_state, base + 1)
		end
	end
	return function(target, execution, execution_state, base)
		local completed = execution_state[base] or 0
		while completed < num_loops do
			local status<const>, admitted<const> = evaluate_child(target, execution, execution_state, base + 1)
			if tracks_admission and not admitted then
				execution_state[base] = false
				return status
			end
			if status < result_success then
				execution_state[base] = completed
				return status
			end
			completed = completed + 1
			if completed < num_loops then
				execution_state[base] = completed
				if reset_child ~= nil then
					reset_child(target, execution, execution_state, base + 1)
				end
			else
				execution_state[base] = false
				return status
			end
		end
	end, reset, layout
end

-- The branch that a selector gets to see. `takes_over` is the test of the
-- decorators that observe lower priorities.
local compile_branch<const> = function(definitions, compilation, admits)
	local takes_over<const>, is_polled<const> = compile_observers(definitions, compilation, observes_lower_priority)
	return { admits = admits, takes_over = takes_over, is_polled = is_polled }
end

function decorator_program.compile(definitions, compilation, evaluate, reset, layout)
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
	local branch
	if is_conditional then
		local admits
		evaluate, reset, layout, admits = compile_conditions(conditions, compilation, evaluate, reset, layout)
		branch = compile_branch(conditions, compilation, admits)
	end
	if loop_definition ~= nil then
		if loop_definition.infinite_loop then
			evaluate, reset, layout = compile_infinite_loop(evaluate, reset, layout, is_conditional)
		else
			evaluate, reset, layout = compile_finite_loop(loop_definition.num_loops, evaluate, reset, layout, is_conditional)
		end
	end
	return evaluate, reset, layout, branch
end

return decorator_program
