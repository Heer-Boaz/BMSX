local scope<const> = require('kernel/protected_scope')
local ids<const> = require('kernel/fault_control')

return function(handling, previous, depth, basis, landing, output, target, ...)
	-- No window fault may intervene between delivery of the error words
	-- and returning the public Lua error value.
	blua32.reserve_window()
	local entered<const>, outer_scope<const> = blua32.svc_values(ids.protect, 0)
	if blua32.word_lt(entered, 1) then
		local value<const>: *value = scope.public_error
		return false, *value
	end
	return scope.success(outer_scope, target(...))
end
