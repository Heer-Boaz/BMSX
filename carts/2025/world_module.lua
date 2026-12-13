local aem<const> = require('cartlib/aem')
local fsm_system<const> = require('cartlib/fsm/fsm_system')
local input_system<const> = require('cartlib/input/input_system')
local timeline_system<const> = require('cartlib/timeline/timeline_system')

local tick_interval_vblanks<const> = 2

return {
	framebuffer_count = 1,
	gameplay_interval_vblanks = tick_interval_vblanks,
	frame_interval_vblanks = tick_interval_vblanks,
	spaces = { 'main' },
	ticks = {
		input_system.frame_tick,
		input_system.gameplay_tick,
		aem.tick,
		fsm_system.gameplay_tick,
		fsm_system.frame_tick,
		timeline_system.physical_gameplay_tick,
		timeline_system.physical_frame_tick,
		timeline_system.gameplay_tick,
		timeline_system.frame_tick,
	},
}
