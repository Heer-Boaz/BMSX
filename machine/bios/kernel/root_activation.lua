module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local frames<const> = require('kernel/thread_frame_storage')
local rom_read_address<const> = require('kernel/string_record').rom_read_address

-- Install the ordinary program's initial register window on exception return.
local start<const> = function(owner, address, domain)
	if domain ~= -1 then address = rom_read_address(address | (domain << 31)) end
	local entry<const>: *launch_function_record = address
	local target<const>: *new_thread_record = owner
	if frames.reserve_backing(layout.management_offset, owner, entry.maximum, cop0.event_cycles, true) ~= 0 then return false end
	cop0.ebacking = target.stack_block
	cop0.ecapacity = target.stack_capacity
	cop0.ebasis = 0
	target.saved_domain = domain
	cop0.edomain = domain
	cop0.epc = entry.code
	cop0.status = (cop0.status & ~0x3f) | (domain == -1 and 4 or 12)
	return true
end

return { start = start }
