module<const>
-- Byte matcher adapted from LuaJIT lib_string.c: (C) 2005-2026 Mike Pall,
-- (C) 1994-2008 Lua.org, PUC-Rio. License: third_party/luajit/COPYRIGHT.
-- Search returns exclusive ends; the capture stack stores (1-based start, length).
local byte<const> = __bmsx_string_byte
local sub<const> = __bmsx_string_sub
local raise<const> = __bmsx_error
local matcher<const> = {}
local unfinished<const> = -1
local position<const> = -2
local escape<const> = 37
local bracket<const> = 91
local caret<const> = 94

-- ASCII class bits and escape masks from LuaJIT lj_char.c and match_class.
rodata pattern_byte_classes: u8[256] = {
	  1,   1,   1,   1,   1,   1,   1,   1,   1,   3,   3,   3,   3,   3,   1,   1,
	  1,   1,   1,   1,   1,   1,   1,   1,   1,   1,   1,   1,   1,   1,   1,   1,
	  2,   4,   4,   4,   4,   4,   4,   4,   4,   4,   4,   4,   4,   4,   4,   4,
	152, 152, 152, 152, 152, 152, 152, 152, 152, 152,   4,   4,   4,   4,   4,   4,
	  4, 176, 176, 176, 176, 176, 176, 160, 160, 160, 160, 160, 160, 160, 160, 160,
	160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160,   4,   4,   4,   4, 132,
	  4, 208, 208, 208, 208, 208, 208, 192, 192, 192, 192, 192, 192, 192, 192, 192,
	192, 192, 192, 192, 192, 192, 192, 192, 192, 192, 192,   4,   4,   4,   4,   1,
	128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128,
	128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128,
	128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128,
	128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128,
	128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128,
	128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128,
	128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128,
	128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128, 128,
}
rodata pattern_letter_classes: u8[32] = {
	  0,  96,   0,   1,   8,   0,   0, 108,   0,   0,   0,   0,  64,   0,   0,   0,
	  4,   0,   0,   2,   0,  32,   0, 104,  16,   0,   0,   0,   0,   0,   0,   0,
}
local byte_classes<const>: *u8 = pattern_byte_classes
local letter_classes<const>: *u8 = pattern_letter_classes
local class_match<const> = function(c, token)
	if (token & 0xc0) == 0x40 then
		local mask<const> = letter_classes[token & 31]
		if mask ~= 0 then return ((byte_classes[c] & mask) ~= 0) == ((token & 32) ~= 0) end
		if token == 122 then return c == 0 end   -- %z
		if token == 90 then return c ~= 0 end    -- %Z
	end
	return c == token
end

local item_end<const> = function(p, i, token)
	if token == escape then
		if i == #p then raise('malformed pattern (ends with %)') end
		return i + 2
	end
	if token ~= bracket then return i + 1 end
	i = i + 1
	if byte(p, i) == caret then i = i + 1 end
	repeat -- the first ']' in a set is a member
		if i > #p then raise('unfinished pattern set') end
		if byte(p, i) == escape then i = i + 1 end
		i = i + 1
	until byte(p, i) == 93
	return i + 1
end

local in_set<const> = function(c, p, i, close)
	i = i + 1
	local positive<const> = byte(p, i) ~= caret
	if not positive then i = i + 1 end
	while i < close do
		local token<const> = byte(p, i)
		if token == escape then
			if class_match(c, byte(p, i + 1)) then return positive end
			i = i + 2
		elseif i + 2 < close and byte(p, i + 1) == 45 then
			if c >= token and c <= byte(p, i + 2) then return positive end
			i = i + 3
		else
			if c == token then return positive end
			i = i + 1
		end
	end
	return not positive
end

local single<const> = function(c, p, i, token, after)
	if token == escape then return class_match(c, byte(p, i + 1)) end
	if token == bracket then return in_set(c, p, i, after - 1) end
	return token == 46 or token == c
end

local match_at
match_at = function(s, at, p, i, cap, level, depth)
	-- Bound real backtracking frames, not the length of a literal run.
	if depth == 200 then raise('pattern too complex') end
	while i <= #p do
		local token<const> = byte(p, i)
		if token == 40 then -- '('
			if level == 32 then raise('too many captures') end
			local slot<const> = 2 * level + 1
			cap[slot] = at
			if byte(p, i + 1) == 41 then
				cap[slot + 1] = position
				i = i + 2
			else
				cap[slot + 1] = unfinished
				i = i + 1
			end
			level = level + 1
		elseif token == 41 then -- ')'
			local slot = 2 * level
			while slot > 0 and cap[slot] ~= unfinished do slot = slot - 2 end
			if slot == 0 then raise('invalid pattern capture') end
			cap[slot] = at - cap[slot - 1]
			local last<const>, count<const> = match_at(s, at, p, i + 1, cap, level, depth + 1)
			if not last then cap[slot] = unfinished end
			return last, count
		elseif token == 36 and i == #p then
			if at == #s + 1 then return at, level end
			return
		else
			if token == escape then
				local command<const> = byte(p, i + 1)
				if command == 98 then -- %bxy
					local opening<const>, closing<const> = byte(p, i + 2, i + 3)
					if not closing then raise('missing balanced pattern delimiters') end
					if byte(s, at) ~= opening then return end
					local balance = 1
					repeat
						at = at + 1
						local c<const> = byte(s, at)
						if not c then return end
						if c == closing then balance = balance - 1
						elseif c == opening then balance = balance + 1 end
					until balance == 0
					at = at + 1
					i = i + 4
					goto next_item
				elseif command == 102 then -- %f[set]
					i = i + 2
					if byte(p, i) ~= bracket then raise('missing frontier set') end
					local after<const> = item_end(p, i, bracket)
					local previous<const> = at == 1 and 0 or byte(s, at - 1)
					if in_set(previous, p, i, after - 1) or not in_set(byte(s, at) or 0, p, i, after - 1) then return end
					i = after
					goto next_item
				elseif command and command >= 48 and command <= 57 then -- %1 .. %9
					local k<const> = command - 48
					if k == 0 or k > level or cap[2 * k] == unfinished then raise('invalid capture index') end
					local n<const> = cap[2 * k]
					if n == position or at + n > #s + 1 then return end
					local start<const> = cap[2 * k - 1]
					for j = 0, n - 1 do
						if byte(s, start + j) ~= byte(s, at + j) then return end
					end
					at = at + n
					i = i + 2
					goto next_item
				end
			end
			local after<const> = item_end(p, i, token)
			local suffix<const> = byte(p, after)
			local matched<const> = at <= #s and single(byte(s, at), p, i, token, after)
			if suffix == 63 then -- ?
				if matched then
					local last<const>, count<const> = match_at(s, at + 1, p, after + 1, cap, level, depth + 1)
					if last then return last, count end
				end
				i = after + 1
			elseif suffix == 42 or suffix == 43 then -- * or +
				if not matched then
					if suffix == 43 then return end
					i = after + 1
				else
					local first<const> = suffix == 43 and at + 1 or at
					at = at + 1
					while at <= #s and single(byte(s, at), p, i, token, after) do at = at + 1 end
					while at > first do
						local last<const>, count<const> = match_at(s, at, p, after + 1, cap, level, depth + 1)
						if last then return last, count end
						at = at - 1
					end
					i = after + 1
				end
			elseif suffix == 45 then -- shortest expansion
				while at <= #s do
					local last<const>, count<const> = match_at(s, at, p, after + 1, cap, level, depth + 1)
					if last then return last, count end
					if not single(byte(s, at), p, i, token, after) then return end
					at = at + 1
				end
				i = after + 1
			else
				if not matched then return end
				at = at + 1
				i = after
			end
		end
		::next_item::
	end
	return at, level
end

function matcher.search(s, p, first, pattern_start, previous_end, cap)
	for at = first, #s + 1 do
		local last<const>, count<const> = match_at(s, at, p, pattern_start, cap, 0, 0)
		if last and last ~= previous_end then return at, last, count end
		if pattern_start == 2 then break end -- anchored
	end
end

local capture<const> = function(s, first, last, cap, count, k)
	if k == 0 or (count == 0 and k == 1) then return sub(s, first, last - 1) end
	if k > count then raise('invalid capture index') end
	local n<const> = cap[2 * k]
	if n == unfinished then raise('unfinished capture') end
	local start<const> = cap[2 * k - 1]
	if n == position then return start end
	return sub(s, start, start + n - 1)
end
matcher.capture = capture

-- Publish captures directly as Lua results. A bounded group per frame avoids
-- building an intermediate table or retaining captured strings in the iterator.
local results
results = function(s, first, last, cap, count, k)
	local a<const> = capture(s, first, last, cap, count, k)
	if k >= count then return a end
	local b<const> = capture(s, first, last, cap, count, k + 1)
	if k + 1 == count then return a, b end
	local c<const> = capture(s, first, last, cap, count, k + 2)
	if k + 2 == count then return a, b, c end
	return a, b, c, results(s, first, last, cap, count, k + 3)
end
matcher.results = results

return matcher
