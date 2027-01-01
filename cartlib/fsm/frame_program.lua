local frame_program<const> = {}

-- Only regions store a changing answer. A leaf's work is fixed at compile time.
local refresh
refresh = function(machine, def)
	if not def.frame_evaluator then return false end
	if not def.states then return true end
	local region<const> = machine[def.slot]
	local active = def.has_local_frame_work == true
	local current<const> = def.states[region.current_id]
	if current and refresh(machine, current) then active = true end
	local concurrent<const> = def.frame_concurrent_states
	if concurrent then
		for i = 1, #concurrent do
			if refresh(machine, concurrent[i]) then active = true end
		end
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
	if child.frame_evaluator and (not child.states or machine[child.slot].active_frame_work) then
		child.frame_evaluator(machine, child)
	end
end

-- An active region whose only work is its current child necessarily
-- has an active child. No second admission check is needed.
local evaluate_current<const> = function(machine, def)
	local current<const> = def.states[machine[def.slot].current_id]
	current.frame_evaluator(machine, current)
end

local evaluate_update<const> = function(machine, def)
	local next_state<const> = def.update(machine.target, def)
	if next_state then machine:transition_to(next_state, def) end
end

-- The ordered current / concurrent / input / update lanes.
local evaluate_lanes<const> = function(machine, def)
	local region<const>, states<const> = machine[def.slot], def.states
	if states then
		local current<const> = states[region.current_id]
		if current then evaluate_child(machine, current) end
		local concurrent<const> = def.frame_concurrent_states
		if concurrent then
			for i = 1, #concurrent do evaluate_child(machine, concurrent[i]) end
		end
	end
	local inputs<const> = region.input_bindings
	if inputs then
		for i = 1, #inputs do
			if inputs[i]() then
				machine:execute_transition(def, def.input_transitions[i])
				if def.input_eval_first then break end
			end
		end
	end
	if def.update then evaluate_update(machine, def) end
end

-- A state without frame work has no evaluator. Otherwise pick the one that
-- visits only the lanes it has.
function frame_program.select_evaluator(def, has_inputs, has_current_work)
	if has_inputs or def.frame_concurrent_states or (def.update and has_current_work) then
		return evaluate_lanes
	end
	if has_current_work then return evaluate_current end
	return def.update and evaluate_update
end

return frame_program
