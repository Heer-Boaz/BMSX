local base_component<const> = require('cartlib/component/base_component')
local clock<const> = require('cartlib/clock')
local affine2<const> = require('cartlib/math/affine2')
local div_toward_zero<const> = require('cartlib/util/div_toward_zero')
local slot_pool<const> = require('cartlib/util/slot_pool')
local velocity<const> = require('cartlib/velocity')

-- Signed Q8.8 displacement and fractional integration state belong to this
-- component. Object2D is the only pose authority; scheduled motion publishes
-- one achieved world-origin vector after the word integration succeeds.
--
-- The words live in a RAM slot, not in the component table: `slot` is the
-- slot address, held from construction until unbind. The table keeps identity
-- and references (owner, id_local); the collector never scans the slot.
struct fixed_point_motion
	velocity_x: word
	velocity_y: word
	fraction_x: word
	fraction_y: word
	-- 1 when the last scheduled step published its displacement, 0 when the
	-- pose rejected it.
	committed: word
end

local fixed_point_velocity_component<const> = {}
fixed_point_velocity_component.__index = fixed_point_velocity_component
fixed_point_velocity_component.unique = true
fixed_point_velocity_component._tick_clocks = clock.gameplay
setmetatable(fixed_point_velocity_component, { __index = base_component })

local motions

-- The cart supplies the BSS span for its live fixed-point movers before it
-- constructs any.
function fixed_point_velocity_component.use_storage(base, slot_count)
	motions = slot_pool.new(base, sizeof(fixed_point_motion), slot_count)
end

-- Shared with BallisticMovementComponent, whose slot starts with these words.
function fixed_point_velocity_component._initialize(self, input, id_local, slot)
	if id_local == nil then id_local = input.id_local end
	if id_local == nil then id_local = 'fixed_velocity' end
	self.id_local = id_local
	self.slot = slot
	local motion<const>: *fixed_point_motion = slot
	motion->velocity_x = input.velocity_x or 0
	motion->velocity_y = input.velocity_y or 0
	motion->fraction_x = input.fraction_x or 0
	motion->fraction_y = input.fraction_y or 0
	motion->committed = 1
end

function fixed_point_velocity_component.new(owner, configuration, id_local)
	local self<const>, input<const> = base_component.new(owner, configuration)
	setmetatable(self, fixed_point_velocity_component)
	fixed_point_velocity_component._initialize(self, input, id_local, slot_pool.acquire(motions))
	return self
end

function fixed_point_velocity_component.factory(configuration)
	return function(owner)
		return fixed_point_velocity_component.new(owner, configuration)
	end
end

function fixed_point_velocity_component:on_attach()
	if self.owner._family ~= affine2 then
		error('fixed-point velocity component requires Object2D')
	end
end

function fixed_point_velocity_component:unbind()
	slot_pool.release(motions, self.slot)
	base_component.unbind(self)
end

-- Converts authored wall-clock velocity once at the fixed-point owner. Runtime
-- integration continues to consume only signed Q8.8 words at the cart's fixed
-- gameplay cadence.
function fixed_point_velocity_component:set_velocity_pixels_per_second(velocity_x, velocity_y)
	local motion<const>: *fixed_point_motion = self.slot
	motion->velocity_x = velocity.pixels_per_second_to_velocity_q8(velocity_x)
	motion->velocity_y = velocity.pixels_per_second_to_velocity_q8(velocity_y)
end

-- Retains a direction in signed Q8.8 while making its dominant axis equal to
-- the requested magnitude. Homing actors calculate this once when they acquire
-- a target; the velocity system then advances the retained integer datapath
-- without normalizing vectors or dividing in the frame loop.
function fixed_point_velocity_component:set_dominant_axis_velocity(delta_x, delta_y, magnitude_q8)
	local motion<const>: *fixed_point_motion = self.slot
	local abs_x<const> = math.abs(delta_x)
	local abs_y<const> = math.abs(delta_y)
	if abs_x == 0 then
		motion->velocity_x = 0
		motion->velocity_y = delta_y > 0 and magnitude_q8 or -magnitude_q8
		return
	end
	if abs_y == 0 then
		motion->velocity_x = delta_x > 0 and magnitude_q8 or -magnitude_q8
		motion->velocity_y = 0
		return
	end
	if abs_x > abs_y then
		motion->velocity_x = delta_x > 0 and magnitude_q8 or -magnitude_q8
		motion->velocity_y = div_toward_zero(delta_y * magnitude_q8, abs_x)
		return
	end
	motion->velocity_x = div_toward_zero(delta_x * magnitude_q8, abs_y)
	motion->velocity_y = delta_y > 0 and magnitude_q8 or -magnitude_q8
end

function fixed_point_velocity_component:set_dominant_axis_speed_pixels_per_second(
	delta_x,
	delta_y,
	pixels_per_second
)
	self:set_dominant_axis_velocity(
		delta_x,
		delta_y,
		velocity.pixels_per_second_to_velocity_q8(pixels_per_second)
	)
end

return fixed_point_velocity_component
