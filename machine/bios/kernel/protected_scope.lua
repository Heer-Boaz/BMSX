module<const>
local layout<const> = require('kernel/gc_runtime_layout')

local frames<const> = require('kernel/thread_frame_storage')
local slot_mask<const> = (1 << 20) - 1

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

local success<const> = function(...)
	local current_thread<const>: *addr = layout.current_thread_address
	local owner<const> = *current_thread
	local thread<const>: *new_thread_record = owner
	local address<const> = frames.internal.value_planes(owner, thread.protected_scope & slot_mask)
	local record<const>: *protected_scope_record = address
	thread.protected_scope = record.previous
	return true, ...
end

return { success = success }
