local system_region<const> = require('gpu/system_vram_region')
local atlas<const> = require('cartlib/gx/atlas')
local vram<const> = require('cartlib/gx/vram')
local gp0<const> = require('cartlib/gx/gp0')
local image<const> = require('cartlib/gx/image')
local commands<const> = require('cartlib/gx/command_list')
local row_packets<const> = require('cartlib/component/tile_layer_row')
local affine<const> = require('cartlib/gx/affine_batch')
local dma<const> = require('cartlib/dma')

struct atlas_test_texture
	texture: gx_texture
	placement: gx_page_placement
	row: word
end

-- Each IMGDEC zero run covers the texels plus one 256-entry palette.
rodata streams: word[3] = { 0xc00016ff, 0xc0000c7f, 0xc0000aff }
rodata widths: word[3] = { 120, 128, 112 }
rodata heights: word[3] = { 96, 48, 48 }
bss textures: atlas_test_texture[6]
bss pages: gx_page[6]
bss sprite: gx_image
bss draw: word[40]

return {
	kind = 'unit',
	tests = {
		six_indexed_strips_stay_resident_in_two_pages = function()
			vram.configure(2)
			-- Leave only two pages beside the framebuffers and the
			-- sixteen rows below them for the separate palettes.
			vram.reserve(896, 0, 128, 256)
			local origin<const>, size<const> = system_region()
			local x<const>, y<const> = origin & 0xffff, origin >> 16
			vram.reserve(0, 256, 1024, y - 256)
			if x > 0 then vram.reserve(0, y, x, 1024 - y) end
			local right<const> = x + (size & 0xffff)
			if right < 1024 then vram.reserve(right, y, 1024 - right, 1024 - y) end
			local bottom<const> = y + (size >> 16)
			if bottom < 1024 then vram.reserve(x, bottom, right - x, 1024 - bottom) end
			for i = 0, 5 do
				local id<const> = textures + i * sizeof(atlas_test_texture)
				local record<const>: *atlas_test_texture = id
				local kind<const> = i >> 1
				record.texture.stream = streams + kind * sizeof(word)
				record.texture.stream_words = 1
				record.texture.mode = gp0.texture_mode_palette8
				record.texture.word_width = widths[kind]
				record.texture.height = heights[kind]
				record.texture.texture_words = (widths[kind] * heights[kind]) >> 1
				record.texture.clut_words = 128
				record.texture.page_count = 1
				record.placement.page = pages + i * sizeof(gx_page)
				atlas.load(id)
			end
			dma.wait1_idle()
			local revision<const> = atlas.placement_revision
			for i = 0, 5 do
				local id<const> = textures + i * sizeof(atlas_test_texture)
				local slot<const> = atlas.residents[id]
				assert(slot, 'strip evicted')
				assert(slot.x == 640 or slot.x == 768)
				assert(slot.y + slot.height <= 256)
				assert(atlas.load(id) == slot)
				assert(pages[i].mode == gp0.palette8_draw_mode(slot.x, 0, 0, 0))
				assert(pages[i].clut == gp0.uv_clut(0, slot.y, slot.rows.x, slot.rows.y))
			end
			assert(atlas.placement_revision == revision)

			-- V=32 within the strip at row 96: addition, not bitwise OR.
			sprite.page = pages + sizeof(gx_page)
			sprite.uv0, sprite.uv1 = gp0.uv(3, 32), gp0.uv(10, 32)
			sprite.uv2, sprite.uv3 = gp0.uv(3, 39), gp0.uv(10, 39)
			sprite.size = gp0.pair16(8, 8)
			local list<const>: *gx_command_list = draw
			local packets<const>: *word = draw + sizeof(gx_command_list)
			commands.init(draw, #draw)
			list.draw_mode = pages[1].mode
			image.blit(sprite, draw, 0, 0)
			assert((packets[2] & 0xffff) == gp0.uv(3, 128))
			list.cursor = packets
			image.draw_source_rect(sprite, draw, 1, 2, 4, 4, 0, 0, 0xffffff, 0, 0, 0x12340000)
			assert(packets[2] == 0x12348204)
			list.cursor = packets
			image.draw_quad(sprite, draw, 0,0, 7,0, 0,7, 7,7, 0,0, 8,0, 0,8, 8,8, 0xffffff, 0, 0x12340000)
			assert(packets[2] == 0x12348003 and packets[4] == ((list.draw_mode << 16) | 0x800a))
			assert(packets[6] == 0x8703 and packets[8] == 0x870a)
			list.cursor = packets
			affine.repeated_image(draw, sprite, 0, 0, 8, 0, 1, 0, 0, 1, 0, 0, 0xffffff)
			assert(packets[2] == pages[1].clut + sprite.uv0 and packets[8] == 0x870a)
			commands.discard(draw)

			local row<const> = row_packets.new()
			row.cell_size_word, row.source_count, row.mirror_stride = sprite.size, 2, 2
			row_packets.set_source(row, 1, sprite)
			row_packets.set_cell(row, 2, sprite, 12, 38)
			local rows<const> = { row, placement_revision = revision }
			assert((row.uv_words[4] & 0xffff) == gp0.uv(12, 134))
			atlas.release_cached()
			atlas.load(textures + sizeof(atlas_test_texture))
			dma.wait1_idle()
			row_packets.refresh_packets(rows, 1)
			assert(row.uv_words[1] == pages[1].clut + sprite.uv0)
			assert(row.uv_words[4] == pages[1].clut + gp0.uv(12, 38))
			atlas.release_cached()
		end,
	},
}
