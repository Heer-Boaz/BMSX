local rom_dir<const> = require('cartlib/rom_dir')
local command_list<const> = require('cartlib/gx/command_list')
local gp0<const> = require('cartlib/gx/gp0')
local atlas<const> = require('cartlib/gx/atlas')
local dma<const> = require('cartlib/dma')

local image<const> = {}
local image_by_id<const> = {}

-- Packed image metadata owns atlas membership. Admission boundaries query that
-- relationship here instead of repeating an atlas id beside every image id.
function image.atlas_id(id)
	return rom_dir.image(id).imgmeta.gx_atlas_id
end

-- Image resolution selects transformed packet writers and binds ordinary blit
-- packet words once. Ordinary draws never redispatch on texture mode or scan
-- page tiles; explicitly producer-split large surfaces are handled by
-- surface_component instead.

local direct16_draw<const> = function(source, draw, x, y, color, flip_flags, blend_mode)
	local texture<const> = source._texture
	draw:direct16_rect(
		texture.x + source.source_x, texture.y + source.source_y,
		x, y, source.width, source.height, color, flip_flags << 12, blend_mode)
end

local direct16_draw_source_rect<const> = function(source, draw, source_x, source_y, width, height, x, y, color, flip_flags, blend_mode)
	local texture<const> = source._texture
	draw:direct16_rect(
		texture.x + source.source_x + source_x, texture.y + source.source_y + source_y,
		x, y, width, height, color, flip_flags << 12, blend_mode)
end

local direct16_draw_affine<const> = function(
	source, draw,
	origin_x, origin_y,
	axis_xx, axis_xy,
	axis_yx, axis_yy,
	flip_flags,
	color,
	blend_mode)
	local texture<const> = source._texture
	local source_x<const> = texture.x + source.source_x
	local source_y<const> = texture.y + source.source_y
	local u0 = source_x
	local u1 = source_x + source.width - 1
	local v0 = source_y
	local v1 = source_y + source.height - 1
	if (flip_flags & 1) ~= 0 then
		u0 = u1
		u1 = source_x
	end
	if (flip_flags & 2) ~= 0 then
		v0 = v1
		v1 = source_y
	end
	draw:direct16_quad(
		source_x, source_y,
		u0, v0,
		u1, v0,
		u0, v1,
		u1, v1,
		origin_x, origin_y,
		origin_x + axis_xx, origin_y + axis_xy,
		origin_x + axis_yx, origin_y + axis_yy,
		origin_x + axis_xx + axis_yx, origin_y + axis_xy + axis_yy,
		color,
		blend_mode)
end

local direct16_draw_quad<const> = function(
	source, draw,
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
	local texture<const> = source._texture
	local source_x<const> = texture.x + source.source_x
	local source_y<const> = texture.y + source.source_y
	draw:direct16_quad(
		source_x, source_y,
		source_x + source_x0, source_y + source_y0,
		source_x + source_x1, source_y + source_y1,
		source_x + source_x2, source_y + source_y2,
		source_x + source_x3, source_y + source_y3,
		x0, y0,
		x1, y1,
		x2, y2,
		x3, y3,
		color,
		blend_mode)
end

local indexed_draw<const> = function(source, draw, x, y, color, flip_flags, blend_mode, clut)
	local texture<const> = source._texture
	draw:indexed_rect(
		source._blit_draw_mode, clut or source.clut,
		source.source_x, texture.y + source.source_y,
		x, y, source.width, source.height, color, flip_flags << 12, blend_mode)
end

local indexed_draw_source_rect<const> = function(source, draw, source_x, source_y, width, height, x, y, color, flip_flags, blend_mode, clut)
	local texture<const> = source._texture
	draw:indexed_rect(
		source._blit_draw_mode, clut or source.clut,
		source.source_x + source_x, texture.y + source.source_y + source_y,
		x, y, width, height, color, flip_flags << 12, blend_mode)
end

local indexed_draw_affine<const> = function(
	source, draw,
	origin_x, origin_y,
	axis_xx, axis_xy,
	axis_yx, axis_yy,
	flip_flags,
	color,
	blend_mode, clut)
	local texture<const> = source._texture
	local source_x<const> = source.source_x
	local source_y<const> = texture.y + source.source_y
	local u0 = source_x
	local u1 = source_x + source.width - 1
	local v0 = source_y
	local v1 = source_y + source.height - 1
	if (flip_flags & 1) ~= 0 then
		u0 = u1
		u1 = source_x
	end
	if (flip_flags & 2) ~= 0 then
		v0 = v1
		v1 = source_y
	end
	draw:indexed_quad(
		source._blit_draw_mode, clut or source.clut,
		u0, v0,
		u1, v0,
		u0, v1,
		u1, v1,
		origin_x, origin_y,
		origin_x + axis_xx, origin_y + axis_xy,
		origin_x + axis_yx, origin_y + axis_yy,
		origin_x + axis_xx + axis_yx, origin_y + axis_xy + axis_yy,
		color,
		blend_mode)
end

local indexed_draw_quad<const> = function(
	source, draw,
	source_x0, source_y0,
	source_x1, source_y1,
	source_x2, source_y2,
	source_x3, source_y3,
	x0, y0,
	x1, y1,
	x2, y2,
	x3, y3,
	color,
	blend_mode, clut)
	local texture<const> = source._texture
	local source_x<const> = source.source_x
	local source_y<const> = texture.y + source.source_y
	draw:indexed_quad(
		source._blit_draw_mode, clut or source.clut,
		source_x + source_x0, source_y + source_y0,
		source_x + source_x1, source_y + source_y1,
		source_x + source_x2, source_y + source_y2,
		source_x + source_x3, source_y + source_y3,
		x0, y0,
		x1, y1,
		x2, y2,
		x3, y3,
		color,
		blend_mode)
end

-- Format behavior is shared by admitted images. Placement-dependent packet
-- words and the selected blit writer remain on each source for batch drawing.
local direct16_source<const> = {
	draw = direct16_draw,
	draw_source_rect = direct16_draw_source_rect,
	draw_affine = direct16_draw_affine,
	draw_quad = direct16_draw_quad,
}
direct16_source.__index = direct16_source

local indexed_source<const> = {
	draw = indexed_draw,
	draw_source_rect = indexed_draw_source_rect,
	draw_affine = indexed_draw_affine,
	draw_quad = indexed_draw_quad,
}
indexed_source.__index = indexed_source

function image.resolve(id)
	local cached<const> = image_by_id[id]
	if cached then
		return cached
	end
	local resource<const> = rom_dir.image(id)
	local meta<const> = resource.imgmeta
	local texture
	local bind_source
	local source_x
	local source_y
	if meta.gx_source_x then
		texture = atlas.fixed_direct16
		bind_source = atlas.bind_fixed_source
		source_x = meta.gx_source_x
		source_y = meta.gx_source_y
	else
		texture = atlas.resolve(meta.gx_atlas_id)
		bind_source = atlas.bind_source
		source_x = meta.texture_u
		source_y = meta.texture_v
	end
	local source_type
	if texture.mode ~= gp0.texture_mode_direct16 then
		source_type = indexed_source
	else
		source_type = direct16_source
	end
	local source<const> = {
		_texture = texture,
		clut_row = meta.gx_clut_row,
		_size_word = meta.width | (meta.height << 16),
		source_x = source_x,
		source_y = source_y,
		width = meta.width,
		height = meta.height,
	}
	local page_tiles<const> = meta.gx_page_tiles
	if page_tiles then
		local tiles<const> = {}
		for index = 1, #page_tiles do
			local tile<const> = page_tiles[index]
			local tile_source<const> = {
				_texture = texture,
				clut_row = meta.gx_clut_row,
				source_x = tile.u,
				source_y = tile.v,
				width = tile.w,
				height = tile.h,
				_size_word = tile.w | (tile.h << 16),
				offset_x = tile.x,
				offset_y = tile.y,
			}
			setmetatable(tile_source, source_type)
			command_list.bind_blit(tile_source)
			bind_source(texture, tile_source)
			tiles[index] = tile_source
		end
		source._tiles = tiles
	else
		bind_source(texture, source)
		setmetatable(source, source_type)
		command_list.bind_blit(source)
	end
	image_by_id[id] = source
	return source
end

-- Immediate rendering can interleave cached images and raw GP0 uploads.
-- Before an admission can evict a page, enqueue any pending readers. The
-- outgoing IMGDEC transfer must finish before the caller writes GP0 again.
function image.acquire(draw, id)
	local source<const> = image.resolve(id)
	local texture<const> = source._texture
	if texture == atlas.fixed_direct16 then return source end
	local upload<const> = not texture._allocation
	if upload then command_list.submit(draw) end
	atlas.admit(texture)
	if upload then dma.wait1_idle() end
	return source
end

return image
