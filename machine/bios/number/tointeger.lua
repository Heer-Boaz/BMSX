local types<const> = require('kernel/value_type')

local tointeger<const> = function(value)
	local tag<const> = blua32.tag(value)
	if tag == types.integer_tag then return value end
	if tag ~= types.float_tag then return nil end

	local bits<const> = blua32.payload(value)
	local magnitude<const> = bits & 0x7fffffff
	if magnitude == 0 then return 0 end
	if bits == 0xcf000000 then return 0x80000000 end
	local exponent<const> = (magnitude >> 23) - 127
	if exponent < 0 or exponent > 30 then return nil end

	local significand<const> = (bits & 0x7fffff) | 0x800000
	local integer
	if exponent < 23 then
		local shift<const> = 23 - exponent
		if (significand & ((1 << shift) - 1)) ~= 0 then return nil end
		integer = significand >> shift
	else
		integer = significand << (exponent - 23)
	end
	return bits < 0 and -integer or integer
end

return tointeger
