local assets<const> = require('bmsx/assets')
-- Cart-owned retained collision storage. Area/projectile slots are exact
-- four-vertex outputs; packed actor slots use this cart's actual source bound.
local pool<const> = require('cartlib/collision/geometry_pool')
local collision_2d<const> = require('cartlib/collision/collision_2d')
local sprite_shape<const> = require('cartlib/collision/sprite_shape')
local shape<const> = require('cartlib/collision/collision_shape')
require('constants')

local actor_sources<const> = {
	assets.collision_shape_bel_middle_body_addr,
	assets.collision_shape_bel_side_body_addr,
	assets.collision_shape_kadekanon_body_addr,
	assets.collision_shape_moon_down_armor_addr,
	assets.collision_shape_moon_down_core_addr,
	assets.collision_shape_moon_down_left_armor_addr,
	assets.collision_shape_moon_down_left_core_addr,
	assets.collision_shape_moon_down_right_armor_addr,
	assets.collision_shape_moon_down_right_core_addr,
	assets.collision_shape_moon_left_armor_addr,
	assets.collision_shape_moon_left_core_addr,
	assets.collision_shape_moon_right_armor_addr,
	assets.collision_shape_moon_right_core_addr,
	assets.collision_shape_moon_up_armor_addr,
	assets.collision_shape_moon_up_core_addr,
	assets.collision_shape_moon_up_left_armor_addr,
	assets.collision_shape_moon_up_left_core_addr,
	assets.collision_shape_moon_up_right_armor_addr,
	assets.collision_shape_moon_up_right_core_addr,
	assets.collision_shape_rook_generator_body_addr,
	assets.collision_shape_schoorsteen_foe_body_addr,
	assets.collision_shape_sneeuwpop_body_addr,
	assets.collision_shape_sneeuwpop_destroyed_body_addr,
}
local mill_sails<const> = {
	assets.collision_shape_molenslag_s00_wiek_addr,
	assets.collision_shape_molenslag_s01_wiek_addr,
	assets.collision_shape_molenslag_s02_wiek_addr,
	assets.collision_shape_molenslag_s03_wiek_addr,
	assets.collision_shape_molenslag_s04_wiek_addr,
	assets.collision_shape_molenslag_s05_wiek_addr,
	assets.collision_shape_molenslag_s06_wiek_addr,
	assets.collision_shape_molenslag_s07_wiek_addr,
	assets.collision_shape_molenslag_s08_wiek_addr,
	assets.collision_shape_molenslag_s09_wiek_addr,
	assets.collision_shape_molenslag_s10_wiek_addr,
	assets.collision_shape_molenslag_s11_wiek_addr,
	assets.collision_shape_molenslag_s12_wiek_addr,
	assets.collision_shape_molenslag_s13_wiek_addr,
	assets.collision_shape_molenslag_s14_wiek_addr,
	assets.collision_shape_molenslag_s15_wiek_addr,
}
for index = 1, #mill_sails do actor_sources[#actor_sources+1] = mill_sails[index] end
local actor_slot_bytes = 0
for index = 1, #actor_sources do
	local bytes<const> = shape.bind(actor_sources[index]).bytes
	if bytes > actor_slot_bytes then actor_slot_bytes = bytes end
end

local sprite_slot_bytes<const> = sprite_shape.image(assets.image_enemy_bullet_addr).bytes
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
	mill_sails = mill_sails,
	sprite = pool.new(sprite_geometry, sprite_slot_bytes, 16384 // sprite_slot_bytes),
	area = pool.new(area_geometry, 64, 256),
	actor = pool.new(actor_geometry, actor_slot_bytes, 65536 // actor_slot_bytes),
	diagonal = pool.new(diagonal_geometry, diagonal_slot_bytes, 16384 // diagonal_slot_bytes),
}
