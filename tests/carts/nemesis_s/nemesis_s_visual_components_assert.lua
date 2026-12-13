local is_component_instance<const> = require('cartlib/component/component_class').is_instance
local collision<const> = require('cartlib/collision/collision_2d')
local fixture<const> = require('tests/carts/nemesis_s/fixture')
local test<const> = {}
local clock<const> = require('cartlib/clock')

local sprite_animation_component<const> = require('cartlib/component/sprite_animation_component')

local sprite_component<const> = require('cartlib/component/sprite_component')

local tile_strip_component<const> = require('cartlib/component/tile_strip_component')

local registry<const> = require('cartlib/registry')

local assets<const> = require('bmsx/assets')

local world<const> = require('cartlib/world/world')

require('constants')

local selected_apu_source<const>: *word = 0x0800018c

local ray_audio_source<const> = assets.audio_nemesis2_foe_laser_addr

return {
	kind = 'integration',
	tests = {
		visual_components = function(t)
			local director<const>, stage<const>, player<const> = fixture.start_game(t)
			-- Start outside the running tick so this update cannot already advance the flash.
			t:at_boundary(world.request_mutation_boundary(), 30)

			do
				stage.actor_cue_index = stage.actor_cue_count
				local snowman<const> = registry:get('nemesis_s.director').gameplay:spawn(ids_sneeuwpop_def, {
					stage = stage,
					x = 100, y = 48,
				})
				local animation<const> = snowman:get_component(sprite_animation_component)
				assert(not animation.enabled,
				'the dormant flash animation entered retained render or tick storage')
				snowman.state_machines:transition_to('/ready_to_fire')
				assert(animation.enabled and animation.frame_index == 1 and animation.frame_count == 2
					and animation.imgid == assets.image_schoorsteen_flash_1_addr,
				'flash activation did not restart and admit its animated sprite')
				test.snowman = snowman
				test.animation = animation
				test.gameplay_time_ms = world.gameplay_time_ms()
				t:wait_ticks(1)
			end
			do
				t:wait_until('flash gameplay update', function() return world.gameplay_time_ms() ~= test.gameplay_time_ms end, 120)
				t:at_boundary(world.request_mutation_boundary(), 30)
				assert(test.animation.frame_index == 2 and test.animation.imgid == assets.image_schoorsteen_flash_2_addr,
				'the retained sprite-animation lane did not advance one frame')
				test.snowman.state_machines:transition_to('/firing')
				assert(not test.animation.enabled,
				'leaving the flash state did not retire its visual and tick work')
				test.snowman:fire_ray()
				assert(*selected_apu_source == ray_audio_source,
				'Sneeuwpop firing did not emit its XNA ray cue')
				local ray<const> = test.snowman.ray
				local strip<const> = ray:get_component(tile_strip_component)
				assert(ray.top_y == nil,
				'the ray still shadows derived strip geometry on its world object')
				ray:apply_expansion_frame(sneeuwpop_ray_max_steps - 1)
				local x<const> = ray.ox
				local y<const> = ray.oy
				local first_tile<const> = strip.first_tile
				local dx<const>, dy<const> = x - player.ox, y - player.oy
				assert(collision.collides(player.body_collider, ray.ray_collider, dx, dy) ~= nil,
				'the expanded ray missed its first tile')
				ray:apply_contraction_frame(1)
				assert(collision.collides(player.body_collider, ray.ray_collider, dx, dy) == nil,
				'the contracted ray retained its old collision geometry')
				assert(strip.first_tile == first_tile + sneeuwpop_ray_growth_tiles,
				'ray contraction did not trim its retained tile range')
				assert(ray.ox == x and ray.oy == y,
				'ray contraction mutated world position to encode visual geometry')
				local rook<const> = registry:get('nemesis_s.director').gameplay:spawn(ids_rook_def, {
					stage = stage,
					rise_distance = 0,
					x = 240, y = 112,
				})
				local rook_animation<const> = rook:get_component(sprite_animation_component)
				local rook_sprites = 0
				for index = 1, #rook._components do
					if is_component_instance(rook._components[index], sprite_component) then
						rook_sprites = rook_sprites + 1
					end
				end
				assert(rook.sprite_component == rook_animation and rook_sprites == 1,
				'Rook retained a shadow base sprite beside its primary animation')
				assert(rook_animation.frame_duration_ms
				== rook_animation_frame_updates * clock.gameplay_delta_milliseconds(),
				'Rook animation changed from its four-update actor cadence')
				assert(rook.motion.velocity_x == 0
				and rook.motion.velocity_y == rook_rise_velocity_y_q8,
				'Rook admission lost its raw Nemesis 2 rise velocity')
				local player<const> = registry:get('nemesis_s.player.1')
				local player_x<const> = player.ox
				local player_y<const> = player.oy
				player:set_global_position(rook.ox - 1, player_y)
				rook:update_leaving_chimney()
				assert(rook.motion.velocity_x == -rook_attack_velocity_x_q8
				and rook.motion.velocity_y == 0
				and not rook.stage_scroll_follower.enabled,
				'Rook launch lost its raw horizontal velocity or stage detachment')
				player:set_global_position(player.ox, rook.oy - 1)
				rook:update_attacking_player()
				assert(rook.motion.velocity_y == -rook_tracking_acceleration_y_q8,
				'Rook did not accelerate upward toward its retained target')
				player:set_global_position(player.ox, rook.oy + 1)
				rook:update_attacking_player()
				assert(rook.motion.velocity_y == 0,
				'Rook did not add the raw downward tracking acceleration')
				player:set_global_position(player_x, player_y)
			end
		end,
	},
}
