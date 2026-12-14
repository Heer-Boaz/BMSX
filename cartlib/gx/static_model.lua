-- Static authored-pose, opaque flat-color/textured unlit rendering. Resource nodes
-- remain immutable mesh attachments; they never become World spatial nodes.
-- Matches toolchain/ts/rompack/model_asset_layout.ts. All offsets are relative
-- to the model resource, including offsets in primitive descriptors.
struct model_asset_header
	rich_offset: word
	rich_length: word
	mesh_directory_offset: word
	mesh_count: word
	primitive_directory_offset: word
	primitive_count: word
	scene_directory_offset: word
	scene_count: word
	part_directory_offset: word
	part_count: word
	material_directory_offset: word
	material_count: word
	default_scene: word
	texture_directory_offset: word
	texture_count: word
end

struct model_mesh
	first_primitive: word
	primitive_count: word
end

struct model_primitive
	positions_offset: word
	position_scalar_count: word
	indices_offset: word
	index_count: word
	index_component_type: word
	material_index: word
	texcoords_offset: word
end

struct model_scene
	first_part: word
	part_count: word
	features: word
end

struct model_part
	node: word
	mesh: word
	xx: f64
	xy: f64
	xz: f64
	yx: f64
	yy: f64
	yz: f64
	zx: f64
	zy: f64
	zz: f64
	ox: f64
	oy: f64
	oz: f64
end

struct model_material
	command: word
	double_sided: word
	texture_index: word
end

struct model_position
	x: f32
	y: f32
	z: f32
end

local static_model<const> = {}
local feature_names<const> = {'base-color textures','non-opaque alpha','vertex colors','morphing','skinning',
	'textures without a packed image of at most 256x256 and UVs within one page'}

function static_model.resolve(id, scene_index)
	local asset<const>: *model_asset_header = id
	if scene_index == nil then scene_index = asset.default_scene end
	if scene_index == 0xffffffff then
		error('static model requires an explicit scene_index when its asset has no default scene')
	end
	if scene_index < 0 or scene_index >= asset.scene_count then
		error('static model scene_index is outside the asset scene directory')
	end
	local source<const>: *model_scene = id + asset.scene_directory_offset + scene_index * sizeof(model_scene)
	local unsupported<const> = source->features & ~1
	if unsupported ~= 0 then
		local names<const> = {}
		for index = 1, #feature_names do
			if (unsupported & (1 << (index-1))) ~= 0 then
				names[#names+1] = feature_names[index]
			end
		end
		error('static-unlit model "' .. id .. '" scene ' .. scene_index .. ' requires ' .. table.concat(names, ', '))
	end
	return source, scene_index
end

return static_model
