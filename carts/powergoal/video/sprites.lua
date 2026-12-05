local rom<const> = require('cartlib/rom_dir')
local vram<const> = require('cartlib/gx/vram')
local gp0<const> = require('cartlib/gx/gp0')
local gpu<const> = require('cartlib/gx/gpu')
local command_list<const> = require('cartlib/gx/command_list')
local dma<const> = require('cartlib/dma')
local signed16<const> = require('game/words').signed16
local fifo<const>: *word = 0x0801023c

struct pg_graphic
	id: u16
	control: u16
	dx: u8
	dy: u8
	cols: u8
	rows: u8
	first: word
end

-- Cache keys are dense ROM tile index + 1 and palette bank + 1 (zero = cold).
-- A miss changes one ordered GP0 tile upload, never a full atlas or pose.
bss pg_tile_tags: word[256]
bss pg_bank_tags: word[4]
bss pg_packets: word[145]
local batch<const> = command_list.new(&pg_packets[0], 145)
local records, lists, pixels, colors, count
local page, palettes, draw_mode

local sprites<const> = {}
function sprites.init()
	local asset<const> = rom.resource('pg_sprites')
	local header<const>: *word = asset.addr
	count, records, lists, pixels = header[0], asset.addr+16, asset.addr+header[1], asset.addr+header[2]
	colors = rom.resource('pg_palette').addr
	page = vram.allocate(128, 256, 128, 256)
	palettes = vram.allocate(256, 4, 16, 1)
	-- An 8-bit GX texture page is 128 VRAM words across. VRAM is owned
	-- by the cartridge allocator (including firmware and display pages).
	draw_mode = 0x0080 | ((page.x >> 6) & 15) | ((page.y & 256) >> 4) | ((page.y & 512) << 2)
end

local palette<const> = function(bank)
	local slot<const> = bank & 3
	local y<const> = palettes.y + slot
	if pg_bank_tags[slot] ~= bank + 1 then
		command_list.submit(batch)
		local rgb<const>: *u16 = colors
		local first<const> = bank << 4
		*fifo = 0xa0000000
		*fifo = gp0.pair16(palettes.x, y)
		*fifo = 0x00010040
		*fifo = rgb[first | 1] << 16 -- pen zero is transparent even if its RGB is nonzero
		for i = 2, 62, 2 do *fifo = rgb[first | i] | (rgb[first | (i+1)] << 16) end
		pg_bank_tags[slot] = bank + 1
	end
	return y
end

local draw<const> = function(command, x, y, zoom)
	local id<const> = command & 0xffff
	local directory<const>: *pg_graphic = records
	local lo, hi = 0, count
	while lo < hi do
		local mid<const> = (lo + hi) >> 1
		if directory[mid].id < id then lo = mid + 1 else hi = mid end
	end
	local rec<const>: *pg_graphic = &directory[lo]
	local cols<const>, rows<const> = rec->cols, rec->rows
	local rw<const> = command >> 16
	local ctl<const> = rec->control
	local clut_y<const> = palette(((ctl & 255) + (rw << 2)) & 255)
	local tiles<const>: *u16 = lists
	local flip_x<const> = ((ctl ~ rw) & 0x8000) ~= 0
	local flip_y<const> = ((ctl ~ rw) & 0x4000) ~= 0
	local tex_flip_x<const> = ((ctl & 0x100) ~= 0) == flip_x
	local tex_flip_y<const> = ((ctl & 0x200) ~= 0) == flip_y
	local dx = (rec->dx ~ 128) - 128
	local dy = (rec->dy ~ 128) - 128
	if flip_x then dx = -(dx + cols * 16) end
	if flip_y then dy = -(dy + rows * 16) end
	local zx<const>, zy<const> = zoom & 255, zoom >> 8
	local sx<const>, sy<const> = 256 - zx, 256 - zy
	-- Isolated flip-screen viewport: 320x224 inside 320x240. It displays
	-- the captured projected coordinates, without claiming the F3 field mix.
	local right<const> = (160 - signed16(x) - (dx - (dx*zx // 256))) << 8
	local bottom<const> = (224 - signed16(y) - (dy - (dy*zy // 256))) << 8
	for col = 0, cols - 1 do
		local source_col = col
		if flip_x then source_col = cols - 1 - col end
		local x0<const> = (right - (col+1)*16*sx + 128) // 256
		local x1<const> = (right - col*16*sx + 128) // 256
		for row = 0, rows - 1 do
			local source_row = row
			if flip_y then source_row = rows - 1 - row end
			local index<const> = tiles[rec->first + source_col * rows + source_row]
			local slot<const> = index & 255
			local u<const>, v<const> = (slot & 15) << 4, slot & 0xf0
			if pg_tile_tags[slot] ~= index + 1 then
				command_list.submit(batch)
				*fifo = 0xa0000000
				*fifo = gp0.pair16(page.x + (u >> 1), page.y + v)
				*fifo = 0x00100008
				dma.copy_to_gp0(pixels + (index << 8), 64)
				dma.wait0_idle()
				pg_tile_tags[slot] = index + 1
			end
			local y0<const> = (bottom - (row+1)*16*sy) // 256
			local y1<const> = (bottom - row*16*sy) // 256
			local u0, u1, v0, v1 = u, u+15, v, v+15
			if tex_flip_x then u0, u1 = u1, u0 end
			if tex_flip_y then v0, v1 = v1, v0 end
			if batch.word_count + 9 > 144 then command_list.submit(batch) end
			local n<const> = batch.word_count
			pg_packets[n] = gp0.draw_raw_textured_quad | 0x00808080
			pg_packets[n + 1] = gp0.pair16(x0, y0)
			pg_packets[n + 2] = gp0.uv_clut(u0, v0, palettes.x, clut_y)
			pg_packets[n + 3] = gp0.pair16(x1, y0)
			pg_packets[n + 4] = gp0.uv_texpage(u1, v0, draw_mode)
			pg_packets[n + 5] = gp0.pair16(x0, y1)
			pg_packets[n + 6] = gp0.uv(u0, v1)
			pg_packets[n + 7] = gp0.pair16(x1, y1)
			pg_packets[n + 8] = gp0.uv(u1, v1)
			batch.word_count = n + 9
		end
	end
end

-- GP0 owns a retained display. Latch the last submission of each original
-- game tick (including catch-up), without redrawing an unchanged presentation
-- throughout the 121-wait lying phase. The actor task itself always runs.
local body, bx, by, bz, shadow, sx, sy, sz
local pending

function sprites.latch(s)
	if s.body == body and s.body_x == bx and s.body_y == by and s.body_zoom == bz
		and s.shadow == shadow and s.shadow_x == sx and s.shadow_y == sy and s.shadow_zoom == sz then return end
	body, bx, by, bz = s.body, s.body_x, s.body_y, s.body_zoom
	shadow, sx, sy, sz = s.shadow, s.shadow_x, s.shadow_y, s.shadow_zoom
	pending = true
end

function sprites.present(target)
	if not pending then return false end
	gpu.draw_target(target + (8 << 16), 320 | (224 << 16))
	gpu.clear_color(target + (8 << 16), 320 | (224 << 16), 0xff16492f)
	if shadow ~= -1 then draw(shadow, sx, sy, sz) end
	if body ~= -1 then draw(body, bx, by, bz) end
	command_list.submit_fenced(batch)
	pending = false
	return true
end
return sprites
