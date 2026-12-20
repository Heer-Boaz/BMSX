module<entry>
local gx_gpu<const> = require('cartlib/gx/gpu')
local gx_display<const> = require('cartlib/gx/display')
gx_display.reset_320x240()
local vblank<const> = require('cartlib/gx/vblank')
local probe_value<const> = require('value')

local input_control_register<const>: *word = 0x08000064
local framebuffer_size<const> = 320 | (240 << 16)
edit_restart_init_count = 0
edit_restart_new_game_count = 0

local init<const> = function()
	edit_restart_init_count = edit_restart_init_count + 1
	edit_restart_module_probe = probe_value.get()
end

function new_game()
	edit_restart_new_game_count = edit_restart_new_game_count + 1
end

init()
new_game()
*input_control_register = 0x00000001
vblank.wait()

while true do
	-- edit-restart-edit-point
	*input_control_register = 0x00000001
	vblank.wait()
	gx_gpu.clear_color(0, framebuffer_size, 0xff000000)
end
