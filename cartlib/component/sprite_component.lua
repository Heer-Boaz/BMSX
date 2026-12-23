local gp0<const> = require('cartlib/gx/gp0')
local image<const> = require('cartlib/gx/image')
local command_list<const> = require('cartlib/gx/command_list')
local visual_2d_component<const> = require('cartlib/component/visual_2d_component')
local shallow_copy<const> = table.copy

local sprite_component<const> = {}
sprite_component.__index = sprite_component
setmetatable(sprite_component, { __index = visual_2d_component })

function sprite_component.new(owner, configuration, id_local, defaults)
	local self<const>, input<const> = visual_2d_component.new(owner, configuration, id_local or 'sprite', defaults)
	setmetatable(self, sprite_component)
	local color = input.color
	if color == nil then color = defaults and defaults.color end
	self.color = color or 0xffffffff
	local flip_h = input.flip_h
	if flip_h == nil then flip_h = defaults and defaults.flip_h end
	self.flip_h = flip_h or false
	local flip_v = input.flip_v
	if flip_v == nil then flip_v = defaults and defaults.flip_v end
	self.flip_v = flip_v or false
	local imgid = input.imgid
	if imgid == nil and defaults then imgid = defaults.imgid end
	self:set_imgid(imgid)
	local region<const> = input.region or (defaults and defaults.region)
	if region ~= nil then
		self:set_region(region.x, region.y, region.width, region.height)
	end
	return self, input
end

function sprite_component.factory(definition)
	local defaults<const> = shallow_copy(definition)
	local default_id<const> = defaults.id_local
	return function(owner, configuration, id_local)
		return sprite_component.new(owner, configuration, id_local or default_id, defaults)
	end
end

-- The image and region choose the datapath once. An ordinary sprite pays no
-- per-draw branch for a region or for an image split over texture pages.
local select_draw_function<const> = function(self)
	local source<const>: *gx_image = self.imgid
	if source.tiles ~= 0 then
		self:set_draw_function(self.draw_tiled_visual)
	elseif self.region_width ~= nil then
		self:set_draw_function(self.draw_region_visual)
	else
		self:set_draw_function(self.draw_visual)
	end
end

function sprite_component:set_imgid(imgid)
	if self.imgid == imgid then return false end
	self.imgid = imgid
	if imgid then
		local source<const>: *gx_image = imgid
		self:set_pivot(source.pivot)
		select_draw_function(self)
	else
		self:set_draw_function(nil)
	end
	return true
end

-- The current image's size in source pixels; 0 while no image is set.
function sprite_component:source_width()
	local source<const>: *gx_image = self.imgid
	return source and (source.size & 0xffff) or 0
end

function sprite_component:source_height()
	local source<const>: *gx_image = self.imgid
	return source and (source.size >> 16) or 0
end

-- A sprite region retains raw source coordinates on the visual component.
function sprite_component:set_region(x, y, width, height)
	self.region_x = x
	self.region_y = y
	self.region_width = width
	self.region_height = height
	if self.imgid ~= nil then select_draw_function(self) end
	return self
end

function sprite_component:clear_region()
	self.region_x = nil
	self.region_y = nil
	self.region_width = nil
	self.region_height = nil
	if self.imgid ~= nil then select_draw_function(self) end
	return self
end

function sprite_component:on_detach()
	if self.owner.sprite_component == self then
		self.owner.sprite_component = nil
	end
end

function sprite_component:draw_visual(draw)
	local source<const>: *gx_image = self.imgid
	self:resolve_pose()
	local x<const>, y<const> = self.wox, self.woy
	local color<const> = self.color
	local translation_only<const> = self._translation_only
	if translation_only
	and not self.flip_h and not self.flip_v
	and (color & 0x00ffffff) == 0x00ffffff then
		image.blit(source, draw, x, y)
		return
	end
	local flip_flags<const> = (self.flip_h and 1 or 0) | (self.flip_v and 2 or 0)
	if translation_only then
		image.draw(source, draw, x, y, color, flip_flags, gp0.draw_mode_blend_half)
		return
	end
	image.draw_affine(source,
		draw,
		x, y,
		(source.size & 0xffff) * self.wxx, (source.size & 0xffff) * self.wxy,
		(source.size >> 16) * self.wyx, (source.size >> 16) * self.wyy,
		flip_flags,
		color,
		gp0.draw_mode_blend_half)
end

function sprite_component:draw_region_visual(draw)
	local source<const>: *gx_image = self.imgid
	self:resolve_pose()
	local x<const>, y<const> = self.wox, self.woy
	local source_x<const> = self.region_x
	local source_y<const> = self.region_y
	local width<const> = self.region_width
	local height<const> = self.region_height
	local color<const> = self.color
	local flip_flags<const> = (self.flip_h and 1 or 0) | (self.flip_v and 2 or 0)
	if self._translation_only then
		image.draw_source_rect(source,
			draw,
			source_x, source_y,
			width, height,
			x, y,
			color,
			flip_flags,
			gp0.draw_mode_blend_half)
		return
	end
	local source_x0 = source_x
	local source_x1 = source_x + width - 1
	local source_y0 = source_y
	local source_y1 = source_y + height - 1
	if self.flip_h then
		source_x0 = source_x1
		source_x1 = source_x
	end
	if self.flip_v then
		source_y0 = source_y1
		source_y1 = source_y
	end
	local ax<const>, ay<const> = width * self.wxx, width * self.wxy
	local bx<const>, by<const> = height * self.wyx, height * self.wyy
	image.draw_quad(source,
		draw,
		source_x0, source_y0,
		source_x1, source_y0,
		source_x0, source_y1,
		source_x1, source_y1,
		x, y,
		x + ax, y + ay,
		x + bx, y + by,
		x + ax + bx, y + ay + by,
		color,
		gp0.draw_mode_blend_half)
end

-- An image wider or higher than a texture page is stored as page-local tiles.
-- Draw the part of each tile inside the region, or inside the whole image.
function sprite_component:draw_tiled_visual(draw)
	local source<const>: *gx_image = self.imgid
	self:resolve_pose()
	local x<const>, y<const> = self.wox, self.woy
	local color<const> = self.color
	local flip_h<const>, flip_v<const> = self.flip_h, self.flip_v
	local translation_only<const> = self._translation_only
	local left, top, width, height = self.region_x, self.region_y, self.region_width, self.region_height
	if width == nil then
		if translation_only and not flip_h and not flip_v then
			command_list.blit_offset_span(draw, source.tiles, x, y, color)
			return
		end
		left, top, width, height = 0, 0, source.size & 0xffff, source.size >> 16
	end
	local right<const>, bottom<const> = left + width, top + height
	local flip_flags<const> = (flip_h and 1 or 0) | (flip_v and 2 or 0)
	local count<const>: *word = source.tiles
	local cursor = source.tiles + sizeof(word)
	for _ = 1, *count do
		local tile<const>: *gx_image = cursor
		local offset<const>: *word = cursor + sizeof(gx_image)
		cursor = cursor + sizeof(gx_image) + sizeof(word)
		local tile_x<const>, tile_y<const> = *offset & 0xffff, *offset >> 16
		local x0<const>, y0<const> = math.max(left, tile_x), math.max(top, tile_y)
		local x1<const> = math.min(right, tile_x + (tile.size & 0xffff))
		local y1<const> = math.min(bottom, tile_y + (tile.size >> 16))
		if x0 < x1 and y0 < y1 then
			local part_width<const>, part_height<const> = x1 - x0, y1 - y0
			local part_x<const> = flip_h and right - x1 or x0 - left
			local part_y<const> = flip_v and bottom - y1 or y0 - top
			if translation_only then
				image.draw_source_rect(tile, draw,
					x0 - tile_x, y0 - tile_y, part_width, part_height,
					x + part_x, y + part_y, color, flip_flags, gp0.draw_mode_blend_half)
			else
				local u0, u1 = x0 - tile_x, x1 - tile_x - 1
				local v0, v1 = y0 - tile_y, y1 - tile_y - 1
				if flip_h then u0, u1 = u1, u0 end
				if flip_v then v0, v1 = v1, v0 end
				local px<const> = x + part_x * self.wxx + part_y * self.wyx
				local py<const> = y + part_x * self.wxy + part_y * self.wyy
				local ax<const>, ay<const> = part_width * self.wxx, part_width * self.wxy
				local bx<const>, by<const> = part_height * self.wyx, part_height * self.wyy
				image.draw_quad(tile, draw,
					u0, v0, u1, v0, u0, v1, u1, v1,
					px, py, px + ax, py + ay, px + bx, py + by, px + ax + bx, py + ay + by,
					color, gp0.draw_mode_blend_half)
			end
		end
	end
end

return sprite_component
