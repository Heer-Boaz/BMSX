module<const>
local layout<const> = require('kernel/gc_runtime_layout')

-- Raw per-activation storage follows protected_body's two incoming pairs.
-- Its stack index survives backing growth and is not a language root.
struct protected_scope_record
	previous: u32
	basis: u32
	landing: addr
	output: u32
end

local success<const> = function(previous, ...)
	local current_thread<const>: *addr = layout.current_thread_address
	local owner<const> = *current_thread
	local thread<const>: *new_thread_record = owner
	thread.protected_scope = previous
	return true, ...
end

return { success = success }
