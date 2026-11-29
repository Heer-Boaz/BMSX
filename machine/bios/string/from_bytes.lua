local byte_strings<const> = require('kernel/byte_string_input').internal
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
local raise_error<const> = require('kernel/raise')
local tointeger<const> = require('number/tointeger')
local out_of_memory<const> = 9

bss byte_string_result: value

return function(address, count)
	local address<const>, count<const> = tointeger(address), tointeger(count)
	if address == nil or count == nil then raise_error('Invalid argument.') end

	local id<const>, reason<const> = byte_strings.intern(address, count)
	if id == nil then
		raise_error(reason == out_of_memory and 'Out of memory.' or 'Invalid argument.')
	end
	local payload<const>: *u32 = byte_string_result
	local tag<const>: *u8 = byte_string_result + layout.value_cell_tag_offset
	*payload, *tag = id, tags.string_tag
	local slot<const>: *value = byte_string_result
	local result<const> = *slot
	return result
end
