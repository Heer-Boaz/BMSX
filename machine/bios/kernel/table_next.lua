
local tables<const> = require('kernel/table_grow').internal
local types<const> = require('kernel/value_type')
local fault<const> = require('kernel/fault_control')
local layout<const> = require('kernel/gc_runtime_layout')
bss result_cell: value

local slot_value<const> = function(word_address, tag_address, slot)
	local words<const>: *u32 = word_address
	local tags<const>: *u8 = tag_address
	local payload<const>: *u32 = result_cell
	local tag<const>: *u8 = result_cell + layout.value_cell_tag_offset
	local cell<const>: *value = result_cell
	*payload, *tag = words[slot], tags[slot]
	return *cell
end

local advance<const> = function(target, after)
	if blua32.tag(target) ~= types.table_tag then
		blua32.svc_value(fault.raised, 6)
		return nil
	end
	local header<const>: *table_creation_header = blua32.payload(target)
	local array<const>, hash<const> = header.array_capacity, header.hash_capacity
	local hash_words<const>: *u32 = header.hash_storage
	local hash_tags<const>: *u8 = header.hash_storage + 8 * hash
	local pos = 0
	local node = 0
	if after ~= nil then
		local kw<const>, kt<const>, reason<const> = tables.canonical_key(blua32.payload(after), blua32.tag(after))
		if reason ~= nil then
			blua32.svc_value(fault.raised, 11)
			return nil
		end
		if kt == types.integer_tag and kw > 0 and kw <= array then
			pos = kw
		else
			local slot = -1
			if hash ~= 0 then
				slot = tables.find_hash_node(header.hash_storage, header.hash_storage + 8 * hash, hash, kt, kw, true)
			end
			if slot < 0 then
				blua32.svc_value(fault.raised, 11)
				return nil
			end
			pos, node = array, slot + 1
		end
	end
	local words<const>: *u32 = header.array_storage
	local tags<const>: *u8 = header.array_storage + 4 * array
	while pos < array do
		if tags[pos] ~= types.nil_tag then return pos + 1, slot_value(words, tags, pos) end
		pos = pos + 1
	end
	while node < hash do
		if hash_tags[node] ~= types.nil_tag and hash_tags[hash + node] ~= types.nil_tag then
			local key<const> = slot_value(hash_words, hash_tags, node)
			return key, slot_value(hash_words, hash_tags, hash + node)
		end
		node = node + 1
	end
	return nil
end
return advance
