local actioneffect_component<const> = require('cartlib/actioneffects/actioneffect_component')
local clock<const> = require('cartlib/clock')
local component_work<const> = require('cartlib/world/component_work')
local tick_group<const> = require('cartlib/world/tick_group')

local actioneffect_system<const> = {}
local component_view<const> = component_work.active_view(actioneffect_component, clock.gameplay)

function actioneffect_system.update()
	local components<const> = component_view.components
	for index = 1, #components do
		components[index]:tick_periodic()
	end
end

actioneffect_system.tick = {
	group = tick_group.gameplay,
	clock_source = clock.gameplay,
	update = actioneffect_system.update,
}

return actioneffect_system
