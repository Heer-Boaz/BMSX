local fault<const> = require('kernel/fault_control')

return function(value)
	blua32.svc_value(fault.raise_value, value)
end
