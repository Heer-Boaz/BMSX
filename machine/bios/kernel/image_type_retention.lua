module<const>

local addresses<const> = require('kernel/image_type_address')

local same_range<const> = function(staged, mounted, address, bytes)
	if bytes == 0 then return true end
	local replacement<const>: *immutable_image_operands = staged
	local offset<const> = (address & 0x3fffffff) - (mounted & 0x3fffffff)
	if offset < 116 or bytes < 0 or offset > replacement.byte_count or bytes > replacement.byte_count - offset then return false end
	return (addresses.equal_bytes(address, staged + offset, bytes))
end

local same_name<const> = function(staged, mounted, address)
	local name<const>: *u32 = address
	return (same_range(staged, mounted, address, 16 + name[2]))
end

-- Hot resume keeps exact pointer identities and their complete immutable
-- metadata. Any inability to retain them requires an ordinary restart.
local valid<const> = function(staged, mounted)
	local next<const>: *immutable_image_operands = staged
	local prior<const>: *immutable_image_operands = mounted
	if next.type_count ~= prior.type_count or next.types ~= prior.types
		or next.signatures ~= 0 or next.signature_count ~= 0
		or next.manifest ~= prior.manifest or next.manifest_bytes ~= prior.manifest_bytes then return false end
	if not same_range(staged, mounted, prior.types, prior.type_count * 4)
		or not same_range(staged, mounted, prior.manifest, prior.manifest_bytes) then return false end
	local types<const>: *u32 = prior.types
	for index = 0, prior.type_count - 1 do
		local descriptor<const>: *managed_type_descriptor = types[index]
		if not same_range(staged, mounted, types[index], 48)
			or not same_range(staged, mounted, descriptor.edges, descriptor.edge_count * 8)
			or not same_range(staged, mounted, descriptor.fields, descriptor.field_count * 16)
			or not same_name(staged, mounted, descriptor.name) then return false end
		if descriptor.element ~= 0 and not same_range(staged, mounted, descriptor.element, 8) then return false end
		local fields<const>: *managed_field_descriptor = descriptor.fields
		for field = 0, descriptor.field_count - 1 do
			if not same_range(staged, mounted, fields[field].type_ref, 8)
				or not same_name(staged, mounted, fields[field].name) then return false end
		end
	end
	return true
end

return { valid = valid, internal = { same_range = same_range, same_name = same_name } }
