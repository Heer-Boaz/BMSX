local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local result<const> = require('cartlib/behaviour_tree/result')

-- Every selector looks for a child that works. A child that its decorators refuse and a
-- child that fails both hand over to the next candidate, and a child that failed gets no
-- second turn in the same search. The selector fails when no candidate is left.
--
-- Selectors differ only in their order:
-- * next_child(target, execution, execution_state, base, failed_child) gives the next
--   candidate, or nil when there is none. A new search begins without a `failed_child`.
-- * look_again(target, execution, execution_state, base, running_child), if the order has
--   it, gives the child that has to run from now on.
-- * keeps_awake[child] says whether the order has to look again in every update while that
--   child waits for a latent task.
--
-- The running child is in the first slot. What an order remembers comes behind the children.

local selector_program<const> = {}
local result_waiting<const> = result.waiting
local result_running<const> = result.running
local result_success<const> = result.success
local result_failure<const> = result.failure
local new_layout<const>, enclose<const> = execution_layout.new, execution_layout.enclose

local compile_search<const> = function(children, next_child, look_again, keeps_awake)
	local evaluators<const>, resetters<const>, offsets<const> = children.evaluators, children.resetters, children.offsets
	local reset<const> = function(target, execution, execution_state, base)
		local child_index<const> = execution_state[base]
		if child_index then
			execution_state[base] = false
			local reset_child<const> = resetters[child_index]
			if reset_child then
				reset_child(target, execution, execution_state, base + offsets[child_index])
			end
		end
	end
	return function(target, execution, execution_state, base)
		local child_index = execution_state[base]
		if not child_index then
			child_index = next_child(target, execution, execution_state, base)
		elseif look_again ~= nil then
			local chosen_child<const> = look_again(target, execution, execution_state, base, child_index)
			if chosen_child ~= child_index then
				reset(target, execution, execution_state, base)
				child_index = chosen_child
			end
		end
		while child_index ~= nil do
			local status<const> = evaluators[child_index](target, execution, execution_state, base + offsets[child_index])
			if status < result_success then
				execution_state[base] = child_index
				if status == result_waiting and look_again ~= nil and keeps_awake[child_index] then
					return result_running
				end
				return status
			end
			if status == result_success then
				execution_state[base] = false
				return result_success
			end
			child_index = next_child(target, execution, execution_state, base, child_index)
		end
		execution_state[base] = false
		return result_failure
	end, reset, children.layout
end

-- The authored order. A child with a decorator that observes lower priorities takes over
-- from a child after it, at the moment that decorator starts to hold: when it held already
-- as the search passed the child, the child has had its chance, and the decorator must stop
-- holding first.
function selector_program.compile_fixed(children)
	local branches<const>, child_count<const> = children.branches, #children.evaluators
	-- What each observing decorator answered last.
	local holds_offsets<const>, keeps_awake<const> = {}, {}
	local observes_lower_priority, is_polled = false, false
	for child_index = 1, child_count do
		local branch<const> = branches[child_index]
		keeps_awake[child_index] = is_polled
		holds_offsets[child_index] = false
		if branch and branch.takes_over ~= nil then
			holds_offsets[child_index] = enclose(children.layout, new_layout(1))
			observes_lower_priority = true
			is_polled = is_polled or branch.is_polled
		end
	end
	local next_child<const> = function(target, execution, execution_state, base, failed_child)
		if failed_child == nil then
			return 1
		end
		local holds_offset<const> = holds_offsets[failed_child]
		if holds_offset then
			execution_state[base + holds_offset] = branches[failed_child].takes_over(target, execution)
		end
		if failed_child < child_count then
			return failed_child + 1
		end
	end
	local look_again
	if observes_lower_priority then
		look_again = function(target, execution, execution_state, base, running_child)
			for child_index = 1, running_child - 1 do
				local holds_offset<const> = holds_offsets[child_index]
				if holds_offset then
					local branch<const> = branches[child_index]
					local held<const> = execution_state[base + holds_offset]
					local holds<const> = branch.takes_over(target, execution)
					execution_state[base + holds_offset] = holds
					if holds and not held and branch.admits(target, execution) then
						return child_index
					end
				end
			end
			return running_child
		end
	end
	return compile_search(children, next_child, look_again, keeps_awake)
end

-- The orders that do not follow the list remember which children failed in this search, in a slot for each
-- child. `failures` says how far those are from the base.
local note_failure<const> = function(execution_state, failures, child_count, failed_child)
	if failed_child == nil then
		for slot = failures + 1, failures + child_count do
			execution_state[slot] = false
		end
	else
		execution_state[failures + failed_child] = true
	end
end

-- Each time another order, in which every child is as likely to be next.
function selector_program.compile_random(children)
	local child_count<const> = #children.evaluators
	local failures_offset<const> = enclose(children.layout, new_layout(child_count)) - 1
	return compile_search(children, function(_target, _execution, execution_state, base, failed_child)
		local failures<const> = base + failures_offset
		note_failure(execution_state, failures, child_count, failed_child)
		local candidate_count = 0
		for slot = failures + 1, failures + child_count do
			if not execution_state[slot] then
				candidate_count = candidate_count + 1
			end
		end
		if candidate_count == 0 then
			return nil
		end
		local draw, child_index = math.random(1, candidate_count), 0
		repeat
			child_index = child_index + 1
			if not execution_state[failures + child_index] then
				draw = draw - 1
			end
		until draw == 0
		return child_index
	end)
end

-- A choice with weight 6 comes twice as often as one with weight 3. A `consideration` is a
-- function that multiplies the weight of its choice when the selector chooses: 0 rules the
-- choice out, 2 makes it come twice as often. Only a choice that its decorators admit is
-- considered.
function selector_program.compile_weighted_random(children, choices)
	local branches<const>, child_count<const> = children.branches, #choices
	local weights<const>, considerations<const>, cumulative_weights<const> = {}, {}, {}
	for child_index = 1, child_count do
		weights[child_index] = choices[child_index].weight
		considerations[child_index] = choices[child_index].consideration or false
	end
	local failures_offset<const> = enclose(children.layout, new_layout(child_count)) - 1
	return compile_search(children, function(target, execution, execution_state, base, failed_child)
		local failures<const> = base + failures_offset
		note_failure(execution_state, failures, child_count, failed_child)
		local total_weight = 0
		for child_index = 1, child_count do
			local branch<const> = branches[child_index]
			if not execution_state[failures + child_index] and (not branch or branch.admits(target, execution)) then
				local weight<const>, consideration<const> = weights[child_index], considerations[child_index]
				total_weight = total_weight + (consideration and weight * consideration(target, execution) or weight)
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
	end)
end

-- The choice with the highest `utility`: a function that says how much its child is worth
-- now, from 0. Only a choice that its decorators admit is asked. Of equals the first one
-- wins. With `reconsider` the selector chooses again every `interval_ticks` updates, and
-- the running child counts for `commitment` times its utility and wins from an equal; it is
-- not admitted again, that is up to its own observing decorators.
function selector_program.compile_utility(children, choices, reconsider)
	local branches<const>, child_count<const> = children.branches, #choices
	local utilities<const> = {}
	for child_index = 1, child_count do
		utilities[child_index] = choices[child_index].utility
	end
	local failures_offset<const> = enclose(children.layout, new_layout(child_count)) - 1
	local find_best<const> = function(target, execution, execution_state, base, running_child, running_utility)
		local failures<const> = base + failures_offset
		local best_child, best_utility = running_child, running_utility
		for child_index = 1, child_count do
			local branch<const> = branches[child_index]
			if child_index ~= running_child and not execution_state[failures + child_index]
			and (not branch or branch.admits(target, execution)) then
				local utility<const> = utilities[child_index](target, execution)
				if best_child == nil or utility > best_utility then
					best_child, best_utility = child_index, utility
				end
			end
		end
		return best_child
	end
	if reconsider == nil then
		return compile_search(children, function(target, execution, execution_state, base, failed_child)
			note_failure(execution_state, base + failures_offset, child_count, failed_child)
			return find_best(target, execution, execution_state, base)
		end)
	end
	local interval_ticks<const>, commitment<const> = reconsider.interval_ticks, reconsider.commitment
	local remaining_offset<const> = enclose(children.layout, new_layout(1))
	local keeps_awake<const> = {}
	for child_index = 1, child_count do
		keeps_awake[child_index] = true
	end
	return compile_search(children, function(target, execution, execution_state, base, failed_child)
		execution_state[base + remaining_offset] = interval_ticks
		note_failure(execution_state, base + failures_offset, child_count, failed_child)
		return find_best(target, execution, execution_state, base)
	end, function(target, execution, execution_state, base, running_child)
		local remaining<const> = execution_state[base + remaining_offset] - 1
		if remaining > 0 then
			execution_state[base + remaining_offset] = remaining
			return running_child
		end
		execution_state[base + remaining_offset] = interval_ticks
		local utility<const> = utilities[running_child](target, execution)
		return find_best(target, execution, execution_state, base, running_child, utility * commitment)
	end, keeps_awake)
end

return selector_program
