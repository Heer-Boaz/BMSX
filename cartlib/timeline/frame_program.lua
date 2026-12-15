local timeline_apply<const> = require('cartlib/timeline/apply')
local timeline_track_program<const> = require('cartlib/timeline/track_program')

local frame_program<const> = {}
frame_program.empty_frames = {}

local expand_frames<const> = function(frames, repetitions)
	if frames.__timelinerange then
		if repetitions <= 1 then
			return frames
		end
		return {
			__timelinerange = true,
			length = frames.length * repetitions,
			source_length = frames.source_length,
		}
	end
	if repetitions <= 1 then
		return frames
	end
	local expanded<const> = {}
	for _ = 1, repetitions do
		for index = 1, #frames do
			expanded[#expanded + 1] = frames[index]
		end
	end
	return expanded
end

function frame_program.compile(program, frame_source)
	program.frames = expand_frames(frame_source, program.repetitions)
	if program.frames.__timelinerange then
		program.length = program.frames.length
		program.range_source_length = program.frames.source_length
	else
		program.length = #program.frames
		program.range_source_length = nil
	end
	program.last_frame = program.length - 1
	if not program.continuous then
		program.duration_ms = program.length * program.frame_duration
	end
	program.tracks = timeline_track_program.compile(
		program.prepared_tracks,
		program.length,
		program.duration_ms
	)
	if program.apply_frames then
		local track_paths<const> = program.prepared_tracks.output_paths
		local frame_paths
		program.frame_appliers, frame_paths = timeline_apply.compile_frames(program.frames, #track_paths)
		local output_paths<const> = {}
		for index = 1, #track_paths do output_paths[index] = track_paths[index] end
		for index = 1, #frame_paths do output_paths[#output_paths + 1] = frame_paths[index] end
		program.output_paths = output_paths
	else
		program.frame_appliers = nil
	end
	program.evaluate_play, program.evaluate_jump, program.evaluate_scrub = program.evaluation_factory(program)
	program.prepared_tracks = nil
	program.evaluation_factory = nil
end

function frame_program.value(program, index)
	if index < 0 or index >= program.length then
		return nil
	end
	if program.range_source_length ~= nil then
		return index % program.range_source_length
	end
	return program.frames[index + 1]
end

return frame_program
