module<const>
local type_name<const> = __bmsx_number_type
local random<const> = require('math/random')

local pi<const> = 3.141592653589793238462643383279502884
local deg_per_rad<const> = 180.0 / pi
local rad_per_deg<const> = pi / 180.0
local maxinteger<const> = 0x7fffffff
local mininteger<const> = 0x80000000
local huge<const> = 1.0 / 0.0

local deg<const> = function(value)
	return value * deg_per_rad
end

local rad<const> = function(value)
	return value * rad_per_deg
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
	abs = __bmsx_abs,
	acos = __bmsx_acos,
	asin = __bmsx_asin,
	atan = __bmsx_atan,
	ceil = __bmsx_ceil,
	cos = __bmsx_cos,
	deg = deg,
	exp = __bmsx_exp,
	floor = __bmsx_floor,
	fmod = __bmsx_fmod,
	frexp = __bmsx_frexp,
	huge = huge,
	ldexp = __bmsx_ldexp,
	log = __bmsx_log,
	max = __bmsx_max,
	maxinteger = maxinteger,
	min = __bmsx_min,
	mininteger = mininteger,
	modf = __bmsx_modf,
	pi = pi,
	rad = rad,
	random = random.draw,
	randomseed = random.seed,
	round = __bmsx_round,
	sign = sign,
	sin = __bmsx_sin,
	sqrt = __bmsx_sqrt,
	tan = __bmsx_tan,
	tointeger = __bmsx_tointeger,
	type = type_name,
	ult = ult,
}
