module<const>

local types<const> = require('kernel/value_type')
local strings<const> = require('kernel/string_record')
local compare_mixed<const> = require('number/compare_mixed')
local numeric_only<const> = 2

local slice_head<const> = require('kernel/string_slice').slice_head

local compare<const> = function(left, right)
	if blua32.word_eq(left, right) then return 0 end
	local ln<const>, rn<const> = strings.byte_length(left), strings.byte_length(right)
	local shared<const> = blua32.word_lt(ln, rn) and ln or rn
	local offset = 0
	while blua32.word_lt(offset, shared) do
		local la<const>, lspan<const> = slice_head(left, offset, shared - offset)
		local ra<const>, rspan<const> = slice_head(right, offset, shared - offset)
		local l<const>: *u8 = la
		local r<const>: *u8 = ra
		local span<const> = blua32.word_lt(lspan, rspan) and lspan or rspan
		local i = 0
		while blua32.word_lt(i, span) do
			local a<const>, b<const> = l[i], r[i]
			if not blua32.word_eq(a, b) then return a - b end
			i = i + 1
		end
		offset = offset + span
	end
	return ln - rn
end

local ordered<const> = function(x, a, y, b, mode)
	local inclusive<const> = mode & 1
	if blua32.word_eq(a, b) then
		if blua32.word_eq(a, types.string_tag) and blua32.word_eq(mode & numeric_only, 0) then
			local order<const> = blua32.payload(compare(x, y))
			if not blua32.word_eq(inclusive, 0) then return blua32.word_le(order, 0) and 1 or 0 end
			return blua32.word_lt(order, 0) and 1 or 0
		elseif blua32.word_eq(a, types.integer_tag) then
			if not blua32.word_eq(inclusive, 0) then return blua32.word_le(x, y) and 1 or 0 end
			return blua32.word_lt(x, y) and 1 or 0
		elseif blua32.word_eq(a, types.float_tag) then
			if not blua32.word_eq(inclusive, 0) then return blua32.fle_bits(x, y) and 1 or 0 end
			return blua32.flt_bits(x, y) and 1 or 0
		end
	elseif blua32.word_eq(a, types.integer_tag) and blua32.word_eq(b, types.float_tag) then
		local order<const> = compare_mixed(x, y)
		return (blua32.word_eq(order, -1) or (not blua32.word_eq(inclusive, 0) and blua32.word_eq(order, 0))) and 1 or 0
	elseif blua32.word_eq(a, types.float_tag) and blua32.word_eq(b, types.integer_tag) then
		local order<const> = compare_mixed(y, x)
		return (blua32.word_eq(order, 1) or (not blua32.word_eq(inclusive, 0) and blua32.word_eq(order, 0))) and 1 or 0
	end
	return 0
end

local equal<const> = function(x, a, y, b, invert)
	local same = false
	if blua32.word_eq(a, b) then
		if blua32.word_eq(a, types.float_tag) then
			same = blua32.feq_bits(x, y)
		elseif blua32.word_le(a, types.true_tag) then
			same = true
		else
			same = blua32.word_eq(x, y)
		end
	elseif blua32.word_eq(a, types.integer_tag) and blua32.word_eq(b, types.float_tag) then
		same = blua32.word_eq(compare_mixed(x, y), 0)
	elseif blua32.word_eq(a, types.float_tag) and blua32.word_eq(b, types.integer_tag) then
		same = blua32.word_eq(compare_mixed(y, x), 0)
	end
	if blua32.word_eq(invert, 0) then return same and 1 or 0 end
	return same and 0 or 1
end

return { ordered = ordered, equal = equal, compare_bytes = compare, numeric_only = numeric_only }
