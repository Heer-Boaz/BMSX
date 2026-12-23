local world<const> = require('cartlib/world/world')
local prefab<const> = require('cartlib/world/prefab')
local object_2d<const> = require('cartlib/world/object_2d')

return {
	kind = 'unit',
	tests = {
		placement_in_defaults_names_the_prefab_and_field = function()
			local defined<const>, message<const> = pcall(prefab.define, { def_id = 'cartlib_test.misplaced', class = object_2d,
				defaults = { x = 50 } })
			assert(not defined, 'placement in defaults must be refused')
			assert(string.find(message, '"cartlib_test.misplaced"', 1, true), message)
			assert(string.find(message, '"x"', 1, true), message)
		end,
		placement_next_to_defaults_places_the_object = function()
			prefab.define({ def_id = 'cartlib_test.placed', class = object_2d, x = 50, y = 40, defaults = { health = 3 } })
			local actor<const> = world.spawn('cartlib_test.placed', {})
			assert(actor.ox == 50 and actor.oy == 40 and actor.health == 3)
			world.clear()
		end,
		a_class_without_a_pose_keeps_its_own_x = function()
			prefab.define({ def_id = 'cartlib_test.poseless', defaults = { x = 7 } })
			assert(world.spawn('cartlib_test.poseless', {}).x == 7)
			world.clear()
		end,
	},
}
