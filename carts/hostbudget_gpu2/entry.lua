module<entry>
-- Host-budget stress cart. Each phase runs one workload back to back for 24
-- frames, so every frame spends its whole cycle grant on it, then idles for 8
-- frames. The host's frame times give the cost of a saturated frame per
-- workload. This cart sends prepared GP0 command lists by DMA, as games do.
-- Phase k occupies vblanks 8 + 32k .. 8 + 32k + 31.
local gx_display<const> = require('cartlib/gx/display')
gx_display.reset_320x240()
local gx_gpu<const> = require('cartlib/gx/gpu')
local gp0<const> = require('cartlib/gx/gp0')
local gx_upload<const> = require('cartlib/gx/upload')
local dma<const> = require('cartlib/dma')
local irq_module<const> = require('cartlib/irq')
local irq_mask_register<const>: *word = 0x08000008
local irq_vblank<const> = 0x0004
local vblank_count = 0

local init<const> = function()
	irq_module.register(irq_vblank, function()
		vblank_count = vblank_count + 1
	end)
end

-- disable
local results = {}
local function wait_until(count)
	while vblank_count < count do
		halt_until_irq
	end
end
local function run_phase(name, unit)
	local slot = (vblank_count - 8 + 31) // 32
	if slot < 0 then slot = 0 end
	wait_until(8 + 32 * slot)
	local begin = vblank_count
	local finish = begin + 24
	local units = 0
	while vblank_count < finish do
		unit()
		units = units + 1
	end
	results[#results + 1] = { name = name, begin = begin, units = units }
end
local function report()
	for i = 1, #results do
		local result = results[i]
		print('hostbudget.phase', result.name, result.begin, result.units)
	end
	while true do
		halt_until_irq
	end
end

bss texture_pixels: word[16384]
bss list_words: word[2048]
local framebuffer_size = 320 | (240 << 16)
local texture_x = 0
local texture_y = 384
local seed = 12345
local list_count = 0
local list: *word = list_words

local function upload_texture()
	local pixels: *word = texture_pixels
	for y = 0, 127 do
		for x = 0, 127 do
			local on = ((x >> 3) ~ (y >> 3)) & 1
			pixels[y * 128 + x] = 0xff000000 | (x << 17) | (y << 9) | (on * 0xff)
		end
	end
	gx_upload.rgba8888_to_direct16_stride(texture_pixels, 0, 0, 128, texture_x, texture_y, 128, 128)
end

local function next_random()
	seed = (seed * 1103515245 + 12345) & 0x7fffffff
	return seed
end

local function begin_list(blend_mode)
	list[0] = gp0.draw_mode | gp0.direct16_draw_mode(texture_x, texture_y, blend_mode)
	list_count = 1
end

-- 16x16 textured rectangles: command, position, uv.
local function build_sprites(command, count, blend_mode)
	begin_list(blend_mode)
	for i = 1, count do
		local s = next_random()
		list[list_count] = command
		list[list_count + 1] = gp0.pair16((s >> 4) % 304, (s >> 14) % 224)
		list[list_count + 2] = ((i & 7) * 16) | ((((i >> 3) & 7) * 16) << 8)
		list_count = list_count + 3
	end
end

local function build_rects(command, count, width, height)
	begin_list(gp0.draw_mode_blend_half)
	for i = 1, count do
		local s = next_random()
		list[list_count] = command
		list[list_count + 1] = gp0.pair16((s >> 4) % (320 - width), (s >> 14) % (240 - height))
		list[list_count + 2] = gp0.pair16(width, height)
		list_count = list_count + 3
	end
end

local function build_triangles(command, count)
	begin_list(gp0.draw_mode_blend_half)
	for i = 1, count do
		local s = next_random()
		local x = (s >> 4) % 300
		local y = (s >> 14) % 220
		list[list_count] = command | 0x000000ff
		list[list_count + 1] = gp0.pair16(x, y)
		list[list_count + 2] = 0x0000ff00
		list[list_count + 3] = gp0.pair16(x + 12, y + 3)
		list[list_count + 4] = 0x00ff0000
		list[list_count + 5] = gp0.pair16(x + 4, y + 12)
		list_count = list_count + 6
	end
end

local function build_lines(count)
	begin_list(gp0.draw_mode_blend_half)
	for i = 1, count do
		local s = next_random()
		list[list_count] = gp0.draw_line | 0x008a5cff
		list[list_count + 1] = gp0.pair16((s >> 4) % 320, (s >> 14) % 240)
		list[list_count + 2] = gp0.pair16((s >> 9) % 320, (s >> 19) % 240)
		list_count = list_count + 3
	end
end

local function unit_submit()
	dma.wait0_idle()
	dma.copy_to_gp0(list_words, list_count)
	dma.wait0_idle()
end

-- The list is rebuilt for every submission, as a game with moving sprites does.
local function unit_build_and_submit()
	dma.wait0_idle()
	build_sprites(gp0.draw_raw_textured_rectangle_16x16 | 0x00808080, 256, gp0.draw_mode_blend_half)
	dma.copy_to_gp0(list_words, list_count)
	dma.wait0_idle()
end
-- enable

init()
*irq_mask_register = irq_vblank | 0x0101
gx_gpu.clear_color(0, framebuffer_size, 0xff07111f)
upload_texture()
build_sprites(gp0.draw_raw_textured_rectangle_16x16 | 0x00808080, 512, gp0.draw_mode_blend_half)
run_phase('dma_sprite_raw', unit_submit)
build_sprites(0x7f808080, 512, gp0.draw_mode_blend_half)
run_phase('dma_sprite_blend_half', unit_submit)
build_sprites(0x7f808080, 512, gp0.draw_mode_blend_add)
run_phase('dma_sprite_blend_add', unit_submit)
build_sprites(0x7c80c0ff, 512, gp0.draw_mode_blend_half)
run_phase('dma_sprite_tint', unit_submit)
build_sprites(0x7e80c0ff, 512, gp0.draw_mode_blend_half)
run_phase('dma_sprite_tint_blend', unit_submit)
run_phase('build_and_submit', unit_build_and_submit)
build_rects(gp0.draw_semitransparent_rectangle | 0x00404040, 512, 16, 16)
run_phase('dma_flat16_blend', unit_submit)
build_rects(gp0.draw_semitransparent_rectangle | 0x00404040, 64, 128, 128)
run_phase('dma_flat128_blend', unit_submit)
build_triangles(gp0.draw_gouraud_triangle, 256)
run_phase('dma_small_gouraud', unit_submit)
build_triangles(gp0.draw_gouraud_triangle | 0x02000000, 256)
run_phase('dma_small_gouraud_blend', unit_submit)
build_lines(512)
run_phase('dma_lines', unit_submit)
report()
