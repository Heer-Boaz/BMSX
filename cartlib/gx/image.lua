local gp0<const> = require('cartlib/gx/gp0')
local command_list<const> = require('cartlib/gx/command_list')
local atlas<const> = require('cartlib/gx/atlas')
local dma<const> = require('cartlib/dma')
local image<const> = {}

-- A cache miss can overwrite pages referenced by earlier draw packets.
function image.acquire(draw, address)
	local source<const>: *gx_image = address
	local id<const> = source.texture
	if not atlas.residents[id] then
		command_list.submit(draw)
		atlas.load(id)
		dma.wait1_idle()
	else
		atlas.load(id)
	end
	return address
end

function image.atlas_id(address)
	local source<const>: *gx_image = address
	return source.texture
end

-- Regions are relative to the image's page-local top left. The linked page
-- already contains the mode and palette for either supported texture format.
-- `blend` is one of gp0.blend_none, blend_half, blend_add, blend_subtract and
-- blend_quarter.
function image.draw_source_rect(address, draw, source_x, source_y, width, height, x, y, color, flip_flags, blend, clut)
	local source<const>: *gx_image = address
	local page<const>: *gx_page = source.page
	local origin<const> = page.clut + source.uv0
	local u = (origin & 255) + source_x
	local v = ((origin >> 8) & 255) + source_y
	if (flip_flags & 1) ~= 0 then u = u + width - 1 end
	if (flip_flags & 2) ~= 0 then v = v + height - 1 end
	local mode = page.mode | (flip_flags << 12)
	local command = gp0.draw_raw_textured_rectangle | 0x00808080
	if (color & 0x00ffffff) ~= 0x00ffffff then
		command = gp0.draw_textured_rectangle | gp0.argb_to_texture_rgb(color)
	end
	if blend ~= gp0.blend_none then
		mode = mode | (blend & gp0.blend_equation)
		command = command | gp0.blend_packet
	end
	local list<const>: *gx_command_list = draw
	if mode ~= list.draw_mode then
		if mode >= gp0.absent_draw_mode then gp0.texture_absent(address) end
		command_list.mode(draw, mode)
	end
	local words<const>: *word = list.cursor
	words[0] = command
	words[1] = gp0.projected_xy(x, y)
	words[2] = gp0.uv(u, v) | (clut or (origin & 0xffff0000))
	words[3] = gp0.pair16(width, height)
	list.cursor = words + 4 * sizeof(word)
end

function image.draw(address, draw, x, y, color, flip_flags, blend, clut)
	local source<const>: *gx_image = address
	image.draw_source_rect(address, draw, 0, 0, source.size & 0xffff, source.size >> 16, x, y, color, flip_flags, blend, clut)
end

function image.draw_quad(address, draw,
	u0, v0, u1, v1, u2, v2, u3, v3,
	x0, y0, x1, y1, x2, y2, x3, y3, color, blend, clut)
	local source<const>: *gx_image = address
	local page<const>: *gx_page = source.page
	local origin<const> = page.clut + source.uv0
	local u<const>, v<const> = origin & 255, (origin >> 8) & 255
	local mode = page.mode
	local command = gp0.draw_raw_textured_quad | 0x00808080
	if (color & 0x00ffffff) ~= 0x00ffffff then
		command = gp0.draw_textured_quad | gp0.argb_to_texture_rgb(color)
	end
	if blend ~= gp0.blend_none then
		mode = mode | (blend & gp0.blend_equation)
		command = command | gp0.blend_packet
	end
	local list<const>: *gx_command_list = draw
	if mode ~= list.draw_mode then
		if mode >= gp0.absent_draw_mode then gp0.texture_absent(address) end
		command_list.polygon_mode(draw, mode)
	end
	local words<const>: *word = list.cursor
	words[0] = command
	words[1] = gp0.projected_xy(x0, y0)
	words[2] = gp0.uv(u + u0, v + v0) | (clut or (origin & 0xffff0000))
	words[3] = gp0.projected_xy(x1, y1)
	words[4] = gp0.uv_texpage(u + u1, v + v1, mode)
	words[5] = gp0.projected_xy(x2, y2)
	words[6] = gp0.uv(u + u2, v + v2)
	words[7] = gp0.projected_xy(x3, y3)
	words[8] = gp0.uv(u + u3, v + v3)
	list.cursor = words + 9 * sizeof(word)
end

function image.draw_affine(address, draw, x, y, ax, ay, bx, by, flip_flags, color, blend, clut)
	local source<const>: *gx_image = address
	local u0, u1 = 0, (source.size & 0xffff) - 1
	local v0, v1 = 0, (source.size >> 16) - 1
	if (flip_flags & 1) ~= 0 then u0, u1 = u1, 0 end
	if (flip_flags & 2) ~= 0 then v0, v1 = v1, 0 end
	image.draw_quad(address, draw, u0, v0, u1, v0, u0, v1, u1, v1,
		x, y, x + ax, y + ay, x + bx, y + by, x + ax + bx, y + ay + by, color, blend, clut)
end

-- The producer chooses the opcode. Only variable rectangles carry a size.
function image.blit(address, draw, x, y)
	local source<const>: *gx_image = address
	local page<const>: *gx_page = source.page
	local list<const>: *gx_command_list = draw
	local mode<const> = page.mode
	if mode ~= list.draw_mode then
		if mode >= gp0.absent_draw_mode then gp0.texture_absent(address) end
		command_list.mode(draw, mode)
	end
	local words<const>: *word = list.cursor
	local command<const> = source.command
	words[0] = command
	words[1] = gp0.projected_xy(x, y)
	words[2] = source.uv0 + page.clut
	if command == (gp0.draw_raw_textured_rectangle | 0x00808080) then
		words[3] = source.size
		list.cursor = words + 4 * sizeof(word)
	else
		list.cursor = words + 3 * sizeof(word)
	end
end

return image
