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
	},
}
