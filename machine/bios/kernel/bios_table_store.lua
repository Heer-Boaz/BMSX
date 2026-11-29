module<const>

local tables<const> = require('kernel/table_grow').internal
local layout<const> = require('kernel/gc_runtime_layout')
local types<const> = require('kernel/value_type')
local fault<const> = require('kernel/fault_control')

local assignment_to_non_table<const> = 3
local assignment_chain_exhausted<const> = 5
local out_of_memory<const> = 9
local chain_limit<const> = 32
local absent_mask<const> = 0x00ff0000
local absent<const> = 0x00010000
local new_index_address<const> = layout.ram_base + layout.management_offset + layout.remark_head_offset + layout.remark_new_index_offset
bss result_cell: value

local assign<const> = function(receiver, key, value, extra, key_absent)
	if blua32.tag(receiver) ~= types.table_tag then
		blua32.fault(fault.raised, assignment_to_non_table)
		return nil, nil
	end
	local kw, kt = blua32.payload(key), blua32.tag(key)
	local key_fault
	if kt <= types.true_tag or kt == types.float_tag then
		kw, kt, key_fault = tables.canonical_key(kw, kt)
	end
	local vt<const>, vw<const> = blua32.tag(value), blua32.payload(value)
	local record = blua32.payload(receiver)

	local selected = key_absent and -1 or tables.unprobed
	if extra < 0 then
		extra = ~extra
	else
		local visits = 0
		while true do
			local header<const>: *table_creation_header = record
			local metatable<const> = header.metatable
			if metatable == 0 then break end
			local meta<const>: *table_creation_header = metatable
			if (meta.kind & absent_mask) == absent then break end
			-- An inadmissible key is still a miss if a method handles it.
			if key_fault == nil and selected == tables.unprobed then
				local own
				selected, own = tables.probe_own(record, kt, kw)
				if own then break end
			end
			local hash<const> = meta.hash_capacity
			if hash == 0 then break end
			local word_address<const> = meta.hash_storage
			local tag_address<const> = word_address + 8 * hash
			local new_index<const>: *u32 = new_index_address
			local slot<const> = tables.find_hash_node(word_address, tag_address, hash, types.string_tag, *new_index, false)
			if slot < 0 then break end
			local tags<const>: *u8 = tag_address
			local mt<const> = tags[hash + slot]
			if mt == types.nil_tag then break end
			local words<const>: *u32 = word_address
			local mw<const> = words[hash + slot]
			if mt ~= types.table_tag then
				if mt ~= types.closure_tag and mt ~= types.code_tag and mt ~= types.builtin_tag then
					blua32.fault(fault.raised, assignment_to_non_table, cop0.event_cycles)
					return nil, nil
				end
				local word<const>: *u32 = result_cell
				local tag<const>: *u8 = result_cell + layout.value_cell_tag_offset
				local operand<const>: *value = result_cell
				*word, *tag = mw, mt
				local method<const> = *operand
				*word, *tag = record, types.table_tag
				return method, *operand
			end
			visits = visits + 1
			if visits == chain_limit then
				blua32.fault(fault.raised, assignment_chain_exhausted, cop0.event_cycles)
				return nil, nil
			end
			record, extra, selected = mw, 0, tables.unprobed
		end
	end
	if key_fault ~= nil then
		blua32.fault(fault.raised, key_fault, cop0.event_cycles)
	elseif not tables.store_own(record, kt, kw, vt, vw, extra, nil, selected, tables.scheduled_mode) then
		blua32.fault(fault.raised, out_of_memory, cop0.event_cycles)
	end
	return nil, nil
end

return { assign = assign }
