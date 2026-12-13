local gp0<const> = require('cartlib/gx/gp0')
local image<const> = require('cartlib/gx/image')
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
	self:_bind_image(imgid)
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

-- Animation frames have already been admitted to the collider as a set.
function sprite_component:_bind_image(imgid)
	self.imgid = imgid
	if imgid then
		if self.region_width ~= nil then
			self:set_draw_function(self.draw_region_visual)
		else
			self:set_draw_function(self.draw_visual)
		end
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

function sprite_component:set_imgid(imgid)
	if self.imgid == imgid then
		return false
	end
	local collider<const> = self._collider
	if collider ~= nil then collider:admit_sprite_image(imgid) end
	return self:_bind_image(imgid)
end

-- A sprite region retains raw source coordinates on the visual component and
-- selects its packet datapath when the region is admitted. Ordinary sprites
-- keep the direct blit path and pay no per-draw region branch.
function sprite_component:set_region(x, y, width, height)
	self.region_x = x
	self.region_y = y
	self.region_width = width
	self.region_height = height
	if self.imgid ~= nil then
		self:set_draw_function(self.draw_region_visual)
	end
	return self
end

function sprite_component:clear_region()
	self.region_x = nil
	self.region_y = nil
	self.region_width = nil
	self.region_height = nil
	if self.imgid ~= nil then
		self:set_draw_function(self.draw_visual)
	end
	return self
end

function sprite_component:on_detach()
	if self._collider then
		self._collider:set_sprite(nil)
	end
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

return sprite_component
