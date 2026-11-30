local ids<const> = require('kernel/coroutine_control_ids')
local fault<const> = require('kernel/fault_control')
local types<const> = require('kernel/value_type')
return function(...)
	blua32.svc_values(ids.yield)
	-- A successful transfer retires this frame in its caller's window.
	-- Only a refused yield resumes execution here.
	blua32.svc(fault.raise_value, blua32.payload('Invalid argument.'), types.string_tag)
end
