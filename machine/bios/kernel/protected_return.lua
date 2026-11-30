module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local retire<const> = require('kernel/thread_retire')
local coroutine_transfer<const> = require('kernel/coroutine_transfer')
local abi<const> = require('bmsx/blua32')
local _scope_record<const> = require('kernel/protected_scope')
local window_mask<const> = (1 << 20) - 1
local handler_bit<const> = 1 << 30

local install<const> = function(owner, slot, successor)
	local thread<const>: *new_thread_record = owner
	local basis<const> = cop0.ebasis
	local index<const> = basis + abi.call_first_local + 4
	local record<const>: *protected_scope_record = thread.stack_block + 4 * index
	local results<const>: *u32 = thread.stack_block + 4 * slot
	local previous<const> = thread.protected_scope
	record.previous = previous
	record.basis, record.landing, record.output = basis, successor, slot
	local handling<const> = results[1] ~= 0 and handler_bit or (previous & handler_bit)
	thread.protected_scope = index | handling
	results[0], results[1] = 1, previous
end

local catch_fault<const> = function(owner, raised, tag, deadline)
	local thread<const>: *new_thread_record = owner
	local head<const> = thread.protected_scope
	if head ~= 0 then
		local scope<const>: *protected_scope_record = thread.stack_block + 4 * (head & window_mask)
		local basis<const>, slot<const>, pc<const> = scope.basis, scope.output, scope.landing
		retire.retire_open_cells(layout.management_offset + layout.control_offset, layout.management_offset + layout.arena_offset, owner, basis)
		thread.protected_scope = scope.previous
		local results<const>: *u32 = thread.stack_block + 4 * slot
		results[0], results[1], results[2] = 0, raised, tag
		cop0.ebasis = basis
		return true, pc, nil
	end
	if thread.resumer == 0 then return false, nil, nil end
	-- This thread actually took the exception. Keep the issuing PC for
	-- inspection, rather than the software trap's resumable successor.
	thread.saved_pc = cop0.cause == (8 << 2) and cop0.epc - 4 or cop0.epc
	thread.saved_basis = cop0.ebasis
	thread.saved_domain = cop0.edomain
	thread.saved_status = cop0.status
	local pc<const>, resumer<const> = coroutine_transfer.fail(owner, raised, tag, deadline)
	return pc ~= nil, pc, resumer
end

return { install = install, catch_fault = catch_fault }
