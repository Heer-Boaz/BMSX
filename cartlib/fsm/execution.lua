-- One machine per actor. Numeric slots follow the definition's preorder
-- execution layout; there is no actor-local child map. Slot one is the
-- machine itself, so the public root selection is the actual selection.
local fsm<const> = require('cartlib/fsm/fsm')
local input<const> = require('cartlib/input/input')
local clear_map<const> = require('cartlib/util/clear_map')
local tags<const> = require('cartlib/fsm/tags')
local frame_program<const> = require('cartlib/fsm/frame_program')

local execution<const> = { active_frame_work = false }
execution.__index = execution

-- Callbacks receive (actor, state, ...). Stateless identity is the shared
-- definition in that actor's machine. A declared mutable state gets a stable
-- record, never a cursor reused for another child on the next transition.
local bind_record<const> = function(self, def, record)
	-- Rebinding preserves the live selection. A former leaf has no
	-- selected child until explicit navigation or ordinary re-entry.
	if not self.started and def.state_count ~= 0 then record.current_id = def.initial end
	if def.data == nil then
		record.data = nil
	elseif record.data == nil then
		record.data = table.copy(def.data)
	end
	local patterns<const> = def.input_patterns
	if patterns then
		local player<const> = self.target.player_index
		local players<const> = def.input_player_indices
		local bindings<const> = {}
		for i = 1, #patterns do
			bindings[i] = input.bind(players and players[i] or player, def.root.clock_source, patterns[i])
		end
		record.input_bindings = bindings
	else
		record.input_bindings = nil
	end
	record.timeline_options = nil
	self[def.slot] = record
end

local register_timelines<const> = function(self)
	local registrations<const> = self.definition.registrations
	if registrations then
		local timelines<const> = self.target.timelines
		for i = 1, #registrations do
			local binding<const> = registrations[i]
			timelines:register(binding.id, binding.def)
		end
	end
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
	register_timelines(self)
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
		if def.has_target_paths and self[i].timeline_options == nil then
			local bound<const> = {}
			self[i].timeline_options = bound
			local bindings<const> = def.timelines
			for j = 1, #bindings do
				local binding<const> = bindings[j]
				local path<const> = binding.target_path
				if path then
					local target = self.target
					for k = 1, #path do target = target[path[k]] end
					local options<const> = binding.play_options and table.copy(binding.play_options) or {}
					options.target = target
					bound[j] = options
					local timelines<const> = self.target.timelines
					timelines:set_default_bindings(timelines:get(binding.id), options.bindings, target)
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
	local bindings<const> = def.timelines
	if bindings then
		for i = 1, #bindings do
			local binding<const> = bindings[i]
			self.target.timelines:bind_finished(binding.id, binding.on_finished, self)
		end
	end
end

local deactivate<const> = function(self, def, stop)
	local effects<const> = def.actioneffects
	if effects then
		for i = 1, #effects do self.target.actioneffects:deactivate(effects[i]) end
	end
	local bindings<const> = def.timelines
	if bindings then
		local timelines<const> = self.target.timelines
		for i = 1, #bindings do
			local binding<const> = bindings[i]
			if stop and binding.stop_on_exit then timelines:stop(binding.id) end
			timelines:bind_finished(binding.id, nil, nil)
		end
	end
end

local enter<const> = function(self, def)
	activate(self, def)
	local next_state
	if def.parent and def.entering_state then
		next_state = def.entering_state(self.target, def.slot and self[def.slot] or def)
	end
	local bindings<const> = def.timelines
	if bindings then
		for i = 1, #bindings do
			local binding<const> = bindings[i]
			if binding.autoplay then
				local options = binding.play_options
				if binding.target_path then options = self[def.slot].timeline_options[i] end
				self.target.timelines:play(binding.id, options)
			end
		end
	end
	if next_state and next_state ~= fsm.no_op then self:transition_to(next_state, def) end
end

function execution:enter_critical_section()
	self.critical_section_counter = self.critical_section_counter + 1
end

function execution:leave_critical_section()
	self.critical_section_counter = self.critical_section_counter - 1
	if self.critical_section_counter == 0 and self.transition_queue[1] ~= nil then
		self:process_transition_queue()
		return true
	end
end

function execution:execute_transition(def, kind, transition, payload, emitter, event_type)
	if kind == fsm.transition_path then
		self:queue_transition(transition)
	elseif kind == fsm.transition_callback then
		local next_state<const> = transition(self.target, def.slot and self[def.slot] or def, payload, emitter, event_type)
		if next_state and next_state ~= fsm.no_op then self:transition_to(next_state, def) end
	end
end

-- Resetting a compound touches only its interval of mutable records, not
-- every possible transition target. Leaf data persists between sibling visits.
local reset_region<const> = function(self, def)
	local layout<const> = self.definition.execution_layout
	for i = def.slot, def.last_slot do
		local child<const>, record<const> = layout[i], self[i]
		if child.state_count ~= 0 then
			record.current_id = child.initial
		end
		if child.data then
			clear_map(record.data)
			for key, value in pairs(child.data) do record.data[key] = value end
		end
	end
end

-- The main path enters before parallel regions. An explicit descendant
-- suppresses intermediate defaults; only actual selections run guards.
local enter_children
enter_children = function(self, def, plan, index)
	local key
	if plan and index <= plan.count then key = plan[index * 2 - 1] end
	if key ~= nil and not plan[index * 2] then
		self:transition_to_state(def, key, plan, index + 1)
	else
		local child<const> = def.states[self[def.slot].current_id]
		if child then
			enter(self, child)
			if child.state_count ~= 0 then enter_children(self, child) end
		end
	end
	for i = 1, def.concurrent_state_count do
		local child<const> = def.concurrent_states[i]
		enter(self, child)
		if child.state_count ~= 0 then
			if child.id == key then
				enter_children(self, child, plan, index + 1)
			else
				enter_children(self, child)
			end
		end
	end
end

function execution:start()
	self:enter_critical_section()
	self.started = true
	local def<const> = self.definition
	enter(self, def)
	if def.state_count ~= 0 then enter_children(self, def) end
	if not self:leave_critical_section() then
		frame_program.refresh(self)
		if def.has_tags then tags.sync(self) end
	end
end

-- Exit is the reverse of entry. Replacement only releases the old bindings;
-- it neither fires exit callbacks nor rewinds a running transport.
local leave
leave = function(self, def, exiting, stop)
	if def.state_count ~= 0 then
		for i = def.concurrent_state_count, 1, -1 do leave(self, def.concurrent_states[i], exiting, stop) end
		local child<const> = def.states[self[def.slot].current_id]
		if child then leave(self, child, exiting, stop) end
	end
	if exiting and def.exiting_state then def.exiting_state(self.target, def.slot and self[def.slot] or def) end
	deactivate(self, def, stop)
end

function execution:transition_to_state(parent, id, plan, index, request)
	local region<const> = self[parent.slot]
	local previous_id<const> = region.current_id
	local previous<const>, child<const> = parent.states[previous_id], parent.states[id]
	if (previous and previous.can_exit and not previous.can_exit(self.target, region))
		or (child.can_enter and not child.can_enter(self.target, child.slot and self[child.slot] or child)) then
		blua32.trace(self, 'fsm.transition', parent, previous, child, false)
		return
	end
	if previous then
		leave(self, previous, true, true)
		-- The first changed region owns the exit. Descendant entries on
		-- this plan have no previous selection. Retire only competing
		-- requests from the exited branch, not independent regions.
		local queue<const> = self.transition_queue
		for i = request + 1, #queue do
			local pending<const> = queue[i]
			if pending then
				local source = pending.origin
				while source and source ~= previous do source = source.parent end
				if source then queue[i] = false end
			end
		end
		if self.definition.has_tags then tags.adjust(self, previous, -1) end
	end
	region.current_id = id
	blua32.trace(self, 'fsm.transition', parent, previous, child, true)
	if child.state_count ~= 0 then
		reset_region(self, child)
		local ctx = child
		for i = index, plan.count do
			if not plan[i * 2] then self[ctx.slot].current_id = nil end
			ctx = ctx.states[plan[i * 2 - 1]]
		end
	end
	if self.definition.has_tags then tags.adjust(self, child, 1) end
	enter(self, child)
	if child.state_count ~= 0 then enter_children(self, child, plan, index) end
end

function execution:transition_to(path, origin)
	self:queue_transition(fsm.bind_state_path(origin or self.definition, path))
end

-- Plans already belong to a source definition. Append references, never
-- per-request records. A cancelled request keeps its position until drain.
function execution:queue_transition(plan)
	local queue<const> = self.transition_queue
	queue[#queue + 1] = plan
	if self.critical_section_counter == 0 then self:process_transition_queue() end
end

function execution:process_transition_queue()
	self.critical_section_counter = 1
	local queue<const> = self.transition_queue
	local i = 1
	while queue[i] ~= nil do
		local plan<const> = queue[i]
		if plan then
			local ctx = plan.start
			for n = 1, plan.count do
				local key<const> = plan[n * 2 - 1]
				if not plan[n * 2] and self[ctx.slot].current_id ~= key then
					self:transition_to_state(ctx, key, plan, n + 1, i)
					break
				end
				ctx = ctx.states[key]
			end
		end
		i = i + 1
	end
	for j = i - 1, 1, -1 do queue[j] = nil end
	self.critical_section_counter = 0
	frame_program.refresh(self)
	if self.definition.has_tags then tags.sync(self) end
end

function execution:matches_state_path(plan)
	if plan.count == 0 then return false end
	local ctx = self.definition
	for i = 1, plan.count do
		local key<const> = plan[i * 2 - 1]
		if not plan[i * 2] and self[ctx.slot].current_id ~= key then return false end
		ctx = ctx.states[key]
	end
	return true
end

local dispatch
dispatch = function(self, def, name, payload, emitter, emitter_id)
	if def.state_count ~= 0 then
		local child<const> = def.states[self[def.slot].current_id]
		local handled = child and dispatch(self, child, name, payload, emitter, emitter_id)
		for i = 1, def.concurrent_state_count do
			if dispatch(self, def.concurrent_states[i], name, payload, emitter, emitter_id) then handled = true end
		end
		if handled then return true end
	end
	local handler<const> = def.on[name]
	if not handler or (not handler.unfiltered and emitter_id ~= (handler.emitter or self.target.id)) then
		return false
	end
	self:execute_transition(def, handler.kind, handler.transition, payload, emitter, name)
	return true
end

function execution:dispatch_event(name, payload, emitter, emitter_id)
	self:enter_critical_section()
	local handled<const> = dispatch(self, self.definition, name, payload, emitter, emitter_id)
	self:leave_critical_section()
	return handled
end

function execution:update()
	self.critical_section_counter = 1
	self.definition.frame_evaluator(self)
	self.critical_section_counter = 0
	if self.transition_queue[1] ~= nil then self:process_transition_queue() end
end

-- Slots are private to a compiled layout. Match retained records by the
-- authored path, never by ordinal (a replacement can add a sibling).
local remap
remap = function(self, previous, def, records)
	if def.slot then
		local record
		if previous and previous.slot then record = self[previous.slot] else record = {} end
		records[def.slot] = record
	end
	for i = 1, def.state_count do
		local key<const> = def.state_ids[i]
		remap(self, previous and previous.states[key], def.states[key], records)
	end
end

local bind_active
bind_active = function(self, def)
	activate(self, def)
	if def.state_count ~= 0 then
		local child<const> = def.states[self[def.slot].current_id]
		if child then bind_active(self, child) end
		for i = 1, def.concurrent_state_count do bind_active(self, def.concurrent_states[i]) end
	end
end

function execution:rebind_definition(def)
	local previous<const> = self.definition
	local records<const> = {}
	remap(self, previous, def, records)
	if self.started then leave(self, previous, false, false) end
	local layout<const> = def.execution_layout
	self.definition = def
	for i = 1, #layout do bind_record(self, layout[i], records[i]) end
	for i = #layout + 1, #previous.execution_layout do self[i] = nil end
	register_timelines(self)
	self:resolve_timeline_targets()
	if self.started then bind_active(self, def) end
	frame_program.refresh(self)
	if def.has_tags or previous.has_tags then tags.bind(self) end
end

function execution:dispose()
	if self.started then
		leave(self, self.definition, false, true)
		self.started = false
	end
	if self._applied_state_tags then
		for tag in pairs(self._applied_state_tags) do self.target:_release_tag(tag) end
	end
end

return execution
