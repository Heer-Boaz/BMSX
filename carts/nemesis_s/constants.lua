ids_stage_def = 'nemesis_s.stage'
ids_stage_instance = 'nemesis_s.stage'
ids_stage_fsm = 'nemesis_s.stage.fsm'
ids_player_def = 'nemesis_s.player'
ids_player_fsm = 'nemesis_s.player.fsm'
ids_mijter_foe_def = 'nemesis_s.enemy.mijter_foe'
ids_mijter_foe_fsm = 'nemesis_s.enemy.mijter_foe.fsm'
ids_sint_pop_def = 'nemesis_s.enemy.sint_pop'
ids_schoorsteen_foe_def = 'nemesis_s.enemy.schoorsteen_foe'
ids_schoorsteen_foe_fsm = 'nemesis_s.enemy.schoorsteen_foe.fsm'
ids_schoorsteen_ray_def = 'nemesis_s.enemy.schoorsteen_ray'
ids_schoorsteen_ray_fsm = 'nemesis_s.enemy.schoorsteen_ray.fsm'
ids_rook_generator_def = 'nemesis_s.enemy.rook_generator'
ids_rook_generator_fsm = 'nemesis_s.enemy.rook_generator.fsm'
ids_chimney_wreck_def = 'nemesis_s.scenery.chimney_wreck'
ids_chimney_wreck_fsm = 'nemesis_s.scenery.chimney_wreck.fsm'
ids_rook_def = 'nemesis_s.enemy.rook'
ids_rook_fsm = 'nemesis_s.enemy.rook.fsm'
ids_zak_foe_def = 'nemesis_s.enemy.zak_foe'
ids_zak_foe_fsm = 'nemesis_s.enemy.zak_foe.fsm'
ids_sneeuwpop_def = 'nemesis_s.enemy.sneeuwpop'
ids_sneeuwpop_fsm = 'nemesis_s.enemy.sneeuwpop.fsm'
ids_sneeuwpop_ray_def = 'nemesis_s.enemy.sneeuwpop_ray'
ids_sneeuwpop_ray_fsm = 'nemesis_s.enemy.sneeuwpop_ray.fsm'
ids_destroyed_sneeuwpop_def = 'nemesis_s.enemy.destroyed_sneeuwpop'
ids_destroyed_sneeuwpop_fsm = 'nemesis_s.enemy.destroyed_sneeuwpop.fsm'
ids_havengeschut_def = 'nemesis_s.enemy.havengeschut'
ids_enemy_bullet_def = 'nemesis_s.enemy.bullet'
ids_enemy_bullet_fsm = 'nemesis_s.enemy.bullet.fsm'
ids_kerk_def = 'nemesis_s.enemy.kerk'
ids_kerk_fsm = 'nemesis_s.enemy.kerk.fsm'
ids_bel_def = 'nemesis_s.enemy.bel'
ids_bel_fsm = 'nemesis_s.enemy.bel.fsm'
ids_noot_def = 'nemesis_s.enemy.noot'
ids_noot_fsm = 'nemesis_s.enemy.noot.fsm'
ids_moon_def = 'nemesis_s.enemy.moon'
ids_moon_fsm = 'nemesis_s.enemy.moon.fsm'
ids_moon_death_ray_def = 'nemesis_s.enemy.moon_death_ray'
ids_moon_death_ray_fsm = 'nemesis_s.enemy.moon_death_ray.fsm'
ids_mini_moon_def = 'nemesis_s.enemy.mini_moon'
ids_mini_moon_fsm = 'nemesis_s.enemy.mini_moon.fsm'
ids_moon_small_ray_def = 'nemesis_s.enemy.moon_small_ray'
ids_moon_small_ray_fsm = 'nemesis_s.enemy.moon_small_ray.fsm'
ids_roodje_def = 'nemesis_s.pickup.roodje'
ids_roodje_fsm = 'nemesis_s.pickup.roodje.fsm'
ids_option_pickup_def = 'nemesis_s.pickup.option'
ids_option_pickup_fsm = 'nemesis_s.pickup.option.fsm'
ids_small_explosion_def = 'nemesis_s.effect.small_explosion'
ids_small_explosion_fsm = 'nemesis_s.effect.small_explosion.fsm'
ids_large_explosion_def = 'nemesis_s.effect.large_explosion'
ids_large_explosion_fsm = 'nemesis_s.effect.large_explosion.fsm'

ids_director_def = 'nemesis_s.director'
ids_director_instance = 'nemesis_s.director'
ids_director_fsm = 'nemesis_s.director.fsm'
presentation_width = 256
presentation_height = 192
playfield_width = 256
playfield_height = 176
game_over_curtain_columns = 32
game_over_curtain_tile_width = 8
game_over_blackout_duration_ms = 2000
name_table_weapon_draw_z = 17
player_draw_z = 70
player_width = 16
player_height = 10
-- Nemesis 2 routine A902 scales each signed Q8.8 direction word by E402 + 4.
-- Its half-pixel basis therefore advances 2px plus 0.5px per speed level on
-- each original gameplay update.
player_base_movement_step = 2
player_movement_step_increase = 0.5
player_option_history_count = 32
player_option_history_spacing = 8
player_option_pickup_offset_x = 128
player_option_pickup_speed_x_px_per_second = -25
player_vessel_capacity = 5
player_bullet_movement_speed = 12
player_bullet_spawn_offset_x = 8
-- Name-table projectiles originate eight pixels below the original vessel
-- record. The trimmed vessel image already starts two pixels below that record.
player_bullet_spawn_offset_y = 6
player_bullet_collision_backtrack = 8
-- ABE5 retains the held-fire counter in E437 and admits another complete
-- weapon salvo when that counter reaches fifteen gameplay updates.
player_fire_repeat_updates = 15
player_hitcheck_x = { 4, 8, 14, 4, 8, 8 }

player_hitcheck_y = { 4, 4, 5, 7, 5, 7 }
player_respawn_invulnerability_ms = 2000
player_respawn_blink_ms = 50
player_force_field_strength = 5
player_force_field_hit_standard = 0
player_force_field_hit_overload = 1
player_force_field_animation_frame_ms = 100
player_force_field_offset_y = -2

collision_player_projectile_layer = 1
collision_enemy_layer = 2
collision_player_layer = 4
collision_enemy_projectile_layer = 8
collision_pickup_layer = 16
collision_player_projectile_mask = collision_enemy_layer
collision_enemy_mask = collision_player_projectile_layer | collision_player_layer
collision_player_mask = collision_enemy_layer | collision_enemy_projectile_layer | collision_pickup_layer
collision_enemy_projectile_mask = collision_player_layer
collision_pickup_mask = collision_player_layer

sint_pop_group_up = 0
sint_pop_group_down = 1
sint_pop_group_size = 6
sint_pop_width = 16
sint_pop_flight_approach = 0
sint_pop_flight_vertical = 1
sint_pop_flight_retreat = 2
sint_pop_move_to_player_speed_x_px_per_second = -75
sint_pop_move_vertical_up_speed_y_px_per_second = 75
sint_pop_move_vertical_down_speed_y_px_per_second = -100
sint_pop_move_away_speed_x_px_per_second = 100
sint_pop_vertical_start_x = 144
sint_pop_retreat_start_x = 64
sint_pop_draw_z = 60

mijter_foe_type_blue = 0
mijter_foe_type_red = 1
-- Nemesis 2 Sodom actor 0x09: 0x9B4C initializes raw X velocity; 0x9B62
-- steers raw Y velocity toward the retained player coordinate every update.
mijter_foe_velocity_x_q8 = -0x0300
mijter_foe_tracking_acceleration_y_q8 = 0x0016
mijter_foe_width = 24
mijter_foe_height = 16
mijter_foe_draw_z = 60

schoorsteen_foe_health = 15
schoorsteen_foe_fire_left = -32
schoorsteen_foe_fire_right = 31
schoorsteen_foe_initial_wait_updates = 48
schoorsteen_foe_firing_wait_updates = 10
schoorsteen_foe_cooldown_updates = 32
schoorsteen_foe_width = 32
schoorsteen_foe_height = 24
schoorsteen_foe_draw_z = 50
schoorsteen_ray_tile_size = 8
schoorsteen_ray_offset_y = 4
schoorsteen_ray_initial_tiles = 1
schoorsteen_ray_growth_tiles = 4
schoorsteen_ray_growth_updates = 10
kadekanon_width = 32
kadekanon_height = 24
kadekanon_ray_offset_y = 16

rook_generator_health = 15
rook_generator_initial_wait_updates = 48
rook_generator_opening_updates = 4
rook_generator_spawn_interval_updates = 8
rook_generator_spawn_count = 5
rook_generator_cycle_updates = 97
rook_generator_width = 32
rook_generator_height = 24
rook_generator_draw_z = 50
rook_health = 1
rook_animation_frame_updates = 4
rook_rise_distances = { 84, 72, 60, 48, 36 }
rook_rise_velocity_y_q8 = -0x0300
rook_attack_velocity_x_q8 = 0x0280
rook_tracking_acceleration_y_q8 = 0x0016
rook_width = 16
rook_height = 16
rook_draw_z = 60
rook_spawn_offset_x = (rook_generator_width - rook_width) // 2
rook_spawn_offset_y = -12

zak_foe_health = 1
zak_foe_direction_left = -1
zak_foe_direction_right = 1
zak_foe_prepare_ms = 250
zak_foe_jump_ms = 200
zak_foe_recovery_ms = 40
zak_foe_fire_initial_ms = 1000
zak_foe_fire_min_ms = 500
zak_foe_fire_max_ms = 999
zak_foe_horizontal_speed_px_per_second = 50
zak_foe_initial_vertical_speed_px_per_second = -50
zak_foe_vertical_acceleration_px_per_second_squared = 500
zak_foe_width = 16
zak_foe_draw_z = 60
enemy_bullet_size = 4
enemy_bullet_draw_z = 65

kerk_width = 40
kerk_height = 152
kerk_draw_z = 40
bel_health = 100
bel_wait_ms = 3000
bel_middle_ms = 250
bel_side_ms = 500
bel_ring_count_min = 5
bel_ring_count_max = 9
bel_note_spawn_count_min = 10
bel_note_spawn_count_max = 19
bel_note_spawn_offset_x = -16
bel_note_spawn_offset_y = 8
bel_side_offset_x = 11
bel_side_offset_y = -2
bel_draw_z = 50
noot_velocity_scale_px_per_second = 100
noot_width = 8
noot_height = 8
noot_red_pickup_limit = 3
noot_draw_z = 60
moon_health = 100
moon_width = 64
moon_height = 64
moon_spawn_x = playfield_width + 24
moon_spawn_y = 32
moon_enter_target_x = 176
moon_enter_interval_ticks = 5
moon_mini_spawn_interval_ticks = 10
moon_small_ray_move_interval_ticks = 5
moon_small_ray_flash_ticks = 13
moon_small_ray_volley_interval_ticks = 25
moon_slow_vertical_period_units = 3
moon_slow_vertical_units_per_tick = 2
moon_wait_for_attack_ticks = 25
moon_wait_for_explosion_ticks = 75
moon_wait_for_end_demo_ticks = 125
moon_fly_attack_weight = 7
moon_death_ray_attack_weight = 3
moon_rotation_up = 1
moon_rotation_up_right = 2
moon_rotation_right = 3
moon_rotation_down_right = 4
moon_rotation_down = 5
moon_rotation_down_left = 6
moon_rotation_left = 7
moon_rotation_up_left = 8
moon_vertical_direction_up = -1
moon_vertical_direction_down = 1
moon_core_collider_id = 'core'
moon_armor_collider_id = 'armor'
moon_death_ray_strip_id = 'death_ray_strip'
moon_death_ray_cap_id = 'death_ray_cap'
moon_flash_left_id = 'flash_left'
moon_flash_right_id = 'flash_right'
moon_death_ray_tile_size = 8
moon_death_ray_offset_x = -16
moon_death_ray_offset_y = 16
moon_death_ray_tile_count = (
	playfield_width - moon_width + moon_death_ray_offset_x
) // moon_death_ray_tile_size
moon_death_ray_expansion_updates = moon_death_ray_tile_count - 1
moon_death_ray_hold_updates = 16
moon_death_ray_cycle_ticks = 40
moon_death_ray_move_accumulator_initial = 0xff
moon_death_ray_move_accumulator_step = 0x46
moon_death_ray_move_count_min = 7
moon_death_ray_move_count_max = 10
moon_death_ray_move_pause_ticks = 16
moon_death_ray_move_target_offset_y = moon_height // 2
moon_death_ray_move_top_y = -48
moon_death_ray_move_bottom_y = 96
moon_death_ray_cap_width = 32
moon_death_ray_cap_height = 34
moon_small_ray_tile_size = 8
moon_small_ray_growth_tiles = 2
moon_small_ray_max_steps = 5
moon_small_ray_step_ms = 20
moon_small_ray_speed = 6
mini_moon_health = 1
mini_moon_speed_px_per_second = 50
mini_moon_red_chance_percent = 20
mini_moon_red_pickup_limit = 3
mini_moon_width = 14
mini_moon_height = 16
mini_moon_draw_z = 60
moon_draw_z = 50
roodje_width = 16
roodje_draw_z = 65
explosion_frame_ms = 100
small_explosion_draw_z = 60
large_explosion_draw_z = 50
large_explosion_size = 32

sneeuwpop_health = 30
sneeuwpop_ready_ms = 500
sneeuwpop_cooldown_ms = 1000
sneeuwpop_width = 48
sneeuwpop_draw_z = 50
sneeuwpop_flash_offset_x = -4
sneeuwpop_flash_offset_y = 8
sneeuwpop_ray_offset_x = -4
sneeuwpop_ray_offset_y = 8
sneeuwpop_ray_step_ms = 20
sneeuwpop_ray_tile_size = 8
sneeuwpop_ray_growth_tiles = 3
sneeuwpop_ray_max_steps = 10

weapons_laser = {
	tile_width = 8,
	spawn_offset_x = 16,
	-- The ROM anchors the beam eight pixels below the vessel record. Its visible
	-- pixels begin two rows below that record; this trimmed image begins there.
	spawn_offset_y = 6,
	travel_speed = 32,
	collision_retract_tiles = 4,
	extended_level = 3,
	levels = {
		{ length_tiles = 15, expansion_tiles_per_tick = 4, height = 2, row_step = 1 },
		{ length_tiles = 28, expansion_tiles_per_tick = 4, height = 2, row_step = 1 },
		{ length_tiles = 28, expansion_tiles_per_tick = 5, height = 8, row_step = 8 },
	},
}

weapons_missile_spawn_offset_x = 8
-- The missile sprite begins one pixel below its record, while the trimmed
-- vessel begins two pixels below its own record.
weapons_missile_spawn_offset_y = 7
weapons_missile_despawn_y = 168
weapons_missile_motion_by_level = {
	{
		fall_velocity_x_q8 = 0x0100,
		fall_velocity_y_q8 = 0x0400,
		surface_velocity_x_q8 = 0x0400,
	},
	{
		fall_velocity_x_q8 = 0x0180,
		fall_velocity_y_q8 = 0x0600,
		surface_velocity_x_q8 = 0x0600,
	},
	{
		fall_velocity_x_q8 = 0x0180,
		fall_velocity_y_q8 = 0x0600,
		surface_velocity_x_q8 = 0x0600,
	},
}
weapons_napalm = {
	level = 3,
	blast_width = 24,
	blast_height = 24,
	blast_phase_ticks = 5,
	fragment_lifetime_ticks = 3,
	fragment_offsets = {
		{ x = -8, y = -8 },
		{ x = 8, y = 8 },
		{ x = 8, y = -8 },
		{ x = -8, y = 8 },
	},
}
weapons_uplaser = {
	tile_width = 8,
	movement_speed = 6,
	initial_length_tiles = 2,
	level2_gate_frames = 4,
	level2_growth_tiles = 2,
	level2_edge_growth_tiles = 1,
	level2_left_growth_px = 8,
	-- ADBA passes DE=0800 to B224. As with the ordinary laser, direct pixels
	-- consume the visible vessel origin rather than its two-pixel-higher record.
	spawn_offset_x = 0,
	spawn_offset_y = 6,
}

stage_asset_id = 'nemesis_s_stage'
stage_star_scroll_speed_px_per_second = 31.25
stage_star_blink_frame_ms = 50
stage_star_particle_z = 8

telemetry_enabled = false
telemetry_metric_prefix = 'NEMESIS_S_METRIC'
telemetry_event_prefix = 'NEMESIS_S_EVENT'


ids_kadekanon_def = 'nemesis_s.enemy.kadekanon'
