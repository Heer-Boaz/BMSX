local input_actioneffect_component<const> = require('cartlib/input/actioneffect/actioneffect_component')
local clock<const> = require('cartlib/clock')
local component_work<const> = require('cartlib/world/component_work')
local tick_group<const> = require('cartlib/world/tick_group')

local input_actioneffect_system<const> = {}

local program_key<const> = function(component)
	return component.program.evaluate
end

local gameplay_tick_view<const> = component_work.active_view(input_actioneffect_component, clock.gameplay, program_key)
local frame_tick_view<const> = component_work.active_view(input_actioneffect_component, clock.frame, program_key)
local gameplay_frame = 0
local frame_count = 0

-- Both ticks consume actions sampled by input_system; the cart lists them
-- after its input ticks.
function input_actioneffect_system.update()
	local frame<const> = gameplay_frame + 1
	gameplay_frame = frame
	local view<const> = gameplay_tick_view
	local components<const> = view.components
	local ends<const>, programs<const> = view.program_ends, view.programs
	local first = 1
	while first <= #components do
		local last<const> = ends[first]
		programs[first](components, first, last, frame)
		first = last + 1
	end
end

function input_actioneffect_system.update_frame()
	local frame<const> = frame_count + 1
	frame_count = frame
	local view<const> = frame_tick_view
	local components<const> = view.components
	local ends<const>, programs<const> = view.program_ends, view.programs
	local first = 1
	while first <= #components do
		local last<const> = ends[first]
		programs[first](components, first, last, frame)
		first = last + 1
	end
end

input_actioneffect_system.gameplay_tick = {
	group = tick_group.input,
	clock_source = clock.gameplay,
	update = input_actioneffect_system.update,
}
input_actioneffect_system.frame_tick = {
	group = tick_group.input,
	clock_source = clock.frame,
	update = input_actioneffect_system.update_frame,
}

return input_actioneffect_system
