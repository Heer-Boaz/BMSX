-- bt_system.lua
-- Behaviour-tree ECS system.

local bt_component<const> = require('cartlib/behaviour_tree/bt_component')
local clock<const> = require('cartlib/clock')
local component_work<const> = require('cartlib/world/component_work')
local tick_group<const> = require('cartlib/world/tick_group')

local bt_system<const> = {}
local component_view<const> = component_work.active_view(bt_component, clock.gameplay)

function bt_system.update()
	local components<const> = component_view.components
	for i = 1, #components do
		local component<const> = components[i]
		component.evaluate(component.owner, component, component.operand)
	end
end

bt_system.tick = {
	group = tick_group.input,
	clock_source = clock.gameplay,
	update = bt_system.update,
}

return bt_system
