module<const>

local tables<const> = require('kernel/table_grow').internal
local types<const> = require('kernel/value_type')
local layout<const> = require('kernel/gc_runtime_layout')
local fault<const> = require('kernel/fault_control')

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
		if hash == 0 then return nil end
		word_base = header.hash_storage
		tag_base = word_base + 8 * hash
		local node<const> = tables.find_hash_node(word_base, tag_base, hash, kt, kw, false)
		if node < 0 then return nil end
		slot = hash + node
	end
	local words<const>: *u32 = word_base
	local tags<const>: *u8 = tag_base
	local tag<const> = tags[slot]
	if tag == types.nil_tag then return nil end
	return blua32.value_from_words(words[slot], tag)
end

local index<const> = function(subject, key)
	local receiver, kind = blua32.payload(subject), blua32.tag(subject)
	local key_word<const>, key_tag<const> = blua32.payload(key), blua32.tag(key)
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
				return nil
			end
			record = head.string_index_word
		end
		if invalid == nil then
			local value<const> = read_own(record, kt, kw)
			if value ~= nil then return value end
		end
		local header<const>: *table_creation_header = record
		if header.metatable == 0 then return nil end
		local method<const> = read_own(header.metatable, types.string_tag, head.index)
		local parent<const>, tag<const> = blua32.payload(method), blua32.tag(method)
		if tag == types.nil_tag then return nil end
		if tag == types.closure_tag or tag == types.code_tag then
			return (method(subject, key))
		end
		if tag ~= types.table_tag and (tag ~= types.string_tag or head.string_index_word == 0) then
			blua32.fault(fault.raised, 2)
			return nil
		end
		subject, receiver, kind = method, parent, tag
	end
	blua32.fault(fault.raised, 5)
	return nil
end

return { read_own = read_own, index = index }
