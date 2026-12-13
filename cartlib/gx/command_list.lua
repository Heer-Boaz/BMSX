local dma<const> = require('cartlib/dma')
local gp0<const> = require('cartlib/gx/gp0')
local gx_gpu<const> = require('cartlib/gx/gpu')
local irq<const> = require('cartlib/irq')
local irq_source<const> = require('cartlib/irq/source')

local gpu_completion_sequence = 0

local on_gpu_irq<const> = function()
	gpu_completion_sequence = gpu_completion_sequence + 1
	gx_gpu.ack_irq()
end

local init_gpu_irq<const> = function()
	irq.register(irq_source.gpu, on_gpu_irq)
end
init_gpu_irq()

local draw_list<const> = {}
draw_list.__index = draw_list

local command_list<const> = {}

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

function command_list.submit(draw)
	if draw.word_count == 0 then
		return
	end
	dma.wait0_idle()
	dma.wait1_idle()
	dma.copy_to_gp0(draw.words, draw.word_count)
	dma.wait0_idle()
	draw.word_count = 0
end

-- The caller owns the packet storage capacity. DMA may split the ordered
-- word stream anywhere; GP0 retains packet assembly across ingress bursts.
function command_list.new(words, word_capacity)
	return setmetatable({
		words = words,
		word_capacity = word_capacity,
		word_count = 0,
		draw_mode = gp0.draw_mode_blend_half,
	}, draw_list)
end

function command_list.begin(draw, draw_mode, target_origin)
	local words<const>: *word = draw.words
	words[0] = gp0.draw_mode | draw_mode
	draw.word_count = 1
	draw.draw_mode = draw_mode
	local target_x<const> = target_origin & 0x0000ffff
	local target_y<const> = target_origin >> 16
	draw.target_x = target_x
	draw.target_y = target_y
	local drawing_offset<const> = gp0.drawing_offset_word(target_x, target_y)
	draw.base_drawing_offset = drawing_offset
	draw.drawing_offset = drawing_offset
end

function command_list.submit_fenced(draw)
	if draw.word_count == draw.word_capacity then
		command_list.submit(draw)
	end
	local index<const> = draw.word_count
	local words<const>: *word = draw.words
	words[index] = gp0.irq_request
	draw.word_count = index + 1
	local completion_sequence<const> = gpu_completion_sequence
	command_list.submit(draw)
	while gpu_completion_sequence == completion_sequence do
		halt_until_irq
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

function draw_list:mask(mode_word)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = gp0.mask_bit_mode | mode_word
	self.word_count = index + 1
end

local emit_rect_color<const> = function(self, opcode, x0, y0, x1, y1, color)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = opcode | gp0.argb_to_rgb(color)
	words[index + 1] = gp0.pair16(x0, y0)
	words[index + 2] = gp0.pair16(x1 - x0, y1 - y0)
	self.word_count = index + 3
end

function draw_list:rect(x0, y0, x1, y1, color)
	emit_rect_color(self, gp0.draw_rectangle, x0, y0, x1, y1, color)
end

-- Horizontal rectangle spans retain one origin, height and color while their
-- producer supplies dense integral geometry views. The shared command word is encoded
-- once and the packet cursor advances without per-rectangle method dispatch.
function draw_list:horizontal_rect_span(indices, count, y_offsets, widths, x, y, height, color)
	local words<const>: *word = self.words
	local target: *word = words + self.word_count * sizeof(word)
	local command<const> = gp0.draw_rectangle | gp0.argb_to_rgb(color)
	local base_position<const> = gp0.pair16(x, y)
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
	emit_rect_color(self, gp0.draw_semitransparent_rectangle, x0, y0, x1, y1, color)
end

function draw_list:line(x0, y0, x1, y1, color)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = gp0.draw_line | gp0.argb_to_rgb(color)
	words[index + 1] = gp0.pair16(x0, y0)
	words[index + 2] = gp0.pair16(x1, y1)
	self.word_count = index + 3
end

local emit_quad_color<const> = function(self, opcode, x0, y0, x1, y1, x2, y2, x3, y3, color)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = opcode | gp0.argb_to_rgb(color)
	words[index + 1] = gp0.pair16(x0, y0)
	words[index + 2] = gp0.pair16(x1, y1)
	words[index + 3] = gp0.pair16(x2, y2)
	words[index + 4] = gp0.pair16(x3, y3)
	self.word_count = index + 5
end

function draw_list:quad(x0, y0, x1, y1, x2, y2, x3, y3, color)
	emit_quad_color(self, gp0.draw_quad, x0, y0, x1, y1, x2, y2, x3, y3, color)
end

function draw_list:semitransparent_quad(x0, y0, x1, y1, x2, y2, x3, y3, color)
	emit_quad_color(self, gp0.draw_semitransparent_quad, x0, y0, x1, y1, x2, y2, x3, y3, color)
end

function draw_list:triangle(x0, y0, x1, y1, x2, y2, color)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = gp0.draw_triangle | gp0.argb_to_rgb(color)
	words[index + 1] = gp0.pair16(x0, y0)
	words[index + 2] = gp0.pair16(x1, y1)
	words[index + 3] = gp0.pair16(x2, y2)
	self.word_count = index + 4
end

-- GTE SXY words and an already prepared GP0 command retain their native form.
-- Polygon packets share the same ordered word stream as other GP0 commands.
function draw_list:triangle_words(command_word, sxy0_word, sxy1_word, sxy2_word)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = command_word
	words[index + 1] = sxy0_word
	words[index + 2] = sxy1_word
	words[index + 3] = sxy2_word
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

-- Page-local UV words and one admitted Direct16 page. Stream seven-word
-- packets through retained storage without face objects or transport padding.
function draw_list:textured_triangle_words_batch(commands, xy0, xy1, xy2, uv0, uv1, uv2, order, first, last, draw_mode)
	command_list.submit(self)
	self:mode(draw_mode)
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

function draw_list:gouraud_triangle(x0, y0, color0, x1, y1, color1, x2, y2, color2)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	words[index] = gp0.draw_gouraud_triangle | gp0.argb_to_rgb(color0)
	words[index + 1] = gp0.pair16(x0, y0)
	words[index + 2] = gp0.argb_to_rgb(color1)
	words[index + 3] = gp0.pair16(x1, y1)
	words[index + 4] = gp0.argb_to_rgb(color2)
	words[index + 5] = gp0.pair16(x2, y2)
	self.word_count = index + 6
end

function draw_list:direct16_rect(source_x, source_y, x, y, width, height, color, rectangle_flip_mode, blend_mode)
	local texture_x<const> = (rectangle_flip_mode & gp0.draw_mode_texture_rectangle_x_flip) ~= 0 and source_x + width - 1 or source_x
	local texture_y<const> = (rectangle_flip_mode & gp0.draw_mode_texture_rectangle_y_flip) ~= 0 and source_y + height - 1 or source_y
	local draw_mode<const> = gp0.direct16_draw_mode(texture_x, texture_y, blend_mode) | rectangle_flip_mode
	self:mode(draw_mode)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	if (color & 0x00ffffff) == 0x00ffffff then
		words[index] = gp0.draw_raw_textured_rectangle | 0x00808080
	else
		words[index] = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	words[index + 1] = gp0.pair16(x, y)
	words[index + 2] = gp0.uv(texture_x, texture_y)
	words[index + 3] = gp0.pair16(width, height)
	self.word_count = index + 4
end

-- An admitted image source is itself the ordinary unflipped raw packet
-- binding. Modulated draws use the source's draw datapath instead; raw blits
-- never decode a color merely to rediscover the GP0 raw-texture opcode.
function command_list.blit(source, draw, x, y)
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode<const> = source._blit_draw_mode
	if draw_mode ~= draw.draw_mode then
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		draw.draw_mode = draw_mode
	end
	local packet<const>: *gp0_textured_rectangle_packet = target
	packet.command = gp0.draw_raw_textured_rectangle | neutral_texture_color
	packet.position = gp0.pair16(x, y)
	packet.uv = source._blit_uv_word
	packet.size = source._size_word
	target = target + textured_rectangle_packet_size
	draw.word_count = (target - words) >> 2
end

local blit_fixed<const> = function(source, draw, x, y)
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode<const> = source._blit_draw_mode
	if draw_mode ~= draw.draw_mode then
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		draw.draw_mode = draw_mode
	end
	local packet<const>: *gp0_fixed_textured_rectangle_packet = target
	packet.command = source._blit_command
	packet.position = gp0.pair16(x, y)
	packet.uv = source._blit_uv_word
	target = target + fixed_textured_rectangle_packet_size
	draw.word_count = (target - words) >> 2
end

-- Image admission selects the native GP0 packet shape once. Ordinary frame
-- rendering therefore writes the hardware's three-word fixed-size sprite
-- packets without rechecking image dimensions at every draw.
function command_list.bind_blit(source)
	local command<const> = fixed_blit_commands[source._size_word]
	source._blit_command = command
	source.blit = command == nil and command_list.blit or blit_fixed
end

-- Producer-split surfaces retain one ordered source list with integral offsets.
-- Emit that list through one packet cursor so large surfaces do not redispatch
-- through the ordinary single-image blit path for every texture-page tile.
function command_list.blit_offset_span(draw, sources, x, y, color)
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode = draw.draw_mode
	local base_position<const> = gp0.pair16(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local base_y<const> = base_position >> 16
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = gp0.draw_raw_textured_rectangle | 0x00808080
	else
		command = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	for source_index = 1, #sources do
		local source<const> = sources[source_index]
		local next_draw_mode<const> = source._blit_draw_mode
		if next_draw_mode ~= draw_mode then
			*target = gp0.draw_mode | next_draw_mode
			target = target + sizeof(word)
			draw_mode = next_draw_mode
		end
		local packet<const>: *gp0_textured_rectangle_packet = target
		packet.command = command
		packet.position = ((base_x + source.offset_x) & 0x0000ffff)
			| (((base_y + source.offset_y) & 0x0000ffff) << 16)
		packet.uv = source._blit_uv_word
		packet.size = source._size_word
		target = target + textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
	draw.draw_mode = draw_mode
end

function draw_list:palette4_rect(texture_x, clut_x, clut_y, source_x, source_y, x, y, width, height, color, rectangle_flip_mode, blend_mode)
	local texture_source_x<const> = (rectangle_flip_mode & gp0.draw_mode_texture_rectangle_x_flip) ~= 0 and source_x + width - 1 or source_x
	local texture_source_y<const> = (rectangle_flip_mode & gp0.draw_mode_texture_rectangle_y_flip) ~= 0 and source_y + height - 1 or source_y
	local draw_mode<const> = gp0.palette4_draw_mode(texture_x, texture_source_x, texture_source_y, blend_mode) | rectangle_flip_mode
	self:mode(draw_mode)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	if (color & 0x00ffffff) == 0x00ffffff then
		words[index] = gp0.draw_raw_textured_rectangle | 0x00808080
	else
		words[index] = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	words[index + 1] = gp0.pair16(x, y)
	words[index + 2] = gp0.uv_clut(texture_source_x, texture_source_y, clut_x, clut_y)
	words[index + 3] = gp0.pair16(width, height)
	self.word_count = index + 4
end

-- Resolved image sources carry placement-dependent draw-mode and UV words.
-- Text layout retains their dense source view and integral x offsets. Round the
-- translated span origin once; adding an integral glyph offset preserves the
-- exact GP0 coordinate word without repeating coordinate conversion per glyph.
function command_list.blit_span(draw, glyphs, x_offsets, first_index, last_index, x, y, color)
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode = draw.draw_mode
	local base_position<const> = gp0.pair16(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position & 0xffff0000
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = gp0.draw_raw_textured_rectangle | 0x00808080
	else
		command = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	for glyph_index = first_index, last_index do
		local source<const> = glyphs[glyph_index]
		local next_draw_mode<const> = source._blit_draw_mode
		if next_draw_mode ~= draw_mode then
			*target = gp0.draw_mode | next_draw_mode
			target = target + sizeof(word)
			draw_mode = next_draw_mode
		end
		local packet<const>: *gp0_textured_rectangle_packet = target
		packet.command = command
		packet.position = position_y | ((base_x + x_offsets[glyph_index]) & 0x0000ffff)
		packet.uv = source._blit_uv_word
		packet.size = source._size_word
		target = target + textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
	draw.draw_mode = draw_mode
end

local blit_fixed_span<const> = function(draw, glyphs, x_offsets, first_index, last_index, x, y, color)
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode = draw.draw_mode
	local base_position<const> = gp0.pair16(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position & 0xffff0000
	local raw_command<const> = glyphs[first_index]._blit_command
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = raw_command
	else
		command = (raw_command & gp0.modulated_texture_opcode_mask)
			| gp0.argb_to_texture_rgb(color)
	end
	for glyph_index = first_index, last_index do
		local source<const> = glyphs[glyph_index]
		local next_draw_mode<const> = source._blit_draw_mode
		if next_draw_mode ~= draw_mode then
			*target = gp0.draw_mode | next_draw_mode
			target = target + sizeof(word)
			draw_mode = next_draw_mode
		end
		local packet<const>: *gp0_fixed_textured_rectangle_packet = target
		packet.command = command
		packet.position = position_y | ((base_x + x_offsets[glyph_index]) & 0x0000ffff)
		packet.uv = source._blit_uv_word
		target = target + fixed_textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
	draw.draw_mode = draw_mode
end

-- Fonts with variable glyph dimensions still retain one draw mode per span.
-- Keep that shape separate so fixed-size fonts do not reload size state for
-- every packet and variable-size fonts do not gain a per-glyph mode branch.
function command_list.blit_uniform_draw_mode_span(draw, glyphs, x_offsets, first_index, last_index, x, y, color, uniform_draw_mode_source)
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode<const> = uniform_draw_mode_source._blit_draw_mode
	if draw_mode ~= draw.draw_mode then
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		draw.draw_mode = draw_mode
	end
	local base_position<const> = gp0.pair16(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position & 0xffff0000
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = gp0.draw_raw_textured_rectangle | 0x00808080
	else
		command = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	for glyph_index = first_index, last_index do
		local source<const> = glyphs[glyph_index]
		local packet<const>: *gp0_textured_rectangle_packet = target
		packet.command = command
		packet.position = position_y | ((base_x + x_offsets[glyph_index]) & 0x0000ffff)
		packet.uv = source._blit_uv_word
		packet.size = source._size_word
		target = target + textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
end

-- Uniform font runs retain both draw mode and packet size at admission. Texture
-- relocation updates the representative source before selecting this writer;
-- the packet loop therefore consumes only per-glyph position and UV state.
function command_list.blit_uniform_span(draw, glyphs, x_offsets, first_index, last_index, x, y, color, uniform_draw_mode_source)
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode<const> = uniform_draw_mode_source._blit_draw_mode
	if draw_mode ~= draw.draw_mode then
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		draw.draw_mode = draw_mode
	end
	local base_position<const> = gp0.pair16(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position & 0xffff0000
	local size_word<const> = uniform_draw_mode_source._size_word
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = gp0.draw_raw_textured_rectangle | 0x00808080
	else
		command = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	for glyph_index = first_index, last_index do
		local source<const> = glyphs[glyph_index]
		local packet<const>: *gp0_textured_rectangle_packet = target
		packet.command = command
		packet.position = position_y | ((base_x + x_offsets[glyph_index]) & 0x0000ffff)
		packet.uv = source._blit_uv_word
		packet.size = size_word
		target = target + textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
end

local blit_fixed_uniform_span<const> = function(draw, glyphs, x_offsets, first_index, last_index, x, y, color, uniform_draw_mode_source)
	local words<const>: *word = draw.words
	local target: *word = words + draw.word_count * sizeof(word)
	local draw_mode<const> = uniform_draw_mode_source._blit_draw_mode
	if draw_mode ~= draw.draw_mode then
		*target = gp0.draw_mode | draw_mode
		target = target + sizeof(word)
		draw.draw_mode = draw_mode
	end
	local base_position<const> = gp0.pair16(x, y)
	local base_x<const> = base_position & 0x0000ffff
	local position_y<const> = base_position & 0xffff0000
	local raw_command<const> = uniform_draw_mode_source._blit_command
	local command
	if (color & 0x00ffffff) == 0x00ffffff then
		command = raw_command
	else
		command = (raw_command & gp0.modulated_texture_opcode_mask)
			| gp0.argb_to_texture_rgb(color)
	end
	for glyph_index = first_index, last_index do
		local source<const> = glyphs[glyph_index]
		local packet<const>: *gp0_fixed_textured_rectangle_packet = target
		packet.command = command
		packet.position = position_y | ((base_x + x_offsets[glyph_index]) & 0x0000ffff)
		packet.uv = source._blit_uv_word
		target = target + fixed_textured_rectangle_packet_size
	end
	draw.word_count = (target - words) >> 2
end

-- Font admission consumes the same retained packet classification as ordinary
-- image blits. Variable glyph dimensions keep the four-word rectangle writers;
-- native fixed sizes share the three-word sprite writers above.
function command_list.span_writers(source)
	if source.blit == command_list.blit then
		return command_list.blit_span, command_list.blit_uniform_span
	end
	return blit_fixed_span, blit_fixed_uniform_span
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
				local next_drawing_offset<const> = gp0.drawing_offset_word(offset_x, offset_y)
				if next_drawing_offset ~= drawing_offset then
					*cursor = next_drawing_offset
					cursor = cursor + sizeof(word)
					drawing_offset = next_drawing_offset
				end
			end
			local next_draw_mode<const> = modes[source_index]
			if next_draw_mode ~= draw_mode then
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
		local next_drawing_offset<const> = gp0.drawing_offset_word(offset_x, offset_y)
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
	local offset<const> = gp0.drawing_offset_word(draw.target_x + origin_x, draw.target_y + origin_y)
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
		dma.wait0_idle()
		dma.copy_ram_words(source, cursor, count)
		dma.wait0_idle()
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

function draw_list:direct16_quad(
	page_source_x, page_source_y,
	source_x0, source_y0,
	source_x1, source_y1,
	source_x2, source_y2,
	source_x3, source_y3,
	x0, y0,
	x1, y1,
	x2, y2,
	x3, y3,
	color,
	blend_mode)
	local draw_mode<const> = gp0.direct16_draw_mode(page_source_x, page_source_y, blend_mode)
	self:mode(draw_mode)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	if (color & 0x00ffffff) == 0x00ffffff then
		words[index] = gp0.draw_raw_textured_quad | 0x00808080
	else
		words[index] = gp0.draw_textured_quad | gp0.argb_to_texture_rgb(color)
	end
	words[index + 1] = gp0.pair16(x0, y0)
	words[index + 2] = gp0.uv(source_x0, source_y0)
	words[index + 3] = gp0.pair16(x1, y1)
	words[index + 4] = gp0.uv_texpage(source_x1, source_y1, draw_mode)
	words[index + 5] = gp0.pair16(x2, y2)
	words[index + 6] = gp0.uv(source_x2, source_y2)
	words[index + 7] = gp0.pair16(x3, y3)
	words[index + 8] = gp0.uv(source_x3, source_y3)
	self.word_count = index + 9
end

function draw_list:palette4_quad(
	texture_x, clut_x, clut_y,
	page_source_x, page_source_y,
	source_x0, source_y0,
	source_x1, source_y1,
	source_x2, source_y2,
	source_x3, source_y3,
	x0, y0,
	x1, y1,
	x2, y2,
	x3, y3,
	color,
	blend_mode)
	local draw_mode<const> = gp0.palette4_draw_mode(texture_x, page_source_x, page_source_y, blend_mode)
	self:mode(draw_mode)
	local index<const> = self.word_count
	local words<const>: *word = self.words
	if (color & 0x00ffffff) == 0x00ffffff then
		words[index] = gp0.draw_raw_textured_quad | 0x00808080
	else
		words[index] = gp0.draw_textured_quad | gp0.argb_to_texture_rgb(color)
	end
	words[index + 1] = gp0.pair16(x0, y0)
	words[index + 2] = gp0.uv_clut(source_x0, source_y0, clut_x, clut_y)
	words[index + 3] = gp0.pair16(x1, y1)
	words[index + 4] = gp0.uv_texpage(source_x1, source_y1, draw_mode)
	words[index + 5] = gp0.pair16(x2, y2)
	words[index + 6] = gp0.uv(source_x2, source_y2)
	words[index + 7] = gp0.pair16(x3, y3)
	words[index + 8] = gp0.uv(source_x3, source_y3)
	self.word_count = index + 9
end


return command_list
