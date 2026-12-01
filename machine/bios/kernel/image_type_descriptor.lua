module<const>

local format<const> = require('kernel/managed_record_layout')
local address<const> = require('kernel/image_type_address')

local basic<const> = function(header, type_id)
	if not address.range(header, type_id, 48, 8) then return false end
	local descriptor<const>: *managed_type_descriptor = type_id
	if descriptor.kind ~= format.record_descriptor and descriptor.kind ~= format.array_descriptor
		and descriptor.kind ~= format.inline_descriptor then return false end
	if descriptor.body_bytes < 0 or descriptor.body_bytes > 0x400000
		or (descriptor.alignment ~= 1 and descriptor.alignment ~= 4 and descriptor.alignment ~= 8)
		or descriptor.flags ~= 0 or descriptor.reserved ~= 0
		or descriptor.field_count < 0 or descriptor.edge_count < 0 then return false end
	if descriptor.kind == format.array_descriptor then
		if descriptor.body_bytes ~= format.header_bytes or descriptor.stride < 0 or descriptor.stride > 0x400000
			or descriptor.field_count ~= 0 or not address.range(header, descriptor.element, 8, 4) then return false end
	elseif descriptor.stride ~= 0 or descriptor.element ~= 0 then return false end
	local image<const>: *immutable_image_operands = header
	if descriptor.field_count > image.byte_count // 16 or descriptor.edge_count > image.byte_count // 8 then return false end
	if descriptor.field_count == 0 then
		if descriptor.fields ~= 0 then return false end
	elseif not address.range(header, descriptor.fields, descriptor.field_count * 16, 4) then return false end
	if descriptor.edge_count == 0 then
		if descriptor.edges ~= 0 then return false end
	elseif not address.range(header, descriptor.edges, descriptor.edge_count * 8, 4) then return false end
	return address.name_length(header, descriptor.name) > 0
end

local storage_shape<const> = function(header, system, type_ref)
	if not address.range(header, type_ref, 8, 4) then return -1, 0, 0 end
	local reference<const>: *managed_type_reference = type_ref
	local kind<const> = reference.kind & 0x7fffffff
	if (reference.kind & 0x80000000) ~= 0 and kind ~= 7 and kind ~= 8 and kind ~= 9 and kind ~= 11 and kind ~= 12 then return -1, 0, 0 end
	if kind == 11 or kind == 12 or kind == 13 then
		local source<const> = address.owner(header, system, reference.detail)
		if source == 0 or not basic(source, reference.detail) then return -1, 0, 0 end
		local target<const>: *managed_type_descriptor = reference.detail
		if kind == 11 then
			if target.kind ~= format.record_descriptor then return -1, 0, 0 end
			return 4, 4, 13
		end
		if kind == 12 then
			if target.kind ~= format.array_descriptor then return -1, 0, 0 end
			return 4, 4, 14
		end
		if target.kind ~= format.inline_descriptor then return -1, 0, 0 end
		return target.body_bytes, target.alignment, 0
	end
	if reference.detail ~= 0 then return -1, 0, 0 end
	if kind == 1 or kind == 2 or kind == 3 or kind == 4 then return 4, 4, 0 end
	if kind == 7 then return 4, 4, 5 end
	if kind == 8 then return 4, 4, 6 end
	if kind == 9 then return 4, 4, 9 end
	if kind == 15 then return 8, 8, 255 end
	return -1, 0, 0
end

local matches_edge<const> = function(edges, count, index, offset, kind)
	if index >= count then return false end
	local entry<const>: *u32 = edges + index * 8
	return entry[0] == offset and entry[1] == kind
end

-- Array names describe their concrete element contract. Nominal element
-- spelling is already owner-qualified; a nullable suffix belongs to the
-- element, never to the array descriptor itself.
rodata primitive_spelling: u8[35] = {
	98, 111, 111, 108, -- bool
	105, 51, 50, -- i32
	117, 51, 50, -- u32
	102, 51, 50, -- f32
	115, 116, 114, 105, 110, 103, -- string
	116, 97, 98, 108, 101, -- table
	116, 104, 114, 101, 97, 100, -- thread
	118, 97, 108, 117, 101, -- value
}

local primitive_name<const> = function(kind)
	local first<const> = &primitive_spelling[0]
	if kind == 1 then return first, 4 end
	if kind == 2 then return first + 4, 3 end
	if kind == 3 then return first + 7, 3 end
	if kind == 4 then return first + 10, 3 end
	if kind == 7 then return first + 13, 6 end
	if kind == 8 then return first + 19, 5 end
	if kind == 9 then return first + 24, 6 end
	return first + 30, 5
end

local array_name<const> = function(type_id)
	local descriptor<const>: *managed_type_descriptor = type_id
	local reference<const>: *managed_type_reference = descriptor.element
	local name<const>: *u32 = descriptor.name
	local spelling<const>: *u8 = descriptor.name + 16
	local expected, bytes
	if reference.detail ~= 0 then
		local element<const>: *managed_type_descriptor = reference.detail
		local element_name<const>: *u32 = element.name
		expected, bytes = element.name + 16, element_name[2]
	else
		expected, bytes = primitive_name(reference.kind & 0x7fffffff)
	end
	local nullable<const> = (reference.kind & 0x80000000) ~= 0
	if name[2] ~= 7 + bytes + (nullable and 1 or 0)
		or spelling[0] ~= 97 or spelling[1] ~= 114 or spelling[2] ~= 114
		or spelling[3] ~= 97 or spelling[4] ~= 121 or spelling[5] ~= 60
		or spelling[name[2] - 1] ~= 62 then return false end
	if nullable and spelling[name[2] - 2] ~= 63 then return false end
	return address.equal_bytes(descriptor.name + 22, expected, bytes)
end

local array_valid<const> = function(header, system, type_id)
	local descriptor<const>: *managed_type_descriptor = type_id
	local size<const>, alignment<const>, edge<const> = storage_shape(header, system, descriptor.element)
	if size < 0 or descriptor.alignment ~= alignment or descriptor.stride ~= ((size + alignment - 1) & ~(alignment - 1))
		or not array_name(type_id) then return false end
	if edge ~= 0 then
		return descriptor.edge_count == 1 and matches_edge(descriptor.edges, 1, 0, 0, edge)
	end
	local reference<const>: *managed_type_reference = descriptor.element
	if reference.kind == 13 then
		local child<const>: *managed_type_descriptor = reference.detail
		return descriptor.edge_count == child.edge_count
			and address.equal_bytes(descriptor.edges, child.edges, child.edge_count * 8)
	end
	return descriptor.edge_count == 0
end

local valid<const> = function(header, system, type_id)
	if not basic(header, type_id) then return false end
	local descriptor<const>: *managed_type_descriptor = type_id
	if descriptor.kind == format.array_descriptor then return array_valid(header, system, type_id) end
	local fields<const>: *managed_field_descriptor = descriptor.fields
	local cursor, alignment, edge_index = 0, 1, 0
	for index = 0, descriptor.field_count - 1 do
		local field<const>: *managed_field_descriptor = &fields[index]
		if field.flags ~= 0 or address.name_length(header, field.name) <= 0 then return false end
		for previous = 0, index - 1 do
			if address.equal_names(fields[previous].name, field.name) then return false end
		end
		local size<const>, align<const>, edge<const> = storage_shape(header, system, field.type_ref)
		if size < 0 then return false end
		cursor = (cursor + align - 1) & ~(align - 1)
		if field.offset ~= cursor or size > 0x400000 - cursor then return false end
		if align > alignment then alignment = align end
		if edge ~= 0 then
			if not matches_edge(descriptor.edges, descriptor.edge_count, edge_index, cursor, edge) then return false end
			edge_index = edge_index + 1
		else
			local reference<const>: *managed_type_reference = field.type_ref
			if reference.kind == 13 then
				local child<const>: *managed_type_descriptor = reference.detail
				local edges<const>: *u32 = child.edges
				for child_index = 0, child.edge_count - 1 do
					if not matches_edge(descriptor.edges, descriptor.edge_count, edge_index, cursor + edges[child_index * 2], edges[child_index * 2 + 1]) then return false end
					edge_index = edge_index + 1
				end
			end
		end
		cursor = cursor + size
	end
	local body<const> = descriptor.kind == format.record_descriptor and ((16 + cursor + 7) & ~7)
		or ((cursor + alignment - 1) & ~(alignment - 1))
	return descriptor.body_bytes == body and descriptor.alignment == alignment and descriptor.edge_count == edge_index
end

return { basic = basic, valid = valid, storage_shape = storage_shape, internal = { matches_edge = matches_edge, primitive_name = primitive_name, array_name = array_name, array_valid = array_valid } }
