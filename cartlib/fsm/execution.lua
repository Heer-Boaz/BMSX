-- One machine per actor. Numeric slots follow the definition's preorder
-- execution layout; there is no actor-local child map. Slot one is the
-- machine itself, so the public root selection is the actual selection.
local find_state<const> = require('cartlib/fsm/fsm').find_state
local input<const> = require('cartlib/input/input')
local tags<const> = require('cartlib/fsm/tags')
local frame_program<const> = require('cartlib/fsm/frame_program')

local execution<const> = { active_frame_work = false }
execution.__index = execution

local bind_record<const> = function(self, def, record)
	if def.states then record.current_id = def.initial end
	local patterns<const> = def.input_patterns
	if patterns then
		local player<const> = self.target.player_index
		local players<const> = def.input_player_indices
		local bindings<const> = {}
		for i = 1, #patterns do
			bindings[i] = input.bind(players and players[i] or player, self.definition.clock_source, patterns[i])
		end
		record.input_bindings = bindings
	end
	self[def.slot] = record
end

function execution.new(definition, target, frame_work_owner, frame_work_changed)
	local self<const> = setmetatable({
		definition = definition,
		target = target,
		frame_work_owner = frame_work_owner,
		frame_work_changed = frame_work_changed,
		transition_queue = {},
		critical_section_counter = 0,
	}, execution)
	local layout<const> = definition.execution_layout
	bind_record(self, definition, self)
	for i = 2, #layout do bind_record(self, layout[i], {}) end
	local registrations<const> = definition.registrations
	if registrations then
		local timelines<const> = target.timelines
		for i = 1, #registrations do
			local binding<const> = registrations[i]
			timelines:register(binding.id, binding.def, nil, binding)
		end
	end
	frame_program.refresh(self)
	if definition.has_tags then tags.bind(self) end
	return self
end

-- Constructors have published aliases, but entry may still create the leaf
-- recipient. Bind only the primary target here; play admits actual outputs.
function execution:resolve_timeline_targets()
	local layout<const> = self.definition.execution_layout
	for i = 1, #layout do
		local def<const> = layout[i]
		if def.has_target_paths and self[i].timeline_targets == nil then
			local bound<const> = {}
			self[i].timeline_targets = bound
			local bindings<const> = def.timelines
			for j = 1, #bindings do
				local binding<const> = bindings[j]
				local path<const> = binding.target_path
				if path then
					local target = self.target
					for k = 1, #path do target = target[path[k]] end
					bound[j] = target
				end
			end
		end
	end
end

local activate<const> = function(self, def)
	local effects<const> = def.actioneffects
	if effects then
		for i = 1, #effects do self.target.actioneffects:activate(effects[i]) end
	end
end

local deactivate<const> = function(self, def)
	local effects<const> = def.actioneffects
	if effects then
		for i = 1, #effects do self.target.actioneffects:deactivate(effects[i]) end
	end
	local bindings<const> = def.timelines
	if bindings then
		local timelines<const> = self.target.timelines
		for i = 1, #bindings do timelines:release(bindings[i], self) end
	end
end

local finish_timeline<const> = function(_target, machine, binding)
	machine:enter_critical_section()
	machine:execute_transition(binding.state, binding.on_finished)
	machine:leave_critical_section()
end

local enter<const> = function(self, def)
	activate(self, def)
	local next_state
	if def.entering_state then
		next_state = def.entering_state(self.target, def)
	end
	local bindings<const> = def.timelines
	if bindings then
		for i = 1, #bindings do
			local binding<const> = bindings[i]
			local options = binding.play_options
			local target<const> = binding.target_path and self[def.slot].timeline_targets[i]
			if binding.select_options then options = binding.select_options(self.target) end
			self.target.timelines:play(binding.id, options, binding.on_finished and finish_timeline, self, binding, target)
		end
	end
	if next_state then self:transition_to(next_state, def) end
end

function execution:enter_critical_section()
	self.critical_section_counter = self.critical_section_counter + 1
end

function execution:leave_critical_section()
	self.critical_section_counter = self.critical_section_counter - 1
	if self.critical_section_counter == 0 and self.transition_queue[1] ~= nil then
		self:process_transition_queue()
	end
end

function execution:execute_transition(def, transition, payload, emitter, event_type)
	if not transition then return end
	local decide<const> = transition.decide
	if not decide then
		self:queue_transition(transition, def)
		return
	end
	local next_state<const> = decide(self.target, def, payload, emitter, event_type)
	if next_state then self:transition_to(next_state, def) end
end

-- Resetting a compound touches only its interval of mutable records, not
-- every possible transition target.
local reset_region<const> = function(self, def)
	local layout<const> = self.definition.execution_layout
	for i = def.slot, def.last_slot do
		local child<const>, record<const> = layout[i], self[i]
		if child.states then
			record.current_id = child.initial
		end
	end
end

-- The main path enters before parallel regions. An explicit descendant
-- suppresses intermediate defaults; only actual selections run guards.
local enter_children
enter_children = function(self, def, target)
	local step
	if target and target ~= def then
		step = target
		while step.parent ~= def do step = step.parent end
	end
	if step and not step.is_concurrent then
		self:transition_to_state(step, target)
	else
		local child<const> = def.states[self[def.slot].current_id]
		if child then
			enter(self, child)
			if child.states then enter_children(self, child) end
		end
	end
	local concurrent<const> = def.concurrent_states
	if concurrent then
		for i = 1, #concurrent do
			local child<const> = concurrent[i]
			enter(self, child)
			if child.states then enter_children(self, child, child == step and target) end
		end
	end
end

function execution:start()
	self:enter_critical_section()
	self.started = true
	local def<const> = self.definition
	enter(self, def)
	if def.states then enter_children(self, def) end
	self:leave_critical_section()
	frame_program.refresh(self)
	if def.has_tags then tags.sync(self) end
end

-- Disposal releases the same bindings as exit without invoking game callbacks.
local leave
leave = function(self, def, exiting)
	if def.states then
		local concurrent<const> = def.concurrent_states
		if concurrent then
			for i = #concurrent, 1, -1 do leave(self, concurrent[i], exiting) end
		end
		local child<const> = def.states[self[def.slot].current_id]
		if child then leave(self, child, exiting) end
	end
	if exiting and def.exiting_state then def.exiting_state(self.target, def) end
	deactivate(self, def)
end

-- Select a child of an active region, on the way to the target: the child
-- itself or a descendant. True when no guard refused.
function execution:transition_to_state(child, target, request)
	local parent<const> = child.parent
	local region<const> = self[parent.slot]
	local previous<const> = parent.states[region.current_id]
	if (previous and previous.can_exit and not previous.can_exit(self.target, previous))
		or (child.can_enter and not child.can_enter(self.target, child)) then
		blua32.trace(self, 'fsm.transition', parent, previous, child, false)
		return
	end
	if previous then
		leave(self, previous, true)
		-- The first changed region owns the exit. Descendant entries on
		-- the way have no previous selection. Retire only competing
		-- requests from the exited branch, not independent regions.
		local queue<const> = self.transition_queue
		for i = request + 2, #queue, 2 do
			if queue[i] then
				local source = queue[i + 1]
				while source and source ~= previous do source = source.parent end
				if source then queue[i] = false end
			end
		end
		if self.definition.has_tags then tags.adjust(self, previous, -1) end
	end
	region.current_id = child.id
	blua32.trace(self, 'fsm.transition', parent, previous, child, true)
	if child.states then
		reset_region(self, child)
		local state = target
		while state ~= child do
			local above<const> = state.parent
			if not state.is_concurrent then self[above.slot].current_id = nil end
			state = above
		end
	end
	if self.definition.has_tags then tags.adjust(self, child, 1) end
	enter(self, child)
	if child.states then enter_children(self, child, target) end
	return true
end

function execution:transition_to(path, origin)
	origin = origin or self.definition
	local target<const> = find_state(self.definition, origin, path)
	if target then self:queue_transition(target, origin) end
end

-- A request is the state to go to and the state which asked, in two places of
-- the queue, never a record. A cancelled request keeps its position until drain.
function execution:queue_transition(target, origin)
	local queue<const> = self.transition_queue
	local count<const> = #queue
	queue[count + 1] = target
	queue[count + 2] = origin
	if self.critical_section_counter == 0 then self:process_transition_queue() end
end

-- A request for what is selected already changes nothing: no tags or frame work
-- to find again. Carts ask that every tick, to keep walking for instance.
function execution:process_transition_queue()
	self.critical_section_counter = 1
	local queue<const> = self.transition_queue
	local changed
	local i = 1
	while queue[i] ~= nil do
		local target<const> = queue[i]
		if target then
			-- Of the states on the way, the highest that is not selected yet.
			local state, parent = target, target.parent
			local step
			while parent do
				if not state.is_concurrent and self[parent.slot].current_id ~= state.id then step = state end
				state, parent = parent, parent.parent
			end
			if step and self:transition_to_state(step, target, i) then changed = true end
		end
		i = i + 2
	end
	for j = i - 1, 1, -1 do queue[j] = nil end
	self.critical_section_counter = 0
	if changed then
		frame_program.refresh(self)
		if self.definition.has_tags then tags.sync(self) end
	end
end

function execution:matches_state_path(state)
	local parent = state.parent
	while parent do
		if not state.is_concurrent and self[parent.slot].current_id ~= state.id then return false end
		state, parent = parent, parent.parent
	end
	return true
end

local dispatch
dispatch = function(self, def, channel, name, payload, emitter, emitter_id)
	if def.states then
		local child<const> = def.states[self[def.slot].current_id]
		local handled = child and dispatch(self, child, channel, name, payload, emitter, emitter_id)
		local concurrent<const> = def.concurrent_states
		if concurrent then
			for i = 1, #concurrent do
				if dispatch(self, concurrent[i], channel, name, payload, emitter, emitter_id) then handled = true end
			end
		end
		if handled then return true end
	end
	local transitions<const> = def[channel]
	if not transitions then return false end
	local transition<const> = transitions[name]
	if transition == nil then return false end
	if channel == 'listen' then
		local emitters<const> = def.listen_emitters
		local expected = emitters and emitters[name]
		if expected == nil then expected = self.target.id end
		if expected and emitter_id ~= expected then return false end
	end
	self:execute_transition(def, transition, payload, emitter, name)
	return true
end

function execution:dispatch_event(channel, name, payload, emitter, emitter_id)
	self:enter_critical_section()
	local handled<const> = dispatch(self, self.definition, channel, name, payload, emitter, emitter_id)
	self:leave_critical_section()
	return handled
end

function execution:update()
	self.critical_section_counter = 1
	self.definition.frame_evaluator(self, self.definition)
	self.critical_section_counter = 0
	if self.transition_queue[1] ~= nil then self:process_transition_queue() end
end

function execution:dispose()
	if self.started then
		leave(self, self.definition, false)
		self.started = false
	end
	if self._applied_state_tags then
		for tag in pairs(self._applied_state_tags) do self.target:_release_tag(tag) end
	end
end

return execution
