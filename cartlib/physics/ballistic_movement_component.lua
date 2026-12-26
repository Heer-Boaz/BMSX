local clock<const> = require('cartlib/clock')
local fixed_point_velocity_component<const> = require('cartlib/physics/fixed_point_velocity_component')
local velocity<const> = require('cartlib/velocity')

-- Fixed-point velocity plus constant acceleration. It is a distinct scheduled
-- class so constant-velocity actors do not pay acceleration work in their
-- movement loop.
local ballistic_movement_component<const> = {}
ballistic_movement_component.__index = ballistic_movement_component
ballistic_movement_component._tick_clocks = clock.gameplay
setmetatable(ballistic_movement_component, { __index = fixed_point_velocity_component })

function ballistic_movement_component.new(owner, configuration, id_local)
	local self<const> = setmetatable(
		fixed_point_velocity_component.new(owner, configuration, id_local),
		ballistic_movement_component
	)
	self.acceleration_x = 0
	self.acceleration_y = 0
	if configuration ~= nil then
		if configuration.acceleration_x ~= nil then self.acceleration_x = configuration.acceleration_x end
		if configuration.acceleration_y ~= nil then self.acceleration_y = configuration.acceleration_y end
	end
	return self
end

-- Converts authored acceleration once. Velocity and acceleration then remain
-- signed Q8.8 displacement words for the cart's fixed gameplay cadence.
function ballistic_movement_component.factory(configuration)
	return function(owner)
		return ballistic_movement_component.new(owner, configuration)
	end
end

-- Each update moves with the velocity that the one before it left, so the first adds nothing yet.
function ballistic_movement_component:travel(updates)
	local gained<const> = updates * (updates - 1) // 2
	return self.fraction_x + self.velocity_x * updates + self.acceleration_x * gained,
		self.fraction_y + self.velocity_y * updates + self.acceleration_y * gained
end

function ballistic_movement_component:set_acceleration_pixels_per_second_squared(
	acceleration_x,
	acceleration_y
)
	self.acceleration_x = velocity.pixels_per_second_squared_to_acceleration_q8(
		acceleration_x
	)
	self.acceleration_y = velocity.pixels_per_second_squared_to_acceleration_q8(
		acceleration_y
	)
end

return ballistic_movement_component
