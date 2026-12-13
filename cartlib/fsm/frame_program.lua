local frame_program<const> = {}

-- Only regions store a changing answer. A leaf's work is fixed at compile time.
local refresh
refresh = function(machine, def)
	if not def.has_subtree_frame_work then return false end
	if def.state_count == 0 then return true end
	local region<const> = machine[def.slot]
	local active = def.has_local_frame_work
	local current<const> = def.states[region.current_id]
	if current and refresh(machine, current) then active = true end
	for i = 1, def.frame_concurrent_state_count do
		if refresh(machine, def.frame_concurrent_states[i]) then active = true end
	end
	region.active_frame_work = active
	return active
end

function frame_program.refresh(machine)
	local previous<const> = machine.active_frame_work
	local active<const> = refresh(machine, machine.definition)
	machine.active_frame_work = active
	if previous ~= active then machine.frame_work_changed(machine.frame_work_owner, machine, active) end
end

local evaluate_child<const> = function(machine, child)
	if child.frame_evaluator and (child.state_count == 0 or machine[child.slot].active_frame_work) then
		child.frame_evaluator(machine)
	end
end

-- Compile the ordered current / concurrent / input / update lanes once.
function frame_program.bind_state_evaluator(def, no_op)
	local update<const> = def.update
	local inputs<const> = def.input_handler_count
	local concurrent<const> = def.frame_concurrent_states
	local count<const> = def.frame_concurrent_state_count
	local current_work<const> = def.has_current_frame_work
	local slot<const> = def.slot
	if count == 0 and inputs == 0 and not update then
		-- An active region whose only work is its current child necessarily
		-- has an active child. No second admission check is needed.
		return function(machine)
			def.states[machine[slot].current_id].frame_evaluator(machine)
		end
	end
	if count == 0 and inputs == 0 and not current_work then
		return function(machine)
			local next_state<const> = update(machine.target, slot and machine[slot] or def)
			if next_state and next_state ~= no_op then machine:transition_to(next_state, def) end
		end
	end
	return function(machine)
		if current_work then
			local current<const> = def.states[machine[slot].current_id]
			if current then evaluate_child(machine, current) end
		end
		for i = 1, count do evaluate_child(machine, concurrent[i]) end
		if inputs ~= 0 then
			local bindings<const> = machine[slot].input_bindings
			for i = 1, inputs do
				if bindings[i]() then
					machine:execute_transition(def, def.input_transition_kinds[i], def.input_transitions[i])
					if def.input_eval_first then break end
				end
			end
		end
		if update then
			local next_state<const> = update(machine.target, machine[slot])
			if next_state and next_state ~= no_op then machine:transition_to(next_state, def) end
		end
	end
end

return frame_program
