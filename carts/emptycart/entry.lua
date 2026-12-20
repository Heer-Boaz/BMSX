module<entry>
local gx_gpu<const> = require('cartlib/gx/gpu')
local gx_display<const> = require('cartlib/gx/display')
gx_display.reset_320x240()
local vblank<const> = require('cartlib/gx/vblank')
local inp_ctrl_register<const>: *word = 0x08000064
local framebuffer_size<const> = 320 | (240 << 16)

function new_game()
end

local update_cart<const> = function()
end

local draw_cart<const> = function()
	gx_gpu.clear_color(0, framebuffer_size, 0xff000000)
end

new_game()
*inp_ctrl_register = 0x00000001
vblank.wait()

while true do
	update_cart()
	*inp_ctrl_register = 0x00000001
	vblank.wait()
	draw_cart()
end
