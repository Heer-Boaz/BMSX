local rom<const> = require('bmsx/assets')
local collision_storage<const> = require('collision_storage')
local collider_2d_component<const> = require('cartlib/collision/collider_2d_component')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local fsm_library<const> = require('cartlib/fsm/library')
local prefab<const> = require('cartlib/world/prefab')
local enemy<const> = require('enemies/enemy')
local stage_scroll_follower_component<const> = require('stage_scroll_follower_component')
require('constants')

local kerk<const> = {}
kerk.__index = kerk
setmetatable(kerk, { __index = enemy })

local hit_area<const> = {
	left = 0,
	top = 109,
	right = 40,
	bottom = 152,
}

function kerk:ctor()
	self.vulnerable = false
end

local define_fsm<const> = function()
	fsm_library.register(ids_kerk_fsm, {
		initial = 'active',
		update = enemy.update_stage_follower,
		states = {
			active = {},
		},
	})
end

local register_definition<const> = function()
	prefab.define({
		def_id = ids_kerk_def,
		class = kerk,
		components = {
			collider_2d_component.factory({
				geometry_pool = collision_storage.area, local_area = hit_area,
				layer = collision_enemy_layer, mask = collision_enemy_mask,
			}),
			stage_scroll_follower_component.new,
			fsm_component.factory({ ids_kerk_fsm }),
		},
		defaults = {
			imgid = rom.image_kerk_addr,
			order = kerk_draw_z,
			max_health = 0,
			small_fry = false,
			stage_scroll_width = kerk_width,
		},
	})
end

function kerk.register()
	define_fsm()
	register_definition()
end

return kerk
