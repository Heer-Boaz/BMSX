module<const>
local round<const> = require('cartlib/gx/round')

-- Physical records emitted by rompack/gx_link. The page address is stable
-- across moves. Split surfaces store a count, then image / XY pairs.
struct gx_image
	texture: word
	page: word
	command: word
	size: word
	collision: word
	tiles: word
	uv0: u16
	uv1: u16
	uv2: u16
	uv3: u16
	pivot: word
end

-- clut is a GP0 UV/CLUT word. Add image UVs to its low half; short
-- indexed textures can start partway down the physical page.
struct gx_page
	mode: word
	clut: word
end

-- name is the address of the texture's zero-terminated resource id.
struct gx_texture
	stream: word
	stream_words: word
	mode: word
	word_width: word
	height: word
	texture_words: word
	clut_words: word
	page_count: word
	name: word
end

-- The mode of a page whose texture is not in VRAM. GP0 reads fourteen bits of
-- a draw mode, so no live mode equals it, with or without blend and flip bits:
-- a draw from such a page always takes its mode change, and is refused there.
local absent_draw_mode<const> = 0x00010000

local texture_name<const> = function(id)
	local texture<const>: *gx_texture = id
	local bytes<const>: *u8 = texture.name
	local name = ''
	local index = 0
	while bytes[index] ~= 0 do
		name = name .. string.char(bytes[index])
		index = index + 1
	end
	return name
end

local texture_absent<const> = function(address)
	local source<const>: *gx_image = address
	error("GX texture '" .. texture_name(source.texture) .. "' is not in video memory.")
end

-- How a textured image blends with what the target holds: the packet's blend
-- bit, and the equation as it stands in a draw mode. Only texels with bit 15 set
-- blend; the others are drawn as they are.
local blend_packet<const> = 0x02000000
local blend_equation<const> = 0x00000060

local drawing_offset<const> = 0xe5000000
local signed_coordinate_extent<const> = 0x400

local argb_to_rgb<const> = function(color)
	return ((color & 0x00ff0000) >> 16) | (color & 0x0000ff00) | ((color & 0x000000ff) << 16)
end

local argb_to_texture_rgb<const> = function(color)
	return (((((color >> 16) & 0x000000ff) * 128) + 127) // 255)
		| ((((((color >> 8) & 0x000000ff) * 128) + 127) // 255) << 8)
		| (((((color & 0x000000ff) * 128) + 127) // 255) << 16)
end

-- GP0 consumes integer lanes. Only projected coordinates need pixel rounding.
local pair16<const> = function(first, second)
	return (first & 0x0000ffff) | (second << 16)
end

local projected_xy<const> = function(x, y)
	return pair16(round(x), round(y))
end

-- Evaluate the positions that GP0 actually consumes, after coordinate rounding
-- and signed-eleven-bit decode, rather than the unrounded source triangle.
local triangle_area<const> = function(position0, position1, position2)
	local x0<const> = (position0 & 0x3ff) - (position0 & 0x400)
	local y0<const> = ((position0 >> 16) & 0x3ff) - ((position0 >> 16) & 0x400)
	local x1<const> = (position1 & 0x3ff) - (position1 & 0x400)
	local y1<const> = ((position1 >> 16) & 0x3ff) - ((position1 >> 16) & 0x400)
	local x2<const> = (position2 & 0x3ff) - (position2 & 0x400)
	local y2<const> = ((position2 >> 16) & 0x3ff) - ((position2 >> 16) & 0x400)
	return (x1-x0)*(y2-y0) - (x2-x0)*(y1-y0)
end

local drawing_offset_word<const> = function(x, y)
	return drawing_offset | (x & 0x000007ff) | ((y & 0x000007ff) << 11)
end

-- Origin and step are in 1/256 texel units. GP0 rounds UV to nearest.
-- Extend to texel centres outside the viewport, but keep the exact
-- shared boundary between atlas tiles.
local texture_axis<const> = function(origin, step, size, screen)
	local limit<const> = size*256
	local stop<const> = origin+screen*step
	local u<const> = math.max(0,(origin-128)//256)
	local end_u<const> = math.min(size-1,(stop+127)//256)
	local left<const> = origin<128 and (step-1-origin)//step
		or (u*256+128-origin+step//2)//step
	local right<const> = stop>limit-128 and (limit+step-1-origin)//step
		or (end_u*256+128-origin+step//2)//step
	return left,right,u,end_u
end

local uv<const> = function(u, v)
	return (u & 0x000000ff) | ((v & 0x000000ff) << 8)
end

-- A textured polygon latches the page, format and blend from UV1.
-- Only a change outside those bits needs a preceding E1 command.
local polygon_mode<const> = function(draw, mode)
	local current<const> = draw.draw_mode
	if current == mode then return end
	if ((current ~ mode) & ~0x09ff) ~= 0 then
		draw:mode(mode)
	else
		draw.draw_mode = mode
	end
end

local uv_texpage<const> = function(u, v, draw_mode)
	return (u & 0x000000ff) | ((v & 0x000000ff) << 8) | (draw_mode << 16)
end

local texture_mode_palette4<const> = 0x00000000
local texture_mode_palette8<const> = 0x00000001
local texture_mode_direct16<const> = 0x00000002

local direct16_draw_mode<const> = function(source_x, source_y, blend_mode)
	return (texture_mode_direct16 << 7) | blend_mode | (((source_x >> 8) & 0x00000003) << 2) | ((source_y & 0x00000100) >> 4) | ((source_y & 0x00000200) << 2)
end

local palette4_draw_mode<const> = function(texture_x, source_x, source_y, blend_mode)
	local page_x<const> = texture_x + ((source_x >> 8) << 6)
	return (texture_mode_palette4 << 7) | blend_mode | ((page_x >> 6) & 0x0000000f) | ((source_y & 0x00000100) >> 4) | ((source_y & 0x00000200) << 2)
end

local palette8_draw_mode<const> = function(texture_x, source_x, source_y, blend_mode)
	local page_x<const> = texture_x + ((source_x >> 8) << 7)
	return (texture_mode_palette8 << 7) | blend_mode | ((page_x >> 6) & 0x0000000f) | ((source_y & 0x00000100) >> 4) | ((source_y & 0x00000200) << 2)
end

local uv_clut<const> = function(u, v, clut_x, clut_y)
	return (u & 0x000000ff) | ((v & 0x000000ff) << 8) | ((((clut_x >> 4) & 0x0000003f) | ((clut_y & 0x000003ff) << 6)) << 16)
end

return {
	triangle_area = triangle_area,
	nop = 0x00000000,
	fill_rectangle = 0x02000000,
	draw_rectangle = 0x60000000,
	draw_triangle = 0x20000000,
	draw_quad = 0x28000000,
	draw_semitransparent_quad = 0x2a000000,
	draw_gouraud_triangle = 0x30000000,
	draw_semitransparent_gouraud_triangle = 0x32000000,
	draw_textured_triangle = 0x24000000,
	draw_textured_quad = 0x2c000000,
	draw_raw_textured_quad = 0x2d000000,
	draw_textured_rectangle = 0x64000000,
	draw_raw_textured_rectangle = 0x65000000,
	draw_raw_textured_rectangle_1x1 = 0x6d000000,
	draw_raw_textured_rectangle_8x8 = 0x75000000,
	draw_raw_textured_rectangle_16x16 = 0x7d000000,
	draw_semitransparent_rectangle = 0x62000000,
	draw_line = 0x40000000,
	irq_request = 0x1f000000,
	vram_to_vram = 0x80000000,
	draw_mode = 0xe1000000,
	texture_window = 0xe2000000,
	drawing_area_top_left = 0xe3000000,
	drawing_area_bottom_right = 0xe4000000,
	drawing_offset = drawing_offset,
	mask_bit_mode = 0xe6000000,

	absent_draw_mode = absent_draw_mode,
	texture_name = texture_name,
	texture_absent = texture_absent,
	draw_mode_blend_half = 0x00000000,
	draw_mode_blend_add = 0x00000020,
	draw_mode_blend_subtract = 0x00000040,
	draw_mode_blend_quarter = 0x00000060,
	blend_packet = blend_packet,
	blend_equation = blend_equation,
	blend_none = 0x00000000,
	blend_half = blend_packet | 0x00000000,
	blend_add = blend_packet | 0x00000020,
	blend_subtract = blend_packet | 0x00000040,
	blend_quarter = blend_packet | 0x00000060,
	texture_mode_palette4 = texture_mode_palette4,
	texture_mode_palette8 = texture_mode_palette8,
	texture_mode_direct16 = texture_mode_direct16,
	draw_mode_texture_rectangle_x_flip = 0x00001000,
	draw_mode_texture_rectangle_y_flip = 0x00002000,
	modulated_texture_opcode_mask = 0xfe000000,
	rectangle_size_1x1 = 0x00010001,
	rectangle_size_8x8 = 0x00080008,
	rectangle_size_16x16 = 0x00100010,
	texture_page_span = 256,
	signed_coordinate_extent = signed_coordinate_extent,
	argb_to_rgb = argb_to_rgb,
	argb_to_texture_rgb = argb_to_texture_rgb,
	pair16 = pair16,
	projected_xy = projected_xy,
	drawing_offset_word = drawing_offset_word,
	texture_axis = texture_axis,
	uv = uv,
	polygon_mode = polygon_mode,
	uv_texpage = uv_texpage,
	uv_clut = uv_clut,
	direct16_draw_mode = direct16_draw_mode,
	palette4_draw_mode = palette4_draw_mode,
	palette8_draw_mode = palette8_draw_mode,
}
