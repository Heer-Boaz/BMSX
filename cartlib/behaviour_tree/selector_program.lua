local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local result<const> = require('cartlib/behaviour_tree/result')

-- Every selector looks for a child that works. A child that its decorators refuse and a
-- child that fails both hand over to the next candidate, and a child that failed gets no
-- second turn in the same search. The selector fails when no candidate is left.
--
-- Selectors differ only in their order:
-- * next_child(target, execution, execution_state, failed_child) gives the next candidate,
--   or nil when there is none. A new search begins without a `failed_child`.
-- * look_again(target, execution, execution_state, running_child), if the order has it,
--   gives the child that has to run from now on.
-- * keeps_awake[child] says whether the order has to look again in every update while that
--   child waits for a latent task.

local selector_program<const> = {}
local result_waiting<const> = result.waiting
local result_running<const> = result.running
local result_success<const> = result.success
local result_failure<const> = result.failure
local allocate_slot<const> = execution_layout.allocate_slot
local allocate_flag<const> = execution_layout.allocate_flag
local allocate_node_memory<const> = execution_layout.allocate_node_memory

local compile_search<const> = function(layout, evaluators, operands, resetters, next_child, look_again, keeps_awake)
	local child_slot<const> = allocate_slot(layout)
	local reset<const> = function(target, execution, execution_state)
		local child_index<const> = execution_state[child_slot]
		execution_state[child_slot] = nil
		if child_index ~= nil then
			local reset_child<const> = resetters[child_index]
			if reset_child then
				reset_child(target, execution, execution_state)
			end
		end
	end
	return function(target, execution)
		local execution_state<const> = execution._execution_state
		local child_index = execution_state[child_slot]
		if child_index == nil then
			child_index = next_child(target, execution, execution_state)
		elseif look_again ~= nil then
			local chosen_child<const> = look_again(target, execution, execution_state, child_index)
			if chosen_child ~= child_index then
				reset(target, execution, execution_state)
				child_index = chosen_child
			end
		end
		while child_index ~= nil do
			local status<const> = evaluators[child_index](target, execution, operands[child_index])
			if status < result_success then
				execution_state[child_slot] = child_index
				if status == result_waiting and look_again ~= nil and keeps_awake[child_index] then
					return result_running
				end
				return status
			end
			if status == result_success then
				execution_state[child_slot] = nil
				return result_success
			end
			child_index = next_child(target, execution, execution_state, child_index)
		end
		execution_state[child_slot] = nil
		return result_failure
	end, nil, reset
end

-- The authored order. A child with a decorator that observes lower priorities takes over
-- from a child after it, at the moment that decorator starts to hold: when it held already
-- as the search passed the child, the child has had its chance, and the decorator must stop
-- holding first.
function selector_program.compile_fixed(layout, evaluators, operands, resetters, branches)
	local child_count<const> = #evaluators
	-- What each observing decorator answered last.
	local holds_slots<const>, keeps_awake<const> = {}, {}
	local observes_lower_priority, is_polled = false, false
	for child_index = 1, child_count do
		local branch<const> = branches[child_index]
		keeps_awake[child_index] = is_polled
		holds_slots[child_index] = false
		if branch and branch.takes_over ~= nil then
			holds_slots[child_index] = allocate_flag(layout)
			observes_lower_priority = true
			is_polled = is_polled or branch.is_polled
		end
	end
	local next_child<const> = function(target, execution, execution_state, failed_child)
		if failed_child == nil then
			return 1
		end
		local holds_slot<const> = holds_slots[failed_child]
		if holds_slot then
			execution_state[holds_slot] = branches[failed_child].takes_over(target, execution)
		end
		if failed_child < child_count then
			return failed_child + 1
		end
	end
	local look_again
	if observes_lower_priority then
		look_again = function(target, execution, execution_state, running_child)
			for child_index = 1, running_child - 1 do
				local holds_slot<const> = holds_slots[child_index]
				if holds_slot then
					local branch<const> = branches[child_index]
					local held<const> = execution_state[holds_slot]
					local holds<const> = branch.takes_over(target, execution)
					execution_state[holds_slot] = holds
					if holds and not held and branch.admits(target, execution) then
						return child_index
					end
				end
			end
			return running_child
		end
	end
	return compile_search(layout, evaluators, operands, resetters, next_child, look_again, keeps_awake)
end

-- The children that failed in this search, for the orders that do not follow the list.
local compile_failures<const> = function(layout, child_count)
	local failures_slot<const> = allocate_node_memory(layout)
	return function(execution_state, failed_child)
		local has_failed<const> = execution_state[failures_slot]
		if failed_child == nil then
			for child_index = 1, child_count do
				has_failed[child_index] = false
			end
		else
			has_failed[failed_child] = true
		end
		return has_failed
	end, failures_slot
end

-- Each time another order, in which every child is as likely to be next.
function selector_program.compile_random(layout, evaluators, operands, resetters)
	local child_count<const> = #evaluators
	local note_failure<const> = compile_failures(layout, child_count)
	local next_child<const> = function(_target, _execution, execution_state, failed_child)
		local has_failed<const> = note_failure(execution_state, failed_child)
		local candidate_count = 0
		for child_index = 1, child_count do
			if not has_failed[child_index] then
				candidate_count = candidate_count + 1
			end
		end
		if candidate_count == 0 then
			return nil
		end
		local draw, child_index = math.random(1, candidate_count), 0
		repeat
			child_index = child_index + 1
			if not has_failed[child_index] then
				draw = draw - 1
			end
		until draw == 0
		return child_index
	end
	return compile_search(layout, evaluators, operands, resetters, next_child)
end

-- A choice with weight 6 comes twice as often as one with weight 3. A `consideration` is a
-- function that multiplies the weight of its choice when the selector chooses: 0 rules the
-- choice out, 2 makes it come twice as often. Only a choice that its decorators admit is
-- considered.
function selector_program.compile_weighted_random(layout, evaluators, operands, resetters, branches, choices)
	local child_count<const> = #evaluators
	local note_failure<const> = compile_failures(layout, child_count)
	local cumulative_weights<const> = {}
	local next_child<const> = function(target, execution, execution_state, failed_child)
		local has_failed<const> = note_failure(execution_state, failed_child)
		local total_weight = 0
		for child_index = 1, child_count do
			local branch<const> = branches[child_index]
			if not has_failed[child_index] and (not branch or branch.admits(target, execution)) then
				local choice<const> = choices[child_index]
				local consideration<const> = choice.consideration
				total_weight = total_weight
					+ (consideration and choice.weight * consideration(target, execution) or choice.weight)
			end
			cumulative_weights[child_index] = total_weight
		end
		if total_weight == 0 then
			return nil
		end
		local roll<const> = math.random() * total_weight
		local child_index = 1
		while roll >= cumulative_weights[child_index] do
			child_index = child_index + 1
		end
		return child_index
	end
	return compile_search(layout, evaluators, operands, resetters, next_child)
end

-- The choice with the highest `utility`: a function that says how much its child is worth
-- now, from 0. Only a choice that its decorators admit is asked. Of equals the first one
-- wins. With `reconsider` the selector chooses again every `interval_ticks` updates, and
-- the running child counts for `commitment` times its utility and wins from an equal; it is
-- not admitted again, that is up to its own observing decorators.
function selector_program.compile_utility(layout, evaluators, operands, resetters, branches, choices, reconsider)
	local child_count<const> = #evaluators
	local note_failure<const>, failures_slot<const> = compile_failures(layout, child_count)
	local find_best<const> = function(target, execution, has_failed, running_child, running_utility)
		local best_child, best_utility = running_child, running_utility
		for child_index = 1, child_count do
			local branch<const> = branches[child_index]
			if child_index ~= running_child and not has_failed[child_index]
			and (not branch or branch.admits(target, execution)) then
				local utility<const> = choices[child_index].utility(target, execution)
				if best_child == nil or utility > best_utility then
					best_child, best_utility = child_index, utility
				end
			end
		end
		return best_child
	end
	if reconsider == nil then
		return compile_search(layout, evaluators, operands, resetters, function(
			target,
			execution,
			execution_state,
			failed_child
		)
			return find_best(target, execution, note_failure(execution_state, failed_child))
		end)
	end
	local interval_ticks<const>, commitment<const> = reconsider.interval_ticks, reconsider.commitment
	local remaining_slot<const> = allocate_slot(layout)
	local keeps_awake<const> = {}
	for child_index = 1, child_count do
		keeps_awake[child_index] = true
	end
	return compile_search(layout, evaluators, operands, resetters, function(
		target,
		execution,
		execution_state,
		failed_child
	)
		execution_state[remaining_slot] = interval_ticks
		return find_best(target, execution, note_failure(execution_state, failed_child))
	end, function(target, execution, execution_state, running_child)
		local remaining<const> = execution_state[remaining_slot] - 1
		if remaining > 0 then
			execution_state[remaining_slot] = remaining
			return running_child
		end
		execution_state[remaining_slot] = interval_ticks
		local utility<const> = choices[running_child].utility(target, execution)
		return find_best(target, execution, execution_state[failures_slot], running_child, utility * commitment)
	end, keeps_awake)
end

return selector_program
