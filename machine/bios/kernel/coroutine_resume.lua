local ids<const> = require('kernel/coroutine_control_ids')

return function(...)
	-- The kernel borrows the stopped call's incoming tuple. The resumer
	-- stays parked in this frame until its result tuple arrives.
	blua32.svc_values(ids.resume)
end
