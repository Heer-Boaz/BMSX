local velocity<const> = require('cartlib/velocity')
local ballistic_movement_component<const> = require('cartlib/physics/ballistic_movement_component')
local bouncing_movement_component<const> = require('cartlib/physics/bouncing_movement_component')
local fixed_point_velocity_component<const> = require('cartlib/physics/fixed_point_velocity_component')
local kinematic_movement_component<const> = require('cartlib/physics/kinematic_movement_component')
local velocity_component<const> = require('cartlib/physics/velocity_component')
local clock<const> = require('cartlib/clock')
local component_work<const> = require('cartlib/world/component_work')
local tick_group<const> = require('cartlib/world/tick_group')
local spatial_hierarchy<const> = require('cartlib/world/spatial_hierarchy')

local velocity_system<const> = {}

local horizontal_contacts<const> = kinematic_movement_component.contact_left
	| kinematic_movement_component.contact_right
local vertical_contacts<const> = kinematic_movement_component.contact_up
	| kinematic_movement_component.contact_down
local move_kinematic<const> = kinematic_movement_component.move
local move_velocity<const> = velocity_component.move
-- Object2D.set_global_position; the fixed-point component admits only Object2D owners.
local write_world_origin<const> = spatial_hierarchy.write_world_origin2

local bouncing_component_view<const> = component_work.active_view(bouncing_movement_component, clock.gameplay)
local rational_component_view<const> = component_work.active_view(velocity_component, clock.gameplay)
local fixed_point_component_view<const> = component_work.active_view(fixed_point_velocity_component, clock.gameplay)
local ballistic_component_view<const> = component_work.active_view(ballistic_movement_component, clock.gameplay)

function velocity_system.update()
	local bouncing_components<const> = bouncing_component_view.components
	for index = 1, #bouncing_components do
		local component<const> = bouncing_components[index]
		local velocity_x<const> = component.speed_x_num
		local velocity_y<const> = component.speed_y_num
		local committed<const>, contacts<const> = move_kinematic(component, velocity_x, velocity_y)
		if committed then
			if (contacts & horizontal_contacts) ~= 0 then
				component.speed_x_num = -velocity_x
			end
			if (contacts & vertical_contacts) ~= 0 then
				component.speed_y_num = -velocity_y
			end
		end
	end

	local components<const> = rational_component_view.components
	for index = 1, #components do
		move_velocity(components[index])
	end
end

-- Fixed-point movers advance before their owner logic consumes the new
-- position, matching MovementComponent's tick-before-owner ordering. The
-- established rational projectile lane remains after behaviour evaluation;
-- adding Q8.8 motion must not silently reschedule that existing contract.
function velocity_system.update_fixed_point()
	local fixed_point_components<const> = fixed_point_component_view.components
	for index = 1, #fixed_point_components do
		local component<const> = fixed_point_components[index]
		local motion<const>: *fixed_point_motion = component.slot
		local x<const> = motion->fraction_x + motion->velocity_x
		local y<const> = motion->fraction_y + motion->velocity_y
		local delta_x<const> = x // 0x100
		local delta_y<const> = y // 0x100
		local committed = true
		if delta_x ~= 0 or delta_y ~= 0 then
			local spatial<const> = component.owner
			if spatial._flags ~= 0 then
				spatial_hierarchy.resolve(spatial)
			end
			committed = write_world_origin(spatial, spatial.wox + delta_x, spatial.woy + delta_y)
		end
		if committed then
			motion->fraction_x = x & 0xff
			motion->fraction_y = y & 0xff
			motion->committed = 1
		else
			motion->committed = 0
		end
	end

	local ballistic_components<const> = ballistic_component_view.components
	for index = 1, #ballistic_components do
		local slot<const>: *ballistic_motion = ballistic_components[index].slot
		slot->motion.velocity_x = slot->motion.velocity_x + slot->acceleration_x
		slot->motion.velocity_y = slot->motion.velocity_y + slot->acceleration_y
	end
end

velocity_system.tick = {
	group = tick_group.input,
	clock_source = clock.gameplay,
	update = velocity_system.update,
}
velocity_system.fixed_point_tick = {
	group = tick_group.input,
	clock_source = clock.gameplay,
	update = velocity_system.update_fixed_point,
}

return velocity_system
