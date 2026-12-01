module<const>

local address<const> = require('kernel/image_type_address')

struct image_contract_entry
	kind: u32
	name_bytes: u32
	contract_bytes: u32
	owner: u32
end

local padded<const> = function(bytes) return (bytes + 3) & ~3 end

local zero_padding<const> = function(start, bytes)
	local data<const>: *u8 = start
	for index = bytes, padded(bytes) - 1 do if data[index] ~= 0 then return false end end
	return true
end

local ordered<const> = function(a, na, b, nb)
	local left<const>: *u8 = a
	local right<const>: *u8 = b
	local count<const> = na < nb and na or nb
	for index = 0, count - 1 do
		if left[index] ~= right[index] then return left[index] < right[index] end
	end
	return na < nb
end

local find<const> = function(header, kind, name, bytes)
	local image<const>: *immutable_image_operands = header
	local count<const>: *u32 = image.manifest
	local position = image.manifest + 4
	for index = 0, *count - 1 do
		local entry<const>: *image_contract_entry = position
		if entry.kind == kind and entry.name_bytes == bytes and address.equal_bytes(position + 16, name, bytes) then return position end
		position = position + 16 + padded(entry.name_bytes) + padded(entry.contract_bytes)
	end
	return 0
end

local find_type<const> = function(header, name, bytes)
	local image<const>: *immutable_image_operands = header
	local types<const>: *u32 = image.types
	for index = 0, image.type_count - 1 do
		local descriptor<const>: *managed_type_descriptor = types[index]
		local spelling<const>: *u32 = descriptor.name
		if spelling[2] == bytes and address.equal_bytes(descriptor.name + 16, name, bytes) then return types[index] end
	end
	return 0
end

local consume_name<const> = function(position, last, bytes, string)
	local words<const>: *u32 = string
	if bytes < 0 or bytes > last - position or padded(bytes) > last - position
		or bytes ~= words[2] or not address.equal_bytes(position, string + 16, bytes)
		or not zero_padding(position, bytes) then return 0 end
	return position + padded(bytes)
end

local consume_type<const> = function(position, last, type_ref)
	if last - position < 8 then return 0 end
	local reference<const>: *managed_type_reference = type_ref
	local encoded<const>: *u32 = position
	if encoded[0] ~= reference.kind then return 0 end
	local name_bytes<const> = encoded[1]
	position = position + 8
	if reference.detail ~= 0 then
		local nominal<const>: *managed_type_descriptor = reference.detail
		return consume_name(position, last, name_bytes, nominal.name)
	end
	return name_bytes == 0 and position or 0
end

local matches_contract<const> = function(type_id, first, bytes)
	if bytes < 24 then return false end
	local descriptor<const>: *managed_type_descriptor = type_id
	local words<const>: *u32 = first
	if words[0] ~= descriptor.kind or words[1] ~= descriptor.body_bytes or words[2] ~= descriptor.alignment
		or words[3] ~= descriptor.stride or words[4] ~= descriptor.field_count or words[5] ~= descriptor.edge_count then return false end
	local position, last<const> = first + 24, first + bytes
	if descriptor.kind == 2 then
		position = consume_type(position, last, descriptor.element)
		if position == 0 then return false end
	end
	local fields<const>: *managed_field_descriptor = descriptor.fields
	for index = 0, descriptor.field_count - 1 do
		if last - position < 12 then return false end
		local field<const>: *managed_field_descriptor = &fields[index]
		local declaration<const>: *u32 = position
		if declaration[1] ~= field.offset or declaration[2] ~= 0 then return false end
		position = consume_name(position + 12, last, declaration[0], field.name)
		if position == 0 then return false end
		position = consume_type(position, last, field.type_ref)
		if position == 0 then return false end
	end
	local edge_bytes<const> = descriptor.edge_count * 8
	return last - position == edge_bytes and address.equal_bytes(position, descriptor.edges, edge_bytes)
end

local valid<const> = function(header, system, domain)
	local image<const>: *immutable_image_operands = header
	local count<const>: *u32 = image.manifest
	if *count < 0 or *count > (image.manifest_bytes - 4) // 16 then return false end
	local position, last<const> = image.manifest + 4, image.manifest + image.manifest_bytes
	local previous, previous_bytes = 0, 0
	for index = 0, *count - 1 do
		if last - position < 16 then return false end
		local entry<const>: *image_contract_entry = position
		local name_bytes<const>, contract_bytes<const> = entry.name_bytes, entry.contract_bytes
		if name_bytes <= 0 or name_bytes > last - position - 16 or contract_bytes < 0 then return false end
		local name<const> = position + 16
		local contract<const> = name + padded(name_bytes)
		if contract > last or contract_bytes > last - contract or padded(contract_bytes) > last - contract then return false end
		if not zero_padding(name, name_bytes) or not zero_padding(contract, contract_bytes)
			or (previous ~= 0 and not ordered(previous, previous_bytes, name, name_bytes)) then return false end
		local owner = header
		if entry.kind == 3 then
			if entry.owner ~= domain then return false end
		elseif entry.kind == 4 then
			if domain ~= 1 or system == 0 or entry.owner ~= 0 then return false end
			owner = system
		else return false end
		local type_id<const> = find_type(owner, name, name_bytes)
		if type_id == 0 or not matches_contract(type_id, contract, contract_bytes) then return false end
		previous, previous_bytes = name, name_bytes
		position = contract + padded(contract_bytes)
	end
	return position == last
end

return { valid = valid, find = find, find_type = find_type, padded = padded,
	matches_contract = matches_contract,
	internal = { consume_name = consume_name, consume_type = consume_type, zero_padding = zero_padding, ordered = ordered } }
