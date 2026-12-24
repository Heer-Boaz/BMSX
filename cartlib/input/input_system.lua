-- Player-input clock owner. The frame tick reads the snapshot the ICU latched at
-- the last VBlank; the gameplay tick advances only that action-evaluation
-- boundary. Carts consume explicitly clock-bound actions.

local input<const> = require('cartlib/input/input')
local clock<const> = require('cartlib/clock')
local tick_group<const> = require('cartlib/world/tick_group')

local input_system<const> = {}

function input_system.update_frame()
	input.advance_frame()
end

function input_system.update_gameplay()
	input.advance_gameplay()
end

-- The frame tick samples before the gameplay tick and before every consumer
-- of either clock's actions; the cart lists them first in the input group.
input_system.frame_tick = {
	group = tick_group.input,
	clock_source = clock.frame,
	update = input_system.update_frame,
}
input_system.gameplay_tick = {
	group = tick_group.input,
	clock_source = clock.gameplay,
	update = input_system.update_gameplay,
	on_clock_resumed = input.synchronize_gameplay_clock,
}

return input_system
