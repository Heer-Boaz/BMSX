module<const>

local arithmetic<const> = require('kernel/word_arithmetic')
local fault<const> = require('kernel/fault_control')

-- These physical entries receive and return raw words. The compiler owns the
-- u32 type facts; no unsigned value is boxed into the dynamic Value convention.
local divide<const> = function(left, right)
	-- The shared unsigned word division reaches the ordinary integer divide
	-- instruction when right is zero, preserving its divide-by-zero exception.
	return arithmetic.internal.divide_word(left, right)
end

local modulus<const> = function(left, right)
	local quotient<const> = arithmetic.internal.divide_word(left, right)
	return left - quotient * right
end

local to_f32<const> = function(word)
	if word >= 0 then return blua32.itof_bits(word) end
	-- Halve with a sticky low bit before the signed conversion. This preserves
	-- the exact nearest-even decision; converting the low 31 bits separately
	-- and then adding 2^31 can round twice. Scaling the rounded result is exact.
	local half<const> = blua32.itof_bits((word >> 1) | (word & 1))
	return blua32.fadd_bits(half, half)
end

local from_f32<const> = function(bits)
	local magnitude<const> = bits & 0x7fffffff
	if magnitude == 0 then return 0 end -- Both zero signs convert to zero.
	local exponent<const> = (magnitude >> 23) - 127
	if bits < 0 or exponent < 0 or exponent > 31 then
		blua32.fault(fault.raised, fault.invalid_argument)
	end
	local significand<const> = (bits & 0x7fffff) | 0x800000
	if exponent < 23 then
		local shift<const> = 23 - exponent
		if (significand & ((1 << shift) - 1)) ~= 0 then
			blua32.fault(fault.raised, fault.invalid_argument)
		end
		return significand >> shift
	end
	return significand << (exponent - 23)
end

return { divide = divide, modulus = modulus, to_f32 = to_f32, from_f32 = from_f32 }
