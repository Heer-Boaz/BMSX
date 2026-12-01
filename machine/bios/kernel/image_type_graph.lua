module<const>

local address<const> = require('kernel/image_type_address')
local layout<const> = require('kernel/gc_runtime_layout')
local allocator<const> = require('kernel/dlmalloc')

-- Iterative DFS uses temporary allocator-owned words, never managed objects or
-- the language call stack. Managed references do not take part in this graph.
local acyclic<const> = function(header, scratch)
	local image<const>: *immutable_image_operands = header
	local count<const> = image.type_count
	local types<const>: *u32 = image.types
	local colors<const>: *u32 = scratch
	local stack<const>: *u32 = scratch + count * 4
	local cursors<const>: *u32 = scratch + count * 8
	for index = 0, count - 1 do colors[index] = 0 end
	for root = 0, count - 1 do
		if colors[root] == 0 then
			local depth = 0
			stack[0], cursors[0], colors[root] = root, 0, 1
			while depth >= 0 do
				local index<const> = stack[depth]
				local descriptor<const>: *managed_type_descriptor = types[index]
				local field_index<const> = cursors[depth]
				local fields_count<const> = descriptor.kind == 2 and 1 or descriptor.field_count
				if field_index == fields_count then
					colors[index] = 2
					depth = depth - 1
				else
					cursors[depth] = field_index + 1
					local fields<const>: *managed_field_descriptor = descriptor.fields
					local reference<const>: *managed_type_reference = descriptor.kind == 2 and descriptor.element or fields[field_index].type_ref
					if reference.kind == 13 then
						local target<const> = address.index_of(header, reference.detail)
						if target >= 0 then
							if colors[target] == 1 then return false end
							if colors[target] == 0 then
								depth = depth + 1
								stack[depth], cursors[depth], colors[target] = target, 0, 1
							end
						end
					end
				end
			end
		end
	end
	return true
end

local valid<const> = function(header, management)
	local image<const>: *immutable_image_operands = header
	if image.type_count == 0 then return true end
	local arena<const> = management + layout.arena_offset
	local offset<const> = allocator.bmsx_dlmalloc_allocate(arena, image.type_count * 12, 0)
	if offset == 0 then return false end
	local result<const> = acyclic(header, layout.ram_base + offset)
	allocator.bmsx_dlmalloc_free(arena, offset)
	return result
end

return { valid = valid, internal = { acyclic = acyclic } }
