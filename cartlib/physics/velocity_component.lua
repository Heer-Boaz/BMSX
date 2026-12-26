local base_component<const> = require('cartlib/component/base_component')
local clock<const> = require('cartlib/clock')
local affine2<const> = require('cartlib/math/affine2')
local velocity<const> = require('cartlib/velocity')
local spatial_hierarchy<const> = require('cartlib/world/spatial_hierarchy')

-- Object2D.set_global_position; on_attach admits only Object2D owners.
local write_world_origin<const> = spatial_hierarchy.write_world_origin2

local velocity_component<const> = {}
velocity_component.__index = velocity_component
velocity_component.unique = true
velocity_component._tick_clocks = clock.gameplay
setmetatable(velocity_component, { __index = base_component })

function velocity_component.new(owner, configuration, id_local)
	local self<const>, input<const> = base_component.new(owner, configuration)
	setmetatable(self, velocity_component)
	if id_local == nil then id_local = input.id_local end
	if id_local == nil then id_local = 'velocity' end
	self.id_local = id_local
	self.speed_x_num = 0
	self.speed_y_num = 0
	self.speed_den = 1
	self.speed_accum_x = 0
	self.speed_accum_y = 0
	if input.speed_x_num ~= nil then self.speed_x_num = input.speed_x_num end
	if input.speed_y_num ~= nil then self.speed_y_num = input.speed_y_num end
	if input.speed_den ~= nil then self.speed_den = input.speed_den end
	if input.speed_accum_x ~= nil then self.speed_accum_x = input.speed_accum_x end
	if input.speed_accum_y ~= nil then self.speed_accum_y = input.speed_accum_y end
	self.motion_committed = true
	return self
end

function velocity_component.factory(configuration)
	return function(owner)
		return velocity_component.new(owner, configuration)
	end
end

function velocity_component:on_attach()
	if self.owner._family ~= affine2 then
		error('velocity component requires Object2D')
	end
end


-- The way that `updates` updates take it, and the remainders that they leave.
local integrate<const> = function(self, updates)
	local speed_den<const> = self.speed_den
	local travel_x<const>, travel_y<const> = self.speed_x_num * updates, self.speed_y_num * updates
	if speed_den == 1 then return self.speed_accum_x + travel_x, self.speed_accum_y + travel_y, 0, 0 end
	local dx<const>, accum_x<const> = velocity.consume_axis_accum(self.speed_accum_x, travel_x, speed_den)
	local dy<const>, accum_y<const> = velocity.consume_axis_accum(self.speed_accum_y, travel_y, speed_den)
	return dx, dy, accum_x, accum_y
end

-- Where the owner is after so many updates, if its speed stays as it is.
function velocity_component:position_after(updates)
	local spatial<const> = self.owner
	spatial_hierarchy.resolve(spatial)
	local dx<const>, dy<const> = integrate(self, updates)
	return spatial.wox + dx, spatial.woy + dy
end

-- A singular committed parent can reject the world-space request. That is
-- not a collision and does not consume the candidate integration remainder.
function velocity_component:move()
	local dx<const>, dy<const>, next_accum_x<const>, next_accum_y<const> = integrate(self, 1)
	if dx ~= 0 or dy ~= 0 then
		local spatial<const> = self.owner
		if spatial._flags ~= 0 then
			spatial_hierarchy.resolve(spatial)
		end
		local committed<const> = write_world_origin(spatial, spatial.wox + dx, spatial.woy + dy)
		self.motion_committed = committed
		if not committed then
			return false
		end
	else
		self.motion_committed = true
	end
	self.speed_accum_x = next_accum_x
	self.speed_accum_y = next_accum_y
	return true
end

return velocity_component
