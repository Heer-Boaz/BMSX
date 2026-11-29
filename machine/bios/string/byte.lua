local tags<const> = require('kernel/value_type')
local strings<const> = require('kernel/string_record')
local arithmetic<const> = require('kernel/word_arithmetic')
local fault<const> = require('kernel/fault_control')

return function(source, position)
	if blua32.tag(source) ~= tags.string_tag then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return
	end
	local tag<const> = blua32.tag(position)
	if tag == tags.nil_tag then
		position = 1
	elseif tag == tags.float_tag then
		local word<const>, valid<const> = arithmetic.float_to_word(blua32.payload(position))
		if not valid then
			blua32.svc_value(fault.raised, fault.invalid_argument)
			return
		end
		position = word
	elseif tag ~= tags.integer_tag then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return
	end
	local id<const> = blua32.payload(source)
	if position < 1 or position > strings.byte_length(id) then return nil end
	return strings.byte_at(id, position - 1)
end
