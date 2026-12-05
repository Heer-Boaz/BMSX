local rom<const> = require('cartlib/rom_dir')
local vram<const> = require('cartlib/gx/vram')
local gp0<const> = require('cartlib/gx/gp0')
local dma<const> = require('cartlib/dma')
local fifo<const>: *word = 0x0801023c

struct pg_pose
	id: u16
	dx: u8
	dy: u8
	u: u8
	v: u8
	width: u8
	height: u8
	page: u8
	bank: u8
	reserved: u16
end

local directory, count
local modes<const>, banks<const> = {}, {}

local init<const> = function()
	local source<const> = rom.resource('pg_sprites').addr
	local header<const>: *word = source
	directory, count = source+16, header[0]
	local pixels = source+header[2]
	for i = 0, header[1]-1 do
		local page<const> = vram.allocate(128, 256, 128, 256)
		modes[i] = 0x80 | (page.x >> 6) | ((page.y & 256) >> 4) | ((page.y & 512) << 2)
		*fifo = 0xa0000000
		*fifo = gp0.pair16(page.x, page.y)
		*fifo = 0x01000080
		dma.copy_to_gp0(pixels, 16384); dma.wait0_idle()
		pixels = pixels+65536
	end
	local cluts<const> = vram.allocate(64, header[3], 16, 1)
	local p = rom.resource('pg_palette').addr
	for row = 0, header[3]-1 do
		local index<const>: *word = p
		banks[*index] = gp0.uv_clut(0, 0, cluts.x, cluts.y+row)
		*fifo = 0xa0000000
		*fifo = gp0.pair16(cluts.x, cluts.y+row)
		*fifo = 0x00010040
		dma.copy_to_gp0(p+4, 32); dma.wait0_idle()
		p = p+132
	end
end

local draw<const> = function(batch, graphic, kit, x, y)
	local records<const>: *pg_pose = directory
	local lo, hi = 0, count
	while lo < hi do
		local mid<const> = (lo+hi) >> 1
		if records[mid].id < graphic then lo = mid+1 else hi = mid end
	end
	local r<const>: *pg_pose = &records[lo]
	batch:mode(modes[r->page])
	local dst<const>: *word = batch.words+batch.word_count*4
	dst[0] = gp0.draw_raw_textured_rectangle | 0x808080
	dst[1] = gp0.pair16(x+((r->dx ~ 128)-128), y+((r->dy ~ 128)-128))
	dst[2] = banks[(r->bank+(kit << 2)) & 255] | gp0.uv(r->u, r->v)
	dst[3] = gp0.pair16(r->width, r->height)
	batch.word_count = batch.word_count+4
end

return {init=init, draw=draw}
