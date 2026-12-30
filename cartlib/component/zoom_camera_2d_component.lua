-- A `camera_2d_component` whose layer can come nearer or go further away: `zoom` makes it larger or smaller, while the
-- point `focus_x`, `focus_y` of the screen stays where it is. It takes 16 KB of RAM, once for all of them.
local camera_2d_component<const> = require('cartlib/component/camera_2d_component')
local zoom<const> = require('cartlib/gx/zoom')
local shallow_copy<const> = table.copy

local zoom_camera_2d_component<const> = {}
zoom_camera_2d_component.__index = zoom_camera_2d_component
setmetatable(zoom_camera_2d_component, { __index = camera_2d_component })

function zoom_camera_2d_component.new(owner, configuration, id_local, defaults)
	local self<const> = camera_2d_component.new(owner, configuration, id_local, defaults)
	setmetatable(self, zoom_camera_2d_component)
	self.zoom = 1
	self.focus_x = 0
	self.focus_y = 0
	self:set_draw_function(zoom_camera_2d_component.look)
	return self
end

function zoom_camera_2d_component.factory(definition)
	local defaults<const> = shallow_copy(definition)
	local default_id<const> = defaults.id_local
	return function(owner, configuration, id_local)
		return zoom_camera_2d_component.new(owner, configuration, id_local or default_id, defaults)
	end
end

function zoom_camera_2d_component:look(draw)
	camera_2d_component.look(self, draw)
	if self.zoom ~= 1 then zoom.begin(draw, self.zoom, self.focus_x, self.focus_y) end
end

return zoom_camera_2d_component
