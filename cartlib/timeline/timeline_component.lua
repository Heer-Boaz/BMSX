-- Studio reads _entries_by_id and each entry's playback state in place
-- (studio/workbench/contrib/actor_lab/runtime.ts, behavior_lens/runtime_components.ts).
local shallow_copy<const> = table.copy
local channel_binding<const> = require('cartlib/timeline/channel_binding')
local base_component<const> = require('cartlib/component/base_component')
local timeline_clock_source<const> = require('cartlib/timeline/clock_source')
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

-- Each playing entry is admitted directly to its own clock lane. A
-- component may therefore own gameplay animation and an independently running
-- modal sequence without either lane inspecting the other on every frame.
local schedule_timeline<const> = function(self, entry)
	if not entry.auto_tick then return end
	if self._clock_mode == 'manual' then
		entry.eligible_revision = 0
	else
		local group<const> = world.executing_tick_group()
		entry.eligible_revision = world.update_revision() + ((group == nil or group >= tick_group.prephysics) and 1 or 0)
	end
	if entry.tick_lane or entry.pending_tick_lane then return end
	local clock_source<const> = entry.clock_source
	local physical<const> = entry.phase == 'physical'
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
	local bindings<const> = entry.bindings
	if not bindings then return end
	local binding_ids<const> = program.binding_ids
	local count<const> = binding_ids and #binding_ids or 1
	for index = count + 1, #bindings do bindings[index] = nil end
	bindings[1] = primary_binding
	for index = 2, count do
		bindings[index] = binding_overrides[binding_ids[index]]
	end
end

local end_playback<const> = function(self, entry)
	entry.playing = false
	remove_timeline_schedule(self, entry)
	entry.play_on_finished, entry.play_finished_context, entry.playback_owner = nil, nil, nil
	clear_entry_state(entry, self.owner)
end

local finish_entry<const> = function(self, entry)
	local on_finished<const>, context<const>, binding<const> = entry.play_on_finished, entry.play_finished_context, entry.playback_owner
	end_playback(self, entry)
	-- The callback may immediately reuse this very record. No writes after it.
	if on_finished then on_finished(self.owner, context, binding) end
end

function timeline_component.new(owner, configuration)
	local self<const>, input<const> = base_component.new(owner, configuration)
	setmetatable(self, timeline_component)
	self._entries_by_id = {}
	self._schedules = input.timelines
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
-- The first registration configures the transport. Later definitions only
-- reserve storage; they cannot interrupt playback or move it to another lane.
function timeline_component:register(id, definition, bindings)
	return self:admit(id, timeline_program.compile(definition), nil, bindings)
end

-- The same for a program which is compiled already: a state machine keeps its
-- programs, not the definitions they came from.
function timeline_component:admit(id, program, config, bindings)
	local existing<const> = self._entries_by_id[id]
	if existing then
		if existing.default_program == program then return existing end
		local programs<const> = existing.programs or { [existing.default_program] = true }
		existing.programs = programs
		if not programs[program] then
			programs[program] = true
			timeline_sequence_evaluator.reserve(existing, program)
		end
		return existing
	end
	local entry<const> = timeline.new(id, program)
	config = (self._schedules and self._schedules[id]) or config
	entry.default_program = program
	entry.phase = (config and config.phase) or program.phase or 'presentation'
	entry.clock_source = (config and config.clock_source) or program.clock_source or timeline_clock_source.gameplay
	local auto_tick = config and config.auto_tick
	if auto_tick == nil then auto_tick = program.auto_tick end
	if auto_tick == nil then auto_tick = program.continuous or program.frame_duration ~= 0 end
	entry.auto_tick = auto_tick and entry.clock_source ~= timeline_clock_source.manual
	if bindings ~= nil then self:set_default_bindings(entry, bindings) end
	entry.primary_binding = default_target(entry, self.owner)
	entry.params = program.default_params
	entry.playing = false
	self._entries_by_id[id] = entry
	timeline_sequence_evaluator.reserve(entry, program)
	timeline_sequence_evaluator.select(entry, program)
	return entry
end

-- Per-actor overrides belong to this transport, not its shared program.
-- Capture the caller's binding map so later mutation cannot retarget playback.
-- Selecting defaults does not admit outputs; the caller still owns when the
-- referenced recipient lifetime is ready for define() or play().
function timeline_component:set_default_bindings(entry, bindings)
	entry.default_bindings = shallow_copy(bindings)
	entry.default_target = bindings.target
end

-- Explicit definition is eager output admission. In contrast to registration,
-- its concrete recipients must already exist, including nested static clips;
-- direct seek immediately consumes those captured receivers.
function timeline_component:define(id, definition, bindings)
	local program<const> = timeline_program.compile(definition)
	local entry<const> = self:admit(id, program, nil, bindings)
	if entry.default_program ~= program or entry.program ~= program then
		end_playback(self, entry)
		entry.default_program = program
		timeline_sequence_evaluator.select(entry, program)
		entry:rewind()
		entry.params = program.default_params
		entry.default_bindings, entry.default_target = nil, nil
		if bindings then self:set_default_bindings(entry, bindings) end
		entry.primary_binding = default_target(entry, self.owner)
	end
	resolve_timeline_bindings(entry, program, entry.primary_binding, entry.default_bindings)
	channel_binding.resolve(entry)
	timeline_sequence_evaluator.resolve_entry(entry)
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

-- A compiled state binding can be shared by multiple machines. Only the
-- exact activation which started playback may retire it on state exit.
function timeline_component:release(binding, machine)
	local entry<const> = self._entries_by_id[binding.id]
	if entry.playback_owner ~= binding or entry.play_finished_context ~= machine then return end
	if binding.stop_on_exit ~= false then
		end_playback(self, entry)
	else
		entry.play_on_finished, entry.play_finished_context, entry.playback_owner = nil, nil, nil
	end
end

-- Completion is a retained playback binding, not an event-emitter message.
-- It runs only after the terminal sample has been evaluated and the entry has
-- left the active set. Loop wraps and ping-pong turns are transport boundaries,
-- not playback completion.
function timeline_component:play(id, opts, on_finished, finished_context, binding, target)
	local entry<const> = self._entries_by_id[id]
	local owner<const> = self.owner
	local rewind
	local snap
	local start_frame
	local params
	local bindings
	local frame_count
	local play_rate = 1
	if opts ~= nil then
		start_frame = opts.start_frame
		rewind = opts.rewind
		snap = opts.snap_to_start
		params = opts.params
		if target == nil then target = opts.target end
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
	local program = binding and binding.program
	if program == nil then
		program = opts and opts.def and timeline_program.compile(opts.def) or entry.default_program
	end
	if program ~= entry.program then
		clear_entry_state(entry, owner)
		timeline_sequence_evaluator.select(entry, program)
		rewind = true
	elseif rewind then
		clear_entry_state(entry, owner)
	end
	if params == nil then
		params = program.default_params
	end
	if target == nil and bindings ~= nil then target = bindings.target end
	if target == nil then target = default_target(entry, owner) end
	entry.params = params
	entry.playback_owner = binding
	entry.play_on_finished = on_finished
	entry.play_finished_context = finished_context
	resolve_timeline_bindings(entry, program, target, bindings or entry.default_bindings)
	entry:set_frame_count(frame_count)
	channel_binding.resolve(entry)
	timeline_sequence_evaluator.resolve_entry(entry)
	if rewind then
		entry:rewind()
	elseif frame_count ~= nil and not snap and entry.head >= frame_count then
		-- A shorter prefix preserves playback position only within its new
		-- boundary. Reconstruct the terminal sample through ordinary seek;
		-- this also withdraws tags/children outside the retained range.
		entry:seek_time(owner, entry.duration_ms)
	end
	entry:set_play_rate(play_rate)
	entry.playing = true
	schedule_timeline(self, entry)
	if start_frame ~= nil then
		entry:seek(owner, start_frame)
	elseif snap and (program.length > 0 or program.continuous) then
		entry:snap_to_start(owner)
	end
	return entry
end

function timeline_component:stop(id)
	end_playback(self, self._entries_by_id[id])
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
