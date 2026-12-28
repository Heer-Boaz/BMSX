-- Numeric curve channels own their compiled segment representation. Their
-- shape-specific runner factory is prepared once; length-dependent channels
-- are bound once when a definitive frame program is compiled. A family
-- containing one track stores that lane directly; multi-track families store a
-- dense track array. Constant lanes bind their value and two-key lanes bind
-- their endpoints. Equal callback identities share one captured function.
-- Binding selection and property paths are encoded in the runner. Channels with
-- more than two keys retain one current segment per active timeline entry. Each
-- shared key carries an exclusive segment end. Evaluation searches again only
-- when traversal leaves that range. Generic step values remain track-program
-- data because they may carry non-numeric cart values.
-- A track `from = 'current'` goes to its first key from the value which its
-- playback found. That value belongs to the entry (`channel_starts`), so the
-- compiled keys stay shared.
local linear_ease<const> = require('cartlib/easing').linear
local scalar_channel_syntax<const> = require('cartlib/timeline/scalar_channel_syntax')
local timeline_playback<const> = require('cartlib/timeline/playback')

local scalar_channel<const> = {}
local compile_syntax<const> = lua_compiler.compile_syntax
local sample_flag<const> = timeline_playback.evaluation_flag.sample

scalar_channel.empty_program = {
	track_count = 0,
	has_callbacks = false,
	cached_segment_count = 0,
	linear_tracks = {},
	linear_time_tracks = {},
	cubic_tracks = {},
	cubic_time_tracks = {},
	runner_factory = nil,
}

scalar_channel.empty = {
	track_count = 0,
	cached_segment_count = 0,
	initial_cached_segments = {},
}

local analyze_tracks<const> = function(analysis, tracks, time_domain)
	local track_count<const> = #tracks
	if track_count > 1 or (track_count == 1 and #tracks[1].keys > 2) then
		analysis.has_key_arrays = true
	end
	for index = 1, track_count do
		local track<const> = tracks[index]
		if track.apply ~= nil then
			local callback_functions = analysis.callback_functions
			local callback_index_by_function = analysis.callback_index_by_function
			if callback_functions == nil then
				callback_functions = {}
				callback_index_by_function = {}
				analysis.callback_functions = callback_functions
				analysis.callback_index_by_function = callback_index_by_function
			end
			local callback_index = callback_index_by_function[track.apply]
			if callback_index == nil then
				callback_index = #callback_functions + 1
				callback_functions[callback_index] = track.apply
				callback_index_by_function[track.apply] = callback_index
			end
			track.callback_index = callback_index
		end
		if track.binding_index == 1 then
			analysis.has_primary_binding = true
		else
			analysis.has_secondary_binding = true
		end
		local key_count<const> = #track.keys
		if track.start_index ~= nil then
			analysis.has_starts = true
		end
		if key_count > 1 or track.start_index ~= nil then
			if time_domain then
				analysis.time_reads_position = true
			else
				analysis.frame_reads_position = true
			end
		end
		if key_count > analysis.max_key_count then
			analysis.max_key_count = key_count
		end
		if key_count > 2 then
			local cached_segment_index<const> = analysis.cached_segment_count + 1
			analysis.cached_segment_count = cached_segment_index
			track.cached_segment_index = cached_segment_index
		end
	end
end

-- Compiling takes milliseconds, and a cart has many curves of a few shapes. Only
-- what the generated code contains belongs to a shape: values and positions stay
-- in the keys. Callbacks are captured, so a runner with callbacks is its own.
local factory_by_shape<const> = {}

local shape_of_channel<const> = function(channel)
	return string.format(' %s %s %d %s %s', channel.interpolation, channel.time_domain, #channel.keys,
		channel.eased, channel.start_index)
end

local shape_of_tracks<const> = function(tracks)
	local shape = ''
	for index = 1, #tracks do
		local track<const> = tracks[index]
		shape = shape .. shape_of_channel(track) .. string.format(' %d %s %s %s,', track.binding_index,
			track.writer_index, track.output_index, track.output_index and track.path[#track.path])
	end
	return shape
end

local shape_of_group<const> = function(operation, group, cache_offset)
	local shape = string.format('%s %d %d %d', operation, group.binding_index, group.writer_index, cache_offset)
	for index = 1, #group.fields do
		local channel<const> = group.channels[index]
		if channel == nil then
			shape = shape .. ' -'
		elseif channel.keys == nil then
			shape = shape .. string.format(' =%.17g', channel.constant)
		else
			shape = shape .. shape_of_channel(channel)
		end
	end
	return shape
end

local compile_runner_factory<const> = function(channels, definitions)
	local linear_tracks<const> = channels.linear_tracks
	local linear_time_tracks<const> = channels.linear_time_tracks
	local cubic_tracks<const> = channels.cubic_tracks
	local cubic_time_tracks<const> = channels.cubic_time_tracks
	local analysis<const> = {
		segment_member = 'cached_scalar_segments',
		has_primary_binding = false,
		has_secondary_binding = false,
		frame_reads_position = false,
		time_reads_position = false,
		has_starts = false,
		max_key_count = 0,
		has_key_arrays = false,
		cached_segment_count = 0,
	}
	analyze_tracks(analysis, linear_tracks, false)
	analyze_tracks(analysis, cubic_tracks, false)
	analyze_tracks(analysis, linear_time_tracks, true)
	analyze_tracks(analysis, cubic_time_tracks, true)

	local callbacks<const> = analysis.callback_functions
	if callbacks ~= nil then
		return compile_syntax(
			scalar_channel_syntax.build(channels, analysis, sample_flag),
			'[timeline.scalar_channel]',
			{ scalar_callbacks = callbacks }
		)(), analysis.cached_segment_count, true
	end
	local shape<const> = shape_of_tracks(definitions)
	local factory = factory_by_shape[shape]
	if factory == nil then
		factory = compile_syntax(
			scalar_channel_syntax.build(channels, analysis, sample_flag),
			'[timeline.scalar_channel]'
		)()
		factory_by_shape[shape] = factory
	end
	return factory, analysis.cached_segment_count, false
end

local frame_at<const> = function(position, length)
	if position.frame ~= nil then
		return position.frame
	end
	return (position.u * (length - 1)) // 1
end

-- `ease` tells how a key is reached. Cubic keys have tangents for that, except
-- for the way to the first key from the current value.
local has_ease<const> = function(keys)
	for index = 1, #keys do
		if keys[index].ease ~= nil then return true end
	end
	return false
end

function scalar_channel.prepare(definitions)
	if #definitions == 0 then
		return scalar_channel.empty_program
	end
	local linear_tracks<const> = {}
	local linear_time_tracks<const> = {}
	local cubic_tracks<const> = {}
	local cubic_time_tracks<const> = {}
	for track_index = 1, #definitions do
		local definition<const> = definitions[track_index]
		local interpolation<const> = definition.interpolation
		local time_domain<const> = definition.keys[1].time_ms ~= nil
		definition.time_domain = time_domain
		definition.eased = has_ease(definition.keys)
		if interpolation == 'linear' then
			if time_domain then
				linear_time_tracks[#linear_time_tracks + 1] = definition
			else
				linear_tracks[#linear_tracks + 1] = definition
			end
		elseif time_domain then
			cubic_time_tracks[#cubic_time_tracks + 1] = definition
		else
			cubic_tracks[#cubic_tracks + 1] = definition
		end
	end
	local program<const> = {
		track_count = #definitions,
		linear_tracks = linear_tracks,
		linear_time_tracks = linear_time_tracks,
		cubic_tracks = cubic_tracks,
		cubic_time_tracks = cubic_time_tracks,
	}
	program.runner_factory, program.cached_segment_count, program.has_callbacks
		= compile_runner_factory(program, definitions)
	return program
end

-- Keys may be written in any order; those at one position keep theirs.
local order_keys<const> = function(authored, length, time_domain)
	local sources<const>, positions<const> = {}, {}
	for key_index = 1, #authored do
		local source<const> = authored[key_index]
		local position<const> = time_domain and source.time_ms or frame_at(source, length)
		local index = key_index
		while index > 1 and positions[index - 1] > position do
			sources[index], positions[index] = sources[index - 1], positions[index - 1]
			index = index - 1
		end
		sources[index], positions[index] = source, position
	end
	return sources, positions
end

local compile_track<const> = function(definition, length, time_domain, cubic, initial_cached_segments)
	local sources<const>, positions<const> = order_keys(definition.keys, length, time_domain)
	local count<const> = #sources
	local keys<const> = {}
	for index = 1, count do
		local source<const>, position<const> = sources[index], positions[index]
		if index == count then
			keys[index] = { position = position, value = source.value }
		else
			local next_source<const>, next_position<const> = sources[index + 1], positions[index + 1]
			local span<const> = next_position - position
			if cubic then
				local leave<const> = source.leave_tangent * span
				local arrive<const> = next_source.arrive_tangent * span
				keys[index] = {
					position = position,
					value = source.value,
					segment_end = next_position,
					span_inv = 1 / span,
					cubic3 = 2 * source.value - 2 * next_source.value + leave + arrive,
					cubic2 = -3 * source.value + 3 * next_source.value - 2 * leave - arrive,
					cubic1 = leave,
				}
			else
				keys[index] = {
					position = position,
					value = source.value,
					segment_end = next_position,
					span_inv = 1 / span,
					value_delta = next_source.value - source.value,
					ease = next_source.ease or linear_ease,
				}
			end
		end
	end
	if definition.start_index ~= nil then
		local first<const> = keys[1]
		first.lead_inv = 1 / (time_domain and first.position or first.position + 1)
		first.lead_ease = sources[1].ease or linear_ease
	end
	if definition.cached_segment_index ~= nil then
		initial_cached_segments[definition.cached_segment_index] = keys[1]
	end
	return keys
end

local compile_family<const> = function(definitions, length, time_domain, cubic, initial_cached_segments)
	local track_count<const> = #definitions
	if track_count == 1 then
		return compile_track(definitions[1], length, time_domain, cubic, initial_cached_segments), nil
	end
	if track_count == 0 then
		return nil, nil
	end
	local tracks<const> = {}
	for track_index = 1, track_count do
		tracks[track_index] = compile_track(
			definitions[track_index],
			length,
			time_domain,
			cubic,
			initial_cached_segments
		)
	end
	return nil, tracks
end

function scalar_channel.compile(program, length)
	if program == scalar_channel.empty_program then
		return scalar_channel.empty
	end
	local initial_cached_segments<const> = {}
	local linear_track<const>, linear_tracks<const>
		= compile_family(program.linear_tracks, length, false, false, initial_cached_segments)
	local linear_time_track<const>, linear_time_tracks<const>
		= compile_family(program.linear_time_tracks, length, true, false, initial_cached_segments)
	local cubic_track<const>, cubic_tracks<const>
		= compile_family(program.cubic_tracks, length, false, true, initial_cached_segments)
	local cubic_time_track<const>, cubic_time_tracks<const>
		= compile_family(program.cubic_time_tracks, length, true, true, initial_cached_segments)
	return {
		track_count = program.track_count,
		cached_segment_count = program.cached_segment_count,
		initial_cached_segments = initial_cached_segments,
		linear_track = linear_track,
		linear_tracks = linear_tracks,
		linear_time_track = linear_time_track,
		linear_time_tracks = linear_time_tracks,
		cubic_track = cubic_track,
		cubic_tracks = cubic_tracks,
		cubic_time_track = cubic_time_track,
		cubic_time_tracks = cubic_time_tracks,
	}
end

-- Group channels share the numeric key compiler and interpolation lowering.
-- Their cache addresses are independent of ordinary scalar-track families.
function scalar_channel.prepare_spatial(source, operation, binding_index, writer_index, cache_offset, starts)
	local channels<const> = {}
	local has_frame = false
	local has_time = false
	local analysis<const> = {
		has_key_arrays = true, has_primary_binding = false, has_secondary_binding = false,
		has_starts = false, max_key_count = 0, cached_segment_count = cache_offset,
		segment_member = 'cached_spatial_segments', has_cubic_tracks = false,
	}
	for index = 1, #operation.fields do
		local authored<const> = source.channels[operation.fields[index]]
		if authored ~= nil then
			local channel
			if type(authored) == 'table' then
				channel = { keys = authored.keys, interpolation = authored.interpolation,
					time_domain = authored.keys[1].time_ms ~= nil, eased = has_ease(authored.keys) }
				if authored.from == 'current' then
					channel.start_index = #starts + 1
					starts[channel.start_index] = { binding_index = binding_index, member = operation.members[index] }
					analysis.has_starts = true
				end
				if channel.time_domain then has_time = true else has_frame = true end
				local key_count<const> = #channel.keys
				if key_count > analysis.max_key_count then analysis.max_key_count = key_count end
				if key_count > 2 then
					analysis.cached_segment_count = analysis.cached_segment_count + 1
					channel.cached_segment_index = analysis.cached_segment_count
				end
				if channel.interpolation == 'cubic' then analysis.has_cubic_tracks = true end
			else
				channel = { constant = authored }
			end
			channels[index] = channel
		end
	end
	local group<const> = { fields = operation.fields, members = operation.members, channels = channels,
		binding_index = binding_index, writer_index = writer_index, mixed_domain = has_frame and has_time }
	local shape<const> = shape_of_group(source.operation, group, cache_offset)
	local factory = factory_by_shape[shape]
	if factory == nil then
		factory = compile_syntax(scalar_channel_syntax.build_spatial(group, analysis), '[timeline.spatial_channel]')()
		factory_by_shape[shape] = factory
	end
	group.runner_factory = factory
	return group, analysis.cached_segment_count
end

function scalar_channel.compile_spatial(group, length, initial_segments)
	local channels<const> = {}
	for index = 1, #group.fields do
		local channel<const> = group.channels[index]
		if channel ~= nil and channel.keys ~= nil then
			channels[index] = compile_track(channel, length, channel.time_domain,
				channel.interpolation == 'cubic', initial_segments)
		end
	end
	return group.runner_factory(channels)
end

return scalar_channel
