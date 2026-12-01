module<const, unsafe>

local frames<const> = require('kernel/thread_frame_storage')

-- Captured mutable storage belongs to managed Cells. Releasing a frame never
-- moves its payload or changes the identity seen by surviving closures.
local retire_program<const> = function(management: i32, address: addr): () effects(write_heap, trap, unsafe)
	local thread<const>: *new_thread_record = address
	frames.reset_backing(address)
	thread.protected_scope = 0
	thread.entry = 0
	thread.error_word = 0
	thread.error_kind = 0
end

return { retire_program = retire_program }
