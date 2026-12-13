local rom<const> = require('bmsx/assets')
rodata flash_frames: word[] = {
	rom.image_schoorsteen_flash_1_addr, rom.image_schoorsteen_flash_2_addr,
}
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local fsm_library<const> = require('cartlib/fsm/library')
local prefab<const> = require('cartlib/world/prefab')
local sprite_animation_component<const> = require('cartlib/component/sprite_animation_component')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local enemy<const> = require('enemies/enemy')
local ground_foe<const> = require('enemies/ground_foe')
local stage_scroll_follower_component<const> = require('stage_scroll_follower_component')
require('constants')

local sneeuwpop<const> = {}
sneeuwpop.__index = sneeuwpop
setmetatable(sneeuwpop, { __index = ground_foe })

local new_flash_animation<const> = sprite_animation_component.factory({
	frames = flash_frames, frame_count = #flash_frames,
	loop = true,
	attachment_affine = { 1, 0, 0, 1, sneeuwpop_flash_offset_x, sneeuwpop_flash_offset_y },
	order = sneeuwpop_draw_z,
	enabled = false,
})

function sneeuwpop:ctor()
	self.flash_animation = self:get_component(sprite_animation_component)
end

function sneeuwpop:update_idle()
	local pose_x<const> = self:get_global_position()
	if pose_x <= 0 then
		return
	end
	return '/ready_to_fire'
end

function sneeuwpop:fire_ray()
	local pose_x<const>, pose_y<const> = self:get_global_position()
	local ray<const> = self.scene:spawn(ids_sneeuwpop_ray_def, { x = pose_x + sneeuwpop_ray_offset_x, y = pose_y + sneeuwpop_ray_offset_y
	})
	ray:on({
		event = 'enemy.ray.finished',
		subscriber = self,
		handler = sneeuwpop.ray_finished,
		once = true,
	})
	self.ray = ray
	self:emit('enemy.ray_fired')
	return '/firing'
end

function sneeuwpop:ray_finished()
	self.ray = nil
	self.state_machines:transition_to('/cooling_down')
end

function sneeuwpop:on_destroyed(projectile)
	local pose_x<const>, pose_y<const> = self:get_global_position()
	self.scene:spawn(ids_destroyed_sneeuwpop_def, {
		x = pose_x, y = pose_y,
		stage = self.stage,
	})
	ground_foe.on_destroyed(self, projectile)
end

local define_fsm<const> = function()
	fsm_library.register(ids_sneeuwpop_fsm, {
		initial = 'idle',
		update = enemy.update_stage_follower,
		states = {
			idle = {
				update = sneeuwpop.update_idle,
			},
			ready_to_fire = {
				entering_state = function(self)
					self.flash_animation:activate()
				end,
				exiting_state = function(self)
					self.flash_animation:deactivate()
				end,
				timelines = {
					ready = {
						def = {
							continuous = true,
							duration_ms = sneeuwpop_ready_ms,
							playback_mode = 'once',
						},
						on_finished = sneeuwpop.fire_ray,
					},
				},
			},
			firing = {},
			cooling_down = {
				timelines = {
					cooldown = {
						def = {
							continuous = true,
							duration_ms = sneeuwpop_cooldown_ms,
							playback_mode = 'once',
						},
						on_finished = '/idle',
					},
				},
			},
		},
	})
end

local register_definition<const> = function()
	prefab.define({
		def_id = ids_sneeuwpop_def,
		class = sneeuwpop,
		components = {
			enemy.collider_factory(rom.collision_shape_sneeuwpop_body_addr),
			new_flash_animation,
			stage_scroll_follower_component.new,
			timeline_component.new,
			fsm_component.factory({ ids_sneeuwpop_fsm }),
		},
		defaults = {
			imgid = rom.image_sneeuwpop_addr,
			order = sneeuwpop_draw_z,
			max_health = sneeuwpop_health,
			small_fry = false,
			stage_scroll_width = sneeuwpop_width,
		},
	})
end

function sneeuwpop.register()
	define_fsm()
	register_definition()
end

return sneeuwpop
