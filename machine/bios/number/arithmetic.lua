module<const>

local fault<const> = require('kernel/fault_control')
local types<const> = require('kernel/value_type')
local exact_integer<const> = require('number/exact_integer')
local remainder_bits<const> = require('number/remainder').bits
local floor_bits<const> = require('number/rounding').floor_bits

local check_number_tags<const> = function(lt, rt)
	if (lt ~= types.integer_tag and lt ~= types.float_tag)
		or (rt ~= types.integer_tag and rt ~= types.float_tag) then
		blua32.fault(fault.raised, fault.invalid_argument)
	end
end

local float_operand<const> = function(word, tag)
	if tag == types.integer_tag then return blua32.itof_bits(word) end
	return word
end

local binary32<const> = function(word, tag)
	if tag ~= types.float_tag and tag ~= types.integer_tag then
		blua32.fault(fault.raised, fault.invalid_argument)
	end
	return float_operand(word, tag)
end

local require_integer<const> = function(word, tag)
	if tag == types.integer_tag then return word end
	if tag == types.float_tag then
		local integer<const> = exact_integer(word)
		if integer ~= nil then return integer end
	end
	blua32.fault(fault.raised, fault.invalid_argument)
	return 0
end

local neg<const> = function(word, tag)
	if tag == types.float_tag then return blua32.fneg_bits(word), types.float_tag end
	if tag ~= types.integer_tag then blua32.fault(fault.raised, fault.invalid_argument) end
	return blua32.isub(0, word), types.integer_tag
end

local add<const> = function(lw, lt, rw, rt)
	check_number_tags(lt, rt)
	if lt == types.integer_tag and rt == types.integer_tag then return blua32.iadd(lw, rw), types.integer_tag end
	return blua32.fadd_bits(float_operand(lw, lt), float_operand(rw, rt)), types.float_tag
end

local sub<const> = function(lw, lt, rw, rt)
	check_number_tags(lt, rt)
	if lt == types.integer_tag and rt == types.integer_tag then return blua32.isub(lw, rw), types.integer_tag end
	return blua32.fsub_bits(float_operand(lw, lt), float_operand(rw, rt)), types.float_tag
end

local mul<const> = function(lw, lt, rw, rt)
	check_number_tags(lt, rt)
	if lt == types.integer_tag and rt == types.integer_tag then return blua32.imul(lw, rw), types.integer_tag end
	return blua32.fmul_bits(float_operand(lw, lt), float_operand(rw, rt)), types.float_tag
end

local div<const> = function(lw, lt, rw, rt)
	check_number_tags(lt, rt)
	return blua32.fdiv_bits(float_operand(lw, lt), float_operand(rw, rt))
end

local floor_divide<const> = function(lw, lt, rw, rt)
	if lt == types.integer_tag and rt == types.integer_tag then return blua32.idiv(lw, rw), types.integer_tag end
	local quotient<const> = div(lw, lt, rw, rt)
	return floor_bits(quotient), types.float_tag
end

local mod<const> = function(lw, lt, rw, rt)
	check_number_tags(lt, rt)
	if lt == types.integer_tag and rt == types.integer_tag then return blua32.imod(lw, rw), types.integer_tag end
	local left<const>, right<const> = float_operand(lw, lt), float_operand(rw, rt)
	local residue<const> = remainder_bits(left, right)
	local magnitude<const> = residue & 0x7fffffff
	-- Correct a nonzero, ordered remainder when its sign differs from the divisor.
	if magnitude ~= 0 and magnitude <= 0x7f800000 and ((residue ~ right) & 0x80000000) ~= 0 then
		return blua32.fadd_bits(residue, right), types.float_tag
	end
	return residue, types.float_tag
end

return {
	internal = { check_number_tags = check_number_tags, float_operand = float_operand },
	binary32 = binary32, require_integer = require_integer, neg = neg, add = add, sub = sub, mul = mul, div = div, floor_divide = floor_divide, mod = mod,
}
