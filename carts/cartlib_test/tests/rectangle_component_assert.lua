local world<const> = require('cartlib/world/world')
local prefab<const> = require('cartlib/world/prefab')
local object_2d<const> = require('cartlib/world/object_2d')
local rectangle<const> = require('cartlib/component/rectangle_component')

return {
	kind = 'unit',
	tests = {
		a_factory_gives_every_object_its_own_rectangle = function()
			prefab.define({ def_id = 'cartlib_test.bar', class = object_2d, components = {
				rectangle.factory({ id_local = 'back', width = 20, height = 6, color = 0xff000000 }),
				rectangle.factory({ id_local = 'bar', width = 18, height = 4, color = 0xff0000ff,
					attachment_affine = { 1, 0, 0, 1, 3, 5 }, order = 7 }),
			} })
			local first<const>, second<const> = world.spawn('cartlib_test.bar', {}), world.spawn('cartlib_test.bar', {})
			first:get_component(rectangle, 'bar').width = 1
			local bar<const> = second:get_component(rectangle, 'bar')
			assert(bar.width == 18 and bar.height == 4 and bar.color == 0xff0000ff and bar.order == 7)
			assert(bar.attachment_ox == 3 and bar.attachment_oy == 5)
			assert(second:get_component(rectangle, 'back').width == 20)
			world.clear()
		end,
	},
}
