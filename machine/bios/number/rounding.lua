module<const>

-- Round a binary32 word toward minus infinity without decoding it as a Lua
-- Float. For negative nonintegers, carrying into the integer field before
-- clearing the fraction increases the magnitude by one.
local floor_bits<const> = function(bits)
	local magnitude<const> = bits & 0x7fffffff
	local exponent<const> = (magnitude >> 23) - 127
	if magnitude == 0 or exponent >= 23 then return bits end
	if exponent < 0 then return bits < 0 and 0xbf800000 or 0 end
	local fraction<const> = (1 << (23 - exponent)) - 1
	if bits < 0 then return (bits + fraction) & ~fraction end
	return bits & ~fraction
end

local trunc_bits<const> = function(bits)
	local exponent<const> = ((bits & 0x7fffffff) >> 23) - 127
	if exponent >= 23 then return bits end
	if exponent < 0 then return bits & 0x80000000 end
	return bits & ~((1 << (23 - exponent)) - 1)
end

return { floor_bits = floor_bits, trunc_bits = trunc_bits }
