module<const>

-- Truncating binary32 remainder, with no quotient rounding. The
-- significands are integers of at most 25 bits throughout reduction.
-- The operand and result words are binary32 bit patterns, not Lua Floats.
local remainder_bits<const> = function(x, y)
	local sign<const> = x & 0x80000000
	local a, b = x & 0x7fffffff, y & 0x7fffffff
	if b == 0 or a >= 0x7f800000 or b > 0x7f800000 then
		return 0x7fc00000
	end
	if a <= b then
		if a == b then return sign end
		return x
	end

	local ae, be = a >> 23, b >> 23
	if ae ~= 0 then a = (a & 0x7fffff) | 0x800000
	else
		ae = 1
		while a < 0x800000 do a, ae = a << 1, ae - 1 end
	end
	if be ~= 0 then b = (b & 0x7fffff) | 0x800000
	else
		be = 1
		while b < 0x800000 do b, be = b << 1, be - 1 end
	end

	while ae > be do
		if a >= b then a = a - b end
		if a == 0 then return sign end
		a, ae = a << 1, ae - 1
	end
	if a >= b then a = a - b end
	if a == 0 then return sign end
	while a < 0x800000 do a, ae = a << 1, ae - 1 end
	if ae > 0 then a = (a & 0x7fffff) | (ae << 23)
	else a = a >> (1 - ae) end
	return a | sign
end

return { bits = remainder_bits }
