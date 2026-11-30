local fault<const> = require('kernel/fault_control')
local types<const> = require('kernel/value_type')
local entries<const> = require('bmsx/startup')
return function(target, handler, ...)
	local run<const> = blua32.code_function(entries.protected_body)
	local handle<const> = function(run_body, handler, ok, ...)
		if ok then return true, ... end
		local handled<const>, result<const> = run_body(1, 0, 0, 0, 0, 0, handler, (...))
		if not handled then return false, 'error in error handling' end
		return false, result
	end
	local tag<const> = blua32.tag(handler)
	if tag ~= types.closure_tag and tag ~= types.code_tag then
		blua32.svc(fault.raise_value, blua32.payload('xpcall error handler must be a function.'), types.string_tag)
	end
	return handle(run, handler, run(0, 0, 0, 0, 0, 0, target, ...))
end
