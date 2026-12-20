module<entry>
local gx_gpu<const> = require('cartlib/gx/gpu')
local gx_display<const> = require('cartlib/gx/display')
gx_display.reset_320x240()
local irq_module<const> = require('cartlib/irq')
local probe_value<const> = require('value')

local irq_mask_register<const>: *word = 0x08000008
local input_control_register<const>: *word = 0x08000064
local irq_vblank<const> = 0x0004
local framebuffer_size<const> = 320 | (240 << 16)
local vblank_count = 0
edit_restart_init_count = 0
edit_restart_new_game_count = 0

local init<const> = function()
	edit_restart_init_count = edit_restart_init_count + 1
	edit_restart_module_probe = probe_value.get()
	irq_module.register(irq_vblank, function()
		vblank_count = vblank_count + 1
	end)
end

function new_game()
	edit_restart_new_game_count = edit_restart_new_game_count + 1
end

local wait_vblank<const> = function()
	repeat
		await interrupt
	until vblank_count ~= 0
	vblank_count = vblank_count - 1
end

init()
*irq_mask_register = irq_vblank
new_game()
*input_control_register = 0x00000001
wait_vblank()

while true do
	-- edit-restart-edit-point
	*input_control_register = 0x00000001
	wait_vblank()
	gx_gpu.clear_color(0, framebuffer_size, 0xff000000)
end
