local dma<const> = require('cartlib/dma')
local gp0<const> = require('cartlib/gx/gp0')
local round<const> = require('cartlib/gx/round')
local gx_display<const> = require('cartlib/gx/display')
local gx_gpu<const> = require('cartlib/gx/gpu')
local gx_vram<const> = require('cartlib/gx/vram')
local irq<const> = require('cartlib/irq')
local irq_source<const> = require('cartlib/irq/source')

local stream_to_gp0<const>, wait<const> = dma.stream_to_gp0, dma.wait

local gpu_completion_sequence = 0
-- The page that the display shows as soon as the GPU has drawn it.
local coming_page

local on_gpu_irq<const> = function()
	gpu_completion_sequence = gpu_completion_sequence + 1
	if coming_page then
		gx_display.origin(coming_page)
		coming_page = nil
	end
	gx_gpu.ack_irq()
end

local init_gpu_irq<const> = function()
	irq.register(irq_source.gpu, on_gpu_irq)
end
init_gpu_irq()

local draw_list<const> = {}
draw_list.__index = draw_list

local command_list<const> = {}
-- The list of each block of packet words that new was given.
local lists<const> = {}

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

struct gp0_textured_quad_packet
	command: word
	position0: word
	uv0: word
	position1: word
	uv1: word
	position2: word
	uv2: word
	position3: word
	uv3: word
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

local textured_rectangle_packet_size<const> = sizeof(gp0_textured_rectangle_packet)
local fixed_textured_rectangle_packet_size<const> = sizeof(gp0_fixed_textured_rectangle_packet)
local rectangle_packet_size<const> = sizeof(gp0_rectangle_packet)
local neutral_texture_color<const> = 0x00808080
local fixed_blit_commands<const> = {
	[gp0.rectangle_size_1x1] = gp0.draw_raw_textured_rectangle_1x1 | neutral_texture_color,
	[gp0.rectangle_size_8x8] = gp0.draw_raw_textured_rectangle_8x8 | neutral_texture_color,
	[gp0.rectangle_size_16x16] = gp0.draw_raw_textured_rectangle_16x16 | neutral_texture_color,
}

-- Gives the GPU what the list holds so far and does not wait, so that it draws while the CPU goes on. What
-- follows comes behind it in the list.
function command_list.send(draw)
	-- What a camera sees larger or smaller; see zoom.lua.
	if draw.magnify then return draw:magnify() end
	local words<const>: *word = draw.words
	stream_to_gp0(words + draw.sent_count * sizeof(word), words + draw.word_count * sizeof(word))
	draw.sent_count = draw.word_count
end

-- Sends the list and waits until it can be filled from its start again.
function command_list.submit(draw)
	if draw.word_count == 0 then
		return
	end
	if draw.magnify then return draw:magnify() end
	local words<const>: *word = draw.words
	stream_to_gp0(words + draw.sent_count * sizeof(word), words + draw.word_count * sizeof(word))
	wait()
	draw.word_count, draw.sent_count = 0, 0
end

-- The caller owns the packet storage capacity. DMA may split the ordered
-- word stream anywhere; GP0 retains packet assembly across ingress bursts.
function command_list.new(words, word_capacity)
	local draw<const> = setmetatable({
		words = words,
		word_capacity = word_capacity,
		word_count = 0,
		sent_count = 0,
		draw_mode = gp0.draw_mode_blend_half,
	}, draw_list)
	lists[words] = draw
	return draw
end

-- GP0 runs in order: an upload sent now lands before the packets a list still
-- holds, which would then draw from the uploaded texture's VRAM.
function command_list.unsent()
	for _, draw in pairs(lists) do
		if draw.word_count ~= draw.sent_count then return true end
	end
	return false
end

-- Drops the packets that were not sent. What the GPU holds is then no longer
-- what the list assumes: begin it again before drawing.
function command_list.discard(draw)
	draw.word_count = draw.sent_count
end

-- The list itself again, after a layer that zoom.lua made larger or smaller.
function command_list.leave_layer(draw)
	draw.words, draw.word_capacity = draw.list_words, draw.list_capacity
	draw.word_count, draw.sent_count = draw.list_count, draw.list_sent
	draw.magnify = nil
end

function command_list.begin(draw, draw_mode, target_origin)
	if draw.magnify then command_list.leave_layer(draw) end
	-- The packets of the frame before can still be on their way.
	if draw.sent_count ~= 0 then wait() end
	local words<const>: *word = draw.words
	words[0] = gp0.draw_mode | draw_mode
	draw.word_count, draw.sent_count = 1, 0
	draw.draw_mode = draw_mode
	local target_x<const> = target_origin & 0x0000ffff
	local target_y<const> = target_origin >> 16
	draw.page_x = target_x
	draw.page_y = target_y
	draw.target_x = target_x
	draw.target_y = target_y
	local drawing_offset<const> = gp0.drawing_offset_word(target_x, target_y)
	draw.base_drawing_offset = drawing_offset
	draw.drawing_offset = drawing_offset
end

-- What follows is drawn with 0, 0 at this point of the target page.
function draw_list:origin(x, y)
	local target_x<const>, target_y<const> = self.page_x + round(x), self.page_y + round(y)
	self.target_x = target_x
	self.target_y = target_y
	local drawing_offset<const> = gp0.drawing_offset_word(target_x, target_y)
	if drawing_offset == self.drawing_offset then return end
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = drawing_offset
	self.word_count = index + 1
	self.base_drawing_offset = drawing_offset
	self.drawing_offset = drawing_offset
end

-- What the page shows of the layer that is being drawn: its left, top, right and bottom in that layer.
function draw_list:view()
	local left, top = self.page_x - self.target_x, self.page_y - self.target_y
	local page_size<const> = gx_vram.page_size
	if self.magnify then
		local seen<const> = 1 / self.zoom_scale
		left = left + (self.zoom_x - self.page_x) * (1 - seen)
		top = top + (self.zoom_y - self.page_y) * (1 - seen)
		return left, top, left + (page_size & 0xffff) * seen, top + (page_size >> 16) * seen
	end
	return left, top, left + (page_size & 0xffff), top + (page_size >> 16)
end

function command_list.submit_fenced(draw)
	if draw.word_count == draw.word_capacity then
		command_list.submit(draw)
	end
	local index<const> = draw.word_count
	local words<const>: *word = draw.words
	words[index] = gp0.irq_request
	draw.word_count = index + 1
	-- The interrupt of a page would end the wait below too early.
	while coming_page do
		await interrupt
	end
	local completion_sequence<const> = gpu_completion_sequence
	command_list.submit(draw)
	while gpu_completion_sequence == completion_sequence do
		await interrupt
	end
end

-- Sends the last packets of `page`. The display shows it once the GPU has drawn it, and what is sent after it goes to
-- `next_page`: call wait_page before that.
function command_list.send_page(draw, page, next_page, page_size)
	if draw.word_count + 4 > draw.word_capacity then
		command_list.submit(draw)
	end
	local index<const> = draw.word_count
	local words<const>: *word = draw.words
	words[index] = gp0.irq_request
	words[index + 1], words[index + 2], words[index + 3] = gx_gpu.target_words(next_page, page_size)
	draw.word_count = index + 4
	coming_page = page
	command_list.send(draw)
end

function command_list.wait_page()
	while coming_page do
		await interrupt
	end
end

function draw_list:clear(origin_word, size_word, color)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = gp0.fill_rectangle | gp0.argb_to_rgb(color)
	words[index + 1] = origin_word
	words[index + 2] = size_word
	self.word_count = index + 3
end

function draw_list:mode(draw_mode)
	if draw_mode == self.draw_mode then
		return
	end
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = gp0.draw_mode | draw_mode
	self.word_count = index + 1
	self.draw_mode = draw_mode
end

function draw_list:texture_window(window_word)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = gp0.texture_window | window_word
	self.word_count = index + 1
end

function draw_list:mask(mode_word)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = gp0.mask_bit_mode | mode_word
	self.word_count = index + 1
end

-- Rectangles and quads are drawn in such numbers that the opaque and the
-- semitransparent one each write their own packet: a shared writer costs every
-- shape a second call. A size is not below zero, so
-- its nearest whole number needs no look at the sign.
function draw_list:rect(x0, y0, x1, y1, color)
	local index<const> = self.word_count
	local packet<const>: *gp0_rectangle_packet = self.words + index * sizeof(word)
	packet.command = gp0.draw_rectangle | gp0.argb_to_rgb(color)
	packet.position = gp0.projected_xy(x0, y0)
	packet.size = gp0.pair16((x1 - x0 + 0.5) // 1, (y1 - y0 + 0.5) // 1)
	self.word_count = index + 3
end

-- Horizontal rectangle spans retain one origin, height and color while their
-- producer supplies dense integral geometry views. The shared command word is encoded
-- once and the packet cursor advances without per-rectangle method dispatch.
function draw_list:horizontal_rect_span(indices, count, y_offsets, widths, x, y, height, color)
	local words<const>: *word = self.words
	local target: *word = words + self.word_count * sizeof(word)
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
		target = target + rectangle_packet_size
	end
	self.word_count = (target - words) >> 2
end

function draw_list:semitransparent_rect(x0, y0, x1, y1, color)
	local index<const> = self.word_count
	local packet<const>: *gp0_rectangle_packet = self.words + index * sizeof(word)
	packet.command = gp0.draw_semitransparent_rectangle | gp0.argb_to_rgb(color)
	packet.position = gp0.projected_xy(x0, y0)
	packet.size = gp0.pair16((x1 - x0 + 0.5) // 1, (y1 - y0 + 0.5) // 1)
	self.word_count = index + 3
end

function draw_list:line(x0, y0, x1, y1, color)
	local index<const> = self.word_count
	local packet<const>: *gp0_line_packet = self.words + index * sizeof(word)
	packet.command = gp0.draw_line | gp0.argb_to_rgb(color)
	packet.position0 = gp0.projected_xy(x0, y0)
	packet.position1 = gp0.projected_xy(x1, y1)
	self.word_count = index + 3
end

function draw_list:quad(x0, y0, x1, y1, x2, y2, x3, y3, color)
	local index<const> = self.word_count
	local packet<const>: *gp0_quad_packet = self.words + index * sizeof(word)
	packet.command = gp0.draw_quad | gp0.argb_to_rgb(color)
	packet.position0 = gp0.projected_xy(x0, y0)
	packet.position1 = gp0.projected_xy(x1, y1)
	packet.position2 = gp0.projected_xy(x2, y2)
	packet.position3 = gp0.projected_xy(x3, y3)
	self.word_count = index + 5
end

function draw_list:semitransparent_quad(x0, y0, x1, y1, x2, y2, x3, y3, color)
	local index<const> = self.word_count
	local packet<const>: *gp0_quad_packet = self.words + index * sizeof(word)
	packet.command = gp0.draw_semitransparent_quad | gp0.argb_to_rgb(color)
	packet.position0 = gp0.projected_xy(x0, y0)
	packet.position1 = gp0.projected_xy(x1, y1)
	packet.position2 = gp0.projected_xy(x2, y2)
	packet.position3 = gp0.projected_xy(x3, y3)
	self.word_count = index + 5
end

function draw_list:triangle(x0, y0, x1, y1, x2, y2, color)
	local index<const> = self.word_count
	local packet<const>: *gp0_triangle_packet = self.words + index * sizeof(word)
	packet.command = gp0.draw_triangle | gp0.argb_to_rgb(color)
	packet.position0 = gp0.projected_xy(x0, y0)
	packet.position1 = gp0.projected_xy(x1, y1)
	packet.position2 = gp0.projected_xy(x2, y2)
	self.word_count = index + 4
end

-- GTE SXY words and an already prepared GP0 command retain their native form.
-- Polygon packets share the same ordered word stream as other GP0 commands.
function draw_list:triangle_words(command_word, sxy0_word, sxy1_word, sxy2_word)
	local index<const> = self.word_count
	local packet<const>: *gp0_triangle_packet = self.words + index * sizeof(word)
	packet.command = command_word
	packet.position0 = sxy0_word
	packet.position1 = sxy1_word
	packet.position2 = sxy2_word
	self.word_count = index + 4
end

-- The sorted batch already owns native command/SXY words. Submit the earlier
-- prefix before filling retained storage from offset zero. Every run completes
-- its RAM reads before storage reuse; GPU mode and drawing offset remain in
-- the ordered stream.
function draw_list:triangle_words_batch(commands, xy0, xy1, xy2, order, count, first)
	if count == 0 then
		return
	end
	command_list.submit(self)
	local words<const>: *word = self.words
	local triangles_per_run<const> = self.word_capacity >> 2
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
		self.word_count = (last - first + 1) << 2
		command_list.submit(self)
		first = last + 1
	end
end

-- Integer samples on the top edge cover [left, right). The opposite
-- edge at y+1 is excluded, so a single triangle fills the whole span.
function command_list.textured_span(draw, command, mode, clut, left, right, y, u0, u1, v)
	if draw.word_count + 8 > draw.word_capacity then command_list.submit(draw) end
	gp0.polygon_mode(draw, mode)
	local at<const> = draw.word_count
	local packet<const>: *gp0_textured_triangle_packet = draw.words + at * sizeof(word)
	local position<const> = gp0.pair16(left, y)
	local uv<const> = gp0.uv(u0, v)
	packet.command = command
	packet.position0 = position
	packet.uv0 = clut | uv
	packet.position1 = gp0.pair16(right, y)
	packet.uv1 = gp0.uv_texpage(u1, v, mode)
	packet.position2 = position + 0x10000
	packet.uv2 = uv
	draw.word_count = at + 7
end

-- Page-local UV words and one admitted Direct16 page. Stream seven-word
-- packets through retained storage without face objects or transport padding.
function draw_list:textured_triangle_words_batch(commands, xy0, xy1, xy2, uv0, uv1, uv2, order, first, last, draw_mode)
	if first > last then return end
	command_list.submit(self)
	gp0.polygon_mode(self, draw_mode)
	for index = first, last do
		if self.word_count + 7 > self.word_capacity then command_list.submit(self) end
		local at<const> = self.word_count
		local packet<const>: *gp0_textured_triangle_packet = self.words + at * sizeof(word)
		local face<const> = order[index]
		packet.command = commands[face]
		packet.position0, packet.uv0 = xy0[face], uv0[face]
		packet.position1, packet.uv1 = xy1[face], uv1[face] | (draw_mode << 16)
		packet.position2, packet.uv2 = xy2[face], uv2[face]
		self.word_count = at + 7
	end
	command_list.submit(self)
end

function draw_list:quad_words(command_word, sxy0_word, sxy1_word, sxy2_word, sxy3_word)
	local index<const> = self.word_count
	local packet<const>: *gp0_quad_packet = self.words + index * sizeof(word)
	packet.command = command_word
	packet.position0 = sxy0_word
	packet.position1 = sxy1_word
	packet.position2 = sxy2_word
	packet.position3 = sxy3_word
	self.word_count = index + 5
end

local emit_gouraud_triangle<const> = function(self, opcode, x0, y0, color0, x1, y1, color1, x2, y2, color2)
	local index<const> = self.word_count
	local packet<const>: *gp0_gouraud_triangle_packet = self.words + index * sizeof(word)
	packet.command = opcode | gp0.argb_to_rgb(color0)
	packet.position0 = gp0.projected_xy(x0, y0)
	packet.color1 = gp0.argb_to_rgb(color1)
	packet.position1 = gp0.projected_xy(x1, y1)
	packet.color2 = gp0.argb_to_rgb(color2)
	packet.position2 = gp0.projected_xy(x2, y2)
	self.word_count = index + 6
end

function draw_list:gouraud_triangle(x0, y0, color0, x1, y1, color1, x2, y2, color2)
	emit_gouraud_triangle(self, gp0.draw_gouraud_triangle, x0, y0, color0, x1, y1, color1, x2, y2, color2)
end

function draw_list:semitransparent_gouraud_triangle(x0, y0, color0, x1, y1, color1, x2, y2, color2)
	emit_gouraud_triangle(self, gp0.draw_semitransparent_gouraud_triangle, x0, y0, color0, x1, y1, color1, x2, y2, color2)
end

-- The producer chooses the opcode. Only variable rectangles carry a size.
function command_list.blit(address, draw, x, y)
	local source<const>: *gx_image = address
	local page<const>: *gx_page = source.page
	local mode<const> = page.mode
	if mode ~= draw.draw_mode then
		if mode >= gp0.absent_draw_mode then gp0.texture_absent(address) end
		draw:mode(mode)
	end
	local at<const> = draw.word_count
	local packet<const>: *gp0_textured_rectangle_packet = draw.words + at * sizeof(word)
	local command<const> = source.command
	packet.command = command
	packet.position = gp0.projected_xy(x, y)
	packet.uv = source.uv0 + page.clut
	if command == (gp0.draw_raw_textured_rectangle | neutral_texture_color) then
		packet.size = source.size
		draw.word_count = at + 4
	else
		draw.word_count = at + 3
	end
end

-- Producer-split surfaces retain one ordered source list with integral offsets.
-- Emit that list through one packet cursor so large surfaces do not redispatch
-- through the ordinary single-image blit path for every texture-page tile.
function command_list.blit_offset_span(draw, sources, x, y, color)
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode = draw.draw_mode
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
		target = target + textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
	draw.draw_mode = draw_mode
end

-- Text layout retains their dense source view and integral x offsets. Round the
-- translated span origin once; adding an integral glyph offset preserves the
-- exact GP0 coordinate word without repeating coordinate conversion per glyph.
function command_list.blit_span(glyphs, draw, x, y, color)
	local x_offsets<const> = glyphs.x_offsets
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode = draw.draw_mode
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
		target = target + textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
	draw.draw_mode = draw_mode
end

local blit_fixed_span<const> = function(glyphs, draw, x, y, color)
	local x_offsets<const> = glyphs.x_offsets
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode = draw.draw_mode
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
		target = target + fixed_textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
	draw.draw_mode = draw_mode
end

-- Fonts with variable glyph dimensions still retain one draw mode per span.
-- Keep that shape separate so fixed-size fonts do not reload size state for
-- every packet and variable-size fonts do not gain a per-glyph mode branch.
function command_list.blit_uniform_draw_mode_span(glyphs, draw, x, y, color)
	local x_offsets<const> = glyphs.x_offsets
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local uniform<const>: *gx_image = glyphs[1]
	local page<const>: *gx_page = uniform.page
	local clut<const> = page.clut
	local draw_mode<const> = page.mode
	if draw_mode ~= draw.draw_mode then
		if draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(uniform) end
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		draw.draw_mode = draw_mode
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
		target = target + textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
end

-- All glyphs in this span point at the same live page. Eviction and
-- relocation change that page's words, never its identity.
function command_list.blit_uniform_span(glyphs, draw, x, y, color)
	local x_offsets<const> = glyphs.x_offsets
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local uniform<const>: *gx_image = glyphs[1]
	local page<const>: *gx_page = uniform.page
	local clut<const> = page.clut
	local draw_mode<const> = page.mode
	if draw_mode ~= draw.draw_mode then
		if draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(uniform) end
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		draw.draw_mode = draw_mode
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
		target = target + textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
end

local blit_fixed_uniform_span<const> = function(glyphs, draw, x, y, color)
	local x_offsets<const> = glyphs.x_offsets
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local uniform<const>: *gx_image = glyphs[1]
	local page<const>: *gx_page = uniform.page
	local clut<const> = page.clut
	local draw_mode<const> = page.mode
	if draw_mode ~= draw.draw_mode then
		if draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(uniform) end
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		draw.draw_mode = draw_mode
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
		target = target + fixed_textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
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
					cursor = cursor + fixed_textured_rectangle_packet_size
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
					cursor = cursor + textured_rectangle_packet_size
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
			cursor = cursor + textured_rectangle_packet_size
		end
	end
	return cursor, drawing_offset, draw_mode
end

function command_list.tile_layer(
	draw,
	rows,
	row_count,
	first_visible_column,
	last_visible_column,
	coordinate_domain_columns,
	tile_size,
	origin_x,
	origin_y
)
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode = draw.draw_mode
	local drawing_offset = draw.drawing_offset
	local offset_y<const> = draw.target_y + origin_y
	local first_coordinate_domain<const> = ((first_visible_column - 1) // coordinate_domain_columns) + 1
	local last_coordinate_domain<const> = ((last_visible_column - 1) // coordinate_domain_columns) + 1
	if first_coordinate_domain == last_coordinate_domain then
		local domain_first_column<const> = ((first_coordinate_domain - 1) * coordinate_domain_columns) + 1
		local offset_x<const> = draw.target_x + origin_x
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
			draw.target_x + origin_x,
			offset_y,
			drawing_offset,
			draw_mode
		)
	end
	local base_drawing_offset<const> = draw.base_drawing_offset
	if drawing_offset ~= base_drawing_offset then
		*target = base_drawing_offset
		target = target + sizeof(word)
	end
	draw.word_count = (target - words) >> 2
	draw.draw_mode = draw_mode
	draw.drawing_offset = base_drawing_offset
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
				cursor = cursor + fixed_textured_rectangle_packet_size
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
function command_list.append_fixed_tile_tape(draw, body, count, final_draw_mode, origin_x, origin_y)
	local words<const>: *word = draw.words
	local cursor: *word = words + draw.word_count * sizeof(word)
	local offset<const> = gp0.drawing_offset_word(round(draw.target_x + origin_x), round(draw.target_y + origin_y))
	if offset ~= draw.drawing_offset then
		*cursor = offset
		cursor = cursor + sizeof(word)
	end
	if count ~= 0 then
		local source: *word = body
		if *source == (gp0.draw_mode | draw.draw_mode) then
			source = source + sizeof(word)
			count = count - 1
		end
		dma.copy_ram_words(source, cursor, count)
		wait()
		cursor = cursor + count * sizeof(word)
		draw.draw_mode = final_draw_mode
	end
	local base_drawing_offset<const> = draw.base_drawing_offset
	if offset ~= base_drawing_offset then
		*cursor = base_drawing_offset
		cursor = cursor + sizeof(word)
	end
	draw.word_count = (cursor - words) >> 2
	draw.drawing_offset = base_drawing_offset
end

return command_list
