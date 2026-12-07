local bin<const> = {}
local read_u32le<const> = require('cartlib/memory').read_u32le
local decode_float<const> = require('string/float/decode')
local from_bytes<const> = string.from_bytes
local create<const> = table.create

local tag_null<const> = 0
local tag_true<const> = 1
local tag_false<const> = 2
local tag_f64<const> = 3
local tag_str<const> = 4
local tag_arr<const> = 5
local tag_ref<const> = 6
local tag_obj<const> = 7
local tag_bin<const> = 8
local tag_int<const> = 9
local tag_f32<const> = 10
local tag_set<const> = 11
local tag_int_array<const> = 12
local metadata_header_size<const> = 12

-- Decoding follows LuaJIT's string.buffer decoder (lj_serialize.c
-- serialize_get), not a stream object:
--  * The read position travels as an argument and a second result, so it
--    stays in a register instead of being a field read and written per byte.
--  * Every array and object carries its element count, so each table is
--    created once at its final size (table.create, like lj_tab_new with
--    narray/nhash) and filling it never rehashes.
--  * Property names are interned once per payload and then referenced by
--    index (like SER_TAG_DICT_STR).
--  * One-byte varints, the common case for counts, property ids and small
--    integers, are decoded inline without a call.
-- The decoder runs to completion without calling guest code, so the names
-- and label of the current payload are plain upvalues.
local names
local label

-- Unsigned LEB128, at most five bytes. Returns the value and the next position.
local read_varuint<const> = function(pos)
	local source<const>: *u8 = pos
	local first<const> = *source
	if first < 0x80 then
		return first, pos + 1
	end
	local value = first & 0x7f
	local shift = 7
	local index = 1
	while true do
		local byte<const> = source[index]
		index = index + 1
		value = value | ((byte & 0x7f) << shift)
		if (byte & 0x80) == 0 or index == 5 then
			break
		end
		shift = shift + 7
	end
	return value, pos + index
end

-- Zigzag: even raw values are non-negative, odd ones negative.
local zigzag<const> = function(raw)
	if (raw & 1) == 0 then
		return raw >> 1
	end
	return -((raw >> 1) + 1)
end

local read_string<const> = function(pos)
	local length<const>, start<const> = read_varuint(pos)
	if length == 0 then
		return '', start
	end
	return from_bytes(start, length), start + length
end

local read_names<const> = function(pos)
	local count<const>, start<const> = read_varuint(pos)
	local out<const> = create(count)
	local cursor = start
	for index = 1, count do
		out[index], cursor = read_string(cursor)
	end
	return out, cursor
end

local read_binary<const> = function(pos)
	local length<const>, start<const> = read_varuint(pos)
	local values<const> = create(length)
	local source<const>: *u8 = start
	for index = 1, length do
		values[index] = source[index - 1]
	end
	return values, start + length
end

local read_value

local read_int_array<const> = function(pos)
	local count<const>, start<const> = read_varuint(pos)
	local values<const> = create(count)
	local cursor = start
	for index = 1, count do
		local source<const>: *u8 = cursor
		local first<const> = *source
		if first < 0x80 then
			values[index] = zigzag(first)
			cursor = cursor + 1
		else
			local raw<const>, next<const> = read_varuint(cursor)
			values[index] = zigzag(raw)
			cursor = next
		end
	end
	return values, cursor
end

local read_array<const> = function(pos)
	local count<const>, start<const> = read_varuint(pos)
	local values<const> = create(count)
	local cursor = start
	for index = 1, count do
		local source<const>: *u8 = cursor
		if *source == tag_int and source[1] < 0x80 then
			values[index] = zigzag(source[1])
			cursor = cursor + 2
		else
			values[index], cursor = read_value(cursor)
		end
	end
	return values, cursor
end

local read_object<const> = function(pos)
	local count<const>, start<const> = read_varuint(pos)
	local values<const> = create(0, count)
	local cursor = start
	for _ = 1, count do
		local source<const>: *u8 = cursor
		local prop_id = *source
		if prop_id < 0x80 then
			cursor = cursor + 1
		else
			prop_id, cursor = read_varuint(cursor)
		end
		values[names[prop_id + 1]], cursor = read_value(cursor)
	end
	return values, cursor
end

read_value = function(pos)
	local source<const>: *u8 = pos
	local tag<const> = *source
	local start<const> = pos + 1
	if tag == tag_int then
		local raw<const>, next<const> = read_varuint(start)
		return zigzag(raw), next
	elseif tag == tag_obj then
		return read_object(start)
	elseif tag == tag_str then
		return read_string(start)
	elseif tag == tag_arr or tag == tag_set then
		return read_array(start)
	elseif tag == tag_int_array then
		return read_int_array(start)
	elseif tag == tag_null then
		return nil, start
	elseif tag == tag_true then
		return true, start
	elseif tag == tag_false then
		return false, start
	elseif tag == tag_f64 then
		return decode_float(read_u32le(start + 4), read_u32le(start), 8), start + 8
	elseif tag == tag_f32 then
		return decode_float(read_u32le(start), 0, 4), start + 4
	elseif tag == tag_ref then
		local ref<const>, next<const> = read_varuint(start)
		return { r = ref }, next
	elseif tag == tag_bin then
		return read_binary(start)
	end
	error(label .. ' has unsupported bin tag ' .. tostring(tag) .. '.')
end

function bin.decode(addr, payload_label)
	label = payload_label
	local payload_names<const>, pos<const> = read_names(addr + 1)
	names = payload_names
	local value<const> = read_value(pos)
	names = nil
	return value
end

function bin.decode_with_props(addr, prop_names, payload_label)
	label = payload_label
	names = prop_names
	local value<const> = read_value(addr)
	names = nil
	return value
end

function bin.read_metadata_prop_names(addr)
	local header<const>: *word = addr
	local count<const> = header[2]
	local out<const> = create(count)
	local cursor = addr + metadata_header_size
	for index = 1, count do
		out[index], cursor = read_string(cursor)
	end
	return out, cursor - addr
end

return bin
