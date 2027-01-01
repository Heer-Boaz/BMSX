local clamp<const> = require('cartlib/util/clamp')
local frame_advance<const> = require('cartlib/timeline/frame_advance')
local timeline_frame_program<const> = require('cartlib/timeline/frame_program')
local timeline_playback<const> = require('cartlib/timeline/playback')

local timelinestart_index<const> = timeline_playback.start_index
local playback_once<const> = timeline_playback.mode.once
local playback_loop<const> = timeline_playback.mode.loop
local boundary_none<const> = timeline_playback.boundary.none
local boundary_loop<const> = timeline_playback.boundary.loop
local boundary_turn<const> = timeline_playback.boundary.turn
local sample_flag<const> = timeline_playback.evaluation_flag.sample
local wrapped_flag<const> = timeline_playback.evaluation_flag.wrapped
local initial_flag<const> = timeline_playback.evaluation_flag.initial
local update_method<const> = {
	play = timeline_playback.update_method.play,
	jump = timeline_playback.update_method.jump,
	scrub = timeline_playback.update_method.scrub,
}
local playback_mode<const> = {
	once = playback_once,
	loop = playback_loop,
	pingpong = timeline_playback.mode.pingpong,
}
local playback_boundary<const> = {
	none = boundary_none,
	loop = boundary_loop,
	turn = boundary_turn,
}
-- Traversal publishes initial state once at this boundary. Evaluators consume
-- the bit directly instead of rediscovering it from the frame sentinel.
local sample_range_flags<const> = sample_flag | boundary_none
local initial_sample_range_flags<const> = sample_range_flags | initial_flag
local loop_boundary_flags<const> = wrapped_flag | boundary_loop

-- Identity-rate playback keeps the selected transport updater as the entry's
-- direct hot-path call. A non-identity rate pays one dispatch and multiply on
-- that playback only; changing the rate never rewrites authored time or seek
-- coordinates.
local update_scaled<const> = function(self, owner, delta_time)
	return self.transport_update(self, owner, delta_time * self.play_rate)
end

local bind_update<const> = function(self, update)
	if self.play_rate == 1 then
		self.update = update
		return
	end
	self.transport_update = update
	self.update = update_scaled
end

-- A timeline is the single mutable playback record scheduled by a component or
-- parent sequence. Its immutable program remains shareable across playbacks;
-- only the prefix boundary and updater depend on this playback.
local timeline<const> = { play_rate = 1 }
timeline.__index = timeline

-- Numbered images from ROM: with a step of 2 every other one. A hold counts from the start of the series: with 1.5 they
-- stay 1 and 2 frames by turns, and below 1 some are left out.
local append_images<const> = function(frames, entry)
	local images<const>: *word = entry.images
	local first<const>, last<const>, hold<const> = entry.first or 1, entry.last or images[0], entry.hold or 1
	local step<const>, before<const> = first <= last and (entry.step or 1) or -(entry.step or 1), #frames
	for index = first, last, step do
		local shown<const> = (((index - first) // step + 1) * hold // 1) | 0
		for frame = #frames + 1, before + shown do frames[frame] = images[index] end
	end
end

-- An entry holds one value, shows a series of images, or repeats a sequence of its own.
local append_frame_sequence
append_frame_sequence = function(frames, sequence)
	for index = 1, #sequence do
		local entry<const> = sequence[index]
		if entry.sequence then
			for _ = 1, entry.repetitions do
				append_frame_sequence(frames, entry.sequence)
			end
		elseif entry.images then
			append_images(frames, entry)
		else
			local hold<const> = entry.hold or 1
			for _ = 1, hold do
				frames[#frames + 1] = entry.value
			end
		end
	end
	return frames
end

local build_frame_sequence<const> = function(sequence)
	return append_frame_sequence({}, sequence)
end

local build_pingpong_frames<const> = function(frames, include_endpoints)
	local sequence<const> = {}
	for index = 1, #frames do
		sequence[#sequence + 1] = frames[index]
	end
	if #frames <= 1 then
		return sequence
	end
	local from_index
	local to_index
	if include_endpoints then
		from_index = #frames
		to_index = 1
	else
		from_index = #frames - 1
		to_index = 2
	end
	for index = from_index, to_index, -1 do
		sequence[#sequence + 1] = frames[index]
	end
	return sequence
end

local range<const> = function(frame_count)
	return {
		__timelinerange = true,
		length = frame_count,
	}
end

-- Authored source cadences do not always divide the presentation cadence.
-- Lower an elapsed source-unit boundary to the first destination frame which
-- reaches it; repeated calls retain the non-uniform frame spacing instead of
-- accumulating a rounded interval.
local frame_at_or_after<const> = function(position_units, units_per_frame)
	return (position_units + units_per_frame - 1) // units_per_frame
end

-- Entering or positioning continuous playback publishes frame zero once. Each
-- retained steady updater consumes that playback-state invariant directly;
-- 50 Hz evaluation does not rediscover the start sentinel every tick.
-- Unbounded, once and pingpong transport never assert wrapped; admission and
-- explicit positioning clear that latch, while loop/frame traversal owns it
-- per advance.
local update_continuous_unbounded<const> = function(self, owner, delta_time)
	local previous_time_ms<const> = self.position_ms
	local direction<const> = self.direction
	local time_ms<const> = previous_time_ms + delta_time * direction
	self.position_ms = time_ms
	self.program.evaluate_play(
		self,
		owner,
		0,
		0,
		previous_time_ms,
		time_ms,
		direction,
		sample_range_flags
	)
end

local update_continuous_unbounded_initial<const> = function(self, owner, delta_time)
	self.head = 0
	bind_update(self, update_continuous_unbounded)
	local previous_time_ms<const> = self.position_ms
	local direction<const> = self.direction
	local time_ms<const> = previous_time_ms + delta_time * direction
	self.position_ms = time_ms
	self.program.evaluate_play(
		self,
		owner,
		timelinestart_index,
		0,
		previous_time_ms,
		time_ms,
		direction,
		initial_sample_range_flags
	)
end

local update_continuous_once<const> = function(self, owner, delta_time)
	local previous_time_ms<const> = self.position_ms
	local duration_ms<const> = self.duration_ms
	local time_ms<const> = previous_time_ms + delta_time
	if time_ms >= duration_ms then
		self.ended = true
		self.position_ms = duration_ms
		self.program.evaluate_play(
			self,
			owner,
			0,
			0,
			previous_time_ms,
			duration_ms,
			1,
			sample_range_flags
		)
		return true
	end
	self.position_ms = time_ms
	self.program.evaluate_play(
		self,
		owner,
		0,
		0,
		previous_time_ms,
		time_ms,
		1,
		sample_range_flags
	)
end

local update_continuous_once_initial<const> = function(self, owner, delta_time)
	self.head = 0
	bind_update(self, update_continuous_once)
	local previous_time_ms<const> = self.position_ms
	local duration_ms<const> = self.duration_ms
	local time_ms<const> = previous_time_ms + delta_time
	if time_ms >= duration_ms then
		self.ended = true
		self.position_ms = duration_ms
		self.program.evaluate_play(
			self,
			owner,
			timelinestart_index,
			0,
			previous_time_ms,
			duration_ms,
			1,
			initial_sample_range_flags
		)
		return true
	end
	self.position_ms = time_ms
	self.program.evaluate_play(
		self,
		owner,
		timelinestart_index,
		0,
		previous_time_ms,
		time_ms,
		1,
		initial_sample_range_flags
	)
end

local update_continuous_loop<const> = function(self, owner, delta_time)
	self.wrapped = false
	local previous_time_ms = self.position_ms
	local duration_ms<const> = self.duration_ms
	local evaluate_play<const> = self.program.evaluate_play
	local remaining = delta_time
	local evaluated = false
	while previous_time_ms + remaining >= duration_ms do
		remaining = remaining - (duration_ms - previous_time_ms)
		evaluate_play(
			self,
			owner,
			0,
			0,
			previous_time_ms,
			0,
			1,
			sample_range_flags | loop_boundary_flags
		)
		self.wrapped = true
		evaluated = true
		previous_time_ms = 0
	end
	if remaining > 0 or not evaluated then
		local time_ms<const> = previous_time_ms + remaining
		evaluate_play(
			self,
			owner,
			0,
			0,
			previous_time_ms,
			time_ms,
			1,
			sample_range_flags
		)
		previous_time_ms = time_ms
	end
	self.position_ms = previous_time_ms
end

local update_continuous_loop_initial<const> = function(self, owner, delta_time)
	self.wrapped = false
	self.head = 0
	bind_update(self, update_continuous_loop)
	local previous_frame = timelinestart_index
	local flags = initial_sample_range_flags
	local previous_time_ms = self.position_ms
	local duration_ms<const> = self.duration_ms
	local evaluate_play<const> = self.program.evaluate_play
	local remaining = delta_time
	local evaluated = false
	while previous_time_ms + remaining >= duration_ms do
		remaining = remaining - (duration_ms - previous_time_ms)
		evaluate_play(
			self,
			owner,
			previous_frame,
			0,
			previous_time_ms,
			0,
			1,
			flags | loop_boundary_flags
		)
		self.wrapped = true
		evaluated = true
		previous_frame = 0
		previous_time_ms = 0
		flags = sample_range_flags
	end
	if remaining > 0 or not evaluated then
		local time_ms<const> = previous_time_ms + remaining
		evaluate_play(
			self,
			owner,
			previous_frame,
			0,
			previous_time_ms,
			time_ms,
			1,
			flags
		)
		previous_time_ms = time_ms
	end
	self.position_ms = previous_time_ms
end

local update_continuous_pingpong<const> = function(self, owner, delta_time)
	local previous_time_ms = self.position_ms
	local duration_ms<const> = self.duration_ms
	local evaluate_play<const> = self.program.evaluate_play
	local remaining = delta_time
	while remaining > 0 do
		local direction<const> = self.direction
		local boundary_ms
		local distance_ms
		if direction > 0 then
			boundary_ms = duration_ms
			distance_ms = duration_ms - previous_time_ms
		else
			boundary_ms = 0
			distance_ms = previous_time_ms
		end
		local time_ms
		local boundary
		if remaining >= distance_ms then
			time_ms = boundary_ms
			remaining = remaining - distance_ms
			boundary = boundary_turn
			self.direction = -direction
		else
			time_ms = previous_time_ms + remaining * direction
			remaining = 0
			boundary = boundary_none
		end
		evaluate_play(
			self,
			owner,
			0,
			0,
			previous_time_ms,
			time_ms,
			direction,
			sample_flag | boundary
		)
		previous_time_ms = time_ms
	end
	self.position_ms = previous_time_ms
end

local update_continuous_pingpong_initial<const> = function(self, owner, delta_time)
	self.head = 0
	bind_update(self, update_continuous_pingpong)
	local previous_frame = timelinestart_index
	local flags = initial_sample_range_flags
	local previous_time_ms = self.position_ms
	local duration_ms<const> = self.duration_ms
	local evaluate_play<const> = self.program.evaluate_play
	local remaining = delta_time
	while remaining > 0 do
		local direction<const> = self.direction
		local boundary_ms
		local distance_ms
		if direction > 0 then
			boundary_ms = duration_ms
			distance_ms = duration_ms - previous_time_ms
		else
			boundary_ms = 0
			distance_ms = previous_time_ms
		end
		local time_ms
		local boundary
		if remaining >= distance_ms then
			time_ms = boundary_ms
			remaining = remaining - distance_ms
			boundary = boundary_turn
			self.direction = -direction
		else
			time_ms = previous_time_ms + remaining * direction
			remaining = 0
			boundary = boundary_none
		end
		evaluate_play(
			self,
			owner,
			previous_frame,
			0,
			previous_time_ms,
			time_ms,
			direction,
			flags | boundary
		)
		previous_frame = 0
		previous_time_ms = time_ms
		flags = sample_flag
	end
	self.position_ms = previous_time_ms
end

function timeline:advance(owner)
	self.wrapped = false
	self.frame_elapsed = 0
	local program<const> = self.program
	return program.transport.advance_frame(program, self, owner)
end

local timed_frames<const> = function(advance_frame)
	return function(self, owner, delta_time)
		self.wrapped = false
		local frame_elapsed = self.frame_elapsed + delta_time
		local program<const> = self.program
		local frame_duration<const> = program.frame_duration
		if frame_elapsed < frame_duration then
			self.frame_elapsed = frame_elapsed
			return false
		end
		repeat
			frame_elapsed = frame_elapsed - frame_duration
			if advance_frame(program, self, owner) then
				self.frame_elapsed = frame_elapsed
				return true
			end
		until frame_elapsed < frame_duration
		self.frame_elapsed = frame_elapsed
		return false
	end
end

-- A frame sequence with no evaluation work advances its retained transport
-- directly. Consumers read the destination frame through value(); no track,
-- event, binding or sequence work exists to traverse.
local update_timed_loop_transport<const> = function(self, _owner, delta_time)
	self.wrapped = false
	local frame_elapsed<const> = self.frame_elapsed + delta_time
	local program<const> = self.program
	local frame_duration<const> = program.frame_duration
	if frame_elapsed < frame_duration then
		self.frame_elapsed = frame_elapsed
		return false
	end
	local advanced_frames<const> = frame_elapsed // frame_duration
	local frame_count<const> = self.last_frame + 1
	local frame<const> = self.head + advanced_frames
	self.wrapped = frame >= frame_count
	self.head = frame % frame_count
	self.frame_elapsed = frame_elapsed - advanced_frames * frame_duration
	self.position_ms = self.head * frame_duration
	self.direction = 1
	return false
end

-- Discrete loop playback without authored evaluation callbacks advances one
-- monotonic range per wrap, not one evaluator call per crossed frame. Sampled
-- state is written at the destination while event, tag and sequence programs
-- consume the complete crossed range.
local update_timed_loop<const> = function(self, owner, delta_time)
	self.wrapped = false
	local frame_elapsed<const> = self.frame_elapsed + delta_time
	local program<const> = self.program
	local frame_duration<const> = program.frame_duration
	if frame_elapsed < frame_duration then
		self.frame_elapsed = frame_elapsed
		return false
	end
	local remaining_frames = frame_elapsed // frame_duration
	local next_frame_elapsed<const> = frame_elapsed - remaining_frames * frame_duration
	local previous_frame = self.head
	local previous_time_ms = self.position_ms
	local frame_count<const> = self.last_frame + 1
	local evaluate_play<const> = program.evaluate_play
	local flags = sample_flag
	if previous_frame == timelinestart_index then
		flags = flags | initial_flag
	end
	while remaining_frames > 0 do
		local frames_to_wrap<const> = frame_count - previous_frame
		if remaining_frames < frames_to_wrap then
			local frame<const> = previous_frame + remaining_frames
			local time_ms<const> = frame * frame_duration
			self.head = frame
			self.position_ms = time_ms
			evaluate_play(
				self,
				owner,
				previous_frame,
				frame,
				previous_time_ms,
				time_ms,
				1,
				flags
			)
			self.frame_elapsed = next_frame_elapsed
			return false
		end
		remaining_frames = remaining_frames - frames_to_wrap
		self.head = 0
		self.position_ms = 0
		self.direction = 1
		self.wrapped = true
		evaluate_play(
			self,
			owner,
			previous_frame,
			0,
			previous_time_ms,
			0,
			1,
			flags | loop_boundary_flags
		)
		previous_frame = 0
		previous_time_ms = 0
		flags = sample_flag
	end
	self.frame_elapsed = next_frame_elapsed
	return false
end

-- A program is compiled for one transport. Its `initial` updater publishes the
-- first frame or moment, `steady` goes on from there, and `advance_frame` takes
-- one step of a program with frames without looking at the time.
local frame_transport<const> = function(update, mode)
	return { initial = update, steady = update, advance_frame = frame_advance[mode] }
end
local stepped_transports<const> = {}
local timed_transports<const> = {}
for mode, advance_frame in pairs(frame_advance) do
	stepped_transports[mode] = frame_transport(timeline.advance, mode)
	timed_transports[mode] = frame_transport(timed_frames(advance_frame), mode)
end
local loop_without_work<const> = frame_transport(update_timed_loop_transport, playback_loop)
local loop_by_range<const> = frame_transport(update_timed_loop, playback_loop)
local unbounded_transport<const> = {
	initial = update_continuous_unbounded_initial, steady = update_continuous_unbounded,
}
local continuous_transports<const> = {
	[playback_once] = { initial = update_continuous_once_initial, steady = update_continuous_once },
	[playback_loop] = { initial = update_continuous_loop_initial, steady = update_continuous_loop },
	[timeline_playback.mode.pingpong] = {
		initial = update_continuous_pingpong_initial, steady = update_continuous_pingpong,
	},
}

local select_transport<const> = function(program, mode, has_evaluation_work, requires_frame_sampling)
	if program.continuous then
		if program.duration_ms == nil then return unbounded_transport end
		return continuous_transports[mode]
	end
	if program.frame_duration <= 0 then return stepped_transports[mode] end
	if mode == playback_loop and program.length > 0 then
		if not has_evaluation_work then return loop_without_work end
		if not requires_frame_sampling then return loop_by_range end
	end
	return timed_transports[mode]
end

function timeline.new(id, program)
	return setmetatable({
		id = id,
		program = program,
		duration_ms = program.duration_ms,
		last_frame = program.length - 1,
		update = program.transport.initial,
		head = timelinestart_index,
		frame_elapsed = 0,
		position_ms = 0,
		ended = false,
		direction = 1,
		wrapped = false,
	}, timeline)
end

function timeline:set_play_rate(play_rate)
	if play_rate == 1 then
		self.play_rate = nil
		self.transport_update = nil
	else
		self.play_rate = play_rate
	end
	local transport<const> = self.program.transport
	bind_update(self, self.head >= 0 and transport.steady or transport.initial)
end

-- A playback may select a nonempty prefix of an immutable frame program.
-- Only its transport boundary changes; tracks, frames and evaluators retain
-- their authored coordinates and are never rebuilt for another playback.
function timeline:set_frame_count(frame_count)
	local program<const> = self.program
	if frame_count == nil then
		self.last_frame = program.length - 1
		self.duration_ms = program.duration_ms
		return
	end
	if program.continuous or frame_count < 1 or frame_count > program.length or frame_count // 1 ~= frame_count then
		error('timeline frame_count must select a nonempty prefix of its frame program')
	end
	self.last_frame = frame_count - 1
	self.duration_ms = frame_count * program.frame_duration
end

function timeline:value()
	return timeline_frame_program.value(self.program, self.head)
end

function timeline:rewind()
	bind_update(self, self.program.transport.initial)
	self.head = timelinestart_index
	self.frame_elapsed = 0
	self.position_ms = 0
	self.ended = false
	self.direction = 1
	self.wrapped = false
end

local move_to<const> = function(self, owner, frame, evaluate)
	self.wrapped = false
	local program<const> = self.program
	local previous_frame<const> = self.head
	local current_frame<const> = clamp(frame, 0, self.last_frame)
	local direction = 0
	if current_frame > previous_frame then
		direction = 1
	elseif current_frame < previous_frame then
		direction = -1
	end
	local previous_time_ms<const> = self.position_ms
	local time_ms<const> = current_frame * program.frame_duration
	local flags = sample_range_flags
	if previous_frame == timelinestart_index then
		flags = initial_sample_range_flags
	end
	self.head = current_frame
	bind_update(self, program.transport.steady)
	self.frame_elapsed = 0
	self.position_ms = time_ms
	self.ended = false
	evaluate(
		self,
		owner,
		previous_frame,
		current_frame,
		previous_time_ms,
		time_ms,
		direction,
		flags
	)
	return self
end

function timeline:advance_to(owner, frame)
	return move_to(self, owner, frame, self.program.evaluate_play)
end

-- A seek reconstructs destination state. Event tracks remain play-only unless
-- they explicitly opt into swept seek dispatch with `fire_on_seek`.
function timeline:seek(owner, frame)
	return move_to(self, owner, frame, self.program.evaluation.jump)
end

local move_time<const> = function(self, owner, requested_time_ms, evaluate)
	self.wrapped = false
	local program<const> = self.program
	local previous_frame<const> = self.head
	local previous_time_ms<const> = self.position_ms
	local flags = sample_range_flags
	if previous_frame == timelinestart_index then
		flags = initial_sample_range_flags
	end
	local time_ms
	if self.duration_ms == nil then
		if requested_time_ms < 0 then
			time_ms = 0
		else
			time_ms = requested_time_ms
		end
	else
		time_ms = clamp(requested_time_ms, 0, self.duration_ms)
	end
	local frame
	if program.continuous then
		frame = 0
	else
		frame = (time_ms / program.frame_duration) // 1
		if frame > self.last_frame then
			frame = self.last_frame
		end
	end
	local direction = 0
	if time_ms > previous_time_ms then
		direction = 1
	elseif time_ms < previous_time_ms then
		direction = -1
	end
	self.head = frame
	bind_update(self, program.transport.steady)
	if program.continuous then
		self.frame_elapsed = 0
	else
		self.frame_elapsed = time_ms - frame * program.frame_duration
	end
	self.position_ms = time_ms
	self.ended = false
	evaluate(
		self,
		owner,
		previous_frame,
		frame,
		previous_time_ms,
		time_ms,
		direction,
		flags
	)
	return self
end

-- Explicit play traversal emits every crossed one-shot key. seek_time() and
-- scrub_time() reconstruct destination state and emit only tracks which opted
-- into their respective positioning method.
function timeline:advance_time_to(owner, time_ms)
	return move_time(self, owner, time_ms, self.program.evaluate_play)
end

function timeline:seek_time(owner, time_ms)
	return move_time(self, owner, time_ms, self.program.evaluation.jump)
end

function timeline:scrub_time(owner, time_ms)
	return move_time(self, owner, time_ms, self.program.evaluation.scrub)
end

function timeline:snap_to_start(owner)
	self.wrapped = false
	local previous_frame<const> = self.head
	local previous_time_ms<const> = self.position_ms
	local flags = sample_range_flags
	if previous_frame == timelinestart_index then
		flags = initial_sample_range_flags
	end
	self.head = 0
	local program<const> = self.program
	bind_update(self, program.transport.steady)
	self.frame_elapsed = 0
	self.position_ms = 0
	self.ended = false
	program.evaluate_play(
		self,
		owner,
		previous_frame,
		0,
		previous_time_ms,
		0,
		1,
		flags
	)
	return self
end

-- Position-only access for frame-sequence consumers; no evaluation is emitted.
function timeline:set_frame(frame)
	self.wrapped = false
	self.head = clamp(frame, timelinestart_index, self.last_frame)
	self.frame_elapsed = 0
	if self.head < 0 then
		self.position_ms = 0
	else
		self.position_ms = self.head * self.program.frame_duration
	end
end

return {
	timelinestart_index = timelinestart_index,
	update_method = update_method,
	playback_mode = playback_mode,
	playback_boundary = playback_boundary,
	timeline = timeline,
	select_transport = select_transport,
	range = range,
	frame_at_or_after = frame_at_or_after,
	build_frame_sequence = build_frame_sequence,
	build_pingpong_frames = build_pingpong_frames,
}
