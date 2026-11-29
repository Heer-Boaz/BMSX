local ids<const> = require('kernel/coroutine_control_ids')
local fault<const> = require('kernel/fault_control')
local types<const> = require('kernel/value_type')

return function(target, ...)
	if blua32.tag(target) ~= types.thread_tag then blua32.svc_value(fault.raise_value, 'Invalid argument.') end
	blua32.svc(ids.resume)
end
