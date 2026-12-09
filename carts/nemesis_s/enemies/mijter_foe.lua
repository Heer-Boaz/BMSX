local fsm_component<const> = require('cartlib/fsm/fsm_component')
local fsm_library<const> = require('cartlib/fsm/library')
local prefab<const> = require('cartlib/world/prefab')
local collision_storage<const> = require('collision_storage')
local collider_2d_component<const> = require('cartlib/collision/collider_2d_component')
local fixed_point_velocity_component<const> = require('cartlib/physics/fixed_point_velocity_component')
local world<const> = require('cartlib/world/world')
local enemy<const> = require('enemies/enemy')
local foe<const> = require('enemies/foe')
require('constants')

local mijter_foe<const> = {}
mijter_foe.__index = mijter_foe
setmetatable(mijter_foe, { __index = foe })

local images_by_type<const> = {
	[mijter_foe_type_blue] = {
		neutral = assets_mijter_foe_blue_neutral,
		up = assets_mijter_foe_blue_up,
		down = assets_mijter_foe_blue_down,
	},
	[mijter_foe_type_red] = {
		neutral = assets_mijter_foe_red_neutral,
		up = assets_mijter_foe_red_up,
		down = assets_mijter_foe_red_down,
	},
}

local players_view
local hit_area<const> = {
	left = 2,
	top = 2,
	right = 24,
	bottom = 14,
}

function mijter_foe:ctor()
	-- Only the motion words are used: keep the slot address, not the component.
	self.motion = self:get_component(fixed_point_velocity_component).slot
end

function mijter_foe:onspawn()
	self.images = images_by_type[self.mijter_type]
	self.sprite_component:set_imgid(self.images.neutral)
	if self.mijter_type == mijter_foe_type_red then
		self.drop_definition_id = ids_roodje_def
	end
	local players<const> = players_view.objects
	if #players == 1 then
		self.target = players[1]
	else
		self.target = players[math.random(1, #players)]
	end
	local motion<const>: *fixed_point_motion = self.motion
	motion->velocity_x = mijter_foe_velocity_x_q8
	motion->velocity_y = 0
end

function mijter_foe:update_flying()
	local pose_x<const>, pose_y<const> = self:get_global_position()
	local motion<const>: *fixed_point_motion = self.motion
	local _<const>, target_y<const> = self.target:get_global_position()
	if target_y < pose_y then
		motion->velocity_y = motion->velocity_y - mijter_foe_tracking_acceleration_y_q8
	else
		motion->velocity_y = motion->velocity_y + mijter_foe_tracking_acceleration_y_q8
	end
	local imgid<const> = motion->velocity_y > 0 and self.images.down or self.images.up
	if self.sprite_component.imgid ~= imgid then
		self.sprite_component:set_imgid(imgid)
	end
	if pose_x < -mijter_foe_width
	or pose_x > playfield_width
	or pose_y < -mijter_foe_height
	or pose_y > playfield_height then
		self:mark_for_disposal()
	end
end

function mijter_foe.register()
	players_view = world.active_definition_view(ids_player_def)
	fsm_library.register(ids_mijter_foe_fsm, {
		initial = 'flying',
		states = {
			flying = {
				update = mijter_foe.update_flying,
			},
		},
	})
	prefab.define({
		def_id = ids_mijter_foe_def,
		class = mijter_foe,
		components = {
			collider_2d_component.factory({
				geometry_pool = collision_storage.area, local_area = hit_area,
				layer = collision_enemy_layer, mask = collision_enemy_mask,
			}),
			fixed_point_velocity_component.new,
			fsm_component.factory({ ids_mijter_foe_fsm }),
		},
		defaults = {
			imgid = assets_mijter_foe_blue_neutral,
			order = mijter_foe_draw_z,
			mijter_type = mijter_foe_type_blue,
			max_health = 1,
			small_fry = true,
		},
	})
end

return mijter_foe
