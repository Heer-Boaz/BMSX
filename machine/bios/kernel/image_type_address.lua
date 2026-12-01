module<const>

local format<const> = require('kernel/image_layout')
local _records<const> = require('kernel/managed_record_layout')
local mask<const> = 0x3fffffff

-- Every metadata pointer is already qualified by the installation owner.
-- Only the image header entry argument is qualified at the call boundary.
local range<const> = function(header, address, bytes, alignment)
	if bytes < 0 or (address & (alignment - 1)) ~= 0
		or (address & 0xc0000000) ~= (header & 0xc0000000) then return false end
	local image<const>: *immutable_image_operands = header
	local first<const> = address & mask
	local base<const> = header & mask
	return first >= base + format.header_bytes and first <= base + image.byte_count
		and bytes <= base + image.byte_count - first
end

local valid_header<const> = function(header, extent, slot)
	local base<const> = slot < 0 and 0 or 0x10000000
	local qualifier<const> = slot < 0 and 0 or 0x40000000 | (slot << 31)
	local offset<const> = (header & mask) - base
	if (header & 0xc0000000) ~= qualifier or (header & 3) ~= 0
		or offset < 0 or extent < format.header_bytes or offset > extent - format.header_bytes then return false end
	local image<const>: *immutable_image_operands = header
	if image.magic ~= format.magic or image.byte_count < format.header_bytes or image.byte_count > extent - offset
		or image.signatures ~= 0 or image.signature_count ~= 0 or image.type_count < 0
		or image.type_count > image.byte_count // 48 then return false end
	if image.type_count == 0 then
		if image.types ~= 0 then return false end
	elseif not range(header, image.types, image.type_count * 4, 4) then return false end
	return image.manifest_bytes >= 4 and range(header, image.manifest, image.manifest_bytes, 4)
end

local utf8<const> = function(address, length)
	local bytes<const>: *u8 = address
	local index = 0
	while index < length do
		local first<const> = bytes[index]
		local count, minimum, maximum = 0, 0x80, 0xbf
		if first < 0x80 then count = 0
		elseif first >= 0xc2 and first <= 0xdf then count = 1
		elseif first >= 0xe0 and first <= 0xef then
			count = 2
			if first == 0xe0 then minimum = 0xa0 elseif first == 0xed then maximum = 0x9f end
		elseif first >= 0xf0 and first <= 0xf4 then
			count = 3
			if first == 0xf0 then minimum = 0x90 elseif first == 0xf4 then maximum = 0x8f end
		else return false end
		if count >= length - index then return false end
		for rest = 1, count do
			local value<const> = bytes[index + rest]
			if value < minimum or value > maximum then return false end
			minimum, maximum = 0x80, 0xbf
		end
		index = index + count + 1
	end
	return true
end

local name_length<const> = function(header, address)
	if not range(header, address, 16, 8) then return -1 end
	local words<const>: *u32 = address
	local length<const> = words[2]
	if words[0] ~= 0x10005 or length <= 0 or not range(header, address, 16 + length, 8)
		or not utf8(address + 16, length) then return -1 end
	return length
end

local equal_bytes<const> = function(a, b, count)
	local left<const>: *u8 = a
	local right<const>: *u8 = b
	for index = 0, count - 1 do if left[index] ~= right[index] then return false end end
	return true
end

local equal_names<const> = function(a, b)
	local left<const>: *u32 = a
	local right<const>: *u32 = b
	return left[2] == right[2] and equal_bytes(a + 16, b + 16, left[2])
end

local index_of<const> = function(header, address)
	local image<const>: *immutable_image_operands = header
	local directory<const>: *u32 = image.types
	for index = 0, image.type_count - 1 do if directory[index] == address then return index end end
	return -1
end

local owner<const> = function(header, system, address)
	if index_of(header, address) >= 0 then return header end
	if system ~= 0 and index_of(system, address) >= 0 then return system end
	return 0
end

return { range = range, valid_header = valid_header, name_length = name_length,
	equal_bytes = equal_bytes, equal_names = equal_names, index_of = index_of, owner = owner,
	internal = { utf8 = utf8 } }
