local ballistic<const> = require('cartlib/physics/ballistic_movement_component')
local fixed_point<const> = require('cartlib/physics/fixed_point_velocity_component')
local velocity<const> = require('cartlib/physics/velocity_component')
local velocity_system<const> = require('cartlib/physics/velocity_system')
local prefab<const> = require('cartlib/world/prefab')
local world<const> = require('cartlib/world/world')
local object_2d<const> = require('cartlib/world/object_2d')

local define<const> = function(def_id, class, configuration)
	prefab.define({ def_id = def_id, class = object_2d, components = { class.factory(configuration) } })
end
-- Every remainder and every direction, with a start between two pixels.
define('cartlib_test.whole', velocity, { speed_x_num = 3, speed_y_num = -2 })
define('cartlib_test.thirds', velocity, { speed_x_num = 5, speed_y_num = -4, speed_den = 3, speed_accum_x = -2, speed_accum_y = 1 })
define('cartlib_test.glider', fixed_point, { velocity_x = 0x155, velocity_y = -0x9b, fraction_x = 0xc0, fraction_y = 0x11 })
define('cartlib_test.grenade', ballistic, { velocity_x = -0x133, velocity_y = -0x3c5, acceleration_y = 0x2d, fraction_y = 0x80 })

return { kind = 'unit', tests = {
	it_comes_where_it_was_said_to_come = function()
		require('cartlib/gx/display').reset_320x240()
		world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1, frame_interval_vblanks = 1,
			ticks = {}, spaces = { 'sky' } })
		world.start()
		for _, mover in ipairs({
			{ 'cartlib_test.whole', velocity, velocity_system.update },
			{ 'cartlib_test.thirds', velocity, velocity_system.update },
			{ 'cartlib_test.glider', fixed_point, velocity_system.update_fixed_point },
			{ 'cartlib_test.grenade', ballistic, velocity_system.update_fixed_point },
		}) do
			local object<const> = world.spawn(mover[1], { x = 100, y = 90 })
			local movement<const>, expected<const> = object:get_component(mover[2]), {}
			for updates = 0, 60 do expected[updates] = { movement:position_after(updates) } end
			for updates = 0, 60 do
				local x<const>, y<const> = object:get_global_position()
				assert(x == expected[updates][1] and y == expected[updates][2],
					mover[1] .. ' after ' .. updates .. ': ' .. x .. ', ' .. y .. ' and not ' .. expected[updates][1] .. ', ' .. expected[updates][2])
				mover[3]()
			end
			object:mark_for_disposal()
		end
		world.clear()
	end,
} }
