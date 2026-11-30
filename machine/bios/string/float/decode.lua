module<const>

local decode<const> = require('number/binary_decode')

-- The public BIOS import accepts an ordinary BLua call. The compiler's
-- memory operations call the same decoder directly with fixed word lanes.
return function(high, low, byte_count)
	return blua32.float_from_bits(decode(high, low, byte_count))
end
