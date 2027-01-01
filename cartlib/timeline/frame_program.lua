local frame_program<const> = {}

-- The value of a frame is its own number, the word at its place in a list, or
-- the address of its record there. A list is typed storage, in ROM or in RAM:
-- `frames` is its address, `frame_size` the size of a record. A program that
-- repeats its frames reads one turn of them.
local number<const> = function(program, index)
	if index < 0 or index >= program.length then return nil end
	return index
end

local repeated_number<const> = function(program, index)
	if index < 0 or index >= program.length then return nil end
	return index % program.source_length
end

local word<const> = function(program, index)
	if index < 0 or index >= program.length then return nil end
	local words<const>: *word = program.frames
	return words[index]
end

local repeated_word<const> = function(program, index)
	if index < 0 or index >= program.length then return nil end
	local words<const>: *word = program.frames
	return words[index % program.source_length]
end

local record<const> = function(program, index)
	if index < 0 or index >= program.length then return nil end
	return program.frames + index * program.frame_size
end

local repeated_record<const> = function(program, index)
	if index < 0 or index >= program.length then return nil end
	return program.frames + index % program.source_length * program.frame_size
end

function frame_program.reader(frames, frame_size, repeated)
	if frames == nil then return repeated and repeated_number or number end
	if frame_size == nil then return repeated and repeated_word or word end
	return repeated and repeated_record or record
end

return frame_program
