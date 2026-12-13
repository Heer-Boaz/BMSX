-- Studio reads _entries_by_id and each entry's playback state in place
-- (ide/workbench/contrib/actor_lab/runtime.ts, behavior_lens/runtime_components.ts).
local shallow_copy<const> = table.copy
local channel_binding<const> = require('cartlib/timeline/channel_binding')
local base_component<const> = require('cartlib/component/base_component')
local timeline_clock_source<const> = require('cartlib/timeline/clock_source')
local timeline_frame_program<const> = require('cartlib/timeline/frame_program')
local timeline_program<const> = require('cartlib/timeline/program')
local timeline_module<const> = require('cartlib/timeline/timeline')
local timeline_sequence_evaluator<const> = require('cartlib/timeline/sequence_evaluator')
local timeline_track_evaluator<const> = require('cartlib/timeline/track_evaluator')
local timeline<const> = timeline_module.timeline
local tick_group<const> = require('cartlib/world/tick_group')
local world<const> = require('cartlib/world/world')

local timeline_component<const> = {}
timeline_component.__index = timeline_component
timeline_component.unique = true
setmetatable(timeline_component, { __index = base_component })

local physical_lane_members<const> = {
	[timeline_clock_source.gameplay] = '_physical_gameplay_tick_lane',
	[timeline_clock_source.frame] = '_physical_frame_tick_lane',
	[timeline_clock_source.platform] = '_physical_platform_tick_lane',
	[timeline_clock_source.audio] = '_physical_audio_tick_lane',
}
local tick_lane_member_by_clock_source<const> = {
	[timeline_clock_source.gameplay] = '_gameplay_tick_lane',
	[timeline_clock_source.frame] = '_frame_tick_lane',
	[timeline_clock_source.platform] = '_platform_tick_lane',
	[timeline_clock_source.audio] = '_audio_tick_lane',
}

local scheduled_timeline_count<const> = function(lane)
	return lane.count - lane.removed_count + lane.pending_count
end

local remove_timeline_schedule<const> = function(self, entry)
	local lane = entry.pending_tick_lane
	local pending_index<const> = entry.pending_tick_index
	if pending_index ~= nil then
		local pending_entries<const> = lane.pending_entries
		local pending_count<const> = lane.pending_count
		local last_entry<const> = pending_entries[pending_count]
		pending_entries[pending_count] = nil
		lane.pending_count = pending_count - 1
		entry.pending_tick_index = nil
		entry.pending_tick_lane = nil
		if pending_index < pending_count then
			pending_entries[pending_index] = last_entry
			last_entry.pending_tick_index = pending_index
		end
		if self._clock_mode == 'world' and scheduled_timeline_count(lane) == 0 then
			self:set_tick_clock_enabled(lane.tick_clock_mask, false)
		end
		return
	end
	lane = entry.tick_lane
	if lane == nil then
		return
	end
	local tick_index<const> = entry.tick_index
	if lane.ticking then
		lane.removed_count = lane.removed_count + 1
		entry.tick_index = nil
		entry.tick_lane = nil
		if self._clock_mode == 'world' and scheduled_timeline_count(lane) == 0 then
			self:set_tick_clock_enabled(lane.tick_clock_mask, false)
		end
		return
	end
	local tick_count<const> = lane.count
	local last_entry<const> = lane[tick_count]
	lane[tick_count] = nil
	lane.count = tick_count - 1
	entry.tick_index = nil
	entry.tick_lane = nil
	if tick_index < tick_count then
		lane[tick_index] = last_entry
		last_entry.tick_index = tick_index
	end
	if self._clock_mode == 'world' and scheduled_timeline_count(lane) == 0 then
		self:set_tick_clock_enabled(lane.tick_clock_mask, false)
	end
end

-- Each playing entry is admitted directly to its program's clock lane. A
-- component may therefore own gameplay animation and an independently running
-- modal sequence without either lane inspecting the other on every frame.
local reconcile_timeline_schedule<const> = function(self, entry, admit)
	if not entry.playing or not entry.program.auto_tick then
		remove_timeline_schedule(self, entry)
		return
	end
	if admit then
		if self._clock_mode == 'manual' then
			entry.eligible_revision = 0
		else
			local group<const> = world.executing_tick_group()
			entry.eligible_revision = world.update_revision() + ((group == nil or group >= tick_group.prephysics) and 1 or 0)
		end
	end
	local clock_source<const> = entry.program.clock_source
	local physical<const> = entry.program.phase == 'physical'
	local lane_member<const> = physical and physical_lane_members[clock_source] or tick_lane_member_by_clock_source[clock_source]
	local lane = self[lane_member]
	if lane == nil then
		lane = {
			clock_source = clock_source,
			tick_clock_mask = physical and timeline_clock_source.physical[clock_source] or clock_source,
			count = 0,
			removed_count = 0,
			pending_entries = {},
			pending_count = 0,
			ticking = false,
		}
		self[lane_member] = lane
	end
	if entry.tick_lane == lane or entry.pending_tick_lane == lane then
		return
	end
	remove_timeline_schedule(self, entry)
	if lane.ticking then
		local pending_count<const> = lane.pending_count + 1
		lane.pending_count = pending_count
		lane.pending_entries[pending_count] = entry
		entry.pending_tick_index = pending_count
		entry.pending_tick_lane = lane
	else
		local tick_count<const> = lane.count + 1
		lane.count = tick_count
		lane[tick_count] = entry
		entry.tick_index = tick_count
		entry.tick_lane = lane
	end
	if self._clock_mode == 'world' and scheduled_timeline_count(lane) == 1 then
		self:set_tick_clock_enabled(lane.tick_clock_mask, true)
	end
end

local clear_entry_state<const> = function(entry, owner)
	timeline_track_evaluator.clear_tags(entry, owner)
	timeline_sequence_evaluator.clear_entry(entry, owner)
end

-- Keep only an explicit per-entry override. The program and the owner
-- already carry the other two sources of a default target.
local default_target<const> = function(entry, owner)
	if entry.default_target ~= nil then return entry.default_target end
	local target<const> = entry.program.default_binding
	if target ~= nil then return target end
	return owner
end

local resolve_timeline_bindings<const> = function(entry, program, primary_binding, binding_overrides)
	entry.primary_binding = primary_binding
	if program.binding_count == 1 then
		entry.bindings = nil
		return
	end
	local bindings = entry.bindings
	if bindings == nil then
		bindings = {}
		entry.bindings = bindings
	end
	bindings[1] = primary_binding
	for index = 2, program.binding_count do
		bindings[index] = binding_overrides[program.binding_ids[index]]
	end
end

local finish_entry<const> = function(self, entry)
	local owner<const> = self.owner
	clear_entry_state(entry, owner)
	entry.playing = false
	reconcile_timeline_schedule(self, entry, false)
	local on_finished = entry.play_on_finished
	local finished_context = entry.play_finished_context
	if on_finished == nil then
		on_finished = entry.bound_on_finished
		finished_context = entry.bound_finished_context
	end
	if on_finished ~= nil then
		on_finished(owner, finished_context, entry)
	end
end

function timeline_component.new(owner, configuration)
	local self<const>, input<const> = base_component.new(owner, configuration)
	setmetatable(self, timeline_component)
	self._entries_by_id = {}
	self._clock_mode = input.clock_mode or 'world'
	return self
end

function timeline_component:on_attach()
	self.owner.timelines = self
end

function timeline_component:on_detach()
	if self.owner.timelines == self then
		self.owner.timelines = nil
	end
end

-- Programs and their transport records exist independently of the objects a
-- playback will animate. FSM construction registers these before prefab
-- constructors publish aliases or state entry creates presentation objects.
-- Registration never walks output paths on a stopped transport.
function timeline_component:register(id, definition, bindings)
	local program = timeline_program.compile(definition)
	local entry = self._entries_by_id[id]
	if entry == nil then
		entry = timeline.new(id, program)
		if bindings ~= nil then self:set_default_bindings(entry, bindings) end
		entry.primary_binding = default_target(entry, self.owner)
		entry.params = program.default_params
		entry.playing = false
		if program.has_evaluation_callbacks then
			entry.evaluation_context = {}
		end
		self._entries_by_id[id] = entry
		timeline_track_evaluator.init_entry(entry)
		timeline_sequence_evaluator.init_entry(entry)
		return entry
	end
	local previous_program<const> = entry.program
	local playing<const> = entry.playing
	if playing then
		clear_entry_state(entry, self.owner)
		remove_timeline_schedule(self, entry)
	end
	if playing and program.frame_builder ~= nil then
		program = timeline_frame_program.build(program, entry.params)
	end
	entry:rebind_program(program)
	self:set_default_bindings(entry, bindings)
	if program.has_evaluation_callbacks then
		if entry.evaluation_context == nil then
			entry.evaluation_context = {}
		end
	else
		entry.evaluation_context = nil
	end
	if playing then
		if bindings ~= nil then
			local primary_binding = bindings.target
			if primary_binding == nil then primary_binding = entry.primary_binding end
			resolve_timeline_bindings(entry, program, primary_binding, entry.default_bindings)
		elseif program.binding_count > 1 then
			local previous_bindings<const> = entry.bindings
			local bindings<const> = {}
			bindings[1] = entry.primary_binding
			for index = 2, program.binding_count do
				local previous_index<const> = previous_program.binding_index_by_id[program.binding_ids[index]]
				bindings[index] = previous_bindings[previous_index]
			end
			entry.bindings = bindings
		else
			entry.bindings = nil
		end
	else
		entry.primary_binding = default_target(entry, self.owner)
		entry.bindings = nil
		entry.params = program.default_params
	end
	timeline_track_evaluator.init_entry(entry)
	timeline_sequence_evaluator.init_entry(entry)
	if playing then
		channel_binding.resolve(entry)
		reconcile_timeline_schedule(self, entry, true)
		timeline_sequence_evaluator.bind_entry(entry, self.owner)
		if entry.head >= 0 then
			timeline_track_evaluator.sync_tags(
				entry,
				self.owner,
				entry.head,
				entry.position_ms
			)
			timeline_sequence_evaluator.sync_entry(
				entry,
				self.owner,
				entry.position_ms
			)
		end
	end
	return entry
end

-- Per-actor overrides belong to this transport, not its shared program.
-- Capture the caller's binding map so later mutation cannot retarget playback.
-- Selecting defaults does not admit outputs; the caller still owns when the
-- referenced recipient lifetime is ready for define() or play().
function timeline_component:set_default_bindings(entry, bindings, primary_binding)
	if bindings ~= nil then
		entry.default_bindings = shallow_copy(bindings)
		if primary_binding == nil then primary_binding = bindings.target end
		entry.default_target = primary_binding
	elseif primary_binding ~= nil then
		entry.default_target = primary_binding
	end
end

-- Explicit definition is eager output admission. In contrast to registration,
-- its concrete recipients must already exist, including nested static clips;
-- direct seek immediately consumes those captured receivers.
function timeline_component:define(id, definition, bindings)
	local entry<const> = self:register(id, definition, bindings)
	if not entry.playing then
		resolve_timeline_bindings(entry, entry.program, entry.primary_binding, entry.default_bindings)
		channel_binding.resolve(entry)
		timeline_sequence_evaluator.resolve_entry(entry)
	end
	return entry
end

function timeline_component:get(id)
	return self._entries_by_id[id]
end

function timeline_component:seek(id, frame)
	local entry<const> = self._entries_by_id[id]
	entry:seek(self.owner, frame)
	return entry
end

function timeline_component:seek_time(id, time_ms)
	local entry<const> = self._entries_by_id[id]
	entry:seek_time(self.owner, time_ms)
	return entry
end

function timeline_component:scrub_time(id, time_ms)
	local entry<const> = self._entries_by_id[id]
	entry:scrub_time(self.owner, time_ms)
	return entry
end

function timeline_component:seek_to_end(id)
	local entry<const> = self._entries_by_id[id]
	entry:seek_time(self.owner, entry.duration_ms)
	return entry
end

function timeline_component:advance_to(id, frame)
	local entry<const> = self._entries_by_id[id]
	entry:advance_to(self.owner, frame)
	return entry
end

function timeline_component:advance_time_to(id, time_ms)
	local entry<const> = self._entries_by_id[id]
	entry:advance_time_to(self.owner, time_ms)
	return entry
end

function timeline_component:advance(id)
	local entry<const> = self._entries_by_id[id]
	if entry:advance(self.owner) then
		finish_entry(self, entry)
	end
	return entry
end

function timeline_component:set_play_rate(id, play_rate)
	local entry<const> = self._entries_by_id[id]
	entry:set_play_rate(play_rate)
	return entry
end

-- A state binding outlives an individual play() call so manually started
-- timelines with runtime targets keep the completion owner of the active state.
-- State exit clears the binding even when playback itself is allowed to continue.
function timeline_component:bind_finished(id, on_finished, finished_context)
	local entry<const> = self._entries_by_id[id]
	entry.bound_on_finished = on_finished
	entry.bound_finished_context = on_finished and finished_context
end

-- Completion is a retained playback binding, not an event-emitter message.
-- It runs only after the terminal sample has been evaluated and the entry has
-- left the active set. Loop wraps and ping-pong turns are transport boundaries,
-- not playback completion.
function timeline_component:play(id, opts, on_finished, finished_context)
	local entry<const> = self._entries_by_id[id]
	local owner<const> = self.owner
	local rewind
	local snap
	local params
	local target
	local bindings
	local frame_count
	local play_rate = 1
	if opts ~= nil then
		rewind = opts.rewind
		snap = opts.snap_to_start
		params = opts.params
		target = opts.target
		bindings = opts.bindings
		frame_count = opts.frame_count
		if opts.play_rate ~= nil then
			play_rate = opts.play_rate
		end
	end
	if rewind == nil then
		rewind = true
	end
	if snap == nil then
		snap = true
	end
	local program = entry.program
	if params == nil then
		params = program.default_params
	end
	if target == nil and bindings ~= nil then target = bindings.target end
	if target == nil then target = default_target(entry, owner) end
	entry.params = params
	entry.play_on_finished = on_finished
	entry.play_finished_context = finished_context
	resolve_timeline_bindings(entry, program, target, bindings or entry.default_bindings)
	if rewind or program.frame_builder ~= nil then
		clear_entry_state(entry, owner)
	end
	if program.frame_builder ~= nil then
		entry:build(params)
		program = entry.program
		timeline_track_evaluator.init_entry(entry)
		timeline_sequence_evaluator.init_entry(entry)
	end
	entry:set_frame_count(frame_count)
	channel_binding.resolve(entry)
	timeline_sequence_evaluator.bind_entry(entry, owner)
	if rewind then
		entry:rewind()
	elseif frame_count ~= nil and not snap and entry.head >= frame_count then
		-- A shorter prefix preserves playback position only within its new
		-- boundary. Reconstruct the terminal sample through ordinary seek;
		-- this also withdraws tags/children outside the retained range.
		entry:seek_time(owner, entry.duration_ms)
	end
	if snap and (program.length > 0 or program.continuous) then
		entry:snap_to_start(owner)
	end
	entry:set_play_rate(play_rate)
	entry.playing = true
	reconcile_timeline_schedule(self, entry, true)
	return entry
end

function timeline_component:stop(id)
	local entry<const> = self._entries_by_id[id]
	clear_entry_state(entry, self.owner)
	entry.playing = false
	reconcile_timeline_schedule(self, entry, false)
end

-- Playback completion may start another timeline on the same clock lane. The
-- replacement is admitted after the current lane traversal, just as a queued
-- animation starts at the next player update instead of consuming the delta
-- which completed its predecessor. The deferred array is retained per lane;
-- steady playback performs no allocation and keeps the direct dense loop.
local tick_lane<const> = function(self, entries, delta_time, revision)
	local owner<const> = self.owner
	entries.ticking = true
	local count<const> = entries.count
	for index = 1, count do
		local entry<const> = entries[index]
		-- Active membership is separate from deferred admission. A callback may
		-- stop an entry that has not consumed this delta yet; its retained slot is
		-- skipped and compacted once traversal has finished.
		if entry.tick_lane == entries and entry.eligible_revision <= revision then
			if entry:update(owner, delta_time) then
				finish_entry(self, entry)
			end
		end
	end
	entries.ticking = false
	if entries.removed_count ~= 0 then
		local write_index = 1
		for read_index = 1, count do
			local entry<const> = entries[read_index]
			if entry.tick_lane == entries then
				entries[write_index] = entry
				entry.tick_index = write_index
				write_index = write_index + 1
			end
		end
		for clear_index = write_index, count do
			entries[clear_index] = nil
		end
		entries.count = write_index - 1
		entries.removed_count = 0
	end
	local pending_count<const> = entries.pending_count
	if pending_count == 0 then
		return
	end
	local pending_entries<const> = entries.pending_entries
	local active_count<const> = entries.count
	for pending_index = 1, pending_count do
		local entry<const> = pending_entries[pending_index]
		local tick_index<const> = active_count + pending_index
		entries[tick_index] = entry
		entry.tick_index = tick_index
		entry.pending_tick_index = nil
		entry.pending_tick_lane = nil
		entry.tick_lane = entries
		pending_entries[pending_index] = nil
	end
	entries.count = active_count + pending_count
	entries.pending_count = 0
end

-- Explicit manual clock drivers execute the selected complete programs. World
-- schedules execute their retained phase lanes using an admission revision.
function timeline_component:tick_gameplay(delta_time)
	local physical<const> = self._physical_gameplay_tick_lane
	if physical ~= nil then tick_lane(self, physical, delta_time, 0) end
	local presentation<const> = self._gameplay_tick_lane
	if presentation ~= nil then tick_lane(self, presentation, delta_time, 0) end
end

function timeline_component:tick_frame(delta_time)
	local physical<const> = self._physical_frame_tick_lane
	if physical ~= nil then tick_lane(self, physical, delta_time, 0) end
	local presentation<const> = self._frame_tick_lane
	if presentation ~= nil then tick_lane(self, presentation, delta_time, 0) end
end

function timeline_component:tick_platform(delta_time)
	local physical<const> = self._physical_platform_tick_lane
	if physical ~= nil then tick_lane(self, physical, delta_time, 0) end
	local presentation<const> = self._platform_tick_lane
	if presentation ~= nil then tick_lane(self, presentation, delta_time, 0) end
end

function timeline_component:tick_audio(delta_time)
	local physical<const> = self._physical_audio_tick_lane
	if physical ~= nil then tick_lane(self, physical, delta_time, 0) end
	local presentation<const> = self._audio_tick_lane
	if presentation ~= nil then tick_lane(self, presentation, delta_time, 0) end
end

timeline_component._tick_lane = tick_lane

return timeline_component
