local clock<const> = require('cartlib/clock')
local timeline_evaluation_program<const> = require('cartlib/timeline/evaluation_program')
local frame_advance<const> = require('cartlib/timeline/frame_advance')
local timeline_frame_program<const> = require('cartlib/timeline/frame_program')
local timeline_playback<const> = require('cartlib/timeline/playback')
local timeline_sequence_program<const> = require('cartlib/timeline/sequence_program')
local timeline_track_program<const> = require('cartlib/timeline/track_program')

-- A definition is admitted into immutable evaluation data. Each timeline owns
-- one mutable playback record with its resolved bindings and evaluator state.
local timeline_program<const> = {}
local playback_mode_by_name<const> = {
	once = timeline_playback.mode.once,
	loop = timeline_playback.mode.loop,
	pingpong = timeline_playback.mode.pingpong,
}
local empty_defs<const> = {}
local primary_binding_ids<const> = { 'target' }
local primary_binding_index_by_id<const> = { target = 1 }
-- Active timelines own their compiled programs. Cached programs can contain
-- authored callbacks that capture the definition used to create them.
local program_by_definition<const> = setmetatable({}, { __mode = 'kv' })

local compile_bindings<const> = function(binding_defs)
	if #binding_defs == 0 then
		return primary_binding_ids, primary_binding_index_by_id
	end
	local ids<const> = { 'target' }
	local index_by_id<const> = { target = 1 }
	for index = 1, #binding_defs do
		local id<const> = binding_defs[index]
		local binding_index<const> = #ids + 1
		ids[binding_index] = id
		index_by_id[id] = binding_index
	end
	return ids, index_by_id
end

function timeline_program.compile(definition)
	local cached<const> = program_by_definition[definition]
	if cached ~= nil then
		return cached
	end
	local frame_source<const> = definition.frames
	local track_defs<const> = definition.tracks or empty_defs
	local subsequence_defs<const> = definition.subsequences or empty_defs
	local continuous = definition.continuous
	if continuous == nil
	and frame_source == nil
	and (#track_defs > 0
		or #subsequence_defs > 0
		or definition.duration_ms ~= nil
		or definition.duration_frames ~= nil) then
		continuous = true
	end
	-- A frame is a unit of authored content, independently of the clock
	-- which will supply elapsed milliseconds to the playback.
	local frame_duration<const> = definition.frame_duration or clock.gameplay_delta_milliseconds()
	-- Discrete waits are authored in timeline frames. Lower their duration at
	-- compilation so playback retains the same direct millisecond transport as
	-- explicitly time-authored sequences.
	local duration_ms = definition.duration_ms
	if duration_ms == nil and definition.duration_frames ~= nil then
		duration_ms = definition.duration_frames * frame_duration
	end
	local binding_ids<const>, binding_index_by_id<const> = compile_bindings(definition.bindings or empty_defs)
	local prepared_tracks<const> = timeline_track_program.prepare(
		track_defs, binding_index_by_id, definition.packed_frame_steps
	)
	local subsequences<const> = timeline_sequence_program.compile(
		subsequence_defs,
		binding_index_by_id,
		playback_mode_by_name,
		timeline_program.compile
	)
	local apply_function
	if type(definition.apply) == 'function' then
		apply_function = definition.apply
	end
	local apply_frames<const> = definition.apply ~= nil and apply_function == nil
	local has_evaluation_callbacks<const> = apply_function ~= nil
		or prepared_tracks.has_evaluation_callbacks
	local requires_frame_sampling<const> = has_evaluation_callbacks
		or subsequences.requires_frame_sampling
	local playback_mode<const> = playback_mode_by_name[definition.playback_mode or 'once']
	local program<const> = {
		requires_physical = prepared_tracks.requires_physical,
		output_paths = prepared_tracks.output_paths,
		writer_outputs = prepared_tracks.writer_outputs,
		repetitions = definition.repetitions or 1,
		frame_duration = frame_duration,
		playback_mode = playback_mode,
		advance_frame = frame_advance[playback_mode],
		continuous = continuous,
		duration_ms = duration_ms,
		binding_ids = binding_ids,
		binding_index_by_id = binding_index_by_id,
		binding_count = #binding_ids,
		prepared_tracks = prepared_tracks,
		tracks = timeline_track_program.empty,
		subsequences = subsequences,
		apply_frames = apply_frames,
		apply_function = apply_function,
		has_evaluation_callbacks = has_evaluation_callbacks,
		requires_frame_sampling = requires_frame_sampling,
		default_binding = definition.target,
		default_params = definition.params,
		frames = {},
		length = 0,
	}
	program.evaluation_factory, program.has_evaluation_work = timeline_evaluation_program.compile(program)
	if program.duration_ms == nil and subsequences.clip_count > 0 then
		program.duration_ms = subsequences.duration_ms
	end
	timeline_frame_program.compile(program, frame_source or timeline_frame_program.empty_frames)
	-- Breadth-first offsets keep siblings contiguous, even when the same
	-- definition occurs several times in one tree. Leaves need no layout.
	if subsequences.clip_count > 0 then
		local layout<const> = { { program = program } }
		local index = 1
		while index <= #layout do
			local node<const> = layout[index]
			node.base = #layout
			local children<const> = node.program.subsequences
			for i = 1, children.clip_count do
				local clip<const> = children.clips[i]
				layout[#layout + 1] = { program = clip.program, clip = clip, parent = index }
			end
			index = index + 1
		end
		program.layout = layout
	end
	program_by_definition[definition] = program
	return program
end

return timeline_program
