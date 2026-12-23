local assets<const> = require('data')
local affine2<const> = require('cartlib/math/affine2')
local hierarchy<const> = require('cartlib/world/spatial_hierarchy')
local base_component<const> = require('cartlib/component/base_component')
local sprite_component<const> = require('cartlib/component/sprite_component')
local collision_shape<const> = require('cartlib/collision/collision_shape')
local geometry_pool<const> = require('cartlib/collision/geometry_pool')
local shape_geometry<const> = require('cartlib/collision/shape_geometry')
local shallow_copy<const> = table.copy

local collider_2d_component<const> = {
	xx = 1, xy = 0, yx = 0, yy = 1, ox = 0, oy = 0,
}
collider_2d_component.__index = collider_2d_component
setmetatable(collider_2d_component, { __index = base_component })
local empty_input<const> = {}

function collider_2d_component:reserve_geometry(required)
	local pool<const> = self.geometry_pool
	if required > pool.slot_bytes then error('collider source exceeds the admitted geometry slot') end
	if self._geometry_address == nil then
		self._geometry_address = geometry_pool.acquire(pool)
	end
	self._geometry_dirty = true
end

-- Local edits invalidate the consumed owner revision. Only this collider
-- consumes its transformed geometry; a dirty bit suffices between queries.
function collider_2d_component:resolve_pose()
	local spatial<const> = self.owner
	hierarchy.resolve(spatial)
	local owner_basis<const>, owner_origin<const> = spatial._basis_revision, spatial._origin_revision
	local basis_changed<const> = owner_basis ~= self._owner_basis_revision
	local origin_changed<const> = basis_changed or owner_origin ~= self._owner_origin_revision
	if basis_changed or origin_changed then
		affine2.evaluate(self, spatial, basis_changed, origin_changed)
		if basis_changed then
			self._geometry_dirty = true
			self._translation_only = self.wxx == 1 and self.wxy == 0 and self.wyx == 0 and self.wyy == 1
		end
		self._owner_basis_revision = owner_basis
		self._owner_origin_revision = owner_origin
	end
	return self
end

-- A translated shape already is a valid GEO input in ROM. Only a
-- non-identity basis needs a retained writable projection.
local resolve_asset<const> = function(self)
	local source
	local sprite<const> = self.sprite
	if sprite ~= nil then
		local image<const>: *gx_image = sprite.imgid
		source = collision_shape.select(image.collision, sprite.flip_h, sprite.flip_v)
	else
		source = self.shape_ref
	end
	if self._translation_only then return source end
	if self._geometry_source ~= source or self._geometry_dirty then
		shape_geometry.write(source, self._geometry_address, self.wxx, self.wxy, self.wyx, self.wyy)
		self._geometry_source = source
		self._geometry_dirty = false
	end
	return self._geometry_address
end

-- Installed only on a collider that follows a sprite's mirroring, so every
-- other collider resolves its shape without reading a sprite.
local resolve_mirrored_asset<const> = function(self)
	local sprite<const> = self.flip_sprite
	self.shape_ref = collision_shape.select(self._shape_asset, sprite.flip_h, sprite.flip_v)
	return resolve_asset(self)
end

local resolve_area<const> = function(self)
	if self._geometry_dirty then
		shape_geometry.write_area(self._geometry_address,
			self.local_left, self.local_top, self.local_right, self.local_bottom,
			self.wxx, self.wxy, self.wyx, self.wyy)
		self._geometry_dirty = false
	end
	return self._geometry_address
end

function collider_2d_component:resolve_shape()
	self:resolve_pose()
	return self._resolve_geometry(self)
end

function collider_2d_component:set_local_affine(xx, xy, yx, yy, ox, oy)
	self.xx, self.xy, self.yx, self.yy = xx, xy, yx, yy
	self.ox, self.oy = ox, oy
	self._owner_basis_revision = -1
	return self
end

function collider_2d_component:set_local_origin(x, y)
	self.ox, self.oy = x, y
	self._owner_origin_revision = -1
	return self
end

function collider_2d_component:set_local_area(left, top, right, bottom)
	if self.local_left == left and self.local_top == top
	and self.local_right == right and self.local_bottom == bottom then return self end
	self.local_left, self.local_top = left, top
	self.local_right, self.local_bottom = right, bottom
	self._geometry_dirty = true
	return self
end

function collider_2d_component:set_enabled(enabled)
	if enabled and not self.enabled then self._activation_revision = self._activation_revision + 1 end
	return base_component.set_enabled(self, enabled)
end

-- Concrete area/asset/sprite/strip constructors share this physical identity
-- setup, then admit their own shape source before returning to World.
-- Overlap keys each pair by the lower construction sequence, so a pair keeps
-- one history row however the active collider view is reordered.
local next_sequence = 0

function collider_2d_component.construct(owner, configuration, id_local, defaults)
	local definition<const> = defaults or empty_input
	local self<const>, input<const> = base_component.new(owner, configuration)
	setmetatable(self, collider_2d_component)
	next_sequence = next_sequence + 1
	self._sequence = next_sequence
	local local_id<const> = id_local or input.id_local or definition.id_local or 'collider'
	if owner._family ~= affine2 then error('Collider2D requires its owner\'s Object2D') end
	self.id_local = local_id
	self.geometry_pool = input.geometry_pool or definition.geometry_pool
	self.layer = input.layer or definition.layer or 1
	self.mask = input.mask or definition.mask or 0xffffffff
	local enabled = input.enabled
	if enabled == nil then enabled = definition.enabled end
	self.enabled = enabled == nil or enabled
	self._activation_revision = 0
	local transform<const> = input.local_affine or definition.local_affine
	if transform then
		self.xx, self.xy, self.yx, self.yy = transform[1], transform[2], transform[3], transform[4]
		self.ox, self.oy = transform[5], transform[6]
	end
	self.wxx, self.wxy, self.wyx, self.wyy, self.wox, self.woy = 0, 0, 0, 0, 0, 0
	self._owner_basis_revision = -1
	self._owner_origin_revision = -1
	self._translation_only = false
	return self, input, definition
end

function collider_2d_component.new(owner, configuration, id_local, defaults)
	local self<const>, input<const>, definition<const> = collider_2d_component.construct(owner, configuration, id_local, defaults)
	local asset<const> = input.shape_asset or definition.shape_asset
	if asset ~= nil then
		self:set_shape_asset(asset)
	else
		local area<const> = input.local_area or definition.local_area
		self:set_local_area(area.left, area.top, area.right, area.bottom)
		self:reserve_geometry(64)
		self._resolve_geometry = resolve_area
	end
	return self
end

function collider_2d_component.factory(definition)
	local defaults<const> = shallow_copy(definition)
	return function(owner, configuration, id_local)
		return collider_2d_component.new(owner, configuration, id_local, defaults)
	end
end

function collider_2d_component:set_sprite(sprite)
	if self.sprite == sprite then return self end
	if sprite ~= nil then
		if sprite._collider ~= nil and sprite._collider ~= self then error('sprite geometry already belongs to another collider binding') end
		self:reserve_geometry(assets.image_geometry_bytes)
	end
	local previous<const> = self.sprite
	if previous ~= nil then previous._collider = nil end
	self.sprite = sprite
	if sprite == nil then return self end
	sprite._collider = self
	self._shape_asset = nil
	self._resolve_geometry = resolve_asset
	return self
end

function collider_2d_component.new_for_sprite(owner, configuration, id_local, defaults)
	local self<const>, input<const>, definition<const> = collider_2d_component.construct(owner, configuration, id_local, defaults)
	local sprite_id<const> = input.sprite_id_local or definition.sprite_id_local or 'base_sprite'
	local sprite<const> = owner:get_component(sprite_component, sprite_id)
	if sprite == nil then error('sprite-derived collider requires its declared sprite component') end
	self:set_sprite(sprite)
	return self
end

function collider_2d_component.factory_for_sprite(definition)
	local defaults<const> = shallow_copy(definition)
	return function(owner, configuration, id_local)
		return collider_2d_component.new_for_sprite(owner, configuration, id_local, defaults)
	end
end

function collider_2d_component:set_shape_asset(asset_address)
	if self._shape_asset == asset_address then return self end
	local variants<const>: *geo_collision_variant_header = asset_address
	self:reserve_geometry(variants.output_bytes)
	self:set_sprite(nil)
	self._shape_asset = asset_address
	self.shape_ref = asset_address + variants.original_offset
	self._resolve_geometry = self.flip_sprite and resolve_mirrored_asset or resolve_asset
	return self
end

function collider_2d_component:set_shape_flip(flip_h, flip_v)
	self.shape_ref = collision_shape.select(self._shape_asset, flip_h, flip_v)
	return self
end

-- The collider's own shape mirrors with this sprite from now on, through every
-- later `set_shape_asset`. Several colliders may follow one sprite.
function collider_2d_component:follow_sprite_flip(sprite)
	self.flip_sprite = sprite
	if self._shape_asset ~= nil then self._resolve_geometry = resolve_mirrored_asset end
	return self
end

-- Geometry is acquired by construction, before attachment notification. This
-- unconditional component teardown also covers a factory that closes its
-- Scene before returning the final component to World.
function collider_2d_component:unbind()
	self:set_sprite(nil)
	geometry_pool.release(self.geometry_pool, self._geometry_address)
	self._geometry_address = nil
	if self.owner.collider == self then self.owner.collider = nil end
	base_component.unbind(self)
end

return collider_2d_component
