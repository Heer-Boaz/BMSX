module<const>

local types<const> = require('kernel/value_type')
local strings<const> = require('kernel/string_record')

local slice_head<const> = require('kernel/string_slice').slice_head

local compare<const> = function(left, right)
	if left == right then return 0 end
	local ln<const>, rn<const> = strings.byte_length(left), strings.byte_length(right)
	local shared<const> = blua32.numeric_lt(ln, rn) and ln or rn
	local offset = 0
	while blua32.numeric_lt(offset, shared) do
		local la<const>, lspan<const> = slice_head(left, offset, shared - offset)
		local ra<const>, rspan<const> = slice_head(right, offset, shared - offset)
		local l<const>: *u8 = la
		local r<const>: *u8 = ra
		local span<const> = blua32.numeric_lt(lspan, rspan) and lspan or rspan
		for i = 0, span - 1 do
			local a<const>, b<const> = l[i], r[i]
			if a ~= b then return a - b end
		end
		offset = offset + span
	end
	return ln - rn
end

local ordered<const> = function(left, right, inclusive)
	local a<const>, b<const> = blua32.tag(left), blua32.tag(right)
	if a == types.string_tag and b == types.string_tag then
		local order<const> = compare(blua32.payload(left), blua32.payload(right))
		if inclusive then return order <= 0 end
		return order < 0
	end
	if a ~= types.integer_tag and a ~= types.float_tag then return false end
	if b ~= types.integer_tag and b ~= types.float_tag then return false end
	if inclusive then return blua32.numeric_le(left, right) end
	return blua32.numeric_lt(left, right)
end

return { ordered = ordered, compare_bytes = compare }
