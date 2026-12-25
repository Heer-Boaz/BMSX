module<const>
local dma<const> = require('cartlib/dma')
local gp0<const> = require('cartlib/gx/gp0')
local round<const> = require('cartlib/gx/round')
local fence<const> = require('cartlib/gx/fence')

local command_list<const> = {}

bss gx_command_lists: word

-- A command list is one block of static words: this record, then its packets.
-- cursor is the address of the next packet word, limit the address after the
-- block. draw_mode and drawing_offset are what the GPU holds once the packets
-- written so far have run. next chains every list that init has seen.
struct gx_command_list
	cursor: word
	limit: word
	next: word
	draw_mode: word
	drawing_offset: word
	page_x: word
	page_y: word
	target_x: word
	target_y: word
end

-- GP0 textured-rectangle packets are written through a forward cursor. The
-- named layout keeps packet structure explicit while constant field offsets
-- lower to displaced stores; dynamic words[index + n] addressing would repeat
-- index scaling for every operand in the packet.
struct gp0_textured_rectangle_packet
	command: word
	position: word
	uv: word
	size: word
end

struct gp0_fixed_textured_rectangle_packet
	command: word
	position: word
	uv: word
end

struct gp0_rectangle_packet
	command: word
	position: word
	size: word
end

struct gp0_line_packet
	command: word
	position0: word
	position1: word
end

struct gp0_quad_packet
	command: word
	position0: word
	position1: word
	position2: word
	position3: word
end

struct gp0_triangle_packet
	command: word
	position0: word
	position1: word
	position2: word
end

struct gp0_gouraud_triangle_packet
	command: word
	position0: word
	color1: word
	position1: word
	color2: word
	position2: word
end

struct gp0_textured_triangle_packet
	command: word
	position0: word
	uv0: word
	position1: word
	uv1: word
	position2: word
	uv2: word
end

local neutral_texture_color<const> = 0x00808080
local fixed_blit_commands<const> = {
	[gp0.rectangle_size_1x1] = gp0.draw_raw_textured_rectangle_1x1 | neutral_texture_color,
	[gp0.rectangle_size_8x8] = gp0.draw_raw_textured_rectangle_8x8 | neutral_texture_color,
	[gp0.rectangle_size_16x16] = gp0.draw_raw_textured_rectangle_16x16 | neutral_texture_color,
}

-- The block is the caller's: `bss frame: word[4096]`, then init(frame, #frame).
-- DMA may split the ordered word stream anywhere; GP0 retains packet assembly
-- across ingress bursts.
function command_list.init(list, word_count)
	local record<const>: *gx_command_list = list
	if record.limit == 0 then
		record.next = *gx_command_lists
		*gx_command_lists = list
	end
	record.cursor = list + sizeof(gx_command_list)
	record.limit = list + word_count * sizeof(word)
end

-- GP0 runs in order: an upload sent now lands before the packets a list still
-- holds, which would then draw from the uploaded texture's VRAM.
function command_list.unsent()
	local list = *gx_command_lists
	while list ~= 0 do
		local record<const>: *gx_command_list = list
		if record.cursor ~= list + sizeof(gx_command_list) then return true end
		list = record.next
	end
	return false
end

-- Drops the packets that were not sent. What the GPU holds is then no longer
-- what the list assumes: begin it again before drawing.
function command_list.discard(list)
	local record<const>: *gx_command_list = list
	record.cursor = list + sizeof(gx_command_list)
end

-- The GPU already draws at the target page; the list starts from that state.
function command_list.begin(list, draw_mode, target_origin)
	local record<const>: *gx_command_list = list
	local first<const>: *word = list + sizeof(gx_command_list)
	*first = gp0.draw_mode | draw_mode
	record.cursor = first + sizeof(word)
	record.draw_mode = draw_mode
	local target_x<const> = target_origin & 0x0000ffff
	local target_y<const> = target_origin >> 16
	record.page_x = target_x
	record.page_y = target_y
	record.target_x = target_x
	record.target_y = target_y
	record.drawing_offset = gp0.drawing_offset_word(target_x, target_y)
end

-- The packets go to the GPU in order; the list is empty again and continues
-- from the GPU state they leave behind.
function command_list.submit(list)
	local record<const>: *gx_command_list = list
	local first<const> = list + sizeof(gx_command_list)
	local cursor<const> = record.cursor
	if cursor == first then
		return
	end
	dma.wait0_idle()
	dma.wait1_idle()
	dma.copy_to_gp0(first, (cursor - first) >> 2)
	dma.wait0_idle()
	record.cursor = first
end

-- Makes room for word_count more words: when they do not fit, what the list
-- holds goes to the GPU first.
function command_list.reserve(list, word_count)
	local record<const>: *gx_command_list = list
	if record.cursor + word_count * sizeof(word) > record.limit then
		command_list.submit(list)
	end
end

-- Returns once the GPU has run every packet.
function command_list.submit_fenced(list)
	local record<const>: *gx_command_list = list
	command_list.reserve(list, 1)
	local cursor<const>: *word = record.cursor
	*cursor = gp0.irq_request
	record.cursor = cursor + sizeof(word)
	local passed<const> = fence.passed()
	command_list.submit(list)
	fence.wait(passed)
end

-- What follows is drawn with 0, 0 at this point of the target page.
function command_list.origin(list, x, y)
	local record<const>: *gx_command_list = list
	local target_x<const>, target_y<const> = record.page_x + round(x), record.page_y + round(y)
	record.target_x = target_x
	record.target_y = target_y
	local drawing_offset<const> = gp0.drawing_offset_word(target_x, target_y)
	if drawing_offset == record.drawing_offset then return end
	local cursor<const>: *word = record.cursor
	*cursor = drawing_offset
	record.cursor = cursor + sizeof(word)
	record.drawing_offset = drawing_offset
end

function command_list.mode(list, draw_mode)
	local record<const>: *gx_command_list = list
	if draw_mode == record.draw_mode then
		return
	end
	if draw_mode >= gp0.absent_draw_mode then
		error('A draw mode comes from the page of a GX texture that is not in video memory.')
	end
	local cursor<const>: *word = record.cursor
	*cursor = gp0.draw_mode | draw_mode
	record.cursor = cursor + sizeof(word)
	record.draw_mode = draw_mode
end

-- A textured polygon latches the page, format and blend from UV1.
-- Only a change outside those bits needs a preceding E1 command.
function command_list.polygon_mode(list, draw_mode)
	local record<const>: *gx_command_list = list
	local current<const> = record.draw_mode
	if current == draw_mode then return end
	if ((current ~ draw_mode) & ~0x09ff) ~= 0 then
		command_list.mode(list, draw_mode)
	else
		record.draw_mode = draw_mode
	end
end

function command_list.texture_window(list, window_word)
	local record<const>: *gx_command_list = list
	local cursor<const>: *word = record.cursor
	*cursor = gp0.texture_window | window_word
	record.cursor = cursor + sizeof(word)
end

function command_list.mask(list, mode_word)
	local record<const>: *gx_command_list = list
	local cursor<const>: *word = record.cursor
	*cursor = gp0.mask_bit_mode | mode_word
	record.cursor = cursor + sizeof(word)
end

function command_list.clear(list, origin_word, size_word, color)
	local record<const>: *gx_command_list = list
	local packet<const>: *gp0_rectangle_packet = record.cursor
	packet.command = gp0.fill_rectangle | gp0.argb_to_rgb(color)
	packet.position = origin_word
	packet.size = size_word
	record.cursor = packet + sizeof(gp0_rectangle_packet)
end

local emit_rect_color<const> = function(list, opcode, x0, y0, x1, y1, color)
	local record<const>: *gx_command_list = list
	local packet<const>: *gp0_rectangle_packet = record.cursor
	packet.command = opcode | gp0.argb_to_rgb(color)
	packet.position = gp0.projected_xy(x0, y0)
	packet.size = gp0.projected_xy(x1 - x0, y1 - y0)
	record.cursor = packet + sizeof(gp0_rectangle_packet)
end

function command_list.rect(list, x0, y0, x1, y1, color)
	emit_rect_color(list, gp0.draw_rectangle, x0, y0, x1, y1, color)
end

-- Horizontal rectangle spans retain one origin, height and color while their
-- producer supplies dense integral geometry views. The shared command word is encoded
-- once and the packet cursor advances without per-rectangle method dispatch.
function command_list.horizontal_rect_span(list, indices, count, y_offsets, widths, x, y, height, color)
	local record<const>: *gx_command_list = list
	local target: *word = record.cursor
	local command<const> = gp0.draw_rectangle | gp0.argb_to_rgb(color)
	local base_position<const> = gp0.projected_xy(x, y)
	local position_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position >> 16
	local size_y<const> = height << 16
	for index = 1, count do
		local item_index<const> = indices[index]
		local width<const> = widths[item_index]
		local packet<const>: *gp0_rectangle_packet = target
		packet.command = command
		packet.position = position_x | ((position_y + y_offsets[item_index]) << 16)
		packet.size = (width & 0x0000ffff) | size_y
		target = target + sizeof(gp0_rectangle_packet)
	end
	record.cursor = target
end

function command_list.semitransparent_rect(list, x0, y0, x1, y1, color)
	emit_rect_color(list, gp0.draw_semitransparent_rectangle, x0, y0, x1, y1, color)
end

function command_list.line(list, x0, y0, x1, y1, color)
	local record<const>: *gx_command_list = list
	local packet<const>: *gp0_line_packet = record.cursor
	packet.command = gp0.draw_line | gp0.argb_to_rgb(color)
	packet.position0 = gp0.projected_xy(x0, y0)
	packet.position1 = gp0.projected_xy(x1, y1)
	record.cursor = packet + sizeof(gp0_line_packet)
end

-- GTE SXY words and an already prepared GP0 command retain their native form.
-- Polygon packets share the same ordered word stream as other GP0 commands.
function command_list.triangle_words(list, command_word, sxy0_word, sxy1_word, sxy2_word)
	local record<const>: *gx_command_list = list
	local packet<const>: *gp0_triangle_packet = record.cursor
	packet.command = command_word
	packet.position0 = sxy0_word
	packet.position1 = sxy1_word
	packet.position2 = sxy2_word
	record.cursor = packet + sizeof(gp0_triangle_packet)
end

function command_list.quad_words(list, command_word, sxy0_word, sxy1_word, sxy2_word, sxy3_word)
	local record<const>: *gx_command_list = list
	local packet<const>: *gp0_quad_packet = record.cursor
	packet.command = command_word
	packet.position0 = sxy0_word
	packet.position1 = sxy1_word
	packet.position2 = sxy2_word
	packet.position3 = sxy3_word
	record.cursor = packet + sizeof(gp0_quad_packet)
end

function command_list.triangle(list, x0, y0, x1, y1, x2, y2, color)
	local record<const>: *gx_command_list = list
	local packet<const>: *gp0_triangle_packet = record.cursor
	packet.command = gp0.draw_triangle | gp0.argb_to_rgb(color)
	packet.position0 = gp0.projected_xy(x0, y0)
	packet.position1 = gp0.projected_xy(x1, y1)
	packet.position2 = gp0.projected_xy(x2, y2)
	record.cursor = packet + sizeof(gp0_triangle_packet)
end

function command_list.quad(list, x0, y0, x1, y1, x2, y2, x3, y3, color)
	command_list.quad_words(list, gp0.draw_quad | gp0.argb_to_rgb(color),
		gp0.projected_xy(x0, y0), gp0.projected_xy(x1, y1), gp0.projected_xy(x2, y2), gp0.projected_xy(x3, y3))
end

function command_list.semitransparent_quad(list, x0, y0, x1, y1, x2, y2, x3, y3, color)
	command_list.quad_words(list, gp0.draw_semitransparent_quad | gp0.argb_to_rgb(color),
		gp0.projected_xy(x0, y0), gp0.projected_xy(x1, y1), gp0.projected_xy(x2, y2), gp0.projected_xy(x3, y3))
end

local emit_gouraud_triangle<const> = function(list, opcode, x0, y0, color0, x1, y1, color1, x2, y2, color2)
	local record<const>: *gx_command_list = list
	local packet<const>: *gp0_gouraud_triangle_packet = record.cursor
	packet.command = opcode | gp0.argb_to_rgb(color0)
	packet.position0 = gp0.projected_xy(x0, y0)
	packet.color1 = gp0.argb_to_rgb(color1)
	packet.position1 = gp0.projected_xy(x1, y1)
	packet.color2 = gp0.argb_to_rgb(color2)
	packet.position2 = gp0.projected_xy(x2, y2)
	record.cursor = packet + sizeof(gp0_gouraud_triangle_packet)
end

function command_list.gouraud_triangle(list, x0, y0, color0, x1, y1, color1, x2, y2, color2)
	emit_gouraud_triangle(list, gp0.draw_gouraud_triangle, x0, y0, color0, x1, y1, color1, x2, y2, color2)
end

function command_list.semitransparent_gouraud_triangle(list, x0, y0, color0, x1, y1, color1, x2, y2, color2)
	emit_gouraud_triangle(list, gp0.draw_semitransparent_gouraud_triangle, x0, y0, color0, x1, y1, color1, x2, y2, color2)
end

-- The sorted batch already owns native command/SXY words. Submit the earlier
-- prefix before filling retained storage from offset zero. Every run completes
-- its RAM reads before storage reuse; GPU mode and drawing offset remain in
-- the ordered stream.
function command_list.triangle_words_batch(list, commands, xy0, xy1, xy2, order, count, first)
	if count == 0 then
		return
	end
	command_list.submit(list)
	local record<const>: *gx_command_list = list
	local words<const> = list + sizeof(gx_command_list)
	local triangles_per_run<const> = (record.limit - words) // sizeof(gp0_triangle_packet)
	first = first or 1
	while first <= count do
		local last = first + triangles_per_run - 1
		if last > count then last = count end
		local target: *word = words
		for index = first, last do
			local triangle<const> = order[index]
			local packet<const>: *gp0_triangle_packet = target
			packet.command = commands[triangle]
			packet.position0 = xy0[triangle]
			packet.position1 = xy1[triangle]
			packet.position2 = xy2[triangle]
			target = target + sizeof(gp0_triangle_packet)
		end
		record.cursor = target
		command_list.submit(list)
		first = last + 1
	end
end

-- Integer samples on the top edge cover [left, right). The opposite
-- edge at y+1 is excluded, so a single triangle fills the whole span.
function command_list.textured_span(list, command, mode, clut, left, right, y, u0, u1, v)
	local record<const>: *gx_command_list = list
	command_list.reserve(list, 8)
	command_list.polygon_mode(list, mode)
	local packet<const>: *gp0_textured_triangle_packet = record.cursor
	local position<const> = gp0.pair16(left, y)
	local uv<const> = gp0.uv(u0, v)
	packet.command = command
	packet.position0 = position
	packet.uv0 = clut | uv
	packet.position1 = gp0.pair16(right, y)
	packet.uv1 = gp0.uv_texpage(u1, v, mode)
	packet.position2 = position + 0x10000
	packet.uv2 = uv
	record.cursor = packet + sizeof(gp0_textured_triangle_packet)
end

-- Page-local UV words and one admitted Direct16 page. Stream seven-word
-- packets through retained storage without face objects or transport padding.
function command_list.textured_triangle_words_batch(list, commands, xy0, xy1, xy2, uv0, uv1, uv2, order, first, last, draw_mode)
	if first > last then return end
	command_list.submit(list)
	command_list.polygon_mode(list, draw_mode)
	local record<const>: *gx_command_list = list
	local last_packet<const> = record.limit - sizeof(gp0_textured_triangle_packet)
	local target: *word = record.cursor
	for index = first, last do
		if target > last_packet then
			record.cursor = target
			command_list.submit(list)
			target = record.cursor
		end
		local packet<const>: *gp0_textured_triangle_packet = target
		local face<const> = order[index]
		packet.command = commands[face]
		packet.position0, packet.uv0 = xy0[face], uv0[face]
		packet.position1, packet.uv1 = xy1[face], uv1[face] | (draw_mode << 16)
		packet.position2, packet.uv2 = xy2[face], uv2[face]
		target = target + sizeof(gp0_textured_triangle_packet)
	end
	record.cursor = target
	command_list.submit(list)
end

-- Producer-split surfaces retain one ordered source list with integral offsets.
-- Emit that list through one packet cursor so large surfaces do not redispatch
-- through the ordinary single-image blit path for every texture-page tile.
function command_list.blit_offset_span(list, sources, x, y, color)
	local record<const>: *gx_command_list = list
	local target: *word = record.cursor
	local draw_mode = record.draw_mode
	local base_position<const> = gp0.projected_xy(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local base_y<const> = base_position >> 16
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = gp0.draw_raw_textured_rectangle | 0x00808080
	else
		command = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	local count<const>: *word = sources
	local cursor = sources + sizeof(word)
	for _ = 1, *count do
		local source<const>: *gx_image = cursor
		local offset<const>: *word = cursor + sizeof(gx_image)
		cursor = cursor + sizeof(gx_image) + sizeof(word)
		local page<const>: *gx_page = source.page
		local next_draw_mode<const> = page.mode
		if next_draw_mode ~= draw_mode then
			if next_draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(source) end
			*target = gp0.draw_mode | next_draw_mode
			target = target + sizeof(word)
			draw_mode = next_draw_mode
		end
		local packet<const>: *gp0_textured_rectangle_packet = target
		packet.command = command
		packet.position = ((base_x + (*offset & 0xffff)) & 0x0000ffff)
			| (((base_y + (*offset >> 16)) & 0x0000ffff) << 16)
		packet.uv = source.uv0 + page.clut
		packet.size = source.size
		target = target + sizeof(gp0_textured_rectangle_packet)
	end
	record.cursor = target
	record.draw_mode = draw_mode
end

-- The span writers below are the draw method of a glyph line:
-- line:draw(list, x, y, color).
-- Text layout retains their dense source view and integral x offsets. Round the
-- translated span origin once; adding an integral glyph offset preserves the
-- exact GP0 coordinate word without repeating coordinate conversion per glyph.
function command_list.blit_span(glyphs, list, x, y, color)
	local record<const>: *gx_command_list = list
	local x_offsets<const> = glyphs.x_offsets
	local target: *word = record.cursor
	local draw_mode = record.draw_mode
	local base_position<const> = gp0.projected_xy(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position & 0xffff0000
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = gp0.draw_raw_textured_rectangle | 0x00808080
	else
		command = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	for glyph_index = 1, glyphs.visible_count do
		local source<const>: *gx_image = glyphs[glyph_index]
		local page<const>: *gx_page = source.page
		local next_draw_mode<const> = page.mode
		if next_draw_mode ~= draw_mode then
			if next_draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(source) end
			*target = gp0.draw_mode | next_draw_mode
			target = target + sizeof(word)
			draw_mode = next_draw_mode
		end
		local packet<const>: *gp0_textured_rectangle_packet = target
		packet.command = command
		packet.position = position_y | ((base_x + x_offsets[glyph_index]) & 0x0000ffff)
		packet.uv = source.uv0 + page.clut
		packet.size = source.size
		target = target + sizeof(gp0_textured_rectangle_packet)
	end
	record.cursor = target
	record.draw_mode = draw_mode
end

local blit_fixed_span<const> = function(glyphs, list, x, y, color)
	local record<const>: *gx_command_list = list
	local x_offsets<const> = glyphs.x_offsets
	local target: *word = record.cursor
	local draw_mode = record.draw_mode
	local base_position<const> = gp0.projected_xy(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position & 0xffff0000
	local first<const>: *gx_image = glyphs[1]
	local raw_command<const> = first.command
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = raw_command
	else
		command = (raw_command & gp0.modulated_texture_opcode_mask)
			| gp0.argb_to_texture_rgb(color)
	end
	for glyph_index = 1, glyphs.visible_count do
		local source<const>: *gx_image = glyphs[glyph_index]
		local page<const>: *gx_page = source.page
		local next_draw_mode<const> = page.mode
		if next_draw_mode ~= draw_mode then
			if next_draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(source) end
			*target = gp0.draw_mode | next_draw_mode
			target = target + sizeof(word)
			draw_mode = next_draw_mode
		end
		local packet<const>: *gp0_fixed_textured_rectangle_packet = target
		packet.command = command
		packet.position = position_y | ((base_x + x_offsets[glyph_index]) & 0x0000ffff)
		packet.uv = source.uv0 + page.clut
		target = target + sizeof(gp0_fixed_textured_rectangle_packet)
	end
	record.cursor = target
	record.draw_mode = draw_mode
end

-- Fonts with variable glyph dimensions still retain one draw mode per span.
-- Keep that shape separate so fixed-size fonts do not reload size state for
-- every packet and variable-size fonts do not gain a per-glyph mode branch.
function command_list.blit_uniform_draw_mode_span(glyphs, list, x, y, color)
	local record<const>: *gx_command_list = list
	local x_offsets<const> = glyphs.x_offsets
	local target: *word = record.cursor
	local uniform<const>: *gx_image = glyphs[1]
	local page<const>: *gx_page = uniform.page
	local clut<const> = page.clut
	local draw_mode<const> = page.mode
	if draw_mode ~= record.draw_mode then
		if draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(uniform) end
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		record.draw_mode = draw_mode
	end
	local base_position<const> = gp0.projected_xy(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position & 0xffff0000
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = gp0.draw_raw_textured_rectangle | 0x00808080
	else
		command = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	for glyph_index = 1, glyphs.visible_count do
		local source<const>: *gx_image = glyphs[glyph_index]
		local packet<const>: *gp0_textured_rectangle_packet = target
		packet.command = command
		packet.position = position_y | ((base_x + x_offsets[glyph_index]) & 0x0000ffff)
		packet.uv = source.uv0 + clut
		packet.size = source.size
		target = target + sizeof(gp0_textured_rectangle_packet)
	end
	record.cursor = target
end

-- All glyphs in this span point at the same live page. Eviction and
-- relocation change that page's words, never its identity.
function command_list.blit_uniform_span(glyphs, list, x, y, color)
	local record<const>: *gx_command_list = list
	local x_offsets<const> = glyphs.x_offsets
	local target: *word = record.cursor
	local uniform<const>: *gx_image = glyphs[1]
	local page<const>: *gx_page = uniform.page
	local clut<const> = page.clut
	local draw_mode<const> = page.mode
	if draw_mode ~= record.draw_mode then
		if draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(uniform) end
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		record.draw_mode = draw_mode
	end
	local base_position<const> = gp0.projected_xy(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position & 0xffff0000
	local size_word<const> = uniform.size
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = gp0.draw_raw_textured_rectangle | 0x00808080
	else
		command = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	for glyph_index = 1, glyphs.visible_count do
		local source<const>: *gx_image = glyphs[glyph_index]
		local packet<const>: *gp0_textured_rectangle_packet = target
		packet.command = command
		packet.position = position_y | ((base_x + x_offsets[glyph_index]) & 0x0000ffff)
		packet.uv = source.uv0 + clut
		packet.size = size_word
		target = target + sizeof(gp0_textured_rectangle_packet)
	end
	record.cursor = target
end

local blit_fixed_uniform_span<const> = function(glyphs, list, x, y, color)
	local record<const>: *gx_command_list = list
	local x_offsets<const> = glyphs.x_offsets
	local target: *word = record.cursor
	local uniform<const>: *gx_image = glyphs[1]
	local page<const>: *gx_page = uniform.page
	local clut<const> = page.clut
	local draw_mode<const> = page.mode
	if draw_mode ~= record.draw_mode then
		if draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(uniform) end
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		record.draw_mode = draw_mode
	end
	local base_position<const> = gp0.projected_xy(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position & 0xffff0000
	local raw_command<const> = uniform.command
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = raw_command
	else
		command = (raw_command & gp0.modulated_texture_opcode_mask)
			| gp0.argb_to_texture_rgb(color)
	end
	for glyph_index = 1, glyphs.visible_count do
		local source<const>: *gx_image = glyphs[glyph_index]
		local packet<const>: *gp0_fixed_textured_rectangle_packet = target
		packet.command = command
		packet.position = position_y | ((base_x + x_offsets[glyph_index]) & 0x0000ffff)
		packet.uv = source.uv0 + clut
		target = target + sizeof(gp0_fixed_textured_rectangle_packet)
	end
	record.cursor = target
end

function command_list.span_writer(address, uniform_size, uniform_page)
	if not uniform_size then
		return uniform_page and command_list.blit_uniform_draw_mode_span or command_list.blit_span
	end
	local source<const>: *gx_image = address
	if source.command == (gp0.draw_raw_textured_rectangle | neutral_texture_color) then
		return uniform_page and command_list.blit_uniform_span or command_list.blit_span
	end
	return uniform_page and blit_fixed_uniform_span or blit_fixed_span
end

-- Retained tile rows preserve authored row-major order. The common single
-- coordinate-domain path never reads a per-tile domain selector; maps crossing
-- the GP0 signed-coordinate boundary use the separate stateful path below.
local emit_single_domain_tile_rows<const> = function(
	target,
	rows,
	row_count,
	draw_mode,
	fixed_command
)
	local cursor: *word = target
	local raw_command<const> = gp0.draw_raw_textured_rectangle | neutral_texture_color
	for row_index = 1, row_count do
		local row<const> = rows[row_index]
		local first<const>, last<const> = row.first_visible_source, row.last_visible_source
		if first <= last then
			local modes<const> = row.draw_modes
			local position_words<const> = row.position_words
			local uv_words<const> = row.uv_words
			local row_mode<const> = modes[first]
			if fixed_command ~= nil and row.foreign_size_count == 0
				and row.draw_mode_counts[row_mode] == row.source_count
			then
				if row_mode ~= draw_mode then
					if row_mode >= gp0.absent_draw_mode then gp0.texture_absent(row.sources[first]) end
					*cursor = gp0.draw_mode | row_mode
					cursor = cursor + sizeof(word)
					draw_mode = row_mode
				end
				for source_index = first, last do
					local packet<const>: *gp0_fixed_textured_rectangle_packet = cursor
					packet.command = fixed_command
					packet.position = position_words[source_index]
					packet.uv = uv_words[source_index]
					cursor = cursor + sizeof(gp0_fixed_textured_rectangle_packet)
				end
			else
				local size_words<const> = row.size_words
				for source_index = first, last do
					local next_draw_mode<const> = modes[source_index]
					if next_draw_mode ~= draw_mode then
						if next_draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(row.sources[source_index]) end
						*cursor = gp0.draw_mode | next_draw_mode
						cursor = cursor + sizeof(word)
						draw_mode = next_draw_mode
					end
					local packet<const>: *gp0_textured_rectangle_packet = cursor
					packet.command = raw_command
					packet.position = position_words[source_index]
					packet.uv = uv_words[source_index]
					packet.size = size_words[source_index]
					cursor = cursor + sizeof(gp0_textured_rectangle_packet)
				end
			end
		end
	end
	return cursor, draw_mode
end

local emit_multi_domain_tile_rows<const> = function(
	target,
	rows,
	row_count,
	first_visible_column,
	coordinate_domain_columns,
	tile_size,
	offset_origin_x,
	offset_y,
	drawing_offset,
	draw_mode
)
	local cursor: *word = target
	local command<const> = gp0.draw_raw_textured_rectangle | neutral_texture_color
	local coordinate_domain = 0
	for row_index = 1, row_count do
		local row<const> = rows[row_index]
		local coordinate_domains<const> = row.coordinate_domains
		local modes<const> = row.draw_modes
		local size_words<const> = row.size_words
		local uv_words<const> = row.uv_words
		local position_words<const> = row.position_words
		for source_index = row.first_visible_source, row.last_visible_source do
			local next_coordinate_domain<const> = coordinate_domains[source_index]
			if next_coordinate_domain ~= coordinate_domain then
				coordinate_domain = next_coordinate_domain
				local domain_first_column<const> = ((coordinate_domain - 1) * coordinate_domain_columns) + 1
				local offset_x<const> = offset_origin_x
					+ ((domain_first_column - first_visible_column) * tile_size)
				local next_drawing_offset<const> = gp0.drawing_offset_word(round(offset_x), round(offset_y))
				if next_drawing_offset ~= drawing_offset then
					*cursor = next_drawing_offset
					cursor = cursor + sizeof(word)
					drawing_offset = next_drawing_offset
				end
			end
			local next_draw_mode<const> = modes[source_index]
			if next_draw_mode ~= draw_mode then
				if next_draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(row.sources[source_index]) end
				*cursor = gp0.draw_mode | next_draw_mode
				cursor = cursor + sizeof(word)
				draw_mode = next_draw_mode
			end
			local packet<const>: *gp0_textured_rectangle_packet = cursor
			packet.command = command
			packet.position = position_words[source_index]
			packet.uv = uv_words[source_index]
			packet.size = size_words[source_index]
			cursor = cursor + sizeof(gp0_textured_rectangle_packet)
		end
	end
	return cursor, drawing_offset, draw_mode
end

function command_list.tile_layer(
	list,
	rows,
	row_count,
	first_visible_column,
	last_visible_column,
	coordinate_domain_columns,
	tile_size,
	origin_x,
	origin_y
)
	local record<const>: *gx_command_list = list
	local target: *word = record.cursor
	local draw_mode = record.draw_mode
	local base_drawing_offset<const> = record.drawing_offset
	local drawing_offset = base_drawing_offset
	local offset_y<const> = record.target_y + origin_y
	local first_coordinate_domain<const> = ((first_visible_column - 1) // coordinate_domain_columns) + 1
	local last_coordinate_domain<const> = ((last_visible_column - 1) // coordinate_domain_columns) + 1
	if first_coordinate_domain == last_coordinate_domain then
		local domain_first_column<const> = ((first_coordinate_domain - 1) * coordinate_domain_columns) + 1
		local offset_x<const> = record.target_x + origin_x
			+ ((domain_first_column - first_visible_column) * tile_size)
		local next_drawing_offset<const> = gp0.drawing_offset_word(round(offset_x), round(offset_y))
		if next_drawing_offset ~= drawing_offset then
			*target = next_drawing_offset
			target = target + sizeof(word)
			drawing_offset = next_drawing_offset
		end
		local fixed_command<const> = fixed_blit_commands[gp0.pair16(tile_size, tile_size)]
		target, draw_mode = emit_single_domain_tile_rows(
			target,
			rows,
			row_count,
			draw_mode,
			fixed_command
		)
	else
		target, drawing_offset, draw_mode = emit_multi_domain_tile_rows(
			target,
			rows,
			row_count,
			first_visible_column,
			coordinate_domain_columns,
			tile_size,
			record.target_x + origin_x,
			offset_y,
			drawing_offset,
			draw_mode
		)
	end
	if drawing_offset ~= base_drawing_offset then
		*target = base_drawing_offset
		target = target + sizeof(word)
	end
	record.cursor = target
	record.draw_mode = draw_mode
end

-- Read an aligned directory of byte offsets into immutable fixed-cell rows.
-- A row carries its byte count followed by (column, count, ordinals...) spans;
-- the current atlas projection supplies the raw words for each ordinal. The
-- body starts with its own draw mode and uses local destination positions.
function command_list.prepare_fixed_tile_tape(storage, tape, directory, row_count, tile_size, palette_modes, palette_uvs)
	local cursor: *word = storage
	local modes<const>: *word = palette_modes
	local uvs<const>: *word = palette_uvs
	local rows<const>: *word = directory
	local draw_mode = -1
	local fixed_command<const> = fixed_blit_commands[gp0.pair16(tile_size, tile_size)]
	local row_step<const> = tile_size << 16
	local y = 0
	for row_index = 0, row_count - 1 do
		local row<const>: *u8 = tape + rows[row_index]
		local size<const> = row[0]
		local index = 1
		while index < size do
			local end_index<const> = index + 1 + row[index + 1]
			local position = y | (row[index] * tile_size)
			for source_index = index + 2, end_index do
				local ordinal<const> = row[source_index]
				local mode<const> = modes[ordinal]
				if mode ~= draw_mode then
					if mode >= gp0.absent_draw_mode then
						error('A fixed tile tape draws from a GX texture that is not in video memory.')
					end
					*cursor = gp0.draw_mode | mode
					cursor = cursor + sizeof(word)
					draw_mode = mode
				end
				local packet<const>: *gp0_fixed_textured_rectangle_packet = cursor
				packet.command = fixed_command
				packet.position = position
				packet.uv = uvs[ordinal]
				cursor = cursor + sizeof(gp0_fixed_textured_rectangle_packet)
				position = position + tile_size
			end
			index = end_index + 1
		end
		y = y + row_step
	end
	return (cursor - storage) >> 2, draw_mode
end

-- Append into the existing ordered frame, not a separate GPU submission.
-- The active draw page supplies the offset, and the caller retains the body
-- unchanged until the DMA COPY has finished reading it.
function command_list.append_fixed_tile_tape(list, body, count, final_draw_mode, origin_x, origin_y)
	local record<const>: *gx_command_list = list
	local cursor: *word = record.cursor
	local base_drawing_offset<const> = record.drawing_offset
	local offset<const> = gp0.drawing_offset_word(round(record.target_x + origin_x), round(record.target_y + origin_y))
	if offset ~= base_drawing_offset then
		*cursor = offset
		cursor = cursor + sizeof(word)
	end
	if count ~= 0 then
		local source: *word = body
		if *source == (gp0.draw_mode | record.draw_mode) then
			source = source + sizeof(word)
			count = count - 1
		end
		dma.wait0_idle()
		dma.copy_ram_words(source, cursor, count)
		dma.wait0_idle()
		cursor = cursor + count * sizeof(word)
		record.draw_mode = final_draw_mode
	end
	if offset ~= base_drawing_offset then
		*cursor = base_drawing_offset
		cursor = cursor + sizeof(word)
	end
	record.cursor = cursor
end

return command_list
