module<const>

local types<const> = require('kernel/value_type')
local fault<const> = require('kernel/fault_control')

-- Widen a software numeric pair into the two little-endian binary64 words.
return function(value, tag)
	if tag ~= types.integer_tag and tag ~= types.float_tag then
		blua32.fault(fault.raised, fault.invalid_argument)
	end
	if tag == types.integer_tag then
		if value == 0 then return 0, 0 end
		local sign = 0
		if value < 0 then sign = 0x80000000; value = -value end
		local exponent = 31
		while (value & 0x80000000) == 0 do value = value << 1; exponent = exponent - 1 end
		return value << 21, sign | ((exponent + 1023) << 20) | ((value >> 11) & 0xfffff)
	end
	local word<const> = value
	local sign<const> = word & 0x80000000
	local exponent = (word >> 23) & 0xff
	local fraction = word & 0x7fffff
	if exponent == 0xff then
		if fraction ~= 0 then return 0, 0x7ff80000 end
		return 0, sign | 0x7ff00000
	end
	if exponent == 0 then
		if fraction == 0 then return 0, sign end
		exponent = 1
		while (fraction & 0x800000) == 0 do fraction = fraction << 1; exponent = exponent - 1 end
		fraction = fraction & 0x7fffff
	end
	return fraction << 29, sign | ((exponent + 896) << 20) | (fraction >> 3)
end
