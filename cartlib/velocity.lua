-- Shared integer-remainder movement for cart entities.
local clock<const> = require('cartlib/clock')
local div_toward_zero<const> = require('cartlib/util/div_toward_zero')

-- Carts author wall-clock rates; movement components retain per-gameplay-tick
-- words and never multiply by delta time in their scheduled loops. These
-- conversions run when a rate is set, after the world fixed its gameplay cadence.
local pixels_per_second_to_pixels_per_tick<const> = function(value)
	return value * (clock.gameplay_delta_milliseconds() * 0.001)
end

local pixels_per_second_to_velocity_q8<const> = function(value)
	return math.round(value * (clock.gameplay_delta_milliseconds() * 0.001 * 0x100))
end

local pixels_per_second_squared_to_acceleration_q8<const> = function(value)
	local delta_seconds<const> = clock.gameplay_delta_milliseconds() * 0.001
	return math.round(value * (delta_seconds * delta_seconds * 0x100))
end

local consume_axis_accum<const> = function(accum, speed_num, speed_den)
	accum = accum + speed_num
	if accum > -speed_den and accum < speed_den then
		return 0, accum
	end
	local delta<const> = div_toward_zero(accum, speed_den)
	return delta, accum - delta * speed_den
end

-- Retains the non-negative fractional word of a fixed-point position. Unlike
-- consume_axis_accum, signed motion crosses the integer boundary toward
-- negative infinity, matching addition to a two's-complement fixed-point word.
local consume_axis_fraction<const> = function(fraction, speed_num, speed_den)
	local value<const> = fraction + speed_num
	local delta<const> = value // speed_den
	return delta, value - delta * speed_den
end

return {
	pixels_per_second_to_pixels_per_tick = pixels_per_second_to_pixels_per_tick,
	pixels_per_second_to_velocity_q8 = pixels_per_second_to_velocity_q8,
	pixels_per_second_squared_to_acceleration_q8 = pixels_per_second_squared_to_acceleration_q8,
	consume_axis_accum = consume_axis_accum,
	consume_axis_fraction = consume_axis_fraction,
}
