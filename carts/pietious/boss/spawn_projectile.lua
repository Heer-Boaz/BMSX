local rom<const> = require('bmsx/assets')
local collider_2d_component<const> = require('cartlib/collision/collider_2d_component')
local velocity_component<const> = require('cartlib/physics/velocity_component')
local collision_storage<const> = require('collision_storage')
local prefab<const> = require('cartlib/world/prefab')
local enemy_base<const> = require('enemies/enemy_base')
require('constants')

local spawn_projectile<const> = {}
spawn_projectile.__index = spawn_projectile
setmetatable(spawn_projectile, { __index = enemy_base })

rodata projectile_images: word[] = {
	rom.image_world1_daemon_spawn_cadeau_addr,
	rom.image_world1_daemon_spawn_letter_addr,
	rom.image_world1_daemon_spawn_kruidnoten_addr,
}
local projectile_hit_area<const> = {
	left = 2,
	top = 2,
	right = 14,
	bottom = 14,
}

local new_collider<const> = collider_2d_component.factory({
	geometry_pool = collision_storage.area,
	local_area = projectile_hit_area,
	layer = collision_enemy_layer,
	mask = collision_enemy_mask,
})

function spawn_projectile:ctor()
	local velocity<const> = self:add_component(velocity_component.new(self, self))
	self.sprite_component:set_imgid(projectile_images[math.random(0, #projectile_images - 1)])
	self.sprite_component.flip_h = velocity.speed_x_num < 0
end

function spawn_projectile.choose_drop_type(_self)
	return nil
end

function spawn_projectile.register()
	prefab.define({
		def_id = 'enemy.daemon_spawn',
		class = spawn_projectile,
		components = { new_collider, enemy_base.projectile_boundary },
		defaults = {
			speed_den = 10,
			order = 250,
			damage = 1,
			max_health = 1,
			health = 1,
			dangerous = true,
			direction = 'right',
			enemy_kind = 'daemon_spawn',
		},
	})
end

return spawn_projectile
