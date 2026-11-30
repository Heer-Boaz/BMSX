module<const>

-- Based on Sun fdlibm powf (float conversion by Ian Lance Taylor).
-- Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
-- Developed at SunPro, a Sun Microsystems, Inc. business.
-- Permission to use, copy, modify, and distribute this software is freely
-- granted, provided that this notice is preserved.
local tags<const> = require('kernel/value_type')
local fault<const> = require('kernel/fault_control')
local invalid_argument<const> = 10

local power<const> = function(bw, bt, ew, et)
	if (bt ~= tags.integer_tag and bt ~= tags.float_tag)
		or (et ~= tags.integer_tag and et ~= tags.float_tag) then
		blua32.fault(fault.raised, invalid_argument)
	end
	local hx<const> = bt == tags.float_tag and bw or blua32.itof_bits(bw)
	local hy<const> = et == tags.float_tag and ew or blua32.itof_bits(ew)
	local ix = hx & 0x7fffffff
	local iy<const> = hy & 0x7fffffff
	if iy == 0 or hx == 0x3f800000 then return 0x3f800000 end
	if ix > 0x7f800000 or iy > 0x7f800000 then return 0x7fc00000 end
	if iy == 0x7f800000 then
		if ix == 0x3f800000 then return 0x3f800000 end
		if (ix > 0x3f800000) == (hy >= 0) then return 0x7f800000 end
		return 0
	end

	local parity = 0 -- Fraction, odd, even.
	if hx < 0 then
		if iy >= 0x4b800000 then
			parity = 2
		elseif iy >= 0x3f800000 then
			local shift<const> = blua32.isub(150, iy >> 23)
			local whole<const> = iy >> shift
			if whole << shift == iy then parity = blua32.isub(2, whole & 1) end
		end
	end
	if iy == 0x3f800000 then return hy < 0 and blua32.fdiv_bits(0x3f800000, hx) or hx end
	if hy == 0x40000000 then return blua32.fmul_bits(hx, hx) end
	local negative<const> = hx < 0 and parity == 1
	if ix == 0 or ix == 0x7f800000 or ix == 0x3f800000 then
		if hx < 0 and ix == 0x3f800000 and parity == 0 then return 0x7fc00000 end
		local magnitude<const> = hy < 0 and blua32.fdiv_bits(0x3f800000, ix) or ix
		return magnitude | (negative and 0x80000000 or 0)
	end
	if hx < 0 and parity == 0 then return 0x7fc00000 end
	local sign<const> = negative and 0x80000000 or 0

	-- Approximate log2(|x|) as a high word plus a correction.
	local high, low
	if iy > 0x4d000000 then
		if ix < 0x3f7ffff6 or ix > 0x3f800007 then
			local magnitude<const> = ((ix > 0x3f800000) == (hy >= 0)) and 0x7f800000 or 0
			return magnitude | sign
		end
		local t<const> = blua32.fsub_bits(ix, 0x3f800000)
		local tail<const> = blua32.fsub_bits(blua32.float_bits(0.333333343), blua32.fmul_bits(t, 0x3e800000))
		local w<const> = blua32.fmul_bits(blua32.fmul_bits(t, t), blua32.fsub_bits(0x3f000000, blua32.fmul_bits(t, tail)))
		local u<const> = blua32.fmul_bits(blua32.float_bits(1.4426879883), t)
		local v<const> = blua32.fsub_bits(blua32.fmul_bits(t, blua32.float_bits(7.0526075433e-06)),
			blua32.fmul_bits(w, blua32.float_bits(1.4426950216)))
		high = blua32.fadd_bits(u, v) & 0xfffff000
		low = blua32.fsub_bits(v, blua32.fsub_bits(high, u))
	else
		local n = 0
		if ix < 0x00800000 then
			n, ix = -24, blua32.fmul_bits(ix, 0x4b800000)
		end
		n = blua32.isub(blua32.iadd(n, ix >> 23), 127)
		local fraction<const> = ix & 0x007fffff
		ix = fraction | 0x3f800000
		local k = 0
		if fraction > 0x1cc471 then
			if fraction < 0x5db3d7 then k = 1
			else n, ix = blua32.iadd(n, 1), blua32.isub(ix, 0x00800000) end
		end
		local midpoint<const> = k == 0 and 0x3f800000 or 0x3fc00000
		local u<const> = blua32.fsub_bits(ix, midpoint)
		local v<const> = blua32.fdiv_bits(0x3f800000, blua32.fadd_bits(ix, midpoint))
		local s<const> = blua32.fmul_bits(u, v)
		local sh<const> = s & 0xfffff000
		local th0<const> = blua32.iadd(blua32.iadd(((ix >> 1) & 0xfffff000) | 0x20000000, 0x00400000), k << 21)
		local sl<const> = blua32.fmul_bits(v, blua32.fsub_bits(
			blua32.fsub_bits(u, blua32.fmul_bits(sh, th0)),
			blua32.fmul_bits(sh, blua32.fsub_bits(ix, blua32.fsub_bits(th0, midpoint)))))
		local ss<const> = blua32.fmul_bits(s, s)
		local p = blua32.fadd_bits(blua32.float_bits(0.23066075146), blua32.fmul_bits(ss, blua32.float_bits(0.20697501302)))
		p = blua32.fadd_bits(blua32.float_bits(0.27272811532), blua32.fmul_bits(ss, p))
		p = blua32.fadd_bits(blua32.float_bits(0.33333334327), blua32.fmul_bits(ss, p))
		p = blua32.fadd_bits(blua32.float_bits(0.42857143283), blua32.fmul_bits(ss, p))
		p = blua32.fadd_bits(blua32.float_bits(0.60000002384), blua32.fmul_bits(ss, p))
		local r<const> = blua32.fadd_bits(blua32.fmul_bits(blua32.fmul_bits(ss, ss), p),
			blua32.fmul_bits(sl, blua32.fadd_bits(sh, s)))
		local hh<const> = blua32.fmul_bits(sh, sh)
		local th<const> = blua32.fadd_bits(blua32.fadd_bits(0x40400000, hh), r) & 0xfffff000
		local uh<const> = blua32.fmul_bits(sh, th)
		local ul<const> = blua32.fadd_bits(blua32.fmul_bits(sl, th),
			blua32.fmul_bits(blua32.fsub_bits(r, blua32.fsub_bits(blua32.fsub_bits(th, 0x40400000), hh)), s))
		local ph<const> = blua32.fadd_bits(uh, ul) & 0xfffff000
		local zh<const> = blua32.fmul_bits(blua32.float_bits(0.9619140625), ph)
		local zl<const> = blua32.fadd_bits(blua32.fadd_bits(blua32.fmul_bits(blua32.float_bits(-1.1736857402e-04), ph),
			blua32.fmul_bits(blua32.fsub_bits(ul, blua32.fsub_bits(ph, uh)), blua32.float_bits(0.96179670095))),
			k == 0 and 0 or blua32.float_bits(1.56322085e-06))
		local dh<const> = k == 0 and 0 or blua32.float_bits(0.584960938)
		local nf<const> = blua32.itof_bits(n)
		high = blua32.fadd_bits(blua32.fadd_bits(blua32.fadd_bits(zh, zl), dh), nf) & 0xfffff000
		low = blua32.fsub_bits(zl, blua32.fsub_bits(blua32.fsub_bits(blua32.fsub_bits(high, nf), dh), zh))
	end

	local yhigh<const> = hy & 0xfffff000
	local correction<const> = blua32.fadd_bits(blua32.fmul_bits(blua32.fsub_bits(hy, yhigh), high),
		blua32.fmul_bits(hy, low))
	local main = blua32.fmul_bits(yhigh, high)
	local bits<const> = blua32.fadd_bits(main, correction)
	if blua32.flt_bits(0x43000000, bits) or (bits == 0x43000000 and
		blua32.flt_bits(blua32.fsub_bits(bits, main), blua32.fadd_bits(correction, blua32.float_bits(4.2995665694e-08)))) then
		return 0x7f800000 | sign
	end
	if blua32.flt_bits(bits, 0xc3160000) or (bits == 0xc3160000 and blua32.fle_bits(correction, blua32.fsub_bits(bits, main))) then
		return sign
	end
	-- Reduce exp2 to a half-unit interval, then restore the exponent.
	local n = 0
	if (bits & 0x7fffffff) > 0x3f000000 then
		local k<const> = blua32.isub((bits & 0x7fffffff) >> 23, 127)
		local rounded<const> = blua32.iadd(bits, 0x00800000 >> blua32.iadd(k, 1))
		local e<const> = blua32.isub((rounded & 0x7fffffff) >> 23, 127)
		local integral<const> = rounded & ~(0x007fffff >> e)
		n = ((rounded & 0x007fffff) | 0x00800000) >> blua32.isub(23, e)
		if bits < 0 then n = blua32.isub(0, n) end
		main = blua32.fsub_bits(main, integral)
	end
	local t<const> = blua32.fadd_bits(correction, main) & 0xffff8000
	local u<const> = blua32.fmul_bits(t, blua32.float_bits(0.693145752))
	local v<const> = blua32.fadd_bits(
		blua32.fmul_bits(blua32.fsub_bits(correction, blua32.fsub_bits(t, main)), blua32.float_bits(0.69314718246)),
		blua32.fmul_bits(t, blua32.float_bits(1.42860654e-06)))
	local z<const> = blua32.fadd_bits(u, v)
	local w<const> = blua32.fsub_bits(v, blua32.fsub_bits(z, u))
	local zz<const> = blua32.fmul_bits(z, z)
	local p = blua32.fadd_bits(blua32.float_bits(-1.6533901999e-06), blua32.fmul_bits(zz, blua32.float_bits(4.1381369442e-08)))
	p = blua32.fadd_bits(blua32.float_bits(6.6137559770e-05), blua32.fmul_bits(zz, p))
	p = blua32.fadd_bits(blua32.float_bits(-0.002777777845), blua32.fmul_bits(zz, p))
	p = blua32.fadd_bits(blua32.float_bits(0.16666667163), blua32.fmul_bits(zz, p))
	local polynomial<const> = blua32.fsub_bits(z, blua32.fmul_bits(zz, p))
	local quotient<const> = blua32.fdiv_bits(blua32.fmul_bits(z, polynomial), blua32.fsub_bits(polynomial, 0x40000000))
	local result<const> = blua32.fsub_bits(0x3f800000, blua32.fsub_bits(
		blua32.fsub_bits(quotient, blua32.fadd_bits(w, blua32.fmul_bits(z, w))), z))
	local scaled<const> = blua32.iadd(result, n << 23)
	if scaled < 0x00800000 then
		return blua32.fmul_bits(blua32.fmul_bits(result, blua32.iadd(n, 151) << 23), 0x33800000) | sign
	end
	return scaled | sign
end

return { power = power }
