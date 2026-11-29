module<const>

local records<const> = require('kernel/allocate_record')
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
local fault<const> = require('kernel/fault_control')

local hint_mask<const> = 0xffff8000
local table_record_kind<const> = 0
local invalid_argument<const> = 10
local out_of_memory<const> = 9

bss result_cell: value

local create_table<const> = function(array_size, hash_size)
	if ((array_size | hash_size) & hint_mask) ~= 0 then return nil, invalid_argument end
	local offset<const> = records.allocate_record(layout.management_offset, table_record_kind, array_size, hash_size,
		0, cop0.event_cycles, 0)
	if offset == 0 then return nil, out_of_memory end
	return layout.ram_base + offset, nil
end

local construct<const> = function(array_size, hash_size)
	if blua32.tag(array_size) ~= tags.integer_tag or blua32.tag(hash_size) ~= tags.integer_tag then
		blua32.fault(fault.raised, invalid_argument)
		return nil
	end
	-- The allocator and in-band result are owned by the current mutator.
	-- An IRQ handler can otherwise reenter the same heap before publication.
	local address<const>, reason<const> = create_table(array_size, hash_size)
	if reason ~= nil then
		blua32.fault(fault.raised, reason)
		return nil
	end
	local word<const>: *u32 = result_cell
	local tag<const>: *u8 = result_cell + layout.value_cell_tag_offset
	*word, *tag = address, tags.table_tag
	local value<const>: *value = result_cell
	local result<const> = *value
	return result
end

return { create_table = create_table, construct = construct }
