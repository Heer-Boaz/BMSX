local rom<const> = require('data')
local world<const> = require('cartlib/world/world')
local prefab<const> = require('cartlib/world/prefab')
local object_2d<const> = require('cartlib/world/object_2d')
local sprite<const> = require('cartlib/component/sprite_component')
local collider<const> = require('cartlib/collision/collider_2d_component')
local geometry_pool<const> = require('cartlib/collision/geometry_pool')
local screen_edge<const> = require('cartlib/physics/prohibit_leaving_screen_component')

-- `standing` is 5x4 with its pixels in columns 0..1, rows 1..3.
bss geometry: word[16]
local pool<const> = geometry_pool.new(geometry, 64, 1)
prefab.define({ def_id = 'cartlib_test.standing', class = object_2d,
	x = 50, y = 40,
	components = {
		sprite.factory({ imgid = rom.image_standing }),
		collider.factory_for_sprite({ geometry_pool = pool, sprite_id_local = 'sprite', id_local = 'body' }),
		screen_edge.factory({ collider_id_local = 'body', left = 0, top = 0, right = 100, bottom = 80 }),
	},
})

local at<const> = function(visual, x, y, message)
	visual:resolve_pose()
	assert(visual.wox == x and visual.woy == y, message .. ': ' .. visual.wox .. ',' .. visual.woy)
end

return {
	kind = 'unit',
	tests = {
		an_image_stands_on_its_owner_in_every_pose = function()
			local actor<const> = world.spawn('cartlib_test.standing', {})
			local visual<const> = actor:get_component(sprite)
			at(visual, 48, 36, 'pivot')
			visual.flip_h = true
			at(visual, 48, 36, 'mirrored in place')
			visual:set_presentation_origin(1, 2)
			at(visual, 49, 38, 'presentation origin')
			visual:set_presentation_origin(0, 0)
			visual:set_presentation_basis(2, 0, 0, 3)
			at(visual, 46, 28, 'scaled around the pivot')
			visual:set_presentation_basis(1, 0, 0, 1)
			visual:set_imgid(rom.image_collision_tile)
			at(visual, 50, 40, 'an image without a pivot')
			world.clear()
		end,
		the_screen_edge_follows_the_collider = function()
			local actor<const> = world.spawn('cartlib_test.standing', {})
			local edge<const> = actor:get_component(screen_edge)
			edge:resolve_footprint()
			assert(edge._footprint_left == -2 and edge._footprint_right == -1, 'collider span')
			assert(edge._footprint_top == -3 and edge._footprint_bottom == -1, 'collider height')
			actor:get_component(sprite).flip_h = true
			edge:resolve_footprint()
			assert(edge._footprint_left == 1 and edge._footprint_right == 2, 'mirrored collider span')
			world.clear()
		end,
	},
}
