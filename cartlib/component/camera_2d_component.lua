-- Everything after this visual in the visual order is drawn as seen by its owner: the
-- owner's position is the world point at the top left of the screen. The GPU adds the
-- drawing offset, so the visuals themselves do no extra work.
--
-- One owner can hold several of these. A `rate` below 1 makes a layer that lies far away
-- and moves less, and a rate of 0 brings back the fixed screen, for scores and texts.
-- `shift_x` and `shift_y` move the layer on the screen, to shake it for example. To make a layer larger or
-- smaller, give it a `zoom_camera_2d_component`.
-- GP0 keeps 11 signed bits of a coordinate, so both the seen world and the owner's
-- position have to stay within -1024 and 1023.
local affine2<const> = require('cartlib/math/affine2')
local resolve<const> = require('cartlib/world/spatial_hierarchy').resolve
local visual_component<const> = require('cartlib/component/visual_component')
local command_list<const> = require('cartlib/gx/command_list')
local shallow_copy<const> = table.copy

local camera_2d_component<const> = {}
camera_2d_component.__index = camera_2d_component
setmetatable(camera_2d_component, { __index = visual_component })

function camera_2d_component.new(owner, configuration, id_local, defaults)
	local self<const>, input<const> = visual_component.new(owner, configuration, id_local or 'camera', defaults)
	setmetatable(self, camera_2d_component)
	if owner._family ~= affine2 then
		error('2D camera requires its owner\'s Object2D')
	end
	self.rate = input.rate or (defaults and defaults.rate) or 1
	self.shift_x = 0
	self.shift_y = 0
	self:set_draw_function(camera_2d_component.look)
	return self
end

function camera_2d_component.factory(definition)
	local defaults<const> = shallow_copy(definition)
	local default_id<const> = defaults.id_local
	return function(owner, configuration, id_local)
		return camera_2d_component.new(owner, configuration, id_local or default_id, defaults)
	end
end

function camera_2d_component:look(draw)
	local spatial<const>, rate<const> = self.owner, self.rate
	resolve(spatial)
	if draw.magnify then
		draw:magnify()
		command_list.leave_layer(draw)
	end
	draw:origin(self.shift_x - spatial.wox * rate, self.shift_y - spatial.woy * rate)
end

return camera_2d_component
