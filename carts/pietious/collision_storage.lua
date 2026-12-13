local assets<const> = require('bmsx/assets')
-- Pietious owns bounded retained collision output storage. Source geometry is
-- measured once from this cart's actual ROM bindings, never from live visuals.
local pool<const> = require('cartlib/collision/geometry_pool')
local collision_2d<const> = require('cartlib/collision/collision_2d')
local sprite_shape<const> = require('cartlib/collision/sprite_shape')
local shape<const> = require('cartlib/collision/collision_shape')

rodata sprite_sources: word[] = {
	assets.image_pietolon_stand_r_addr, assets.image_pietolon_walk_r_addr, assets.image_pietolon_jump_r_addr, assets.image_sword_r_addr,
	assets.image_pietolon_hit_r_addr, assets.image_pietolon_slash_r_addr, assets.image_pietolon_jumpslash_r_addr,
	assets.image_pietolon_stairs_up_1_addr, assets.image_pietolon_stairs_up_2_addr,
	assets.image_pietolon_stairs_down_1_addr, assets.image_pietolon_stairs_down_2_addr,
	assets.image_pietolon_pause_seated_addr, assets.image_pietolon_pause_stuck_1_addr, assets.image_pietolon_pause_stuck_2_addr,
	assets.image_pietolon_recover_r_addr, assets.image_pietolon_dying_1_addr, assets.image_pietolon_dying_2_addr,
	assets.image_pietolon_dying_3_addr, assets.image_pietolon_dying_4_addr, assets.image_pietolon_dying_5_addr,
	assets.image_boekfoe_closed_addr, assets.image_boekfoe_open_addr,
	assets.image_boekfoe_paper_addr, assets.image_cloud_1_addr, assets.image_cloud_2_addr, assets.image_crossfoe_addr, assets.image_crossfoe_turned_addr,
	assets.image_marspeinenaardappel_addr, assets.image_meijter_r_addr, assets.image_meijter_dr_addr, assets.image_meijter_up_addr,
	assets.image_muziekfoe_addr, assets.image_muzieknootfoe_addr, assets.image_stafffoe_addr, assets.image_staffspawn_addr, assets.image_vlok_addr,
	assets.image_zakfoe_stand_addr, assets.image_zakfoe_jump_addr, assets.image_zakfoe_recover_addr, assets.image_stone_addr, assets.image_stone_broken_addr,
	assets.image_ammo_addr, assets.image_item_health_addr, assets.image_world_key_addr, assets.image_map_addr, assets.image_halo_addr, assets.image_pepernoot_16_addr,
	assets.image_spyglass_addr, assets.image_item_lamp_addr, assets.image_schoentjes_addr, assets.image_item_greenvase_addr, assets.image_elevator_platform_addr,
}
local sprite_slot_bytes = 0
for index = 0, #sprite_sources - 1 do
	local bytes<const> = sprite_shape.image(sprite_sources[index]).bytes
	if bytes > sprite_slot_bytes then sprite_slot_bytes = bytes end
end
local boss_sources<const> = {
	assets.collision_shape_world1_daemon_walk_1_body_addr,
	assets.collision_shape_world1_daemon_walk_2_body_addr,
	assets.collision_shape_world1_daemon_spawn_prepare_1_body_addr,
	assets.collision_shape_world1_daemon_spawn_prepare_2_body_addr,
	assets.collision_shape_world1_daemon_pounce_prepare_1_body_addr,
	assets.collision_shape_world1_daemon_pounce_prepare_2_body_addr,
	assets.collision_shape_world1_daemon_pounce_body_addr,
}
local boss_slot_bytes = 0
for index = 1, #boss_sources do
	local bytes<const> = shape.bind(boss_sources[index]).bytes
	if bytes > boss_slot_bytes then boss_slot_bytes = bytes end
end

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
