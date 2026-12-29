-- Makes what a command list holds larger or smaller around one point of the screen, for one camera at a time. It works
-- on the GP0 packets themselves, so on all that a visual draws. The GTE does the arithmetic: it reads and writes a
-- position as it stands in a packet, and H / Z is the scale. The GPU cannot scale a rectangle, so an image becomes a
-- quad. That is longer than what it comes from, so the quads go to the GPU from a place of their own, in turns with what
-- stands between them in the list. Only what cartlib draws with is known here: no poly-lines, and no squares of a fixed
-- size without an image.
local command_list<const> = require('cartlib/gx/command_list')
local dma<const> = require('cartlib/dma')
local gp0<const> = require('cartlib/gx/gp0')
local gte<const> = require('cartlib/gx/gte')

local data<const>: *word = gte.data
local control<const>: *word = gte.control
local depth<const> = 0x4000

-- The size of an image in its command; 0 when it has a word of its own.
rodata image_sizes: word[4] = { 0, 0x00010001, 0x00080008, 0x00100010 }

struct image_quad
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

bss quads: image_quad[32]
local quads_end<const> = quads + #quads * sizeof(image_quad)

-- GP0 reads eleven bits of a coordinate, and the first is the sign.
local signed<const> = function(word) return ((word & 0x7ff) ~ 0x400) - 0x400 end

-- The drawing offset stays as it is: how far a layer moves in or out goes to the positions, with the part of a pixel
-- that an offset cannot hold.
local place<const> = function(draw, offset)
	local more<const> = draw.zoom_scale - 1
	control[gte.control_ofx] = ((signed(offset) - draw.zoom_x) * more + 0.5) * 0x10000 // 1
	control[gte.control_ofy] = ((signed(offset >> 11) - draw.zoom_y) * more + 0.5) * 0x10000 // 1
end

local load_scale<const> = function(scale)
	-- H / Z stays below 2; what is more goes into the matrix.
	local whole<const> = math.max(scale // 1, 1)
	control[gte.control_r11r12] = whole * 4096
	control[gte.control_r13r21] = 0
	control[gte.control_r22r23] = whole * 4096
	control[gte.control_r31r32] = 0
	control[gte.control_r33] = 4096
	control[gte.control_trx], control[gte.control_try], control[gte.control_trz] = 0, 0, depth
	control[gte.control_h] = math.round(scale / whole * depth)
	data[gte.data_vz0], data[gte.data_vz1], data[gte.data_vz2] = 0, 0, 0
end

local send<const> = function(from, stop)
	if from == stop then return end
	dma.wait0_idle()
	dma.copy_to_gp0(from, (stop - from) >> 2)
end

local magnify<const> = function(draw)
	dma.wait1_idle()
	load_scale(draw.zoom_scale)
	place(draw, draw.zoom_offset)
	local source: *word = draw.words
	local stop<const> = source + draw.word_count * sizeof(word)
	-- Still to be sent: the quads up to `quad`, and then the packets from `run` on.
	local quad: *image_quad, run = quads, source
	-- A quad with an image sets the page, the depth and the blending of the draw mode too.
	local mode, page = draw.zoom_mode, draw.zoom_mode << 16
	-- In registers, for the loop.
	local vertices: *word, project: *word = gte.data, gte.command
	local one, three = gte.opcode_rtps | gte.command_sf_shift_12, gte.opcode_rtpt | gte.command_sf_shift_12
	while source < stop do
		local command<const> = *source
		local kind<const> = command >> 24
		if kind >= 0x20 and kind < 0x40 then
			-- A triangle or a quad. Between two corners stand the place in a texture and the color of the next one, if it
			-- has those; the color of the first is in the command.
			local has_colors<const>, has_image<const> = (kind >> 4) & 1, (kind >> 2) & 1
			local step<const> = (1 + has_colors + has_image) * sizeof(word)
			local corner0<const>: *word = source + sizeof(word)
			local corner1<const>: *word = corner0 + step
			local corner2<const>: *word = corner1 + step
			local corner3<const>: *word = corner2 + step
			vertices[gte.data_vxy0] = *corner0
			vertices[gte.data_vxy1] = *corner1
			vertices[gte.data_vxy2] = *corner2
			*project = three
			source = corner3 - has_colors * sizeof(word)
			if has_image ~= 0 then page = corner1[1] end
			if (kind & 8) == 0 then
				*corner0 = vertices[gte.data_sxy0]
				*corner1 = vertices[gte.data_sxy1]
				*corner2 = vertices[gte.data_sxy2]
			else
				vertices[gte.data_vxy0] = *corner3
				*corner0 = vertices[gte.data_sxy0]
				*corner1 = vertices[gte.data_sxy1]
				*corner2 = vertices[gte.data_sxy2]
				*project = one
				source = source + step
				*corner3 = vertices[gte.data_sxy2]
			end
		elseif kind >= 0xe0 then
			if kind == 0xe1 then mode, page = command, command << 16
			elseif kind == 0xe5 then place(draw, command) end
			source = source + sizeof(word)
		elseif kind >= 0x60 then
			local near<const>, is_image<const> = source[1], (kind & 4) ~= 0
			local size = is_image and image_sizes[(kind >> 3) & 3] or source[2]
			local after: *word = source + 3 * sizeof(word)
			if size == 0 then
				size = *after
				after = after + sizeof(word)
			end
			vertices[gte.data_vxy0] = near
			vertices[gte.data_vxy1] = gp0.pair16((near & 0xffff) + (size & 0xffff), (near >> 16) + (size >> 16))
			*project = three
			if is_image then
				if run ~= source then
					send(quads, quad)
					send(run, source)
					quad = quads
				elseif quad == quads_end then
					send(quads, quad)
					dma.wait0_idle()
					quad = quads
				end
				local texture<const>, across<const>, down<const> = source[2], (size & 0xffff) - 1, (size >> 16) - 1
				local u<const>, v<const> = texture & 255, (texture >> 8) & 255
				local u1<const> = (mode & gp0.draw_mode_texture_rectangle_x_flip) == 0 and u + across or u - across
				local v1<const> = (mode & gp0.draw_mode_texture_rectangle_y_flip) == 0 and v + down or v - down
				local corner0<const>, corner3<const> = vertices[gte.data_sxy0], vertices[gte.data_sxy1]
				quad.command = gp0.draw_textured_quad | command & 0x03ffffff
				quad.position0, quad.uv0 = corner0, texture
				quad.position1 = corner3 & 0xffff | corner0 & 0xffff0000
				quad.uv1 = gp0.uv(u1, v) | page & 0xffff0000
				quad.position2, quad.uv2 = corner0 & 0xffff | corner3 & 0xffff0000, gp0.uv(u, v1)
				quad.position3, quad.uv3 = corner3, gp0.uv(u1, v1)
				quad = quad + sizeof(image_quad)
				run = after
			else
				local corner0<const>, corner3<const> = vertices[gte.data_sxy0], vertices[gte.data_sxy1]
				source[1] = corner0
				source[2] = gp0.pair16((corner3 & 0xffff) - (corner0 & 0xffff), (corner3 >> 16) - (corner0 >> 16))
			end
			source = after
		elseif kind >= 0x40 then
			-- A line.
			local corner0<const>: *word = source + sizeof(word)
			local corner1<const>: *word = corner0 + sizeof(word) + ((kind >> 4) & 1) * sizeof(word)
			vertices[gte.data_vxy0] = *corner0
			vertices[gte.data_vxy1] = *corner1
			*project = three
			*corner0 = vertices[gte.data_sxy0]
			*corner1 = vertices[gte.data_sxy1]
			source = corner1 + sizeof(word)
		else
			-- A fill, which has its place on the page and not in the layer, or a request for an interrupt.
			source = source + (kind == 0x02 and 3 or 1) * sizeof(word)
		end
	end
	send(quads, quad)
	send(run, stop)
	dma.wait0_idle()
	draw.word_count = 0
	draw.zoom_mode, draw.zoom_offset = draw.draw_mode, draw.drawing_offset
end

local zoom<const> = {}

-- What follows in the list is drawn `scale` times as large, seen from x, y on the page.
function zoom.begin(draw, scale, x, y)
	command_list.submit(draw)
	draw.magnify = magnify
	draw.zoom_scale, draw.zoom_x, draw.zoom_y = scale, draw.page_x + x, draw.page_y + y
	draw.zoom_mode, draw.zoom_offset = draw.draw_mode, draw.drawing_offset
end

function zoom.finish(draw)
	command_list.submit(draw)
	draw.magnify = nil
end

return zoom
