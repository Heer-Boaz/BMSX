local scope<const> = require('kernel/protected_scope')
local ids<const> = require('kernel/fault_control')

return function(handling, previous, depth, basis, landing, output, target, ...)
	local entered<const>, raised<const> = blua32.svc_values(ids.protect, nil)
	if not entered then return false, raised end
	return scope.success(target(...))
end
