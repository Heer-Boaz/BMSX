module<const>
local check_string<const> = __bmsx_checkstring
local check_integer<const> = require('number/parse').checkinteger
local string<const> = {}

string.from_bytes = __bmsx_string_from_bytes
string.byte = __bmsx_string_byte
string.char = __bmsx_string_char
string.sub = __bmsx_string_sub
string.reverse = __bmsx_string_reverse
string.lower = __bmsx_string_lower
string.upper = __bmsx_string_upper

string.len = function(value)
	return #check_string(value)
end

string.rep = function(argument, count_arg, separator_arg)
	local value<const> = check_string(argument)
	local count<const> = check_integer(count_arg)
	local separator = separator_arg
	if separator ~= nil then separator = check_string(separator) end
	if count <= 0 then
		return ''
	end
	local output = ''
	local chunk = value
	local remaining = count
	if separator ~= nil then
		output = value
		chunk = separator .. value
		remaining = count - 1
	end
	while remaining > 0 do
		if remaining % 2 == 1 then
			output = output .. chunk
		end
		remaining = remaining // 2
		if remaining > 0 then
			chunk = chunk .. chunk
		end
	end
	return output
end


return string
