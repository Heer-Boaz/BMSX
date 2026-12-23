module<entry>
local gx_gpu<const> = require('cartlib/gx/gpu')
local gp0<const> = require('cartlib/gx/gp0')
local gx_display<const> = require('cartlib/gx/display')
local gx_upload<const> = require('cartlib/gx/upload')
gx_display.reset_320x240()
local vblank<const> = require('cartlib/gx/vblank')

bss cell_pixels: word[4]

local frame = 0
local cells = 0
local input_control_register<const>: *word = 0x08000064
local framebuffer_size<const> = 320 | (240 << 16)
local background<const> = 0xff07111f
local white<const> = 0xffffffff
local strip_x<const> = 0
local strip_y<const> = 384
local cell_frames<const> = 100
local cell_limit<const> = 16

-- The picture depends on VRAM the cart wrote long ago: every period adds one cell
-- to a texture strip, and no cell is ever written again. A rewind must bring back
-- exactly the cells of its moment.
local upload_cell<const> = function(index)
	local pixels<const>: *word = cell_pixels
	local red<const> = (index * 53 + 40) & 0xff
	local green<const> = (255 - index * 31) & 0xff
	local blue<const> = (index * 97 + 120) & 0xff
	local color<const> = 0xff000000 | (red << 16) | (green << 8) | blue
	pixels[0] = color
	pixels[1] = white
	pixels[2] = white
	pixels[3] = color
	gx_upload.rgba8888_to_direct16_stride(
		cell_pixels, 0, 0, 2,
		strip_x + index * 2, strip_y,
		2, 2)
end

local draw_strip<const> = function()
	gx_gpu.clear_color(0, framebuffer_size, background)
	gx_gpu.draw_direct16_textured_quad_color(
		strip_x, strip_y,
		strip_x, strip_y,
		strip_x + cell_limit * 2, strip_y,
		strip_x, strip_y + 2,
		strip_x + cell_limit * 2, strip_y + 2,
		32, 100,
		288, 100,
		32, 132,
		288, 132,
		white,
		gp0.draw_mode_blend_half)
end

*input_control_register = 0x00000001
vblank.wait()

while true do
	*input_control_register = 0x00000001
	vblank.wait()
	if cells < cell_limit and frame % cell_frames == 0 then
		upload_cell(cells)
		cells = cells + 1
	end
	draw_strip()
	frame = frame + 1
end
