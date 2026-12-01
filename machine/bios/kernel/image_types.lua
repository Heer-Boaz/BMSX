module<const>

local addresses<const> = require('kernel/image_type_address')
local descriptors<const> = require('kernel/image_type_descriptor')
local graph<const> = require('kernel/image_type_graph')
local manifests<const> = require('kernel/image_type_manifest')
local imports<const> = require('kernel/image_imports')

local valid<const> = function(header, extent, slot, system_bytes, management)
	if not addresses.valid_header(header, extent, slot) then return false end
	local system = 0
	if slot >= 0 then
		local boot_image<const>: *u32 = 32
		system = *boot_image
		if not addresses.valid_header(system, system_bytes, -1) then return false end
	end
	local image<const>: *immutable_image_operands = header
	local types<const>: *u32 = image.types
	for index = 0, image.type_count - 1 do
		if not descriptors.basic(header, types[index]) then return false end
	end
	for index = 0, image.type_count - 1 do
		local descriptor<const>: *managed_type_descriptor = types[index]
		for previous = 0, index - 1 do
			local prior<const>: *managed_type_descriptor = types[previous]
			if types[previous] == types[index] or addresses.equal_names(prior.name, descriptor.name) then return false end
		end
		if not descriptors.valid(header, system, types[index]) then return false end
	end
	if not graph.valid(header, management) or not manifests.valid(header, system, slot < 0 and 0 or 1)
		or not imports.valid(header, system, management) then return false end
	-- Descriptor constants are address facts, never a boxed Record value.
	local constants<const>: *u32 = image.constants | (slot < 0 and 0 or 0x40000000 | (slot << 31))
	for index = 0, image.constants_count - 1 do
		if constants[index * 2 + 1] == 13 then
			local type_id<const> = constants[index * 2]
			local owner<const> = addresses.owner(header, system, type_id)
			if owner == 0 or (owner ~= header and not imports.included(header, type_id)) then return false end
		end
	end
	return true
end

return { valid = valid }
