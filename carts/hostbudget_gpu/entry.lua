module<entry>
-- Host-budget stress cart. Each phase runs one workload back to back for 24
-- frames, so every frame spends its whole cycle grant on it, then idles for 8
-- frames. The host's frame times give the cost of a saturated frame per
-- workload. Phase k occupies vblanks 8 + 32k .. 8 + 32k + 31.
local gx_display<const> = require('cartlib/gx/display')
gx_display.reset_320x240()
local gx_gpu<const> = require('cartlib/gx/gpu')
local gp0<const> = require('cartlib/gx/gp0')
local gx_upload<const> = require('cartlib/gx/upload')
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
local framebuffer_size = 320 | (240 << 16)
local texture_x = 0
local texture_y = 384
local seed = 12345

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

local function unit_clear()
	for i = 1, 4 do
		gx_gpu.clear_color(0, framebuffer_size, 0xff102030 + i)
	end
end

local function unit_rect_flat()
	for i = 1, 4 do
		gx_gpu.fill_rect_color(0, 0, 320, 240, 0xff3dd6ff + i)
	end
end

local function unit_rect_blend()
	for i = 1, 4 do
		gx_gpu.fill_rect_semitrans_color(0, 0, 320, 240, 0xff404040 + i)
	end
end

local function unit_sprite_raw()
	local s = seed
	for i = 1, 64 do
		s = (s * 1103515245 + 12345) & 0x7fffffff
		gx_gpu.draw_direct16_textured_rect_color(texture_x + (i & 7) * 16, texture_y + ((i >> 3) & 7) * 16,
			(s >> 4) % 304, (s >> 14) % 224, 16, 16, 0xffffffff, 0, gp0.draw_mode_blend_half)
	end
	seed = s
end

local function unit_sprite_tint()
	local s = seed
	for i = 1, 64 do
		s = (s * 1103515245 + 12345) & 0x7fffffff
		gx_gpu.draw_direct16_textured_rect_color(texture_x + (i & 7) * 16, texture_y + ((i >> 3) & 7) * 16,
			(s >> 4) % 304, (s >> 14) % 224, 16, 16, 0xff80c0ff, 0, gp0.draw_mode_blend_half)
	end
	seed = s
end

local function unit_rect_tex()
	for i = 1, 4 do
		gx_gpu.draw_direct16_textured_rect_color(texture_x, texture_y, i * 32, i * 16, 128, 128, 0xffffffff, 0, gp0.draw_mode_blend_half)
	end
end

local function unit_rect_tex_tint()
	for i = 1, 4 do
		gx_gpu.draw_direct16_textured_rect_color(texture_x, texture_y, i * 32, i * 16, 128, 128, 0xff80c0ff, 0, gp0.draw_mode_blend_half)
	end
end

local function unit_triangle()
	for i = 1, 4 do
		gx_gpu.draw_triangle_color(0, 0, 319, 40 + i, 60 + i, 239, 0xffffd166)
	end
end

local function unit_gouraud()
	for i = 1, 4 do
		gx_gpu.draw_gouraud_triangle_color(0, 0, 0xffff0000, 319, 40 + i, 0xff00ff00, 60 + i, 239, 0xff0000ff)
	end
end

local function unit_small_triangles()
	local s = seed
	for i = 1, 64 do
		s = (s * 1103515245 + 12345) & 0x7fffffff
		local x = (s >> 4) % 300
		local y = (s >> 14) % 220
		gx_gpu.draw_gouraud_triangle_color(x, y, 0xffff0000, x + 12, y + 3, 0xff00ff00, x + 4, y + 12, 0xff0000ff)
	end
	seed = s
end

local function unit_quad_tex()
	for i = 1, 4 do
		gx_gpu.draw_direct16_textured_quad_color(texture_x, texture_y,
			texture_x, texture_y, texture_x + 127, texture_y, texture_x, texture_y + 127, texture_x + 127, texture_y + 127,
			40 + i, 10, 300, 60, 20, 180, 280, 230, 0xffffffff, gp0.draw_mode_blend_half)
	end
end

local function unit_quad_tex_tint()
	for i = 1, 4 do
		gx_gpu.draw_direct16_textured_quad_color(texture_x, texture_y,
			texture_x, texture_y, texture_x + 127, texture_y, texture_x, texture_y + 127, texture_x + 127, texture_y + 127,
			40 + i, 10, 300, 60, 20, 180, 280, 230, 0xff80c0ff, gp0.draw_mode_blend_half)
	end
end

local function unit_lines()
	local s = seed
	for i = 1, 64 do
		s = (s * 1103515245 + 12345) & 0x7fffffff
		gx_gpu.draw_line_color((s >> 4) % 320, (s >> 14) % 240, (s >> 9) % 320, (s >> 19) % 240, 0xffff5c8a)
	end
	seed = s
end
-- enable

init()
*irq_mask_register = irq_vblank
gx_gpu.clear_color(0, framebuffer_size, 0xff07111f)
upload_texture()
run_phase('clear', unit_clear)
run_phase('rect_flat', unit_rect_flat)
run_phase('rect_blend', unit_rect_blend)
run_phase('sprite_raw', unit_sprite_raw)
run_phase('sprite_tint', unit_sprite_tint)
run_phase('rect_tex', unit_rect_tex)
run_phase('rect_tex_tint', unit_rect_tex_tint)
run_phase('triangle', unit_triangle)
run_phase('gouraud', unit_gouraud)
run_phase('small_triangles', unit_small_triangles)
run_phase('quad_tex', unit_quad_tex)
run_phase('quad_tex_tint', unit_quad_tex_tint)
run_phase('lines', unit_lines)
report()
