module<const>

local addresses<const> = require('kernel/image_type_address')
local manifests<const> = require('kernel/image_type_manifest')
local layout<const> = require('kernel/gc_runtime_layout')
local allocator<const> = require('kernel/dlmalloc')

local included<const> = function(header, type_id)
	local descriptor<const>: *managed_type_descriptor = type_id
	local name<const>: *u32 = descriptor.name
	return manifests.find(header, 4, descriptor.name + 16, name[2]) ~= 0
end

local references_bound<const> = function(header, system)
	local image<const>: *immutable_image_operands = header
	local types<const>: *u32 = image.types
	for index = 0, image.type_count - 1 do
		local descriptor<const>: *managed_type_descriptor = types[index]
		local fields<const>: *managed_field_descriptor = descriptor.fields
		local count<const> = descriptor.kind == 2 and 1 or descriptor.field_count
		for field = 0, count - 1 do
			local reference<const>: *managed_type_reference = descriptor.kind == 2 and descriptor.element or fields[field].type_ref
			if reference.detail ~= 0 and addresses.index_of(header, reference.detail) < 0
				and not included(header, reference.detail) then return false end
		end
	end
	return true
end

-- Imports explicitly carry both public roots and the complete private schema
-- closure. Only System export entries make a root public. The scratch marks
-- disappear before admission returns and never change object accounting.
local reachable_imports<const> = function(header, system, scratch)
	local image<const>: *immutable_image_operands = system
	local types<const>: *u32 = image.types
	local marks<const>: *u32 = scratch
	for index = 0, image.type_count - 1 do
		local descriptor<const>: *managed_type_descriptor = types[index]
		local name<const>: *u32 = descriptor.name
		local present<const> = included(header, types[index])
		local public<const> = manifests.find(system, 3, descriptor.name + 16, name[2]) ~= 0
		marks[index] = present and (public and 3 or 1) or 0
	end
	local changed = true
	while changed do
		changed = false
		for index = 0, image.type_count - 1 do
			if marks[index] == 3 then
				marks[index] = 7
				changed = true
				local descriptor<const>: *managed_type_descriptor = types[index]
				local fields<const>: *managed_field_descriptor = descriptor.fields
				local count<const> = descriptor.kind == 2 and 1 or descriptor.field_count
				for field = 0, count - 1 do
					local reference<const>: *managed_type_reference = descriptor.kind == 2 and descriptor.element or fields[field].type_ref
					if reference.detail ~= 0 then
						local target<const> = addresses.index_of(system, reference.detail)
						if target < 0 or marks[target] == 0 then return false end
						if marks[target] == 1 then marks[target] = 3 end
					end
				end
			end
		end
	end
	for index = 0, image.type_count - 1 do if marks[index] == 1 then return false end end
	return true
end

local valid<const> = function(header, system, management)
	if system == 0 then return true end
	if not references_bound(header, system) then return false end
	local source<const>: *immutable_image_operands = system
	if source.type_count == 0 then return true end
	local arena<const> = management + layout.arena_offset
	local offset<const> = allocator.bmsx_dlmalloc_allocate(arena, source.type_count * 4, 0)
	if offset == 0 then return false end
	local result<const> = reachable_imports(header, system, layout.ram_base + offset)
	allocator.bmsx_dlmalloc_free(arena, offset)
	return result
end

return { valid = valid, included = included,
	internal = { references_bound = references_bound, reachable_imports = reachable_imports } }
