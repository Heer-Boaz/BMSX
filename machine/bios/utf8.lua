module<const>
local select<const> = __bmsx_select
local byte<const> = __bmsx_string_byte
local byte_char<const> = __bmsx_string_char
local check_string<const> = __bmsx_checkstring
local fail<const> = __bmsx_error
local check_integer<const> = require('number/parse').checkinteger
local unpack<const> = require('table').unpack
local projection<const> = require('utf8/read')

-- The UTF-8 library of Lua 5.5 (lutf8lib.c).
local max_unicode<const> = 0x10ffff
local max_utf<const> = 0x7fffffff
local invalid_code<const> = 'invalid UTF-8 code'

-- Byte at the zero-based index; past the end it reads as the terminating 0.
local continuation<const> = function(text, index)
	local code<const> = byte(text, index + 1)
	return code ~= nil and code & 0xc0 == 0x80
end

-- utf8_decode: the code point at a one-based position and the position after
-- it, or nil for a malformed sequence. Strict refuses surrogates and code
-- points above U+10FFFF.
local decode<const> = function(text, position, strict)
	local lead = byte(text, position)
	if lead < 0x80 then return lead, position + 1 end
	if lead >= 0xfe or lead & 0x40 == 0 then return nil end
	local count, code = 0, 0
	while lead & 0x40 ~= 0 do
		count = count + 1
		local next_byte<const> = byte(text, position + count)
		if next_byte == nil or next_byte & 0xc0 ~= 0x80 then return nil end
		code = (code << 6) | (next_byte & 0x3f)
		lead = lead << 1
	end
	code = code | ((lead & 0x7f) << (count * 5))
	local minimum<const> = count == 1 and 0x80 or count == 2 and 0x800 or count == 3 and 0x10000
		or count == 4 and 0x200000 or 0x4000000
	if code > max_utf or code < minimum then return nil end
	if strict and (code > max_unicode or code >= 0xd800 and code <= 0xdfff) then return nil end
	return code, position + count + 1
end

-- u_posrelat: a negative position counts back from the end.
local relative<const> = function(position, length)
	if position >= 0 then return position end
	if -position > length then return 0 end
	return length + position + 1
end

-- luaO_utf8esc, up to 0x7FFFFFFF.
local encode<const> = function(value)
	local code<const> = check_integer(value)
	if code < 0 then fail("bad argument to 'char' (value out of range)") end
	if code < 0x80 then return byte_char(code) end
	if code < 0x800 then return byte_char(0xc0 | (code >> 6), 0x80 | (code & 0x3f)) end
	if code < 0x10000 then
		return byte_char(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
	end
	if code < 0x200000 then
		return byte_char(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f),
			0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
	end
	if code < 0x4000000 then
		return byte_char(0xf8 | (code >> 24), 0x80 | ((code >> 18) & 0x3f), 0x80 | ((code >> 12) & 0x3f),
			0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
	end
	return byte_char(0xfc | (code >> 30), 0x80 | ((code >> 24) & 0x3f), 0x80 | ((code >> 18) & 0x3f),
		0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
end

local char<const> = function(...)
	local count<const> = select('#', ...)
	if count == 1 then return encode(...) end
	local text = ''
	for index = 1, count do
		text = text .. encode((select(index, ...)))
	end
	return text
end

local len<const> = function(subject, first_arg, last_arg, lax)
	local text<const> = check_string(subject)
	local length<const> = #text
	local position = relative(first_arg == nil and 1 or check_integer(first_arg), length)
	local last<const> = relative(last_arg == nil and -1 or check_integer(last_arg), length)
	if position < 1 or position - 1 > length then fail("bad argument #2 to 'len' (initial position out of bounds)") end
	if last - 1 >= length then fail("bad argument #3 to 'len' (final position out of bounds)") end
	local count = 0
	while position <= last do
		local code<const>, next_position<const> = decode(text, position, not lax)
		if code == nil then return nil, position end
		position = next_position
		count = count + 1
	end
	return count
end

local codepoint<const> = function(subject, first_arg, last_arg, lax)
	local text<const> = check_string(subject)
	local length<const> = #text
	local first<const> = relative(first_arg == nil and 1 or check_integer(first_arg), length)
	local last<const> = relative(last_arg == nil and first or check_integer(last_arg), length)
	if first < 1 then fail("bad argument #2 to 'codepoint' (out of bounds)") end
	if last > length then fail("bad argument #3 to 'codepoint' (out of bounds)") end
	if first > last then return end
	local code<const>, next_position<const> = decode(text, first, not lax)
	if code == nil then fail(invalid_code) end
	if next_position > last then return code end
	local codes<const> = { code }
	local position = next_position
	while position <= last do
		local next_code<const>, after<const> = decode(text, position, not lax)
		if next_code == nil then fail(invalid_code) end
		codes[#codes + 1] = next_code
		position = after
	end
	return unpack(codes)
end

-- byteoffset: the first and last byte of the n-th character from a position.
local offset<const> = function(subject, n_arg, first_arg)
	local text<const> = check_string(subject)
	local length<const> = #text
	local n = check_integer(n_arg)
	local index = relative(first_arg == nil and (n >= 0 and 1 or length + 1) or check_integer(first_arg), length)
	if index < 1 or index - 1 > length then fail("bad argument #3 to 'offset' (position out of bounds)") end
	index = index - 1
	if n == 0 then
		while index > 0 and continuation(text, index) do index = index - 1 end
	else
		if continuation(text, index) then fail('initial position is a continuation byte') end
		if n < 0 then
			while n < 0 and index > 0 do
				repeat index = index - 1 until index <= 0 or not continuation(text, index)
				n = n + 1
			end
		else
			n = n - 1
			while n > 0 and index < length do
				repeat index = index + 1 until not continuation(text, index)
				n = n - 1
			end
		end
	end
	if n ~= 0 then return nil end
	local first<const> = index + 1
	local lead<const> = byte(text, first)
	if lead ~= nil and lead >= 0x80 then
		if lead & 0xc0 == 0x80 then fail('initial position is a continuation byte') end
		while continuation(text, index + 1) do index = index + 1 end
	end
	return first, index + 1
end

local step<const> = function(text, index, strict)
	local length<const> = #text
	while index < length and continuation(text, index) do index = index + 1 end
	if index >= length then return nil end
	local code<const>, next_position<const> = decode(text, index + 1, strict)
	if code == nil or continuation(text, next_position - 1) then fail(invalid_code) end
	return index + 1, code
end
local step_strict<const> = function(text, index) return step(text, index, true) end
local step_lax<const> = function(text, index) return step(text, index, false) end

local codes<const> = function(subject, lax)
	local text<const> = check_string(subject)
	if continuation(text, 0) then fail("bad argument #1 to 'codes' (invalid UTF-8 code)") end
	if lax then return step_lax, text, 0 end
	return step_strict, text, 0
end

return {
	char = char, charpattern = '[\0-\x7F\xC2-\xFD][\x80-\xBF]*', codepoint = codepoint, codes = codes,
	len = len, offset = offset, read = projection.read, count = projection.count,
}
