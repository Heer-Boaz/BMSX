local frame_program<const> = {}

-- A program keeps the values of its frames, or nothing when a frame is its own
-- number. A repeated range also needs the length of one turn.
function frame_program.expand(frames, repetitions)
	if frames == nil then return nil, 0 end
	if frames.__timelinerange then
		local length<const> = frames.length
		if repetitions <= 1 then return nil, length end
		return nil, length * repetitions, length
	end
	if repetitions <= 1 then return frames, #frames end
	local expanded<const> = {}
	for _ = 1, repetitions do
		for index = 1, #frames do
			expanded[#expanded + 1] = frames[index]
		end
	end
	return expanded, #expanded
end

function frame_program.value(program, index)
	if index < 0 or index >= program.length then
		return nil
	end
	local frames<const> = program.frames
	if frames ~= nil then
		return frames[index + 1]
	end
	local source_length<const> = program.source_length
	return source_length and index % source_length or index
end

return frame_program
