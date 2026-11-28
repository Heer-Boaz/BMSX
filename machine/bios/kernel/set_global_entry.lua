local fault<const> = require('kernel/fault_control')
local assign<const> = require('kernel/set_global').assign_name

return function(name, replacement)
	local reason<const> = assign(blua32.payload(name), blua32.tag(name), blua32.payload(replacement), blua32.tag(replacement))
	if reason ~= nil then blua32.svc_value(fault.raised, reason) end
end
