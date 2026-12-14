module<const>
local trig<const> = require('math/trig')
local inverse_trig<const> = require('math/inverse_trig')
local sqrt<const> = require('math/sqrt')
local tointeger<const> = __bmsx_tointeger
local type_name<const> = __bmsx_number_type
local random<const> = require('math/random')

local pi<const> = 3.141592653589793238462643383279502884
local deg_per_rad<const> = 180.0 / pi
local rad_per_deg<const> = pi / 180.0
local maxinteger<const> = 0x7fffffff
local mininteger<const> = 0x80000000
local huge<const> = 1.0 / 0.0
local nan<const> = 0.0 / 0.0
local ln2<const> = 0.69314718055994530942
local inv_ln2<const> = 1.44269504088896340736
local ln10<const> = 2.30258509299404568402
local sqrt_half<const> = 0.70710678118654752440
local sqrt_two<const> = 1.41421356237309504880
local exp_overflow_limit<const> = 88.72283935546875
local exp_underflow_limit<const> = -103.972076416015625
local two_pow_16<const> = 65536.0

local floor<const> = function(value)
	local rounded<const> = value // 1
	return tointeger(rounded) or rounded
end

local ceil<const> = function(value)
	local integer<const> = tointeger(value)
	if integer ~= nil then return integer end
	local rounded<const> = -((-value) // 1)
	return tointeger(rounded) or rounded
end

local trunc<const> = function(value)
	if value < 0 then return ceil(value) end
	return floor(value)
end

local abs<const> = function(value)
	local kind<const> = type_name(value)
	if kind == nil then error('number expected.') end
	if value < 0 then return -value end
	if value == 0 and kind == 'float' then return 0.0 end
	return value
end

local round<const> = function(value)
	local integer<const> = tointeger(value)
	if integer ~= nil then return integer end
	local rounded = trunc(value)
	local fraction<const> = value - rounded
	if fraction >= 0.5 then rounded = rounded + 1
	elseif fraction <= -0.5 then rounded = rounded - 1 end
	return tointeger(rounded) or rounded
end

local fmod<const> = function(left, right)
	if type_name(left) == 'integer' and type_name(right) == 'integer' then
		local remainder = left % right
		if remainder ~= 0 and (left < 0) ~= (right < 0) then
			remainder = remainder - right
		end
		return remainder
	end
	local negative<const> = left < 0 or (left == 0 and 1.0 / left < 0)
	left = left + 0.0
	right = right + 0.0
	local remainder<const> = abs(left) % abs(right)
	if negative then return -remainder end
	return remainder
end

local modf<const> = function(value)
	local integer<const> = trunc(value)
	if value == integer then return integer, 0.0 end
	return integer, value - integer
end

local min<const> = function(first, ...)
	if first == nil then
		error('min expects at least one argument.')
	end
	local count<const> = select('#', ...)
	if count == 1 then
		local second<const> = ...
		if second < first then return second end
		return first
	end
	local result = first
	for index = 1, count do
		local value<const> = select(index, ...)
		if value < result then
			result = value
		end
	end
	return result
end

local max<const> = function(first, ...)
	if first == nil then
		error('max expects at least one argument.')
	end
	local count<const> = select('#', ...)
	if count == 1 then
		local second<const> = ...
		if second > first then return second end
		return first
	end
	local result = first
	for index = 1, count do
		local value<const> = select(index, ...)
		if value > result then
			result = value
		end
	end
	return result
end

local deg<const> = function(value)
	return value * deg_per_rad
end

local rad<const> = function(value)
	return value * rad_per_deg
end

local exp_series<const> = function(value)
	local term = 1.0
	local sum = 1.0
	for divisor = 1, 16 do
		term = (term * value) / divisor
		sum = sum + term
	end
	return sum
end

local exp_positive<const> = function(value)
	local power = floor((value * inv_ln2) + 0.5)
	local reduced<const> = value - (power * ln2)
	local result = exp_series(reduced)
	while power >= 16 do
		result = result * two_pow_16
		power = power - 16
	end
	while power > 0 do
		result = result * 2.0
		power = power - 1
	end
	return result
end

local exp<const> = function(value)
	if value ~= value then
		return nan
	end
	if value > exp_overflow_limit then
		return huge
	end
	if value < exp_underflow_limit then
		return 0.0
	end
	if value < 0 then
		return 1.0 / exp_positive(-value)
	end
	return exp_positive(value)
end

local log_e<const> = function(value)
	if value < 0 then
		return nan
	end
	if value == 0 then
		return -huge
	end
	if value == huge then
		return huge
	end
	local exponent = 0
	local mantissa = value
	while mantissa >= sqrt_two do
		mantissa = mantissa * 0.5
		exponent = exponent + 1
	end
	while mantissa < sqrt_half do
		mantissa = mantissa * 2.0
		exponent = exponent - 1
	end
	local z<const> = (mantissa - 1.0) / (mantissa + 1.0)
	local z2<const> = z * z
	local term = z
	local sum = term
	for denominator = 3, 31, 2 do
		term = term * z2
		sum = sum + (term / denominator)
	end
	return (2.0 * sum) + (exponent * ln2)
end

local log<const> = function(value, base)
	local natural<const> = log_e(value)
	if base == nil then
		return natural
	end
	if base == 10 then
		return natural / ln10
	end
	if base == 2 then
		return natural / ln2
	end
	return natural / log_e(base)
end

local ult<const> = function(left, right)
	-- XOR rotates the signed ordering into unsigned ordering. The bit operation
	-- admits only Integers and exactly representable integral Floats.
	return (left ~ 0x80000000) < (right ~ 0x80000000)
end

local sign<const> = function(value)
	if type_name(value) == nil then error('number expected.') end
	if value > 0 then
		return 1
	end
	if value < 0 then
		return -1
	end
	return 0
end

return {
	abs = abs,
	acos = inverse_trig.acos,
	asin = inverse_trig.asin,
	atan = inverse_trig.atan,
	ceil = ceil,
	cos = trig.cos,
	deg = deg,
	exp = exp,
	floor = floor,
	fmod = fmod,
	huge = huge,
	log = log,
	max = max,
	maxinteger = maxinteger,
	min = min,
	mininteger = mininteger,
	modf = modf,
	pi = pi,
	rad = rad,
	random = random.draw,
	randomseed = random.seed,
	round = round,
	sign = sign,
	sin = trig.sin,
	sqrt = sqrt,
	tan = trig.tan,
	tointeger = tointeger,
	type = type_name,
	ult = ult,
}
