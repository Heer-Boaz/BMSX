local fault<const> = require('kernel/fault_control')
local assign<const> = require('kernel/gc_barrier').assign_metatable

return function(target, metatable)
	local reason<const> = assign(blua32.payload(target), blua32.tag(target), blua32.payload(metatable), blua32.tag(metatable))
	if reason ~= nil then blua32.svc_value(fault.raised, reason) end
	return target
end
