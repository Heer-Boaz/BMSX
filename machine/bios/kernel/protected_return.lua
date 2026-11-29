module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local frames<const> = require('kernel/thread_frame_storage')
local retire<const> = require('kernel/thread_retire')
local coroutine_transfer<const> = require('kernel/coroutine_transfer')
local abi<const> = require('bmsx/blua32')
local types<const> = require('kernel/value_type')
local _scope_layout<const> = require('kernel/protected_scope')
local window_mask<const> = (1 << 20) - 1
local handler_bit<const> = 1 << 30

local install<const> = function(owner, slot, successor)
	local thread<const>: *new_thread_record = owner
	local basis<const> = cop0.ebasis
	local header_address<const> = frames.internal.value_planes(owner, basis)
	local header<const>: *u32 = header_address
	local index<const> = header[abi.call_first]
	local record_address<const> = frames.internal.value_planes(owner, index)
	local record<const>: *protected_scope_record = record_address
	record.previous = thread.protected_scope
	record.basis, record.landing, record.output = basis, successor, slot
	local handling<const> = record.handling ~= 0 and handler_bit or (record.previous & handler_bit)
	thread.protected_scope = index | handling
	local words<const>, tags<const> = frames.internal.value_planes(owner, slot)
	local status<const>: *u32 = words
	local kind<const>: *u8 = tags
	*status, *kind = 0, types.true_tag
end

local catch_fault<const> = function(owner, raised, tag, deadline)
	local thread<const>: *new_thread_record = owner
	local head<const> = thread.protected_scope
	if head ~= 0 then
		local address<const> = frames.internal.value_planes(owner, head & window_mask)
		local scope<const>: *protected_scope_record = address
		local basis<const>, slot<const>, pc<const> = scope.basis, scope.output, scope.landing
		retire.retire_open_cells(layout.management_offset + layout.control_offset, layout.management_offset + layout.arena_offset, owner, basis)
		thread.protected_scope = scope.previous
		local words<const>, tags<const> = frames.internal.value_planes(owner, slot)
		local payload<const>: *u32 = words
		local kinds<const>: *u8 = tags
		payload[0], kinds[0] = 0, types.false_tag
		payload[1], kinds[1] = raised, tag
		cop0.ebasis = basis
		return true, pc, nil
	end
	local pc<const>, resumer<const> = coroutine_transfer.fail(owner, raised, tag, deadline)
	return pc ~= nil, pc, resumer
end

return { install = install, catch_fault = catch_fault }
