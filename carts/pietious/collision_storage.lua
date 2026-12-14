local assets<const> = require('bmsx/assets')
local pool<const> = require('cartlib/collision/geometry_pool')
local collision_2d<const> = require('cartlib/collision/collision_2d')
local sprite_slot_bytes<const> = assets.image_geometry_bytes
local boss_slot_bytes<const> = assets.shape_geometry_bytes

bss sprite_geometry: word[16384]
bss area_geometry: word[4096]
bss boss_geometry: word[4096]
-- GEO overlap passes stage their colliders (24 bytes each) and contacts (36
-- bytes each) here: 32 KiB holds 256 colliders, their layer index and 682 contacts per pass.
bss geo_overlap_workspace: word[8192]
collision_2d.use_workspace(geo_overlap_workspace, 8192 * 4)

return {
	sprite = pool.new(sprite_geometry, sprite_slot_bytes, 65536 // sprite_slot_bytes),
	area = pool.new(area_geometry, 64, 256),
	boss = pool.new(boss_geometry, boss_slot_bytes, 16384 // boss_slot_bytes),
}
