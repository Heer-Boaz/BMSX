local byte<const> = __bmsx_string_byte
local parse<const> = {}
local integer_value<const> = __bmsx_tointeger
local string_value<const> = __bmsx_asstring
local fail<const> = __bmsx_error

local is_space<const> = function(code)
	return code == 32 or (code >= 9 and code <= 13)
end
local digit_value<const> = function(code)
	if code >= 48 and code <= 57 then return code - 48 end
	if code >= 65 and code <= 90 then return code - 65 + 10 end
	if code >= 97 and code <= 122 then return code - 97 + 10 end
	return nil
end
local bounds<const> = function(text)
	local first = 1
	local last = #text
	while first <= last and is_space(byte(text, first)) do first = first + 1 end
	while last >= first and is_space(byte(text, last)) do last = last - 1 end
	local negative = false
	if first <= last then
		local code<const> = byte(text, first)
		if code == 43 or code == 45 then negative = code == 45; first = first + 1 end
	end
	return first, last, negative
end
local based<const> = function(text, first, last, base)
	if first > last then return nil end
	local word = 0
	for index = first, last do
		local digit<const> = digit_value(byte(text, index))
		if digit == nil or digit >= base then return nil end
		word = word * base + digit
	end
	return word
end

function parse.based_integer(text, base)
	local first<const>, last<const>, negative<const> = bounds(text)
	local value<const> = based(text, first, last, base)
	if value == nil then return nil end
	if negative then return -value end
	return value
end

-- The scanner shared with FORPREP reads guest string bytes directly.
parse.number = __bmsx_parsenumber

-- Only a String enters the numeral scanner. Never call __len, __tostring or
-- the mutable global tonumber to recognize an arbitrary library argument.
function parse.tointeger(value)
	local n<const> = integer_value(value)
	if n ~= nil then return n end
	local text<const> = string_value(value)
	if text ~= nil then return integer_value(parse.number(text)) end
	return nil
end

function parse.checkinteger(value)
	local n<const> = parse.tointeger(value)
	if n == nil then fail('integer expected') end
	return n
end

return parse
