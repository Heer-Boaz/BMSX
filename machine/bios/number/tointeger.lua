local types<const> = require('kernel/value_type')
local exact_integer<const> = require('number/exact_integer')

local tointeger<const> = function(value)
	local tag<const> = blua32.tag(value)
	if tag == types.integer_tag then return value end
	if tag ~= types.float_tag then return nil end

	return exact_integer(blua32.payload(value))
end

return tointeger
