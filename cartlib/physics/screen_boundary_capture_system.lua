-- Captures positions before gameplay movement for screen-boundary resolution.

local screen_boundary_component<const> = require('cartlib/physics/screen_boundary_component')
local clock<const> = require('cartlib/clock')
local tick_group<const> = require('cartlib/world/tick_group')
local component_work<const> = require('cartlib/world/component_work')

local screen_boundary_capture_system<const> = {}
local component_view<const> = component_work.active_view(screen_boundary_component)

function screen_boundary_capture_system.update()
	local boundary_components<const> = component_view.components
	for i = 1, #boundary_components do
		local component<const> = boundary_components[i]
		local spatial<const> = component:resolve_footprint()
		component.old_x = spatial.wox
		component.old_y = spatial.woy
		component.old_left = spatial.wox + component._footprint_left
		component.old_top = spatial.woy + component._footprint_top
		component.old_right = spatial.wox + component._footprint_right
		component.old_bottom = spatial.woy + component._footprint_bottom
	end
end

screen_boundary_capture_system.tick = {
	group = tick_group.input,
	clock_source = clock.gameplay,
	update = screen_boundary_capture_system.update,
}

return screen_boundary_capture_system
