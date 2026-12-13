-- The table-presizing, position-passing decoder in cartlib/bin must return
-- exactly what the previous reader-object decoder returned, for every bin
-- payload and metadata block in the cart and system ROMs.
local bin<const> = require('cartlib/bin')

-- Previous decoder (cartlib/bin.lua before the rewrite), verbatim.
local reference<const> = (function()
	local bin<const> = {}
	local read_u32le<const> = require('cartlib/memory').read_u32le
	local decode_float<const> = require('string/float/decode')
	local from_bytes<const> = string.from_bytes
	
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
	
	local new_reader<const> = function(addr, label)
		return {
			pos = addr,
			label = label,
			prop_names = nil,
		}
	end
	
	local read_varuint<const> = function(reader)
		local source: *u8 = reader.pos
		local first<const> = *source
		source = source + 1
		if first < 0x80 then
			reader.pos = source
			return first
		end
		local value = first & 0x7f
		local shift = 7
		for _ = 2, 5 do
			local byte<const> = *source
			source = source + 1
			value = value | ((byte & 0x7f) << shift)
			if (byte & 0x80) == 0 then
				break
			end
			shift = shift + 7
		end
		reader.pos = source
		return value
	end
	
	local read_varint<const> = function(reader)
		local raw<const> = read_varuint(reader)
		local value<const> = raw >> 1
		if (raw & 1) == 0 then
			return value
		end
		return -(value + 1)
	end
	
	local read_string<const> = function(reader)
		local length<const> = read_varuint(reader)
		if length == 0 then
			return ''
		end
		local source<const>: *u8 = reader.pos
		reader.pos = source + length
		return from_bytes(source, length)
	end
	
	local read_prop_names<const> = function(reader)
		local count<const> = read_varuint(reader)
		local names<const> = {}
		for index = 1, count do
			names[index] = read_string(reader)
		end
		return names
	end
	
	local read_binary<const> = function(reader)
		local length<const> = read_varuint(reader)
		local values<const> = {}
		local source: *u8 = reader.pos
		for index = 1, length do
			values[index] = *source
			source = source + 1
		end
		reader.pos = source
		return values
	end
	
	local read_value
	
	local read_int_array<const> = function(reader)
		local count<const> = read_varuint(reader)
		local values<const> = {}
		local source: *u8 = reader.pos
		for index = 1, count do
			local first<const> = *source
			if first < 0x80 then
				local magnitude<const> = first >> 1
				if (first & 1) == 0 then
					values[index] = magnitude
				else
					values[index] = -(magnitude + 1)
				end
				source = source + 1
			else
				reader.pos = source
				values[index] = read_varint(reader)
				source = reader.pos
			end
		end
		reader.pos = source
		return values
	end
	
	local read_array<const> = function(reader)
		local count<const> = read_varuint(reader)
		local values<const> = {}
		local source: *u8 = reader.pos
		for index = 1, count do
			if *source == tag_int then
				local first<const> = source[1]
				if first < 0x80 then
					local magnitude<const> = first >> 1
					if (first & 1) == 0 then
						values[index] = magnitude
					else
						values[index] = -(magnitude + 1)
					end
					source = source + 2
				else
					reader.pos = source + 1
					values[index] = read_varint(reader)
					source = reader.pos
				end
			else
				reader.pos = source
				values[index] = read_value(reader)
				source = reader.pos
			end
		end
		reader.pos = source
		return values
	end
	
	local read_object<const> = function(reader)
		local count<const> = read_varuint(reader)
		local values<const> = {}
		local names<const> = reader.prop_names
		for _ = 1, count do
			local prop_id<const> = read_varuint(reader)
			values[names[prop_id + 1]] = read_value(reader)
		end
		return values
	end
	
	read_value = function(reader)
		local source<const>: *u8 = reader.pos
		local tag<const> = *source
		reader.pos = source + 1
		if tag == tag_int then
			return read_varint(reader)
		elseif tag == tag_int_array then
			return read_int_array(reader)
		elseif tag == tag_arr then
			return read_array(reader)
		elseif tag == tag_obj then
			return read_object(reader)
		elseif tag == tag_str then
			return read_string(reader)
		elseif tag == tag_null then
			return nil
		elseif tag == tag_true then
			return true
		elseif tag == tag_false then
			return false
		elseif tag == tag_f64 then
			local value<const> = decode_float(read_u32le(reader.pos + 4), read_u32le(reader.pos), 8)
			reader.pos = reader.pos + 8
			return value
		elseif tag == tag_ref then
			return { r = read_varuint(reader) }
		elseif tag == tag_bin then
			return read_binary(reader)
		elseif tag == tag_f32 then
			local value<const> = decode_float(read_u32le(reader.pos), 0, 4)
			reader.pos = reader.pos + 4
			return value
		elseif tag == tag_set then
			return read_array(reader)
		else
			error(reader.label .. ' has unsupported bin tag ' .. tostring(tag) .. '.')
		end
	end
	
	function bin.decode(addr, label)
		local reader<const> = new_reader(addr + 1, label)
		reader.prop_names = read_prop_names(reader)
		local value<const> = read_value(reader)
		return value
	end
	
	function bin.decode_with_props(addr, prop_names, label)
		local reader<const> = new_reader(addr, label)
		reader.prop_names = prop_names
		local value<const> = read_value(reader)
		return value
	end
	
	function bin.read_metadata_prop_names(addr)
		local header<const>: *word = addr
		local count<const> = header[2]
		local reader<const> = new_reader(addr + metadata_header_size, 'ROM metadata')
		local names<const> = {}
		for index = 1, count do
			names[index] = read_string(reader)
		end
		return names, reader.pos - addr
	end
	
	return bin
end)()

local same
same = function(left, right, path)
	if type(left) ~= 'table' or type(right) ~= 'table' then
		assert(rawequal(left, right) or (left ~= left and right ~= right),
			path .. ': ' .. tostring(left) .. ' ~= ' .. tostring(right))
		return
	end
	for key, value in pairs(left) do same(value, right[key], path .. '.' .. tostring(key)) end
	for key in pairs(right) do assert(left[key] ~= nil, path .. '.' .. tostring(key) .. ' only in the new result') end
end

local compare<const> = function(path, decode_new, decode_old, ...)
	local new_ok<const>, new_value<const> = pcall(decode_new, ...)
	local old_ok<const>, old_value<const> = pcall(decode_old, ...)
	assert(new_ok == old_ok, path .. ': one decoder failed: ' .. tostring(new_ok and old_value or new_value))
	if new_ok then same(new_value, old_value, path) else assert(new_value == old_value, path .. ': different errors') end
	return new_ok
end

-- TOC layout (cartlib/rom_dir.lua).
local check_rom<const> = function(rom_base)
	local header<const>: *word = rom_base
	local toc_base<const> = rom_base + header[4]
	local metadata_off<const>, metadata_len<const> = header[16], header[17]
	local toc<const>: *word = toc_base
	local count<const> = toc[3]
	local new_names, old_names, payload_off
	if metadata_len ~= 0 then
		new_names, payload_off = bin.read_metadata_prop_names(rom_base + metadata_off)
		local old_payload_off
		old_names, old_payload_off = reference.read_metadata_prop_names(rom_base + metadata_off)
		same(new_names, old_names, 'metadata names')
		assert(payload_off == old_payload_off, 'metadata payload offset')
	end
	local decoded = 0
	for index = 0, count - 1 do
		local entry<const>: *word = toc_base + 48 + index * 84
		local kind<const> = entry[2]
		if (kind == 3 or kind == 8) and entry[10] ~= 0xffffffff and entry[11] > entry[10] then
			if compare('payload ' .. index, bin.decode, reference.decode, rom_base + entry[10], 'payload') then decoded = decoded + 1 end
		end
		local start<const>, finish<const> = entry[13], entry[14]
		if start ~= 0xffffffff and new_names ~= nil and start >= metadata_off + payload_off and finish <= metadata_off + metadata_len then
			if compare('metadata ' .. index, bin.decode_with_props, function(addr, _, label)
				return reference.decode_with_props(addr, old_names, label)
			end, rom_base + start, new_names, 'metadata') then decoded = decoded + 1 end
		end
	end
	return decoded
end

return {
	kind = 'integration',
	tests = {
		bin_decode_equivalence = function(t)
			local decoded<const> = check_rom(0x10000000) + check_rom(0x00000000)
			assert(decoded > 0, 'no bin payload or metadata was decoded')
		end,
	},
}
