local input_actioneffect_component<const> = require('cartlib/input/actioneffect/actioneffect_component')
local input_system<const> = require('cartlib/input/input_system')
local base_system<const> = require('cartlib/world/base_system')
local clock<const> = require('cartlib/clock')
local tick_group<const> = require('cartlib/world/tick_group')

local input_actioneffect_system<const> = {}
input_actioneffect_system.__index = input_actioneffect_system
setmetatable(input_actioneffect_system, { __index = base_system })
input_actioneffect_system.gameplay_tick = {
	group = tick_group.input,
	priority = 10,
	clock_source = clock.gameplay,
	method = 'update',
	prerequisites = { input_system.gameplay_tick },
}
input_actioneffect_system.frame_tick = {
	group = tick_group.input,
	priority = 10,
	clock_source = clock.frame,
	method = 'update_frame',
	prerequisites = { input_system.frame_tick },
}

local program_key<const> = function(component)
	return component.program.evaluate
end

function input_actioneffect_system.new(world, work)
	local self<const> = setmetatable(
		base_system.new(input_actioneffect_system.gameplay_tick),
		input_actioneffect_system
	)
	self:add_tick_function(input_actioneffect_system.frame_tick)
	self._gameplay_tick_view = work:active_view(input_actioneffect_component, clock.gameplay, program_key)
	self._frame_tick_view = work:active_view(input_actioneffect_component, clock.frame, program_key)
	self.gameplay_frame = 0
	self.frame = 0
	return self
end

function input_actioneffect_system:update()
	local frame<const> = self.gameplay_frame + 1
	self.gameplay_frame = frame
	local view<const> = self._gameplay_tick_view
	local components<const> = view.components
	local ends<const>, programs<const> = view.program_ends, view.programs
	local first = 1
	while first <= #components do
		local last<const> = ends[first]
		programs[first](components, first, last, frame)
		first = last + 1
	end
end

function input_actioneffect_system:update_frame()
	local frame<const> = self.frame + 1
	self.frame = frame
	local view<const> = self._frame_tick_view
	local components<const> = view.components
	local ends<const>, programs<const> = view.program_ends, view.programs
	local first = 1
	while first <= #components do
		local last<const> = ends[first]
		programs[first](components, first, last, frame)
		first = last + 1
	end
end

return input_actioneffect_system
