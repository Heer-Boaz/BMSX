local types<const> = require('kernel/value_type')
local layout<const> = require('kernel/gc_runtime_layout')
local fault<const> = require('kernel/fault_control')
bss result_cell: pair

return function(target)
	if blua32.tag(target) ~= types.table_tag then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return nil
	end
	local header<const>: *table_creation_header = blua32.payload(target)
	local address<const> = header.metatable
	if address == 0 then return nil end
	local word<const>: *u32 = result_cell
	local tag<const>: *u32 = result_cell + layout.value_cell_tag_offset
	*word, *tag = address, types.table_tag
	local result<const>: *value = result_cell
	return *result
end
