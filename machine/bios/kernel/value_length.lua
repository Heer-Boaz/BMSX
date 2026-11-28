module<const>

local tables<const> = require('kernel/table_grow').internal
local types<const> = require('kernel/value_type')
local strings<const> = require('kernel/string_record')
local fault<const> = require('kernel/fault_control')
local layout<const> = require('kernel/gc_runtime_layout')
local max_key<const> = 0x7fffffff
bss method_cell: value

local present<const> = function(record, key)
	local _, found = tables.probe_own(record, types.integer_tag, key)
	return found
end

local measure<const> = function(target)
	local kind<const>, record<const> = blua32.tag(target), blua32.payload(target)
	if kind == types.string_tag then return strings.byte_length(record), false end
	if kind ~= types.table_tag then
		blua32.fault(fault.raised, 0)
		return nil, false
	end
	local header<const>: *table_creation_header = record
	if header.metatable ~= 0 then
		local meta<const>: *table_creation_header = header.metatable
		local count<const> = meta.hash_capacity
		if count ~= 0 then
			local words<const>: *u32 = meta.hash_storage
			local tags<const>: *u8 = meta.hash_storage + 8 * count
			local head<const>: *root_head_input = layout.ram_base + layout.management_offset + layout.remark_head_offset
			local slot<const> = tables.find_hash_node(words, tags, count, types.string_tag, head.length, false)
			if slot >= 0 and tags[count + slot] ~= types.nil_tag then
				local word<const>: *u32 = method_cell
				local tag<const>: *u8 = method_cell + layout.value_cell_tag_offset
				local cell<const>: *value = method_cell
				*word, *tag = words[count + slot], tags[count + slot]
				local method<const> = *cell
				return method, true
			end
		end
	end
	local low = header.length
	local high
	if low ~= 0 and not present(record, low) then
		high, low = low, 0
	else
		if low == max_key or not present(record, low + 1) then return low, false end
		low = low + 1
		while true do
			high = low > 0x3fffffff and max_key or low * 2
			if low == max_key or not present(record, high) then break end
			low = high
		end
	end
	while high - low > 1 do
		local middle<const> = low + ((high - low) >> 1)
		if present(record, middle) then low = middle else high = middle end
	end
	header.length = low
	return low, false
end

return { measure = measure, internal = { present = present } }
