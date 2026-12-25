local rom<const> = require('data')
local system_region<const> = require('gpu/system_vram_region')
local atlas<const> = require('cartlib/gx/atlas')
local vram<const> = require('cartlib/gx/vram')
local gp0<const> = require('cartlib/gx/gp0')
local gx_gpu<const> = require('cartlib/gx/gpu')
local image<const> = require('cartlib/gx/image')
local commands<const> = require('cartlib/gx/command_list')
local row_packets<const> = require('cartlib/component/tile_layer_row')
local affine<const> = require('cartlib/gx/affine_batch')
require('cartlib/gx/static_model')
local model_batch<const> = require('cartlib/gx/model_batch')
local dma<const> = require('cartlib/dma')

-- A Direct16 texture of one colour: an IMGDEC repeat token and its word.
struct eviction_test_texture
	texture: gx_texture
	placement: gx_page_placement
	token: word
	fill: word
end

struct eviction_test_model
	texture: model_texture
	token: word
	fill: word
end

struct eviction_test_offset_source
	count: word
	image: gx_image
	offset: word
end

-- 'red', 'blu' and 'grn', each with its terminating zero.
rodata names: word[3] = { 0x00646572, 0x00756c62, 0x006e7267 }
rodata fills: word[3] = { 0x801f801f, 0xfc00fc00, 0x83e083e0 }
-- One row of the tile tape: four bytes, column 0, one cell, ordinal 0.
rodata tape: word[1] = { 0x00010004 }
rodata tape_rows: word[1] = { 0 }
bss textures: eviction_test_texture[3]
bss models: eviction_test_model[2]
bss pages: gx_page[3]
bss sprites: gx_image[3]
bss offset_source: eviction_test_offset_source
-- Two command lists: the record, then room for 64 and for 8 packet words.
bss draw: word[73]
bss other: word[17]
bss tape_body: word[8]
bss tape_modes: word[1]
bss tape_uvs: word[1]

local gp0_port<const>: *word = 0x0801023c
local gp1_port<const>: *word = 0x08010240
local red<const>, blue<const>, green<const> = 0x001f, 0x7c00, 0x03e0
local white<const> = 0xffffffff
local side<const> = 64
local absent_red<const> = "GX texture 'red' is not in video memory."

local texture<const> = function(index)
	return textures + index * sizeof(eviction_test_texture)
end

local sprite<const> = function(index)
	return sprites + index * sizeof(gx_image)
end

-- Every texture needs a Direct16 page of its own, and only `free_pages` of
-- them are left: at 0,256 and 256,256. Returns the framebuffer drawn to.
local prepare<const> = function(free_pages)
	local target<const>, _<const>, page_size<const> = vram.configure(2)
	vram.reserve(640, 0, 384, 256)
	vram.reserve(0, 240, 640, 16)
	vram.reserve(free_pages * 256, 256, 1024 - free_pages * 256, 256)
	local origin<const>, size<const> = system_region()
	local x<const>, y<const> = origin & 0xffff, origin >> 16
	vram.reserve(0, 512, 1024, y - 512)
	if x > 0 then vram.reserve(0, y, x, 1024 - y) end
	local right<const> = x + (size & 0xffff)
	if right < 1024 then vram.reserve(right, y, 1024 - right, 1024 - y) end
	local bottom<const> = y + (size >> 16)
	if bottom < 1024 then vram.reserve(x, bottom, right - x, 1024 - bottom) end
	gx_gpu.draw_target(target, page_size)
	for index = 0, 2 do
		local id<const> = texture(index)
		local record<const>: *eviction_test_texture = id
		record.token = 0x40000000 | ((side * side >> 1) - 1)
		record.fill = fills[index]
		record.texture.stream = id + sizeof(gx_texture) + sizeof(gx_page_placement)
		record.texture.stream_words = 2
		record.texture.mode = gp0.texture_mode_direct16
		record.texture.word_width = side
		record.texture.height = side
		record.texture.texture_words = side * side >> 1
		record.texture.clut_words = 0
		record.texture.page_count = 1
		record.texture.name = names + index * sizeof(word)
		record.placement.page = pages + index * sizeof(gx_page)
		record.placement.x, record.placement.y = 0, 0
		pages[index].mode, pages[index].clut = 0, 0
		local source<const>: *gx_image = sprite(index)
		source.texture = id
		source.page = pages + index * sizeof(gx_page)
		source.command = gp0.draw_raw_textured_rectangle | 0x00808080
		source.size = gp0.pair16(8, 8)
		source.uv0, source.uv1 = gp0.uv(0, 0), gp0.uv(7, 0)
		source.uv2, source.uv3 = gp0.uv(0, 7), gp0.uv(7, 7)
	end
	return target
end

local model<const> = function(index)
	local id<const> = models + index * sizeof(eviction_test_model)
	local record<const>: *eviction_test_model = id
	record.texture.stream_delta = sizeof(model_texture)
	record.texture.stream_words = 2
	record.texture.width, record.texture.height = side, side
	record.token = 0x40000000 | ((side * side >> 1) - 1)
	record.fill = fills[index]
	return id
end

-- The colour the GPU holds at a framebuffer position, once all sent work is done.
local pixel<const> = function(target, x, y)
	dma.wait0_idle()
	dma.wait1_idle()
	*gp0_port = 0xc0000000
	*gp0_port = ((target & 0xffff) + x) | (((target >> 16) + y) << 16)
	*gp0_port = 1 | (1 << 16)
	while (*gp1_port & 0x08000000) == 0 do
	end
	return *gp0_port & 0x7fff
end

local refused<const> = function(list, expected, route)
	local record<const>: *gx_command_list = list
	local cursor<const>, mode<const> = record.cursor, record.draw_mode
	local accepted<const>, message<const> = pcall(route)
	assert(not accepted, 'accepted: ' .. expected)
	assert(string.find(message, expected, 1, true), message)
	assert(record.cursor == cursor and record.draw_mode == mode, 'a refused call changed the command list')
end

local one_cell_row<const> = function(source)
	local row<const> = row_packets.new()
	row.cell_size_word, row.source_count = gp0.pair16(8, 8), 1
	row.first_visible_source, row.last_visible_source = 1, 1
	row.columns[1], row.coordinate_domains[1], row.position_words[1] = 1, 1, 0
	row_packets.set_source(row, 1, source)
	return row
end

return {
	kind = 'unit',
	tests = {
		every_draw_route_names_an_evicted_texture = function()
			local target<const> = prepare(2)
			atlas.load(texture(0))
			atlas.load(texture(1))
			local revision<const> = atlas.placement_revision
			local a<const>: *gx_image = sprite(0)
			local row<const> = one_cell_row(a)
			local rows<const> = { row, placement_revision = revision }

			atlas.load(texture(2))
			assert(atlas.residents[texture(0)] == nil and atlas.residents[texture(1)], 'the oldest texture was not the one evicted')
			assert(pages[0].mode == gp0.absent_draw_mode)
			assert(atlas.placement_revision > revision)
			row_packets.refresh_packets(rows, 1)
			assert(row.draw_modes[1] == gp0.absent_draw_mode)

			commands.init(draw, #draw)
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			local glyphs<const> = { a, x_offsets = { 0 }, visible_count = 1 }
			refused(draw, absent_red, function() image.blit(a, draw, 0, 0) end)
			refused(draw, absent_red, function() image.draw(a, draw, 0, 0, white, 0, 0) end)
			-- Flip and blend bits do not hide the mark.
			refused(draw, absent_red, function() image.draw(a, draw, 0, 0, white, 3, gp0.draw_mode_blend_add) end)
			refused(draw, absent_red, function() image.draw_affine(a, draw, 0, 0, 8, 0, 0, 8, 0, white, 0) end)
			refused(draw, absent_red, function() commands.blit_span(glyphs, draw, 0, 0, white) end)
			refused(draw, absent_red, function() commands.blit_uniform_draw_mode_span(glyphs, draw, 0, 0, white) end)
			refused(draw, absent_red, function() commands.blit_uniform_span(glyphs, draw, 0, 0, white) end)
			a.command = gp0.draw_raw_textured_rectangle_8x8 | 0x00808080
			refused(draw, absent_red, function() commands.span_writer(a, true, false)(glyphs, draw, 0, 0, white) end)
			refused(draw, absent_red, function() commands.span_writer(a, true, true)(glyphs, draw, 0, 0, white) end)
			a.command = gp0.draw_raw_textured_rectangle | 0x00808080
			offset_source.count = 1
			offset_source.image.texture, offset_source.image.page = texture(0), pages
			offset_source.image.size = gp0.pair16(8, 8)
			offset_source.offset = 0
			refused(draw, absent_red, function() commands.blit_offset_span(draw, offset_source, 0, 0, white) end)
			refused(draw, absent_red, function() affine.offset_span(draw, offset_source, 1, 0, 0, 1, 0, 0, white) end)
			refused(draw, absent_red, function() affine.glyph_span(draw, glyphs, glyphs.x_offsets, 1, 1, 1, 0, 0, 1, 0, 0, white) end)
			refused(draw, absent_red, function() affine.glyph_rows(draw, glyphs, glyphs.x_offsets, 1, 1, 4, 1, 0, 0, 1, 0, 0, white) end)
			refused(draw, absent_red, function() affine.repeated_image(draw, a, 0, 0, 8, 0, 1, 0, 0, 1, 0, 0, white) end)
			refused(draw, absent_red, function() affine.tile_layer(draw, rows, 1, 1, 8, 1, 0, 0, 1, 0, 0) end)
			-- A row of fixed cells, a row of other sizes, and a row across two coordinate domains.
			refused(draw, absent_red, function() commands.tile_layer(draw, rows, 1, 1, 1, 64, 8, 0, 0) end)
			refused(draw, absent_red, function() commands.tile_layer(draw, rows, 1, 1, 1, 64, 24, 0, 0) end)
			refused(draw, absent_red, function() commands.tile_layer(draw, rows, 1, 1, 2, 1, 8, 0, 0) end)
			-- Code that reads a page itself has no image to name.
			tape_modes[0], tape_uvs[0] = pages[0].mode, pages[0].clut
			refused(draw, 'A fixed tile tape draws from a GX texture that is not in video memory.', function()
				commands.prepare_fixed_tile_tape(tape_body, tape, tape_rows, 1, 8, tape_modes, tape_uvs)
			end)
			refused(draw, 'A draw mode comes from the page of a GX texture that is not in video memory.', function()
				commands.mode(draw, pages[0].mode)
			end)

			-- The textures that stayed still draw.
			image.blit(sprite(1), draw, 0, 0)
			image.blit(sprite(2), draw, 16, 0)
			commands.submit(draw)
			assert(pixel(target, 4, 4) == blue and pixel(target, 20, 4) == green)
		end,
		a_reloaded_texture_draws_from_its_new_place = function()
			local target<const> = prepare(2)
			atlas.load(texture(0))
			atlas.load(texture(1))
			local a<const> = sprite(0)
			local row<const> = one_cell_row(a)
			local rows<const> = { row, placement_revision = atlas.placement_revision }
			local first_mode<const> = pages[0].mode
			assert(first_mode == gp0.direct16_draw_mode(0, 256, gp0.draw_mode_blend_half))
			-- Green takes red's page; red then returns to blue's.
			atlas.load(texture(2))
			local evicted_revision<const> = atlas.placement_revision
			atlas.load(texture(0))
			assert(atlas.residents[texture(1)] == nil and pages[1].mode == gp0.absent_draw_mode)
			assert(pages[0].mode == gp0.direct16_draw_mode(256, 256, gp0.draw_mode_blend_half))
			assert(atlas.placement_revision > evicted_revision)
			row_packets.refresh_packets(rows, 1)
			assert(row.draw_modes[1] == pages[0].mode)

			local packets<const>: *word = draw + sizeof(gx_command_list)
			commands.init(draw, #draw)
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			image.blit(a, draw, 0, 0)
			assert(packets[1] == (gp0.draw_mode | pages[0].mode) and packets[1] ~= (gp0.draw_mode | first_mode))
			commands.tile_layer(draw, rows, 1, 1, 1, 64, 8, 16, 0)
			tape_modes[0], tape_uvs[0] = pages[0].mode, pages[0].clut
			local words<const>, mode<const> = commands.prepare_fixed_tile_tape(tape_body, tape, tape_rows, 1, 8, tape_modes, tape_uvs)
			commands.append_fixed_tile_tape(draw, tape_body, words, mode, 32, 0)
			image.blit(sprite(2), draw, 48, 0)
			commands.submit(draw)
			assert(pixel(target, 4, 4) == red and pixel(target, 20, 4) == red and pixel(target, 36, 4) == red)
			assert(pixel(target, 52, 4) == green)
		end,
		a_texture_that_was_never_loaded_is_named_like_an_evicted_one = function()
			vram.configure(2)
			-- `standing` is in the linked texture `collision`; nothing has loaded it.
			local standing<const>: *gx_image = rom.image_standing
			local page<const>: *gx_page = standing.page
			assert(page.mode == gp0.absent_draw_mode)
			commands.init(draw, #draw)
			refused(draw, "GX texture 'collision' is not in video memory.", function() image.blit(standing, draw, 0, 0) end)
			refused(draw, "GX texture 'collision' is not in video memory.", function()
				image.draw(standing, draw, 0, 0, white, 0, 0)
			end)
			local revision<const> = atlas.placement_revision
			atlas.load(rom.texture_collision)
			assert(page.mode < gp0.absent_draw_mode and atlas.placement_revision > revision)
			image.blit(standing, draw, 0, 0)
			assert(commands.unsent())
			commands.discard(draw)
			-- Emptying the atlas returns every page to that first state.
			atlas.release_cached()
			assert(page.mode == gp0.absent_draw_mode)
			refused(draw, "GX texture 'collision' is not in video memory.", function() image.blit(standing, draw, 0, 0) end)
		end,
		fifty_evictions_and_reloads_keep_one_placement = function()
			local target<const> = prepare(1)
			local slot = atlas.load(texture(0))
			local x<const>, y<const>, mode<const> = slot.x, slot.y, pages[0].mode
			for _ = 1, 50 do
				slot = atlas.load(texture(1))
				assert(atlas.residents[texture(0)] == nil and pages[0].mode == gp0.absent_draw_mode)
				assert(slot.x == x and slot.y == y and pages[1].mode == mode)
				slot = atlas.load(texture(0))
				assert(atlas.residents[texture(1)] == nil and pages[1].mode == gp0.absent_draw_mode)
				assert(slot.x == x and slot.y == y and pages[0].mode == mode)
			end
			commands.init(draw, #draw)
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			image.blit(sprite(0), draw, 0, 0)
			commands.submit(draw)
			assert(pixel(target, 4, 4) == red)
			refused(draw, "GX texture 'blu' is not in video memory.", function() image.blit(sprite(1), draw, 0, 0) end)
		end,
		packets_sent_before_an_eviction_draw_the_old_texture = function()
			local target<const> = prepare(1)
			atlas.load(texture(0))
			commands.init(draw, #draw)
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			image.blit(sprite(0), draw, 0, 0)
			commands.submit(draw)
			-- Blue's texels now replace red's, behind the packet already sent.
			atlas.load(texture(1))
			image.blit(sprite(1), draw, 16, 0)
			commands.submit(draw)
			assert(pixel(target, 4, 4) == red and pixel(target, 20, 4) == blue)
		end,
		image_acquire_sends_waiting_packets_before_its_upload = function()
			local target<const> = prepare(1)
			atlas.load(texture(0))
			commands.init(draw, #draw)
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			image.blit(sprite(0), draw, 0, 0)
			assert(commands.unsent())
			image.blit(image.acquire(draw, sprite(1)), draw, 16, 0)
			assert(atlas.residents[texture(0)] == nil)
			commands.submit(draw)
			assert(pixel(target, 4, 4) == red and pixel(target, 20, 4) == blue)
		end,
		a_load_that_needs_an_upload_is_refused_while_packets_wait = function()
			local target<const> = prepare(2)
			local red_slot<const> = atlas.load(texture(0))
			local blue_slot<const> = atlas.load(texture(1))
			local revision<const> = atlas.placement_revision
			local red_mode<const>, blue_mode<const> = pages[0].mode, pages[1].mode
			local list<const>: *gx_command_list = draw
			local packets<const>: *word = draw + sizeof(gx_command_list)
			commands.init(draw, #draw)
			commands.init(other, #other)
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			image.blit(sprite(0), draw, 0, 0)
			local cursor<const> = list.cursor
			local mode_word<const>, command_word<const>, uv_word<const> = packets[1], packets[2], packets[4]

			local unchanged<const> = function()
				assert(atlas.residents[texture(0)] == red_slot and atlas.residents[texture(1)] == blue_slot)
				assert(atlas.residents[texture(2)] == nil and atlas.residents[model(0)] == nil)
				assert(red_slot.x == 0 and red_slot.y == 256 and blue_slot.x == 256 and blue_slot.y == 256)
				assert(pages[0].mode == red_mode and pages[1].mode == blue_mode and pages[2].mode == 0)
				assert(atlas.placement_revision == revision)
				assert(packets[1] == mode_word and packets[2] == command_word and packets[4] == uv_word)
			end
			refused(draw, "GX texture 'grn' cannot be loaded while a command list holds unsent packets", function()
				atlas.load(texture(2))
			end)
			unchanged()
			refused(draw, 'A model texture cannot be loaded while a command list holds unsent packets', function()
				atlas.load_model(model(0))
			end)
			unchanged()
			-- A texture in video memory needs no upload.
			assert(atlas.load(texture(1)) == blue_slot and list.cursor == cursor)

			-- Packets in any list wait, not only in the one drawn to last.
			commands.submit(draw)
			commands.begin(other, gp0.draw_mode_blend_half, target)
			refused(other, "GX texture 'grn' cannot be loaded while a command list holds unsent packets", function()
				atlas.load(texture(2))
			end)
			unchanged()
			commands.submit(other)

			-- The refusals left the eviction order alone: red is still the oldest.
			atlas.load(texture(2))
			assert(atlas.residents[texture(0)] == nil and atlas.residents[texture(1)] == blue_slot)
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			image.blit(sprite(2), draw, 16, 0)
			commands.submit(draw)
			assert(pixel(target, 4, 4) == red and pixel(target, 20, 4) == green)
		end,
		discarded_packets_never_run_and_stop_blocking_uploads = function()
			local target<const> = prepare(1)
			atlas.load(texture(0))
			commands.init(draw, #draw)
			commands.init(other, #other)
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			commands.clear(draw, target, vram.page_size, 0xff000000)
			commands.submit(draw)
			image.blit(sprite(0), draw, 0, 0)
			commands.begin(other, gp0.draw_mode_blend_half, target)
			-- Dropping one list's packets leaves the other's waiting.
			commands.discard(other)
			refused(draw, "GX texture 'blu' cannot be loaded while a command list holds unsent packets", function()
				atlas.load(texture(1))
			end)
			commands.discard(draw)
			atlas.load(texture(1))
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			image.blit(sprite(1), draw, 16, 0)
			commands.submit(draw)
			assert(pixel(target, 4, 4) == 0 and pixel(target, 20, 4) == blue)
		end,
		material_runs_that_evict_each_other_draw_their_own_texture = function()
			local target<const> = prepare(1)
			local red_model<const>, blue_model<const> = model(0), model(1)
			local batch<const> = model_batch.new()
			-- Far to near: red, blue, red. One page holds one of the two.
			for face = 1, 3 do
				local x<const> = (face - 1) * 48
				batch.commands[face] = gp0.draw_textured_triangle | 0x00808080
				batch.xy0[face], batch.xy1[face], batch.xy2[face] = gp0.pair16(x, 0), gp0.pair16(x + 32, 0), gp0.pair16(x, 32)
				batch.uv0[face], batch.uv1[face], batch.uv2[face] = gp0.uv(0, 0), gp0.uv(31, 0), gp0.uv(0, 31)
				batch.depths[face], batch.component_ids[face], batch.order[face] = 4 - face, 1, face
			end
			batch.textures[1], batch.textures[2], batch.textures[3] = red_model, blue_model, red_model
			batch.count, batch.has_textures = 3, true
			local revision<const> = atlas.placement_revision
			commands.init(draw, #draw)
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			commands.clear(draw, target, vram.page_size, 0xff000000)
			batch:submit(draw)
			assert(not commands.unsent())
			assert(pixel(target, 8, 8) == red and pixel(target, 56, 8) == blue and pixel(target, 104, 8) == red)
			assert(pixel(target, 40, 8) == 0)
			assert(atlas.residents[red_model] and atlas.residents[blue_model] == nil)
			assert(atlas.placement_revision == revision, 'a model texture has no pages to mark')
			-- An evicted model texture returns when it is asked for.
			local slot<const> = atlas.load_model(blue_model)
			assert(slot.x == 0 and slot.y == 256 and atlas.residents[red_model] == nil)
		end,
	},
}
