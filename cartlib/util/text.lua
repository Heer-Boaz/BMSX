local utf8_text<const> = utf8
local byte<const> = string.byte
local wrap_whitespace_bytes<const> = { [32] = true, [9] = true }
local find<const> = string.find

local count_lines<const> = function(text)
	local count = 1
	local line_start = 1
	while true do
		local newline<const> = find(text, '\n', line_start, true)
		if newline == nil then
			return count
		end
		count = count + 1
		line_start = newline + 1
	end
end

local wrap_text_lines<const> = function(text, max_chars, first_prefix, next_prefix)
	local lines<const> = {}
	local line_map<const> = {}
	if #text == 0 then
		return lines, line_map
	end
	local output_prefix = ''
	if first_prefix ~= nil then
		output_prefix = first_prefix
	end
	local next_output_prefix = output_prefix
	if next_prefix ~= nil then
		next_output_prefix = next_prefix
	end
	local output_prefix_length = utf8_text.count(output_prefix)
	local next_output_prefix_length<const> = utf8_text.count(next_output_prefix)
	local line_start = 1
	local logical_line_index = 1
	while true do
		local newline_start<const> = string.find(text, '\n', line_start, true)
		local logical_line<const> = newline_start == nil and string.sub(text, line_start) or string.sub(text, line_start, newline_start - 1)
		local line_length<const> = #logical_line
		if line_length == 0 then
			if max_chars - output_prefix_length <= 0 then
				error('wrap_text_lines prefix exceeds max_chars.')
			end
			lines[#lines + 1] = output_prefix
			line_map[#line_map + 1] = logical_line_index
			output_prefix = next_output_prefix
			output_prefix_length = next_output_prefix_length
		else
			local start_index = 1
			while start_index <= line_length do
				local available<const> = max_chars - output_prefix_length
				if available <= 0 then
					error('wrap_text_lines prefix exceeds max_chars.')
				end
				local cursor = start_index
				local break_index = 0
				for _ = 1, available do
					if cursor > line_length then break end
					local lead<const> = byte(logical_line, cursor)
					if wrap_whitespace_bytes[lead] then break_index = cursor end
					if lead < 0x80 then
						cursor = cursor + 1
					else
						local _<const>, next_cursor<const> = utf8_text.read(logical_line, cursor, line_length)
						cursor = next_cursor
					end
				end
				if cursor > line_length then
					lines[#lines + 1] = output_prefix .. string.sub(logical_line, start_index)
					line_map[#line_map + 1] = logical_line_index
					output_prefix = next_output_prefix
					output_prefix_length = next_output_prefix_length
					break
				end
				-- A separator just beyond the width does not take a glyph slot.
				if wrap_whitespace_bytes[byte(logical_line, cursor)] then break_index = cursor end
				local limit<const> = cursor - 1
				if break_index > start_index then
					local end_index = break_index
					while end_index > start_index and wrap_whitespace_bytes[byte(logical_line, end_index - 1)] do
						end_index = end_index - 1
					end
					lines[#lines + 1] = output_prefix .. string.sub(logical_line, start_index, end_index - 1)
					line_map[#line_map + 1] = logical_line_index
					output_prefix = next_output_prefix
					output_prefix_length = next_output_prefix_length
					start_index = break_index + 1
					while start_index <= line_length and wrap_whitespace_bytes[byte(logical_line, start_index)] do
						start_index = start_index + 1
					end
				else
					lines[#lines + 1] = output_prefix .. string.sub(logical_line, start_index, limit)
					line_map[#line_map + 1] = logical_line_index
					output_prefix = next_output_prefix
					output_prefix_length = next_output_prefix_length
					start_index = limit + 1
				end
			end
		end
		if newline_start == nil then
			break
		end
		line_start = newline_start + 1
		logical_line_index = logical_line_index + 1
	end
	return lines, line_map
end

-- The end of the next row from start, as Studio's findMeasuredWrapEnd finds
-- it: the byte after the last break that fits. advance gives the width of
-- one codepoint, spaces included. A word that fits exactly stays on its row
-- even when its following space does not; a word wider than a row breaks
-- between characters. Unlike Studio, a row breaks only after a word, so
-- leading spaces never make an empty row.
local find_wrap_end<const> = function(text, start, length, max_width, advance)
	local cursor = start
	local width = 0
	local break_index = start
	local has_word = false
	while cursor <= length do
		local codepoint, following = byte(text, cursor), cursor + 1
		if codepoint >= 0x80 then
			codepoint, following = utf8_text.read(text, cursor, length)
		end
		width = width + advance(codepoint)
		if width > max_width then
			if cursor == start then
				return following
			end
			if wrap_whitespace_bytes[codepoint] then
				return cursor
			end
			return break_index > start and break_index or cursor
		end
		cursor = following
		if not wrap_whitespace_bytes[codepoint] then
			has_word = true
		elseif has_word then
			break_index = cursor
		end
	end
	return length + 1
end

-- Greedy word wrap on width. Spaces at a row break are dropped.
local wrap_text_width<const> = function(text, max_width, advance)
	local lines<const> = {}
	local length<const> = #text
	local start = 1
	while start <= length do
		local stop<const> = find_wrap_end(text, start, length, max_width, advance)
		local last = stop - 1
		while last >= start and wrap_whitespace_bytes[byte(text, last)] do
			last = last - 1
		end
		lines[#lines + 1] = string.sub(text, start, last)
		start = stop
		while start <= length and wrap_whitespace_bytes[byte(text, start)] do
			start = start + 1
		end
	end
	return lines
end

local split_lines<const> = function(value)
	local lines<const> = {}
	for line in value:gmatch('[^\r\n]+') do
		lines[#lines + 1] = line
	end
	return lines
end

return {
	count_lines = count_lines,
	split_lines = split_lines,
	wrap_text_lines = wrap_text_lines,
	wrap_text_width = wrap_text_width,
}
