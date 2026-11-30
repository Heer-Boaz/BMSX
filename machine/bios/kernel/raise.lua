local fault<const> = require('kernel/fault_control')

return function(value)
	blua32.svc(fault.raise_value, blua32.payload(value), blua32.tag(value))
end
