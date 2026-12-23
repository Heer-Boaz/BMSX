local visual_2d_component<const> = require('cartlib/component/visual_2d_component')
local affine_batch<const> = require('cartlib/gx/affine_batch')
local shallow_copy<const> = table.copy

local rectangle_component<const> = {}
rectangle_component.__index = rectangle_component
setmetatable(rectangle_component, { __index = visual_2d_component })

function rectangle_component.new(owner, configuration, id_local, defaults)
	local self<const>, input<const> = visual_2d_component.new(owner, configuration, id_local or 'rectangle', defaults)
	setmetatable(self, rectangle_component)
	self.width = input.width or (defaults and defaults.width)
	self.height = input.height or (defaults and defaults.height)
	self.color = input.color or (defaults and defaults.color)
	self:set_draw_function(rectangle_component.draw_rectangle)
	return self
end

function rectangle_component.factory(definition)
	local defaults<const> = shallow_copy(definition)
	local default_id<const> = defaults.id_local
	return function(owner, configuration, id_local)
		return rectangle_component.new(owner, configuration, id_local or default_id, defaults)
	end
end

function rectangle_component:draw_rectangle(draw)
	self:resolve_pose()
	affine_batch.rect(draw, 0, 0, self.width, self.height,
		self.wxx, self.wxy, self.wyx, self.wyy, self.wox, self.woy, self.color)
end

return rectangle_component
