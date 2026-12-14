local collision_shape<const> = {}

struct geo_collision_variant_header
	magic: word
	version: word
	original_offset: word
	fliph_offset: word
	flipv_offset: word
	fliphv_offset: word
	output_bytes: word
	reserved1: word
end

-- Offsets are relative to the variant header, independent of ROM placement.
function collision_shape.select(address, flip_h, flip_v)
	local variants<const>: *geo_collision_variant_header = address
	if flip_h then
		return address + (flip_v and variants.fliphv_offset or variants.fliph_offset)
	end
	return address + (flip_v and variants.flipv_offset or variants.original_offset)
end

function collision_shape.variant_addresses(asset_address)
	local variants<const>: *geo_collision_variant_header = asset_address
	return asset_address + variants->original_offset,
		asset_address + variants->fliph_offset,
		asset_address + variants->flipv_offset,
		asset_address + variants->fliphv_offset
end

return collision_shape
