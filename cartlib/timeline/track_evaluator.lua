local packed_steps<const> = require('cartlib/timeline/packed_steps')
-- Runtime track evaluation is split into persistent, sampled, and one-shot
-- phases. Compiled programs contain every lookup table used below; no authored
-- track kind or binding name is inspected on the update path.
local channel_binding<const> = require('cartlib/timeline/channel_binding')
local easing<const> = require('cartlib/easing')
local track_evaluator_syntax<const> = require('cartlib/timeline/track_evaluator_syntax')
local timeline_playback<const> = require('cartlib/timeline/playback')
local value_runner_signature<const> = require('cartlib/timeline/value_runner_signature')

local track_evaluator<const> = {}
local compile_syntax<const> = lua_compiler.compile_syntax
local pingpong01<const> = easing.pingpong01
local sin<const> = math.sin
local tau<const> = math.pi * 2
local evaluation_flag<const> = timeline_playback.evaluation_flag
local sample_flag<const> = evaluation_flag.sample
local wrapped_flag<const> = evaluation_flag.wrapped
local initial_flag<const> = evaluation_flag.initial
local reset_step_flags<const> = wrapped_flag | initial_flag
-- A factory is shared only while a prepared program retains it. Sample and
-- wave tracks carry per-program literals and callbacks and are compiled apart.
local value_factories_without_samples<const> = setmetatable({}, { __mode = 'v' })

local first_frame_after<const> = function(records, count, frame)
	local low = 1
	local high = count + 1
	while low < high do
		local middle<const> = (low + high) // 2
		if records[middle].frame <= frame then
			low = middle + 1
		else
			high = middle
		end
	end
	return low
end

local first_frame_at<const> = function(records, count, frame)
	local low = 1
	local high = count + 1
	while low < high do
		local middle<const> = (low + high) // 2
		if records[middle].frame < frame then
			low = middle + 1
		else
			high = middle
		end
	end
	return low
end

local first_time_after<const> = function(records, count, time_ms)
	local low = 1
	local high = count + 1
	while low < high do
		local middle<const> = (low + high) // 2
		if records[middle].time_ms <= time_ms then
			low = middle + 1
		else
			high = middle
		end
	end
	return low
end

local first_time_at<const> = function(records, count, time_ms)
	local low = 1
	local high = count + 1
	while low < high do
		local middle<const> = (low + high) // 2
		if records[middle].time_ms < time_ms then
			low = middle + 1
		else
			high = middle
		end
	end
	return low
end

function track_evaluator.emit_event_range(lane, owner, previous, current, direction, include_previous)
	local keys<const> = lane.keys
	local count<const> = lane.count
	if direction > 0 then
		local first
		if include_previous then
			first = first_frame_at(keys, count, previous)
		else
			first = first_frame_after(keys, count, previous)
		end
		local finish<const> = first_frame_after(keys, count, current) - 1
		for index = first, finish do
			local key<const> = keys[index]
			owner:emit(key.event, key.payload)
		end
	else
		local first
		if include_previous then
			first = first_frame_after(keys, count, previous) - 1
		else
			first = first_frame_at(keys, count, previous) - 1
		end
		local finish<const> = first_frame_at(keys, count, current)
		for index = first, finish, -1 do
			local key<const> = keys[index]
			owner:emit(key.event, key.payload)
		end
	end
end

function track_evaluator.emit_time_event_range(lane, owner, previous, current, direction, include_previous)
	local keys<const> = lane.time_keys
	local count<const> = lane.time_count
	if direction > 0 then
		if current < keys[1].time_ms
		or previous > keys[count].time_ms
		or (previous == keys[count].time_ms and not include_previous) then
			return
		end
		local first
		if include_previous then
			first = first_time_at(keys, count, previous)
		else
			first = first_time_after(keys, count, previous)
		end
		local finish<const> = first_time_after(keys, count, current) - 1
		for index = first, finish do
			local key<const> = keys[index]
			owner:emit(key.event, key.payload)
		end
	elseif direction < 0 then
		if previous < keys[1].time_ms
		or (previous == keys[1].time_ms and not include_previous)
		or current > keys[count].time_ms then
			return
		end
		local first
		if include_previous then
			first = first_time_after(keys, count, previous) - 1
		else
			first = first_time_at(keys, count, previous) - 1
		end
		local finish<const> = first_time_at(keys, count, current)
		for index = first, finish, -1 do
			local key<const> = keys[index]
			owner:emit(key.event, key.payload)
		end
	end
end

local apply_tag_boundary<const> = function(tags, entry, owner, boundary, direction)
	local state<const> = entry.track_state
	local interval<const> = boundary.interval
	local tag_index<const> = interval.tag_index
	local counts<const> = state.tag_counts
	local previous_count<const> = counts[tag_index]
	local delta<const> = boundary.delta * direction
	local current_count<const> = previous_count + delta
	counts[tag_index] = current_count
	local tag<const> = tags.tags[tag_index]
	if previous_count == 0 and current_count > 0 then
		owner:_retain_tag(tag)
	elseif previous_count > 0 and current_count == 0 then
		owner:_release_tag(tag)
	end
	if delta > 0 then
		owner:emit(interval.start_event, interval.start_payload)
	else
		owner:emit(interval.end_event, interval.end_payload)
	end
end

local apply_tag_bucket<const> = function(tags, entry, owner, frame, direction)
	local bucket<const> = tags.boundaries_by_frame[frame]
	if bucket == nil then
		return
	end
	if direction > 0 then
		for index = 1, #bucket do
			apply_tag_boundary(tags, entry, owner, bucket[index], direction)
		end
	else
		for index = #bucket, 1, -1 do
			apply_tag_boundary(tags, entry, owner, bucket[index], direction)
		end
	end
end

local apply_tag_range<const> = function(
	tags,
	entry,
	owner,
	previous,
	current,
	direction,
	include_previous,
	include_current
)
	local boundaries<const> = tags.boundaries
	local count<const> = tags.boundary_count
	if direction > 0 then
		local first
		if include_previous then
			first = first_frame_at(boundaries, count, previous)
		else
			first = first_frame_after(boundaries, count, previous)
		end
		local finish
		if include_current then
			finish = first_frame_after(boundaries, count, current) - 1
		else
			finish = first_frame_at(boundaries, count, current) - 1
		end
		for index = first, finish do
			apply_tag_boundary(tags, entry, owner, boundaries[index], direction)
		end
	else
		local first
		if include_previous then
			first = first_frame_after(boundaries, count, previous) - 1
		else
			first = first_frame_at(boundaries, count, previous) - 1
		end
		local finish
		if include_current then
			finish = first_frame_at(boundaries, count, current)
		else
			finish = first_frame_after(boundaries, count, current)
		end
		for index = first, finish, -1 do
			apply_tag_boundary(tags, entry, owner, boundaries[index], direction)
		end
	end
end

local apply_time_tag_range<const> = function(
	tags,
	entry,
	owner,
	previous,
	current,
	direction,
	include_previous,
	include_current
)
	local boundaries<const> = tags.time_boundaries
	local count<const> = tags.time_boundary_count
	if direction > 0 then
		if current < boundaries[1].time_ms
		or (current == boundaries[1].time_ms and not include_current)
		or previous > boundaries[count].time_ms
		or (previous == boundaries[count].time_ms and not include_previous) then
			return
		end
		local first
		if include_previous then
			first = first_time_at(boundaries, count, previous)
		else
			first = first_time_after(boundaries, count, previous)
		end
		local finish
		if include_current then
			finish = first_time_after(boundaries, count, current) - 1
		else
			finish = first_time_at(boundaries, count, current) - 1
		end
		for index = first, finish do
			apply_tag_boundary(tags, entry, owner, boundaries[index], direction)
		end
	elseif direction < 0 then
		if previous < boundaries[1].time_ms
		or (previous == boundaries[1].time_ms and not include_previous)
		or current > boundaries[count].time_ms
		or (current == boundaries[count].time_ms and not include_current) then
			return
		end
		local first
		if include_previous then
			first = first_time_after(boundaries, count, previous) - 1
		else
			first = first_time_at(boundaries, count, previous) - 1
		end
		local finish
		if include_current then
			finish = first_time_at(boundaries, count, current)
		else
			finish = first_time_after(boundaries, count, current)
		end
		for index = first, finish, -1 do
			apply_tag_boundary(tags, entry, owner, boundaries[index], direction)
		end
	end
end

local sync_tags<const> = function(tags, entry, owner, frame, time_ms)
	if tags.tag_count == 0 then
		return
	end
	local state<const> = entry.track_state
	local target_counts<const> = state.target_tag_counts
	for index = 1, tags.tag_count do
		target_counts[index] = 0
	end
	for index = 1, tags.interval_count do
		local interval<const> = tags.intervals[index]
		if frame >= interval.start_frame and frame < interval.end_frame then
			local tag_index<const> = interval.tag_index
			target_counts[tag_index] = target_counts[tag_index] + 1
		end
	end
	for index = 1, tags.time_interval_count do
		local interval<const> = tags.time_intervals[index]
		if time_ms >= interval.start_time_ms and time_ms < interval.end_time_ms then
			local tag_index<const> = interval.tag_index
			target_counts[tag_index] = target_counts[tag_index] + 1
		end
	end
	local counts<const> = state.tag_counts
	for index = 1, tags.tag_count do
		local previous_count<const> = counts[index]
		local current_count<const> = target_counts[index]
		if previous_count == 0 and current_count > 0 then
			owner:_retain_tag(tags.tags[index])
		elseif previous_count > 0 and current_count == 0 then
			owner:_release_tag(tags.tags[index])
		end
		counts[index] = current_count
	end
end

function track_evaluator.sync_tags(entry, owner, frame, time_ms)
	sync_tags(entry.program.tracks.tags, entry, owner, frame, time_ms)
end

function track_evaluator.bind_position_tags(program)
	local tags<const> = program.tracks.tags
	return function(entry, owner, frame, time_ms)
		sync_tags(tags, entry, owner, frame, time_ms)
	end
end

function track_evaluator.bind_play_tags(program)
	local tags<const> = program.tracks.tags
	return function(entry, owner, previous, current, previous_time_ms, time_ms, direction, flags)
		-- A nested clip enters at a mapped source position and must synchronize
		-- that source. The root sentinel instead denotes the instant before zero.
		if flags & initial_flag ~= 0 and previous >= 0 then
			sync_tags(tags, entry, owner, previous, previous_time_ms)
		end
		if flags & wrapped_flag ~= 0 then
			local last_frame<const> = entry.last_frame
			local duration_ms<const> = entry.duration_ms
			if direction > 0 then
				apply_tag_range(tags, entry, owner, previous, last_frame, 1, false, true)
				if tags.time_boundary_count > 0 then
					apply_time_tag_range(tags, entry, owner, previous_time_ms, duration_ms, 1, false, true)
				end
				-- A prefix can end inside an interval. Retire that cycle's
				-- retained tags without traversing or emitting its clipped end.
				track_evaluator.clear_tags(entry, owner)
				apply_tag_range(tags, entry, owner, 0, current, 1, true, true)
				if tags.time_boundary_count > 0 then
					apply_time_tag_range(tags, entry, owner, 0, time_ms, 1, true, true)
				end
			else
				apply_tag_range(tags, entry, owner, previous, 0, -1, true, true)
				if tags.time_boundary_count > 0 then
					apply_time_tag_range(tags, entry, owner, previous_time_ms, 0, -1, true, true)
				end
				sync_tags(tags, entry, owner, last_frame, duration_ms)
				apply_tag_range(tags, entry, owner, last_frame, current, -1, false, false)
				if tags.time_boundary_count > 0 then
					apply_time_tag_range(tags, entry, owner, duration_ms, time_ms, -1, false, false)
				end
			end
			return
		end
		if previous ~= current then
			if direction > 0 and current == previous + 1 then
				apply_tag_bucket(tags, entry, owner, current, 1)
			elseif direction < 0 and current == previous - 1 then
				apply_tag_bucket(tags, entry, owner, previous, -1)
			elseif direction > 0 then
				apply_tag_range(tags, entry, owner, previous, current, 1, false, true)
			else
				apply_tag_range(tags, entry, owner, previous, current, -1, true, false)
			end
		end
		if tags.time_boundary_count == 0 then return end
		if previous < 0 then
			apply_time_tag_range(tags, entry, owner, previous_time_ms, time_ms, 1, true, true)
		elseif direction > 0 then
			apply_time_tag_range(tags, entry, owner, previous_time_ms, time_ms, 1, false, true)
		elseif direction < 0 then
			apply_time_tag_range(tags, entry, owner, previous_time_ms, time_ms, -1, true, false)
		end
	end
end

local apply_step_bucket<const> = function(entry, bucket, params, evaluation)
	if bucket == nil then
		return
	end
	for index = 1, #bucket do
		local key<const> = bucket[index]
		key.apply(entry, key.value, params, evaluation)
	end
end

local last_step_key_at<const> = function(track, frame)
	local keys<const> = track.keys
	local index<const> = first_frame_after(keys, track.key_count, frame) - 1
	return keys[index]
end

local sample_step_tracks<const> = function(entry, steps, frame, params, evaluation)
	local tracks<const> = steps.tracks
	for index = 1, steps.track_count do
		local key<const> = last_step_key_at(tracks[index], frame)
		if key ~= nil then
			key.apply(entry, key.value, params, evaluation)
		end
	end
end

local last_time_step_key_at<const> = function(track, time_ms)
	local keys<const> = track.keys
	local index<const> = first_time_after(keys, track.key_count, time_ms) - 1
	return keys[index]
end

local position_time_step_cursor<const> = function(entry, steps, time_ms)
	local keys<const> = steps.time_keys
	local index<const> = first_time_after(keys, steps.time_key_count, time_ms)
	entry.previous_time_step_key = keys[index - 1]
	entry.next_time_step_key = keys[index]
end

local sample_time_step_tracks<const> = function(entry, steps, time_ms, params, evaluation)
	local tracks<const> = steps.time_tracks
	for index = 1, steps.time_track_count do
		local key<const> = last_time_step_key_at(tracks[index], time_ms)
		if key ~= nil then
			key.apply(entry, key.value, params, evaluation)
		end
	end
	position_time_step_cursor(entry, steps, time_ms)
end

function track_evaluator.compile_values(program, sample_tracks)
	local has_frame_steps<const> = program.has_frame_steps
	local packed_frame_steps<const> = program.packed_frame_steps ~= nil
	local has_time_steps<const> = program.has_time_steps
	local scalar_program<const> = program.scalar_program
	local has_scalar_channels<const> = scalar_program.track_count > 0
	local has_scalar_frame_channels<const> = #scalar_program.linear_tracks > 0
		or #scalar_program.cubic_tracks > 0
	local has_scalar_time_channels<const> = #scalar_program.linear_time_tracks > 0
		or #scalar_program.cubic_time_tracks > 0
	local has_sample_tracks<const> = #sample_tracks > 0
	local value_has_evaluation_context<const> = program.has_evaluation_callbacks
	local has_primary_sample_binding = false
	local has_secondary_sample_binding = false
	local has_pingpong_tracks = false
	local has_sin_tracks = false
	local has_wave_tracks = false
	local has_sample_params = false
	local sample_functions
	local sample_function_index_by_value
	for index = 1, #sample_tracks do
		local track<const> = sample_tracks[index]
		local sample_function
		if track.binding_index == 1 then
			has_primary_sample_binding = true
		else
			has_secondary_sample_binding = true
		end
		if track.kind == 'wave' then
			has_wave_tracks = true
			if track.base_param ~= nil then
				has_sample_params = true
			end
			if track.wave == 'pingpong' then
				has_pingpong_tracks = true
			else
				has_sin_tracks = true
			end
			sample_function = track.ease
		else
			has_sample_params = true
			sample_function = track.apply
		end
		if sample_function ~= nil then
			if sample_functions == nil then
				sample_functions = {}
				sample_function_index_by_value = {}
			end
			local function_index = sample_function_index_by_value[sample_function]
			if function_index == nil then
				function_index = #sample_functions + 1
				sample_functions[function_index] = sample_function
				sample_function_index_by_value[sample_function] = function_index
			end
			track.function_index = function_index
		end
	end
	local syntax_values<const> = {
		has_frame_steps = has_frame_steps,
		packed_frame_steps = packed_frame_steps,
		has_time_steps = has_time_steps,
		step_has_evaluation_callbacks = program.step_has_evaluation_callbacks,
		has_scalar_channels = has_scalar_channels,
		has_scalar_frame_channels = has_scalar_frame_channels,
		has_scalar_time_channels = has_scalar_time_channels,
		has_sample_tracks = has_sample_tracks,
		has_time_sample_tracks = program.sample_time_track_count > 0,
		has_time_spatial_tracks = program.has_spatial_time_channels,
		has_spatial_frame_channels = program.has_spatial_frame_channels,
		has_spatial_time_channels = program.has_spatial_time_channels,
		value_has_evaluation_context = value_has_evaluation_context,
		has_primary_sample_binding = has_primary_sample_binding,
		has_secondary_sample_binding = has_secondary_sample_binding,
		has_wave_tracks = has_wave_tracks,
		has_sample_params = has_sample_params,
		has_pingpong_tracks = has_pingpong_tracks,
		has_sin_tracks = has_sin_tracks,
		sample_flag = sample_flag,
		wrapped_flag = wrapped_flag,
		reset_step_flags = reset_step_flags,
		sample_tracks = sample_tracks,
		sample_functions = sample_functions,
		tau = tau,
	}
	local shape = 0
	local factory
	if not has_sample_tracks then
		if has_frame_steps then shape = shape | 0x001 end
		if has_time_steps then shape = shape | 0x002 end
		if program.step_has_evaluation_callbacks then shape = shape | 0x004 end
		if has_scalar_channels then shape = shape | 0x008 end
		if has_scalar_frame_channels then shape = shape | 0x010 end
		if has_scalar_time_channels then shape = shape | 0x020 end
		if program.sample_time_track_count > 0 then shape = shape | 0x040 end
		if program.has_spatial_frame_channels then shape = shape | 0x080 end
		if program.has_spatial_time_channels then shape = shape | 0x100 end
		if value_has_evaluation_context then shape = shape | 0x200 end
		if packed_frame_steps then shape = shape | 0x400 end
		factory = value_factories_without_samples[shape]
	end
	if factory == nil then
		syntax_values.play_value_operands = value_runner_signature.compile(syntax_values, false)
		if has_frame_steps or has_time_steps then
			syntax_values.position_value_operands = value_runner_signature.compile(syntax_values, true)
		end
		factory = compile_syntax(
			track_evaluator_syntax.build(syntax_values),
			'[timeline.track_values]',
			{
				apply_step_bucket = packed_frame_steps and packed_steps.apply_frame or apply_step_bucket,
				sample_step_tracks = packed_frame_steps and packed_steps.sample or sample_step_tracks,
				sample_time_step_tracks = sample_time_step_tracks,
				sample_functions = sample_functions,
				pingpong01 = pingpong01,
				sin = sin,
			}
		)()
		if not has_sample_tracks then
			value_factories_without_samples[shape] = factory
		end
	end
	return function(tracks)
		local scalar_runner
		if has_scalar_channels then
			scalar_runner = scalar_program.runner_factory(tracks.scalar_channels)
		end
		return factory(tracks, scalar_runner)
	end
end

-- The first evaluation of a playback keeps what the tracks `from = 'current'`
-- find, before anything is written. A later seek uses the same values.
function track_evaluator.capture_starts(entry, sources)
	local starts<const> = entry.channel_starts
	for index = 1, #sources do
		local source<const> = sources[index]
		local receiver
		if source.output_index ~= nil then
			receiver = entry.output_receivers[source.output_index]
		else
			receiver = channel_binding.target(entry, source.binding_index)
		end
		starts[index] = receiver[source.member]
	end
end

function track_evaluator.reserve(entry, tracks, reserve_vector)
	entry.channel_starts = reserve_vector(entry.channel_starts, #tracks.starts)
	entry.cached_spatial_segments = reserve_vector(entry.cached_spatial_segments, tracks.spatial_cache_count)
	entry.cached_scalar_segments = reserve_vector(entry.cached_scalar_segments, tracks.scalar_channels.cached_segment_count)
	local count<const> = tracks.tags.tag_count
	if count > 0 then
		local state<const> = entry.track_state or {}
		state.tag_counts = reserve_vector(state.tag_counts, count)
		state.target_tag_counts = reserve_vector(state.target_tag_counts, count)
		entry.track_state = state
	end
end

function track_evaluator.init_entry(entry)
	local tracks<const> = entry.program.tracks
	local steps<const> = tracks.steps
	position_time_step_cursor(entry, steps, entry.position_ms)
	local spatial_count<const> = tracks.spatial_cache_count
	if spatial_count > 0 then
		local segments<const> = entry.cached_spatial_segments
		for index = 1, spatial_count do segments[index] = tracks.spatial_initial_segments[index] end
	end
	local scalar_channels<const> = tracks.scalar_channels
	local cached_segment_count<const> = scalar_channels.cached_segment_count
	if cached_segment_count > 0 then
		local segments<const> = entry.cached_scalar_segments
		local initial_cached_segments<const> = scalar_channels.initial_cached_segments
		for index = 1, cached_segment_count do
			segments[index] = initial_cached_segments[index]
		end
	end

	local tag_count<const> = tracks.tags.tag_count
	if tag_count == 0 then
		return
	end
	local state<const> = entry.track_state
	for index = 1, tag_count do
		state.tag_counts[index] = 0
		state.target_tag_counts[index] = 0
	end
end

function track_evaluator.clear_tags(entry, owner)
	local tags<const> = entry.program.tracks.tags
	if tags.tag_count == 0 then
		return
	end
	local counts<const> = entry.track_state.tag_counts
	for index = 1, tags.tag_count do
		if counts[index] > 0 then
			owner:_release_tag(tags.tags[index])
		end
		counts[index] = 0
	end
end

return track_evaluator
