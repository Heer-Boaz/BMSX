local byte_strings<const> = require('kernel/byte_string_input').internal
local raise_error<const> = require('kernel/raise')
local tointeger<const> = require('number/tointeger')
local out_of_memory<const> = 9

return function(address, count)
	local address<const>, count<const> = tointeger(address), tointeger(count)
	if address == nil or count == nil then raise_error('Invalid argument.') end

	local id<const>, reason<const> = byte_strings.intern(address, count)
	if id == nil then
		raise_error(reason == out_of_memory and 'Out of memory.' or 'Invalid argument.')
	end
	return blua32.string_from_id(id)
end
