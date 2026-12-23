local rom<const> = require('data')
local object_2d<const> = require('cartlib/world/object_2d')
local collider<const> = require('cartlib/collision/collider_2d_component')
local collision<const> = require('cartlib/collision/collision_2d')
local geometry_pool<const> = require('cartlib/collision/geometry_pool')
local sprite<const> = require('cartlib/component/sprite_component')
local sprite_object<const> = require('cartlib/sprite')
local prefab<const> = require('cartlib/world/prefab')
local world<const> = require('cartlib/world/world')

bss geometry: word[32]
bss overlap_workspace: word[32]
collision.use_workspace(overlap_workspace, sizeof(word[32]))
local pool<const> = geometry_pool.new(geometry, 64, 2)
prefab.define({ def_id = 'cartlib_test.flipped_sprite', class = object_2d,
	x = 10, y = 20,
	components = { sprite.factory({ imgid = rom.image_collision_asymmetric }), collider.factory_for_sprite({ geometry_pool = pool, sprite_id_local = 'sprite' }) },
})
prefab.define({ def_id = 'cartlib_test.flip_probe', class = object_2d,
	x = 12.25, y = 20.25,
	components = { collider.factory({ geometry_pool = pool, local_area = { left=0,top=0,right=0.5,bottom=0.5 } }) },
})

local asymmetric<const>: *gx_image = rom.image_collision_asymmetric
prefab.define({ def_id = 'cartlib_test.own_shape', class = sprite_object,
	x = 10, y = 20,
	components = { collider.factory({ geometry_pool = pool, shape_asset = asymmetric.collision }) },
	defaults = { imgid = rom.image_collision_asymmetric },
})
prefab.define({ def_id = 'cartlib_test.own_shape_without_sprite', class = object_2d,
	x = 10, y = 20,
	components = { collider.factory({ geometry_pool = pool, shape_asset = asymmetric.collision }) },
})

return {
	kind = 'unit',
	tests = {
		own_shape_mirrors_with_the_primary_sprite = function()
			local actor<const> = world.spawn('cartlib_test.own_shape', {})
			local probe<const> = world.spawn('cartlib_test.flip_probe', {})
			local body<const>, target<const> = actor:get_component(collider), probe:get_component(collider)
			local visual<const> = actor.sprite_component
			assert(collision.collides(body,target) == nil, 'the unmirrored own shape covers the reflected side')
			visual.flip_h = true
			assert(collision.collides(body,target) ~= nil, 'the own shape did not follow the sprite')
			body:set_local_area(0, 0, 1, 1)
			body:set_shape_asset(asymmetric.collision)
			assert(collision.collides(body,target) ~= nil, 'set_shape_asset dropped the mirroring')
			visual.flip_h, visual.flip_v = false, true
			assert(collision.collides(body,target) == nil, 'the own shape kept a mirroring the sprite left')
			probe:set_global_position(10.25,21.25)
			assert(collision.collides(body,target) ~= nil, 'the own shape did not follow a vertical mirroring')
			world.clear()
		end,
		own_shape_without_a_primary_sprite_stays_unmirrored = function()
			local actor<const> = world.spawn('cartlib_test.own_shape_without_sprite', {})
			local probe<const> = world.spawn('cartlib_test.flip_probe', {})
			local body<const>, target<const> = actor:get_component(collider), probe:get_component(collider)
			assert(collision.collides(body,target) == nil)
			probe:set_global_position(10.25,20.25)
			assert(collision.collides(body,target) ~= nil, 'the own shape lost its unmirrored geometry')
			world.clear()
		end,
		image_reflection_and_world_affine_share_their_real_geometry = function()
			local actor<const> = world.spawn('cartlib_test.flipped_sprite', {})
			local probe<const> = world.spawn('cartlib_test.flip_probe', {})
			local body<const>, target<const> = actor:get_component(collider), probe:get_component(collider)
			local visual<const> = actor:get_component(sprite)
			assert(collision.collides(body,target) == nil, 'original pixels unexpectedly cover the reflected side')
			visual.flip_h = true
			assert(collision.collides(body,target) ~= nil,
				'packed AABB reflection differs from the image pixel-center reflection')
			visual.flip_h, visual.flip_v = false, true
			probe:set_global_position(10.25,21.25)
			assert(collision.collides(body,target) ~= nil, 'vertical image reflection shifted physical geometry')
			visual.flip_h = true
			probe:set_global_position(12.25,21.25)
			assert(collision.collides(body,target) ~= nil, 'combined image reflection shifted physical geometry')
			visual.flip_v = false
			actor:set_transform(-1,0,0,1,25,20)
			probe:set_global_position(22.25,20.25)
			assert(collision.collides(body,target) ~= nil,
				'world reflection did not transform the selected prebuilt image geometry')
			visual:resolve_pose()
			assert(visual.wxx == -1 and visual.wox == 25 and visual.woy == 20)
			visual:set_presentation_origin(2, 3):resolve_pose()
			assert(visual.wox == 23 and visual.woy == 23)
			visual:set_attachment_basis(1, 0, 1, 1):resolve_pose()
			assert(visual.wox == 20 and visual.woy == 23 and visual.wyx == -1)
			visual:set_presentation_basis(2, 0, 0, 2):resolve_pose()
			assert(visual.wxx == -2 and visual.wyx == -2 and visual.wox == 20)
			assert(collision.collides(body,target) ~= nil, 'presentation changed the physical shape')
			actor:set_global_position(30, 40)
			visual:resolve_pose()
			assert(visual.wox == 25 and visual.woy == 43 and visual.wyy == 2)
			world.clear()
		end,
	},
}
