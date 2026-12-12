module<const>
-- Binary32 inverse trigonometric functions adapted from FreeBSD's msun
-- s_atanf.c, e_atan2f.c, e_asinf.c and e_acosf.c:
-- https://github.com/freebsd/freebsd-src/tree/main/lib/msun/src
-- Conversion to float by Ian Lance Taylor, Cygnus Support.
-- Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
-- Developed at SunPro, a Sun Microsystems, Inc. business.
-- Permission to use, copy, modify, and distribute this software is freely
-- granted, provided that this notice is preserved.

local sqrt<const> = require('math/sqrt')

local pi<const> = 3.1415927410e+00
local pi_lo<const> = -8.7422776573e-08
local pio2_hi<const> = 1.5707962513e+00
local pio2_lo<const> = 7.5497894159e-08
local pio4_hi<const> = 7.8539818525e-01

-- atan(x) for the four reduction points: high and low parts.
local atan_hi_0<const>, atan_lo_0<const> = 4.6364760399e-01, 5.0121582440e-09
local atan_hi_1<const>, atan_lo_1<const> = 7.8539812565e-01, 3.7748947079e-08
local atan_hi_2<const>, atan_lo_2<const> = 9.8279368877e-01, 3.4473217170e-08
local atan_hi_3<const>, atan_lo_3<const> = 1.5707962513e+00, 7.5497894159e-08

local atan<const> = function(x)
	local word<const> = blua32.float_bits(x)
	local magnitude<const> = word & 0x7fffffff
	if magnitude >= 0x4c800000 then
		if magnitude > 0x7f800000 then return x end
		if word < 0 then return -atan_hi_3 end
		return atan_hi_3
	end
	local hi, lo
	if magnitude < 0x3ee00000 then
		if magnitude < 0x39800000 then return x end
	else
		x = word < 0 and -x or x
		if magnitude < 0x3f980000 then
			if magnitude < 0x3f300000 then
				hi, lo = atan_hi_0, atan_lo_0
				x = (2.0 * x - 1.0) / (2.0 + x)
			else
				hi, lo = atan_hi_1, atan_lo_1
				x = (x - 1.0) / (x + 1.0)
			end
		elseif magnitude < 0x401c0000 then
			hi, lo = atan_hi_2, atan_lo_2
			x = (x - 1.5) / (1.0 + 1.5 * x)
		else
			hi, lo = atan_hi_3, atan_lo_3
			x = -1.0 / x
		end
	end
	local z<const> = x * x
	local w<const> = z * z
	local s1<const> = z * (3.3333328366e-01 + w * (1.4253635705e-01 + w * 6.1687607318e-02))
	local s2<const> = w * (-1.9999158382e-01 + w * -1.0648017377e-01)
	if hi == nil then return x - x * (s1 + s2) end
	local result<const> = hi - ((x * (s1 + s2) - lo) - x)
	if word < 0 then return -result end
	return result
end

local atan2<const> = function(y, x)
	if x ~= x or y ~= y then return x + y end
	local x_word<const> = blua32.float_bits(x)
	local y_word<const> = blua32.float_bits(y)
	if x_word == 0x3f800000 then return atan(y) end
	local m<const> = ((y_word >> 31) & 1) | ((x_word >> 30) & 2)
	local ix<const> = x_word & 0x7fffffff
	local iy<const> = y_word & 0x7fffffff
	if iy == 0 then
		if m < 2 then return y end
		if m == 2 then return pi end
		return -pi
	end
	if ix == 0 then
		if m & 1 ~= 0 then return -pi / 2 end
		return pi / 2
	end
	if ix == 0x7f800000 then
		if iy == 0x7f800000 then
			if m == 0 then return pi / 4 end
			if m == 1 then return -pi / 4 end
			if m == 2 then return 3 * pi / 4 end
			return -3 * pi / 4
		end
		if m == 0 then return 0.0 end
		if m == 1 then return -0.0 end
		if m == 2 then return pi end
		return -pi
	end
	-- |y/x| > 2^26; as differences, since a sum can pass the Integer range.
	if iy - ix > (26 << 23) or iy == 0x7f800000 then
		if m & 1 ~= 0 then return -pi / 2 end
		return pi / 2
	end
	local z
	if m & 2 ~= 0 and ix - iy > (26 << 23) then
		z = 0.0
	else
		local ratio<const> = y / x
		z = atan(ratio < 0 and -ratio or ratio)
	end
	if m == 0 then return z end
	if m == 1 then return -z end
	if m == 2 then return pi - (z - pi_lo) end
	return (z - pi_lo) - pi
end

-- R(z) = (asin(x) - x) / x^3 for z = x^2, shared by asin and acos.
local rational<const> = function(z)
	local p<const> = z * (1.6666586697e-01 + z * (-4.2743422091e-02 + z * -8.6563630030e-03))
	local q<const> = 1.0 + z * -7.0662963390e-01
	return p / q
end

local asin<const> = function(x)
	x = x * 1.0
	local word<const> = blua32.float_bits(x)
	local magnitude<const> = word & 0x7fffffff
	if magnitude >= 0x3f800000 then
		if magnitude == 0x3f800000 then return x * pio2_hi + x * pio2_lo end
		return (x - x) / (x - x)
	end
	if magnitude < 0x3f000000 then
		if magnitude < 0x39800000 then return x end
		return x + x * rational(x * x)
	end
	local t<const> = (1.0 - (word < 0 and -x or x)) * 0.5
	local s<const> = sqrt(t)
	local result
	if magnitude >= 0x3f79999a then
		result = pio2_hi - (2.0 * (s + s * rational(t)) - pio2_lo)
	else
		local head<const> = blua32.float_from_bits(blua32.float_bits(s) & 0xfffff000)
		local c<const> = (t - head * head) / (s + head)
		local p<const> = 2.0 * s * rational(t) - (pio2_lo - 2.0 * c)
		local q<const> = pio4_hi - 2.0 * head
		result = pio4_hi - (p - q)
	end
	if word < 0 then return -result end
	return result
end

local acos<const> = function(x)
	x = x * 1.0
	local word<const> = blua32.float_bits(x)
	local magnitude<const> = word & 0x7fffffff
	if magnitude >= 0x3f800000 then
		if magnitude == 0x3f800000 then
			if word < 0 then return 2.0 * pio2_hi + 2.0 * pio2_lo end
			return 0.0
		end
		return (x - x) / (x - x)
	end
	if magnitude < 0x3f000000 then
		if magnitude <= 0x32800000 then return pio2_hi + pio2_lo end
		return pio2_hi - (x - (pio2_lo - x * rational(x * x)))
	end
	if word < 0 then
		local z<const> = (1.0 + x) * 0.5
		local s<const> = sqrt(z)
		local w<const> = rational(z) * s - pio2_lo
		return 2.0 * (pio2_hi - (s + w))
	end
	local z<const> = (1.0 - x) * 0.5
	local s<const> = sqrt(z)
	local head<const> = blua32.float_from_bits(blua32.float_bits(s) & 0xfffff000)
	local c<const> = (z - head * head) / (s + head)
	local w<const> = rational(z) * s + c
	return 2.0 * (head + w)
end

-- math.atan(y [, x]): x defaults to 1.
return {
	atan = function(y, x)
		y = y * 1.0
		if x == nil then return atan(y) end
		return atan2(y, x * 1.0)
	end,
	asin = asin,
	acos = acos,
}
