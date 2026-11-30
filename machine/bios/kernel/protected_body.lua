local scope<const> = require('kernel/protected_scope')
local ids<const> = require('kernel/fault_control')

return function(handling, target, ...)
	-- No window fault may intervene between delivery of the error words
	-- and returning the public Lua error value.
	blua32.reserve_window()
	local entered<const>, payload<const>, tag<const> = blua32.svc_values(ids.protect, handling, 0)
	if blua32.word_lt(entered, 1) then
		return false, blua32.value_from_words(payload, tag)
	end
	return scope.success(payload, target(...))
end
