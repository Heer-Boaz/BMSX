module<const>
local layout<const> = require('kernel/gc_runtime_layout')

-- The caller reserves the scope record in the prefix of run's incoming
-- arguments. Neither nested calls nor stack backing relocation moves its index.
struct protected_scope_record
	handling: u32
	previous: u32
	depth: u32
	basis: u32
	landing: addr
	output: u32
end

bss public_error: pair

local success<const> = function(previous, ...)
	local current_thread<const>: *addr = layout.current_thread_address
	local owner<const> = *current_thread
	local thread<const>: *new_thread_record = owner
	thread.protected_scope = previous
	return true, ...
end

return { success = success, public_error = public_error }
