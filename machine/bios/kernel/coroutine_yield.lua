local ids<const> = require('kernel/coroutine_control_ids')
local fault<const> = require('kernel/fault_control')
return function(...)
	blua32.svc(ids.yield)
	-- A successful transfer retires this frame in its caller's window.
	-- Only a refused yield resumes execution here.
	blua32.svc_value(fault.raise_value, 'Invalid argument.')
end
