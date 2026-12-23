local collider_2d_component<const> = require('cartlib/collision/collider_2d_component')
local shape_geometry<const> = require('cartlib/collision/shape_geometry')
local base_component<const> = require('cartlib/component/base_component')
local affine2<const> = require('cartlib/math/affine2')
local spatial_hierarchy<const> = require('cartlib/world/spatial_hierarchy')

local screen_boundary_component<const> = {}
local empty_definition<const> = {}
screen_boundary_component.__index = screen_boundary_component
screen_boundary_component.unique = true
setmetatable(screen_boundary_component, { __index = base_component })

function screen_boundary_component.new(owner, definition)
	if definition == nil then definition = empty_definition end
	local self<const> = setmetatable(base_component.new(owner, definition), screen_boundary_component)
	self.id_local = definition.id_local
	if self.id_local == nil then self.id_local = 'boundary' end
	self.left = definition.left
	self.top = definition.top
	self.right = definition.right
	self.bottom = definition.bottom
	self.collider_id_local = definition.collider_id_local
	self.local_left = definition.local_left
	self.local_top = definition.local_top
	self.local_right = definition.local_right
	self.local_bottom = definition.local_bottom
	self._footprint_basis_revision = -1
	self.correction_committed = true
	return self
end

function screen_boundary_component.factory(definition)
	return function(owner)
		return screen_boundary_component.new(owner, definition)
	end
end

function screen_boundary_component:on_attach()
	if self.owner._family ~= affine2 then
		error('screen boundary component requires Object2D')
	end
	if self.collider_id_local ~= nil then
		self.collider = self.owner:get_component(collider_2d_component, self.collider_id_local)
		self.resolve_footprint = screen_boundary_component.resolve_collider_footprint
	end
end

-- An object can spawn after this update's capture and before its resolution.
function screen_boundary_component:on_activate()
	self:capture()
end

-- The pose before movement, which the resolution compares with.
function screen_boundary_component:capture()
	local spatial<const> = self:resolve_footprint()
	self.old_x = spatial.wox
	self.old_y = spatial.woy
	self.old_left = spatial.wox + self._footprint_left
	self.old_top = spatial.woy + self._footprint_top
	self.old_right = spatial.wox + self._footprint_right
	self.old_bottom = spatial.woy + self._footprint_bottom
end

function screen_boundary_component:set_local_bounds(left, top, right, bottom)
	self.local_left = left
	self.local_top = top
	self.local_right = right
	self.local_bottom = bottom
	self._footprint_basis_revision = -1
end

-- The physical rectangle is explicit geometry, not a visual-size fallback: the
-- local bounds, or the current shape of the collider named by collider_id_local.
-- Translation consumes only the current origin; changed basis/source inputs
-- rebuild the four retained world-axis offsets once at this consumer boundary.
function screen_boundary_component:resolve_footprint()
	local spatial<const> = self.owner
	if spatial._flags ~= 0 then
		spatial_hierarchy.resolve(spatial)
	end
	local revision<const> = spatial._basis_revision
	if self._footprint_basis_revision ~= revision then
		self._footprint_left, self._footprint_top, self._footprint_right, self._footprint_bottom = affine2.basis_bounds(
			spatial.wxx, spatial.wxy, spatial.wyx, spatial.wyy,
			self.local_left, self.local_top, self.local_right, self.local_bottom
		)
		self._footprint_basis_revision = revision
	end
	return spatial
end

-- The collider's shape can change with every pose, so its bounds are read afresh.
function screen_boundary_component:resolve_collider_footprint()
	local spatial<const>, collider<const> = self.owner, self.collider
	local left<const>, top<const>, right<const>, bottom<const> = shape_geometry.bounds(collider:resolve_shape())
	local x<const>, y<const> = collider.wox - spatial.wox, collider.woy - spatial.woy
	self._footprint_left, self._footprint_top = left + x, top + y
	self._footprint_right, self._footprint_bottom = right + x, bottom + y
	return spatial
end

function screen_boundary_component:resolve_leaving(_direction, _previous_position, _x, _y)
	return true
end

return screen_boundary_component
