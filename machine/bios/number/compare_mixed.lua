module<const>

local exact_integer<const> = require('number/exact_integer')

-- Compare a signed Integer word with a binary32 word. An unequal Float
-- comparison determines the exact order as well: rounding the Integer can
-- only hide a difference when it rounds to the Float being compared.
local compare<const> = function(integer_value, float_bits)
	local rounded<const> = blua32.itof_bits(integer_value)
	if blua32.flt_bits(rounded, float_bits) then return -1 end
	if blua32.flt_bits(float_bits, rounded) then return 1 end
	if not blua32.feq_bits(rounded, float_bits) then return 2 end -- Unordered (NaN).
	if blua32.word_eq(float_bits, 0x4f000000) then return -1 end -- +2^31, outside Integer.
	local exact<const> = exact_integer(rounded)
	if blua32.word_lt(integer_value, exact) then return -1 end
	if blua32.word_lt(exact, integer_value) then return 1 end
	return 0
end

return compare
