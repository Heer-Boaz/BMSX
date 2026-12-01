module<const>

local format<const> = require('kernel/managed_record_layout')
local address<const> = require('kernel/image_type_address')

local basic<const> = function(header, type_id)
	if not address.range(header, type_id, 48, 8) then return false end
	local descriptor<const>: *managed_type_descriptor = type_id
	if descriptor.kind ~= format.record_descriptor and descriptor.kind ~= format.inline_descriptor then return false end
	if descriptor.body_bytes < 0 or descriptor.body_bytes > 0x400000
		or (descriptor.alignment ~= 1 and descriptor.alignment ~= 4 and descriptor.alignment ~= 8)
		or descriptor.stride ~= 0 or descriptor.element ~= 0 or descriptor.flags ~= 0 or descriptor.reserved ~= 0
		or descriptor.field_count < 0 or descriptor.edge_count < 0 then return false end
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
	if (reference.kind & 0x80000000) ~= 0 and kind ~= 7 and kind ~= 8 and kind ~= 9 and kind ~= 11 then return -1, 0, 0 end
	if kind == 11 or kind == 13 then
		local source<const> = address.owner(header, system, reference.detail)
		if source == 0 or not basic(source, reference.detail) then return -1, 0, 0 end
		local target<const>: *managed_type_descriptor = reference.detail
		if kind == 11 then
			if target.kind ~= format.record_descriptor then return -1, 0, 0 end
			return 4, 4, 13
		end
		if target.kind ~= format.inline_descriptor then return -1, 0, 0 end
		return target.body_bytes, target.alignment, 0
	end
	if reference.detail ~= 0 then return -1, 0, 0 end
	if kind == 1 or kind == 2 or kind == 4 then return 4, 4, 0 end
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

local valid<const> = function(header, system, type_id)
	if not basic(header, type_id) then return false end
	local descriptor<const>: *managed_type_descriptor = type_id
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

return { basic = basic, valid = valid, storage_shape = storage_shape, internal = { matches_edge = matches_edge } }
