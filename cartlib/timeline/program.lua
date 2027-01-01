local clock<const> = require('cartlib/clock')
local timeline_apply<const> = require('cartlib/timeline/apply')
local timeline_evaluation_program<const> = require('cartlib/timeline/evaluation_program')
local timeline_frame_program<const> = require('cartlib/timeline/frame_program')
local timeline_playback<const> = require('cartlib/timeline/playback')
local timeline_sequence_program<const> = require('cartlib/timeline/sequence_program')
local timeline_track_program<const> = require('cartlib/timeline/track_program')
local select_transport<const> = require('cartlib/timeline/timeline').select_transport

-- A definition is admitted into immutable evaluation data. Each timeline owns
-- one mutable playback record with its resolved bindings and evaluator state.
-- A program holds only what it has: most of them are a length, a duration and a
-- callback, and a game keeps hundreds of them.
local timeline_program<const> = {}
local playback_mode_by_name<const> = {
	once = timeline_playback.mode.once,
	loop = timeline_playback.mode.loop,
	pingpong = timeline_playback.mode.pingpong,
}
local empty_defs<const> = {}
local primary_binding_index_by_id<const> = { target = 1 }
-- Active timelines own their compiled programs. Cached programs can contain
-- authored callbacks that capture the definition used to create them.
local program_by_definition<const> = setmetatable({}, { __mode = 'kv' })

local compile_bindings<const> = function(binding_defs)
	if #binding_defs == 0 then
		return nil, primary_binding_index_by_id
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
	local frames<const>, length<const>, source_length<const>
		= timeline_frame_program.expand(frame_source, definition.repetitions or 1)
	if not continuous then
		duration_ms = length * frame_duration
	elseif duration_ms == nil and subsequences ~= nil then
		duration_ms = subsequences.duration_ms
	end
	local output_paths = prepared_tracks.output_paths
	local writer_outputs<const> = prepared_tracks.writer_outputs
	local apply = definition.apply
	local frame_appliers
	if apply ~= nil and type(apply) ~= 'function' then
		apply = nil
		frame_appliers, output_paths = timeline_apply.compile_frames(frames, output_paths)
	end
	local program<const> = { frame_duration = frame_duration, length = length, duration_ms = duration_ms }
	program.frames, program.source_length, program.apply = frames, source_length, apply
	program.continuous = continuous
	program.binding_ids = binding_ids
	program.default_binding, program.default_params = definition.target, definition.params
	program.phase, program.clock_source, program.auto_tick
		= definition.phase, definition.clock_source, definition.auto_tick
	program.tracks = timeline_track_program.compile(prepared_tracks, length, duration_ms)
	program.subsequences = subsequences
	program.requires_physical = prepared_tracks.requires_physical
	if #output_paths > 0 then program.output_paths = output_paths end
	if #writer_outputs > 0 then program.writer_outputs = writer_outputs end
	local evaluation<const>, has_evaluation_work<const>
		= timeline_evaluation_program.compile(program, prepared_tracks, frame_appliers)
	program.evaluation = evaluation
	program.evaluate_play = evaluation.play
	program.transport = select_transport(
		program,
		playback_mode_by_name[definition.playback_mode or 'once'],
		has_evaluation_work,
		evaluation.has_callbacks or subsequences ~= nil and subsequences.requires_frame_sampling
	)
	-- Breadth-first offsets keep siblings contiguous, even when the same
	-- definition occurs several times in one tree. Leaves need no layout.
	if subsequences ~= nil then
		local layout<const> = { { program = program } }
		local index = 1
		while index <= #layout do
			local node<const> = layout[index]
			node.base = #layout
			local children<const> = node.program.subsequences
			if children ~= nil then
				for i = 1, children.clip_count do
					local clip<const> = children.clips[i]
					layout[#layout + 1] = { program = clip.program, clip = clip, parent = index }
				end
			end
			index = index + 1
		end
		program.layout = layout
	end
	program_by_definition[definition] = program
	return program
end

return timeline_program
