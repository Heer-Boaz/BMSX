module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local roots_address<const> = layout.ram_base + layout.management_offset + layout.root_banks_offset

local running<const> = function()
	local current_thread<const>: *addr = layout.current_thread_address
	local address<const> = *current_thread
	local roots<const>: *root_descriptors = roots_address
	local self<const>: *value = address + offsetof(new_thread_record.self_word)
	return *self, address == roots.root
end

return { running = running }
