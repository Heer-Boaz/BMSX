module<const>

local exact_integer<const> = function(bits)
	bits = blua32.payload(bits)
	local magnitude<const> = bits & 0x7fffffff
	if blua32.word_eq(magnitude, 0) then return 0 end
	if blua32.word_eq(bits, 0xcf000000) then return 0x80000000 end
	local exponent<const> = (magnitude >> 23) - 127
	if blua32.word_lt(exponent, 0) or blua32.word_lt(30, exponent) then return nil end

	local significand<const> = (bits & 0x7fffff) | 0x800000
	local integer
	if blua32.word_lt(exponent, 23) then
		local shift<const> = 23 - exponent
		if not blua32.word_eq(significand & ((1 << shift) - 1), 0) then return nil end
		integer = significand >> shift
	else
		integer = significand << (exponent - 23)
	end
	return blua32.word_lt(bits, 0) and (0 - integer) or integer
end

return exact_integer
