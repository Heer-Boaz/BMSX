local fault<const> = require('kernel/fault_control')
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
local read_name<const> = require('kernel/global_bank').read_name
local ordinary_bank<const> = layout.ram_base + layout.management_offset + layout.ordinary_global_bank_offset

bss result_cell: value

return function(name)
	if blua32.tag(name) ~= tags.string_tag then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return
	end
	local result_word<const>, result_tag<const> = read_name(ordinary_bank, blua32.payload(name))
	local payload<const>: *u32 = result_cell
	local tag<const>: *u8 = result_cell + layout.value_cell_tag_offset
	*payload, *tag = result_word, result_tag
	local result<const>: *value = result_cell
	local value<const> = *result
	return value
end
