module<const>

local tables<const> = require('kernel/table_grow').internal
local types<const> = require('kernel/value_type')
local layout<const> = require('kernel/gc_runtime_layout')
local fault<const> = require('kernel/fault_control')
bss result_cell: pair

-- An own lookup ignores both metamethods and dead keys. The caller has
-- already canonicalized its key, so it can reuse it on inherited lookups.
local read_own<const> = function(record, kt, kw)
	local header<const>: *table_creation_header = record
	local count<const> = header.array_capacity
	local slot, word_base, tag_base
	if kt == types.integer_tag and kw > 0 and kw <= count then
		word_base = header.array_storage
		tag_base = word_base + 4 * count
		slot = kw - 1
	else
		local hash<const> = header.hash_capacity
		if hash == 0 then return 0, types.nil_tag end
		word_base = header.hash_storage
		tag_base = word_base + 8 * hash
		local node<const> = tables.find_hash_node(word_base, tag_base, hash, kt, kw, false)
		if node < 0 then return 0, types.nil_tag end
		slot = hash + node
	end
	local words<const>: *u32 = word_base
	local tags<const>: *u8 = tag_base
	local tag<const> = tags[slot]
	if tag == types.nil_tag then return 0, tag end
	return words[slot], tag
end

local result_pair<const> = function(word, tag)
	local payload<const>: *u32 = result_cell
	local kind<const>: *u32 = result_cell + layout.value_cell_tag_offset
	*payload, *kind = word, tag
	return result_cell
end

local index<const> = function(receiver, kind, key_word, key_tag)
	local head<const>: *root_head_input = layout.ram_base + layout.management_offset + layout.remark_head_offset
	local kw, kt = key_word, key_tag
	local invalid
	if kt <= types.true_tag or kt == types.float_tag then
		kw, kt, invalid = tables.canonical_key(kw, kt)
	end
	for visit = 1, 32 do
		local record = receiver
		if kind ~= types.table_tag then
			if kind ~= types.string_tag or head.string_index_word == 0 then
				blua32.fault(fault.raised, 2)
				return types.nil_pair
			end
			record = head.string_index_word
		end
		if invalid == nil then
			local word<const>, tag<const> = read_own(record, kt, kw)
			if tag ~= types.nil_tag then return result_pair(word, tag) end
		end
		local header<const>: *table_creation_header = record
		if header.metatable == 0 then return types.nil_pair end
		local parent<const>, tag<const> = read_own(header.metatable, types.string_tag, head.index)
		if tag == types.nil_tag then return types.nil_pair end
		if tag == types.closure_tag or tag == types.code_tag then
			local method_cell<const>: *value = result_pair(parent, tag)
			local method<const> = *method_cell
			local subject_cell<const>: *value = result_pair(receiver, kind)
			local subject<const> = *subject_cell
			local key_cell<const>: *value = result_pair(key_word, key_tag)
			local result<const> = method(subject, *key_cell)
			return result_pair(blua32.payload(result), blua32.tag(result))
		end
		if tag ~= types.table_tag and (tag ~= types.string_tag or head.string_index_word == 0) then
			blua32.fault(fault.raised, 2)
			return types.nil_pair
		end
		receiver, kind = parent, tag
	end
	blua32.fault(fault.raised, 5)
	return types.nil_pair
end

return { read_own = read_own, result_pair = result_pair, index = index }
