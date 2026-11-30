module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local abi<const> = require('bmsx/blua32')
local types<const> = require('kernel/value_type')
local retire<const> = require('kernel/thread_retire')
local frames<const> = require('kernel/thread_frame_storage')
local rom_read_address<const> = require('kernel/string_record').rom_read_address

-- Install the ordinary program's initial register window on exception return.
local start<const> = function(owner, address, domain)
	if domain ~= -1 then address = address | (domain << 31) end
	local entry<const>: *launch_function_record = rom_read_address(address)
	local target<const>: *new_thread_record = owner
	if frames.reserve_backing(layout.management_offset, owner, entry.maximum, cop0.event_cycles, true) ~= 0 then return false end
	-- Retire the prior program only after admission, and before publishing
	-- the zero-argument root frame into the stopped thread's backing.
	if domain ~= -1 then retire.retire_program(layout.management_offset, owner) end
	local header<const>: *u32 = target.stack_block
	header[abi.call_link], header[abi.call_frame_delta], header[abi.call_caller_function] = 0, 0, 0
	header[abi.call_count] = 0
	header[abi.call_closure], header[abi.call_closure_tag] = address, types.code_tag
	target.status = 1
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
