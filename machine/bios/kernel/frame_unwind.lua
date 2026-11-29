local ids<const> = require('kernel/coroutine_control_ids')
local current<const> = require('kernel/current_thread')
return function(retained, retire_scopes)
	-- Ordinary software closes any borrowed scopes before the vector retires
	-- their physical frames. A System without the debugger has no such scopes.
	if retire_scopes ~= nil then
		retire_scopes(current.running(), retained)
	end
	blua32.svc_value(ids.unwind, retained)
end
