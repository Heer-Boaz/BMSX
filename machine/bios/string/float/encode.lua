local types<const> = require('kernel/value_type')
local encode_binary64<const> = require('number/binary64_encode')

return function(value, byte_count)
	local tag<const> = blua32.tag(value)
	if tag ~= types.integer_tag and tag ~= types.float_tag then error('string.pack float value must be a number.') end
	if byte_count == 4 then
		if tag == types.integer_tag then value = value * 1.0 end
		return blua32.float_bits(value)
	end
	local low<const>, high<const> = encode_binary64(blua32.payload(value), tag)
	return high, low
end
