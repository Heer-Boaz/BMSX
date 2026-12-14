local rom<const> = require('bmsx/assets')
local collision_storage<const> = require('collision_storage')
local collider_2d_component<const> = require('cartlib/collision/collider_2d_component')
local fixed_point_velocity_component<const> = require('cartlib/physics/fixed_point_velocity_component')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local fsm_library<const> = require('cartlib/fsm/library')
local prefab<const> = require('cartlib/world/prefab')
local world<const> = require('cartlib/world/world')
local enemy<const> = require('enemies/enemy')
local foe<const> = require('enemies/foe')
require('constants')

local noot<const> = {}
noot.__index = noot
setmetatable(noot, { __index = foe })

local colors<const> = {
	0xffffffff,
	0xffff0000,
	0xff00ffff,
	0xff00ff00,
	0xffffbfcc,
	0xffffff00,
	0xffed82ed,
}
local red_color_index<const> = 2
local hit_area<const> = {
	left = 1,
	top = 0,
	right = 8,
	bottom = 8,
}
local roodje_view

function noot:ctor()
	local color_index = math.random(1, #colors)
	if color_index == red_color_index and #roodje_view.objects >= noot_red_pickup_limit then
		color_index = 1
	end
	self.sprite_component.color = colors[color_index]
	if color_index == red_color_index then
		self.drop_definition_id = ids_roodje_def
	end
end

function noot:update_flying()
	local pose_x<const>, pose_y<const> = self:get_global_position()
	if pose_x < -noot_width
	or pose_x > playfield_width
	or pose_y < -noot_height
	or pose_y > playfield_height then
		self:mark_for_disposal()
	end
end

local define_fsm<const> = function()
	fsm_library.register(ids_noot_fsm, {
		initial = 'flying',
		states = {
			flying = {
				update = noot.update_flying,
			},
		},
	})
end

local register_definition<const> = function()
	roodje_view = world.active_definition_view(ids_roodje_def)
	prefab.define({
		def_id = ids_noot_def,
		class = noot,
		components = {
			collider_2d_component.factory({
				geometry_pool = collision_storage.area, local_area = hit_area,
				layer = collision_enemy_layer, mask = collision_enemy_mask,
			}),
			fixed_point_velocity_component.new,
			fsm_component.factory({ ids_noot_fsm }),
		},
		defaults = {
			imgid = rom.image_noot_addr,
			order = noot_draw_z,
			max_health = 1,
			small_fry = true,
		},
	})
end

function noot.register()
	define_fsm()
	register_definition()
end

return noot
