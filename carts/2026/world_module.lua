local fsm_system<const> = require('cartlib/fsm/fsm_system')
local input_system<const> = require('cartlib/input/input_system')
local session<const> = require('game/session')

return {
	framebuffer_count = 2,
	gameplay_interval_vblanks = 1,
	frame_interval_vblanks = 1,
	spaces = { 'main' },
	ticks = {
		input_system.frame_tick,
		input_system.gameplay_tick,
		session.controls_tick,
		fsm_system.gameplay_tick,
		session.audio_tick,
	},
}
