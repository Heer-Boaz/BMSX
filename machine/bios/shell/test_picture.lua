-- The test pictures of the boot screen, each drawn by another part of the GPU. The terminal
-- sets the mask bit under its text, and the pictures leave masked pixels alone, so the panel
-- stays readable without being drawn again.
local assets<const> = require('system_assets')
local layout<const> = require('tty/layout')

local test_picture<const> = {}
local gp0<const>: *word = 0x0801023c
local gp1<const>: *word = 0x08010240

local gp0_textured_quad<const> = 0x2c000000
local gp0_raw_textured_quad<const> = 0x2d000000
local gp0_gouraud_triangle<const> = 0x30000000
local gp0_gouraud_quad<const> = 0x38000000
local gp0_blended_gouraud_quad<const> = 0x3a000000
local gp0_line<const> = 0x40000000
local gp0_gouraud_line<const> = 0x50000000
local gp0_rectangle<const> = 0x60000000
local gp0_square_1<const> = 0x68000000
local gp0_square_8<const> = 0x70000000
local gp0_square_16<const> = 0x78000000
local gp0_vram_to_cpu<const> = 0xc0000000
local gp0_draw_mode<const> = 0xe1000000
local gp0_mask_bit_mode<const> = 0xe6000000
local status_readback_ready<const> = 0x08000000
local draw_mode_dither<const> = 0x0200
local texture_page_direct16<const> = 0x0100
local mask_keep_masked<const> = 2
local hash_seed<const> = 0x811c9dc5
local hash_prime<const> = 0x01000193

local width<const> = layout.width
local height<const> = layout.height
-- The panel for the text, in terminal cells and in pixels.
local panel_column<const> = 18
local panel_row<const> = 12
local panel_columns<const> = 44
local panel_rows<const> = 16
local panel_left<const> = panel_column * layout.cell_width
local panel_top<const> = panel_row * layout.cell_height
local panel_right<const> = panel_left + panel_columns * layout.cell_width
local panel_bottom<const> = panel_top + panel_rows * layout.cell_height

-- Colours are BGR words.
rodata bar_colors: word[8] = {
	0x00c0c0c0, 0x0000c0c0, 0x00c0c000, 0x0000c000,
	0x00c000c0, 0x000000c0, 0x00c00000, 0x00000000,
}
rodata ramp_colors: word[4] = { 0x000000ff, 0x0000ff00, 0x00ff0000, 0x00ffffff }
rodata texture_colors: word[5] = { 0x00808080, 0x00208080, 0x00808020, 0x00802080, 0x00208020 }

-- The picture around the panel: left, top, right, bottom.
rodata border: u16[16] = {
	0, 0, width, panel_top,
	0, panel_top, panel_left, panel_bottom,
	panel_right, panel_top, width, panel_bottom,
	0, panel_bottom, width, height,
}

local xy<const> = function(x, y)
	return x | (y << 16)
end

local rectangle<const> = function(command, left, top, right, bottom)
	*gp0 = command
	*gp0 = xy(left, top)
	*gp0 = xy(right - left, bottom - top)
end

local line<const> = function(color, x0, y0, x1, y1)
	*gp0 = gp0_line | color
	*gp0 = xy(x0, y0)
	*gp0 = xy(x1, y1)
end

-- A grid, slanted and shaded lines, and an outer edge that shows what the display cuts off.
local draw_lines<const> = function()
	for x = 16, width - 16, 16 do
		line(0x00606060, x, 0, x, height - 1)
	end
	for y = 8, height - 8, 16 do
		line(0x00606060, 0, y, width - 1, y)
	end
	for step = 0, 4 do
		*gp0 = gp0_gouraud_line | 0x0000ffff
		*gp0 = xy(0, step * 60)
		*gp0 = 0x00ff4000
		*gp0 = xy(width - 1, height - step * 60)
		line(0x0040c040, step * 80, 0, width - step * 80, height - 1)
	end
	line(0x002020ff, 0, 0, width - 1, 0)
	line(0x002020ff, width - 1, 0, width - 1, height - 1)
	line(0x002020ff, width - 1, height - 1, 0, height - 1)
	line(0x002020ff, 0, height - 1, 0, 0)
end

-- The eight colours, and the fixed sizes.
local draw_rectangles<const> = function()
	for index = 0, 7 do
		local left<const> = index * 40
		rectangle(gp0_rectangle | bar_colors[index], left, 0, left + 40, height)
		local color<const> = bar_colors[7 - index]
		*gp0 = gp0_square_16 | color
		*gp0 = xy(left + 4, 200)
		*gp0 = gp0_square_8 | color
		*gp0 = xy(left + 24, 204)
		*gp0 = gp0_square_1 | color
		*gp0 = xy(left + 36, 208)
	end
end

-- Every level of each colour with dithering, and triangles with three colours.
local draw_shading<const> = function()
	*gp0 = gp0_draw_mode | draw_mode_dither
	for index = 0, 3 do
		local top<const> = index * 60
		*gp0 = gp0_gouraud_quad
		*gp0 = xy(0, top)
		*gp0 = ramp_colors[index]
		*gp0 = xy(width, top)
		*gp0 = 0
		*gp0 = xy(0, top + 60)
		*gp0 = ramp_colors[index]
		*gp0 = xy(width, top + 60)
	end
	for index = 0, 3 do
		local left<const> = index * 80 + 12
		*gp0 = gp0_gouraud_triangle | 0x000000ff
		*gp0 = xy(left, 60)
		*gp0 = 0x0000ff00
		*gp0 = xy(left + 28, 12)
		*gp0 = 0x00ff0000
		*gp0 = xy(left + 56, 60)
	end
end

local textured_quad<const> = function(command, page, u0, v0, u1, v1, top, bottom)
	*gp0 = command
	*gp0 = xy(0, top)
	*gp0 = u0 | (v0 << 8)
	*gp0 = xy(width, top)
	*gp0 = u1 | (v0 << 8) | (page << 16)
	*gp0 = xy(0, bottom)
	*gp0 = u0 | (v1 << 8)
	*gp0 = xy(width, bottom)
	*gp0 = u1 | (v1 << 8)
end

-- The character ROM, enlarged: plain, coloured and mirrored.
local draw_texture<const> = function()
	local upload<const>: *word = assets.bin_gx_system_texture
	local origin<const> = upload[1]
	local size<const> = upload[2]
	local x<const> = origin & 0xffff
	local y<const> = origin >> 16
	local left<const> = x & 0xff
	local top<const> = y & 0xff
	local right<const> = left + (size & 0xffff)
	local bottom<const> = top + (size >> 16)
	local page<const> = texture_page_direct16 | ((x >> 8) << 2) | ((y & 0x100) >> 4) | ((y & 0x200) << 2)
	rectangle(gp0_rectangle | 0x00401000, 0, 0, width, height)
	textured_quad(gp0_raw_textured_quad, page, left, top, right, bottom, 0, 48)
	textured_quad(gp0_textured_quad | texture_colors[1], page, right, top, left, bottom, 48, 96)
	textured_quad(gp0_textured_quad | texture_colors[2], page, left, top, right, bottom, 96, 144)
	textured_quad(gp0_textured_quad | texture_colors[3], page, left, bottom, right, top, 144, 192)
	textured_quad(gp0_textured_quad | texture_colors[4], page, left, top, right, bottom, 192, 240)
end

-- The four blending modes, one per column, over light and dark squares.
local draw_blending<const> = function()
	for row = 0, 11 do
		for column = 0, 15 do
			if ((row + column) & 1) == 0 then
				rectangle(gp0_rectangle | 0x00808080, column * 20, row * 20, column * 20 + 20, row * 20 + 20)
			else
				rectangle(gp0_rectangle | 0x00302010, column * 20, row * 20, column * 20 + 20, row * 20 + 20)
			end
		end
	end
	for mode = 0, 3 do
		local left<const> = mode * 80 + 8
		*gp0 = gp0_draw_mode | (mode << 5)
		*gp0 = gp0_blended_gouraud_quad | 0x000000ff
		*gp0 = xy(left, 8)
		*gp0 = 0x0000ff00
		*gp0 = xy(left + 64, 8)
		*gp0 = 0x00ff0000
		*gp0 = xy(left, height - 8)
		*gp0 = 0x00ffffff
		*gp0 = xy(left + 64, height - 8)
	end
end

local pictures<const> = { draw_lines, draw_rectangles, draw_shading, draw_texture, draw_blending }
test_picture.count = #pictures
test_picture.rectangles = 2
test_picture.panel_column = panel_column
test_picture.panel_row = panel_row
test_picture.panel_columns = panel_columns
test_picture.panel_rows = panel_rows

function test_picture.draw(number)
	for index = 0, 12, 4 do
		rectangle(gp0_rectangle, border[index], border[index + 1], border[index + 2], border[index + 3])
	end
	*gp0 = gp0_mask_bit_mode | mask_keep_masked
	pictures[number]()
	*gp0 = gp0_draw_mode
	*gp0 = gp0_mask_bit_mode
end

-- Read back the picture around the panel and hash its pixels.
function test_picture.checksum()
	local hash = hash_seed
	for index = 0, 12, 4 do
		local left<const> = border[index]
		local top<const> = border[index + 1]
		local columns<const> = border[index + 2] - left
		local rows<const> = border[index + 3] - top
		*gp0 = gp0_vram_to_cpu
		*gp0 = xy(layout.vram_x + left, layout.vram_y + top)
		*gp0 = xy(columns, rows)
		while (*gp1 & status_readback_ready) == 0 do end
		for _ = 1, (columns * rows) >> 1 do
			hash = (hash ~ *gp0) * hash_prime
			hash = hash ~ (hash >> 15)
		end
	end
	return hash
end

-- Leave a black screen.
function test_picture.clear()
	rectangle(gp0_rectangle, 0, 0, width, height)
end

return test_picture
