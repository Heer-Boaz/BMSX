local entries<const> = require('bmsx/startup')
return function(target, ...)
	local run<const> = blua32.code_function(entries.protected_body)
	return run(0, 0, 0, 0, 0, 0, target, ...)
end
