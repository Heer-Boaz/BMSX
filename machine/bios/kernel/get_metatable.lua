local types<const> = require('kernel/value_type')
local fault<const> = require('kernel/fault_control')

return function(target)
	if blua32.tag(target) ~= types.table_tag then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return nil
	end
	local header<const>: *table_creation_header = blua32.payload(target)
	local address<const> = header.metatable
	if address == 0 then return nil end
	return blua32.value_from_words(address, types.table_tag)
end
