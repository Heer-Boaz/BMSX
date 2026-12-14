local assets<const> = require('bmsx/assets')
-- Cart-owned retained collision storage. Area/projectile slots are exact
-- four-vertex outputs; packed actor slots use this cart's actual source bound.
local pool<const> = require('cartlib/collision/geometry_pool')
local collision_2d<const> = require('cartlib/collision/collision_2d')
require('constants')
local actor_slot_bytes<const> = assets.shape_geometry_bytes
local sprite_slot_bytes<const> = assets.image_geometry_bytes

bss sprite_geometry: word[4096]
bss area_geometry: word[4096]
bss actor_geometry: word[16384]
local diagonal_slot_bytes<const> = 32 + (sneeuwpop_ray_max_steps - 1) * sneeuwpop_ray_growth_tiles * 64
bss diagonal_geometry: word[4096]
-- GEO overlap passes stage their colliders (24 bytes each) and contacts (36
-- bytes each) here: 32 KiB holds 256 colliders, their layer index and 682 contacts per pass.
bss geo_overlap_workspace: word[8192]
collision_2d.use_workspace(geo_overlap_workspace, 8192 * 4)

return {
	sprite = pool.new(sprite_geometry, sprite_slot_bytes, 16384 // sprite_slot_bytes),
	area = pool.new(area_geometry, 64, 256),
	actor = pool.new(actor_geometry, actor_slot_bytes, 65536 // actor_slot_bytes),
	diagonal = pool.new(diagonal_geometry, diagonal_slot_bytes, 16384 // diagonal_slot_bytes),
}
