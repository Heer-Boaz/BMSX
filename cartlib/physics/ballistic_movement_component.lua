local base_component<const> = require('cartlib/component/base_component')
local clock<const> = require('cartlib/clock')
local fixed_point_velocity_component<const> = require('cartlib/physics/fixed_point_velocity_component')
local slot_pool<const> = require('cartlib/util/slot_pool')
local velocity<const> = require('cartlib/velocity')

-- Fixed-point velocity plus constant acceleration. It is a distinct scheduled
-- class so constant-velocity actors do not pay acceleration work in their
-- movement loop. Its slot starts with the fixed-point words, so the fixed-point
-- integration reads `slot` the same way for both classes.
struct ballistic_motion
	motion: fixed_point_motion
	acceleration_x: word
	acceleration_y: word
end

local ballistic_movement_component<const> = {}
ballistic_movement_component.__index = ballistic_movement_component
ballistic_movement_component._tick_clocks = clock.gameplay
setmetatable(ballistic_movement_component, { __index = fixed_point_velocity_component })

local motions

function ballistic_movement_component.use_storage(base, slot_count)
	motions = slot_pool.new(base, sizeof(ballistic_motion), slot_count)
end

function ballistic_movement_component.new(owner, configuration, id_local)
	local self<const>, input<const> = base_component.new(owner, configuration)
	setmetatable(self, ballistic_movement_component)
	local slot<const>: *ballistic_motion = slot_pool.acquire(motions)
	fixed_point_velocity_component._initialize(self, input, id_local, slot)
	slot->acceleration_x = input.acceleration_x or 0
	slot->acceleration_y = input.acceleration_y or 0
	return self
end

-- Converts authored acceleration once. Velocity and acceleration then remain
-- signed Q8.8 displacement words for the cart's fixed gameplay cadence.
function ballistic_movement_component.factory(configuration)
	return function(owner)
		return ballistic_movement_component.new(owner, configuration)
	end
end

function ballistic_movement_component:unbind()
	slot_pool.release(motions, self.slot)
	base_component.unbind(self)
end

function ballistic_movement_component:set_acceleration_pixels_per_second_squared(
	acceleration_x,
	acceleration_y
)
	local slot<const>: *ballistic_motion = self.slot
	slot->acceleration_x = velocity.pixels_per_second_squared_to_acceleration_q8(
		acceleration_x
	)
	slot->acceleration_y = velocity.pixels_per_second_squared_to_acceleration_q8(
		acceleration_y
	)
end

return ballistic_movement_component
