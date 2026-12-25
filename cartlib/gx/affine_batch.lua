-- Affine geometry consumes the same admitted image/row/glyph records as the
-- rectangle datapaths. Resolve a pose at the batch owner, not per vertex.
local gp0<const> = require('cartlib/gx/gp0')
local command_list<const> = require('cartlib/gx/command_list')
local affine_batch<const> = {}

struct affine_textured_quad_packet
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

-- One native primitive, using the central GP0
-- coordinate conversion. UV/page/CLUT words are published by atlas admission.
local write_quad<const> = function(draw, x, y, ax, ay, bx, by, command, uv0, uv1, uv2, uv3)
	local list<const>: *gx_command_list = draw
	local packet<const>: *affine_textured_quad_packet = list.cursor
	packet.command = command
	packet.position0 = gp0.projected_xy(x, y)
	packet.uv0 = uv0
	packet.position1 = gp0.projected_xy(x + ax, y + ay)
	packet.uv1 = uv1
	packet.position2 = gp0.projected_xy(x + bx, y + by)
	packet.uv2 = uv2
	packet.position3 = gp0.projected_xy(x + ax + bx, y + ay + by)
	packet.uv3 = uv3
	list.cursor = packet + sizeof(affine_textured_quad_packet)
end

local emit_quad<const> = function(draw, address, x, y, ax, ay, bx, by, command)
	local source<const>: *gx_image = address
	local page<const>: *gx_page = source.page
	local draw_mode<const> = page.mode
	local origin<const> = page.clut
	local uv<const> = origin & 0xffff
	local list<const>: *gx_command_list = draw
	if draw_mode ~= list.draw_mode then
		if draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(address) end
		command_list.polygon_mode(draw, draw_mode)
	end
	write_quad(draw, x, y, ax, ay, bx, by, command,
		source.uv0 + origin, (source.uv1 + uv) | (draw_mode << 16), source.uv2 + uv, source.uv3 + uv)
end

local emit_color_quad<const> = function(draw, command, x, y, ax, ay, bx, by)
	command_list.quad_words(draw, command, gp0.projected_xy(x,y), gp0.projected_xy(x+ax,y+ay),
		gp0.projected_xy(x+bx,y+by), gp0.projected_xy(x+ax+bx,y+ay+by))
end

local texture_command<const> = function(color)
	if (color & 0x00ffffff) == 0x00ffffff then
		return gp0.draw_raw_textured_quad | 0x00808080
	end
	return gp0.draw_textured_quad | gp0.argb_to_texture_rgb(color)
end

function affine_batch.offset_span(draw, sources, xx, xy, yx, yy, ox, oy, color)
	local command<const> = texture_command(color)
	local count<const>: *word = sources
	local cursor = sources + sizeof(word)
	for _ = 1, *count do
		local source<const>: *gx_image = cursor
		local offset<const>: *word = cursor + sizeof(gx_image)
		cursor = cursor + sizeof(gx_image) + sizeof(word)
		local x<const>, y<const> = *offset & 0xffff, *offset >> 16
		emit_quad(draw, source, ox + xx*x + yx*y, oy + xy*x + yy*y,
			xx*(source.size & 0xffff), xy*(source.size & 0xffff), yx*(source.size >> 16), yy*(source.size >> 16), command)
	end
end

function affine_batch.glyph_span(draw, glyphs, x_offsets, first, last, xx, xy, yx, yy, ox, oy, color)
	local command<const> = texture_command(color)
	for index = first, last do
		local source<const>: *gx_image = glyphs[index]
		local x<const> = x_offsets[index]
		emit_quad(draw, source, ox + xx*x, oy + xy*x,
			xx*(source.size & 0xffff), xy*(source.size & 0xffff), yx*(source.size >> 16), yy*(source.size >> 16), command)
	end
end

-- Source-row cropping has its own packet loop. Ordinary text pays no reveal
-- branch and cropped glyphs retain their admitted page/CLUT representation.
function affine_batch.glyph_rows(draw, glyphs, x_offsets, first, last, visible_height, xx, xy, yx, yy, ox, oy, color)
	local command<const> = texture_command(color)
	local bx<const>, by<const> = yx*visible_height, yy*visible_height
	local list<const>: *gx_command_list = draw
	for glyph_index = first, last do
		local source<const>: *gx_image = glyphs[glyph_index]
		local page<const>: *gx_page = source.page
		local draw_mode<const> = page.mode
		if draw_mode ~= list.draw_mode then
			if draw_mode >= gp0.absent_draw_mode then gp0.texture_absent(source) end
			command_list.polygon_mode(draw, draw_mode)
		end
		local packet<const>: *affine_textured_quad_packet = list.cursor
		local offset<const> = x_offsets[glyph_index]
		local x<const>, y<const> = ox + xx*offset, oy + xy*offset
		local ax<const>, ay<const> = xx*(source.size & 0xffff), xy*(source.size & 0xffff)
		local origin<const> = page.clut
		local uv0<const> = source.uv0 + origin
		local uv1<const> = source.uv1 + (origin & 0xffff)
		local bottom<const> = (visible_height - 1) << 8
		packet.command = command
		packet.position0 = gp0.projected_xy(x,y)
		packet.uv0 = uv0
		packet.position1 = gp0.projected_xy(x+ax,y+ay)
		packet.uv1 = uv1 | (draw_mode << 16)
		packet.position2 = gp0.projected_xy(x+bx,y+by)
		packet.uv2 = (uv0 & 0xffff) + bottom
		packet.position3 = gp0.projected_xy(x+ax+bx,y+ay+by)
		packet.uv3 = uv1 + bottom
		list.cursor = packet + sizeof(affine_textured_quad_packet)
	end
end

function affine_batch.glyph_rect_span(draw, glyphs, x_offsets, first, last, xx, xy, yx, yy, ox, oy, color)
	local command<const> = gp0.draw_quad | gp0.argb_to_rgb(color)
	for index = first, last do
		local source<const>: *gx_image = glyphs[index]
		local x<const> = x_offsets[index]
		emit_color_quad(draw,command,ox+xx*x,oy+xy*x,
			xx*(source.size & 0xffff),xy*(source.size & 0xffff),yx*(source.size >> 16),yy*(source.size >> 16))
	end
end

function affine_batch.repeated_image(draw, address, first, last, step_x, step_y, xx, xy, yx, yy, ox, oy, color)
	if first > last then return end
	local command<const> = texture_command(color)
	local source<const>: *gx_image = address
	local dx<const>, dy<const> = xx*step_x + yx*step_y, xy*step_x + yy*step_y
	local ax<const>, ay<const> = xx*(source.size & 0xffff), xy*(source.size & 0xffff)
	local bx<const>, by<const> = yx*(source.size >> 16), yy*(source.size >> 16)
	local x, y = ox + first*dx, oy + first*dy
	local page<const>: *gx_page = source.page
	local mode<const> = page.mode
	local list<const>: *gx_command_list = draw
	if mode ~= list.draw_mode then
		if mode >= gp0.absent_draw_mode then gp0.texture_absent(address) end
		command_list.polygon_mode(draw, mode)
	end
	local origin<const> = page.clut
	local uv<const> = origin & 0xffff
	local uv0<const>, uv1<const> = source.uv0 + origin, (source.uv1 + uv) | (mode << 16)
	local uv2<const>, uv3<const> = source.uv2 + uv, source.uv3 + uv
	for _ = first, last do
		write_quad(draw, x, y, ax, ay, bx, by, command, uv0, uv1, uv2, uv3)
		x, y = x + dx, y + dy
	end
end

function affine_batch.tile_layer(draw, rows, row_count, first_column, tile_size, xx, xy, yx, yy, ox, oy)
	local command<const> = gp0.draw_raw_textured_quad | 0x00808080
	for row_index = 1, row_count do
		local row<const> = rows[row_index]
		local y<const> = (row.row_index - 1) * tile_size
		local base_x<const>, base_y<const> = ox + yx*y, oy + yy*y
		local sources<const>, columns<const> = row.sources, row.columns
		for index = row.first_visible_source, row.last_visible_source do
			local source<const>: *gx_image = sources[index]
			local x<const> = (columns[index] - first_column) * tile_size
			emit_quad(draw, source, base_x + xx*x, base_y + xy*x,
				xx*(source.size & 0xffff), xy*(source.size & 0xffff), yx*(source.size >> 16), yy*(source.size >> 16), command)
		end
	end
end

function affine_batch.rect_span(draw, indices, count, y_offsets, widths, height, xx, xy, yx, yy, ox, oy, color)
	local bx<const>, by<const> = yx*height, yy*height
	local command<const> = gp0.draw_quad | gp0.argb_to_rgb(color)
	for index = 1, count do
		local item<const> = indices[index]
		local y<const>, width<const> = y_offsets[item], widths[item]
		local x0<const>, y0<const> = ox + yx*y, oy + yy*y
		local ax<const>, ay<const> = xx*width, xy*width
		emit_color_quad(draw,command,x0,y0,ax,ay,bx,by)
	end
end

function affine_batch.rect(draw, left, top, right, bottom, xx, xy, yx, yy, ox, oy, color)
	local x0<const>, y0<const> = ox + xx*left + yx*top, oy + xy*left + yy*top
	local width<const>, height<const> = right-left, bottom-top
	local ax<const>, ay<const> = xx*width, xy*width
	local bx<const>, by<const> = yx*height, yy*height
	if xx == 1 and xy == 0 and yx == 0 and yy == 1 then
		command_list.rect(draw, x0,y0, x0+width,y0+height, color)
	else
		emit_color_quad(draw,gp0.draw_quad | gp0.argb_to_rgb(color),x0,y0,ax,ay,bx,by)
	end
end

function affine_batch.semitransparent_rect(draw, left, top, right, bottom, xx, xy, yx, yy, ox, oy, color)
	local x<const>, y<const> = ox + xx*left + yx*top, oy + xy*left + yy*top
	local width<const>, height<const> = right-left, bottom-top
	if xx == 1 and xy == 0 and yx == 0 and yy == 1 then
		command_list.semitransparent_rect(draw, x,y,x+width,y+height,color)
	else
		emit_color_quad(draw,gp0.draw_semitransparent_quad | gp0.argb_to_rgb(color),x,y,
			xx*width,xy*width,yx*height,yy*height)
	end
end

return affine_batch
