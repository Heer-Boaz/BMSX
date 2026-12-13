-- fsm_system.lua
-- Finite-state-machine ECS system.

local fsm_component<const> = require('cartlib/fsm/fsm_component')
local clock<const> = require('cartlib/clock')
local component_work<const> = require('cartlib/world/component_work')
local tick_group<const> = require('cartlib/world/tick_group')

local fsm_system<const> = {}
local gameplay<const> = clock.gameplay
local frame<const> = clock.frame
local gameplay_tick_view<const> = component_work.active_view(fsm_component, clock.gameplay)
local frame_tick_view<const> = component_work.active_view(fsm_component, clock.frame)

function fsm_system.update()
	local components<const> = gameplay_tick_view.components
	for i = 1, #components do
		components[i]:update_clock(gameplay)
	end
end

function fsm_system.update_frame()
	local components<const> = frame_tick_view.components
	for i = 1, #components do
		components[i]:update_clock(frame)
	end
end

fsm_system.gameplay_tick = {
	group = tick_group.gameplay,
	clock_source = clock.gameplay,
	update = fsm_system.update,
}
fsm_system.frame_tick = {
	group = tick_group.gameplay,
	clock_source = clock.frame,
	update = fsm_system.update_frame,
}

return fsm_system
