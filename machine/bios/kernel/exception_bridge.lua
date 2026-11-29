module<const>

local abi<const> = require('bmsx/blua32')
local activation<const> = require('kernel/root_activation')
local frames<const> = require('kernel/thread_frame_storage')
local vectors<const> = require('bmsx/startup')
local layout<const> = require('kernel/gc_runtime_layout')
local operand_roots<const> = require('kernel/gc_operand_roots')
local exception_report<const> = require('kernel/exception_report')
local protected<const> = require('kernel/protected_return')
local coroutine_transfer<const> = require('kernel/coroutine_transfer')
local retire<const> = require('kernel/thread_retire')
local events<const> = require('kernel/interrupts')
local firmware_ids<const> = require('kernel/heap_control_ids')
local fault_control<const> = require('kernel/fault_control')
local thread_ids<const> = require('kernel/coroutine_control_ids')
local value_tags<const> = require('kernel/value_type')
local image_control<const> = require('kernel/image_control_call')
local syscall<const> = 8 << 2
local trap<const> = 13 << 2
local register_window<const> = 14 << 2
local explicit_error<const> = 8
local string_tag<const> = 5
local nmi<const> = 1 << 16
local system_supervisor_fault<const> = 1 << 3
local system_supervisor_resumable<const> = 1 << 2
local control_count_mask<const> = (1 << 18) - 1
local frame_window_mask<const> = (1 << 20) - 1
local ram_word_mask<const> = 0x003ffffc
local exception_frame<const> = 1 << 1
local invalid_argument<const> = 10
bss monitor_ready: word

struct monitor_entry_state
	status: u32
	cause: u32
	epc: addr
	bad_address: addr
	lua_fault_reason: u32
	irq_mask: u32
	cart_select: u32
	owns_supervisor_context: u32
	interrupted_thread: addr
end

bss monitor_entry: monitor_entry_state
bss monitor_nmi_epc: addr

local take_trap_value<const> = function()
	local current_thread<const>: *addr = layout.current_thread_address
	local entry<const>: *monitor_entry_state = monitor_entry
	if entry.cause ~= trap then return nil end
	local error<const>: *value = entry.interrupted_thread + offsetof(thread_storage_record.error_word)
	local raised<const> = *error
	*error = nil
	return raised
end

local enter<const> = function()
	local current_thread<const>: *addr = layout.current_thread_address
	local values, depth, instruction
	local cause = cop0.cause
	local owner_address<const> = *current_thread
	if cause == syscall then
		local operands<const> = cop0.svc_operands
		local slot<const> = cop0.ebasis + (operands & 0xffff)
		local words<const>: *u32 = cop0.ebacking + 4 * slot
		local tags<const>: *u8 = cop0.ebacking + 4 * cop0.ecapacity + slot
		if tags[0] == value_tags.integer_tag then values = words[0] end
		local width<const> = operands >> 16
		if width ~= 0 then depth, instruction = slot, width - 1 end
		if values == firmware_ids.leave_monitor and width == 0 then
			local roots<const>: *root_descriptors = layout.ram_base + layout.management_offset + layout.root_banks_offset
			if owner_address == roots.monitor then
				local monitor<const>: *new_thread_record = owner_address
				local target<const>: *new_thread_record = monitor.resumer
				*current_thread = monitor.resumer
				monitor.resumer = 0
				cop0.ebacking = target.stack_block
				cop0.ecapacity = target.stack_capacity
				cop0.ebasis = target.saved_basis
				cop0.edomain = target.saved_domain
				cop0.epc = target.saved_pc
				cop0.status = target.saved_status
				blua32.rfe()
			end
		end
		if values == firmware_ids.start_program and width == 3 and cop0.edomain == -1 and (cop0.status & 8) == 0 then
			if activation.start(owner_address, words[1], words[2]) then blua32.rfe() end
		end
	end
	local pending<const>: *word = events.monitor_pending
	if (cause & nmi) ~= 0 then
		local wake<const>: *word = events.callback_pending
		local sampled<const>: *addr = monitor_nmi_epc
		*sampled = cop0.epc
		*pending = 1
		*wake = 1
		blua32.rfe()
	elseif cause == syscall and values == events.monitor_request and depth == nil and *pending ~= 0 then
		-- The monitor needs supervisor control registers, but the physical
		-- NMI never enters it on top of the interrupted software operation.
		*pending = 0
		cause = nmi
	end
	local denied_window<const> = cause == register_window
	local transfer_fault
	local payload, tag = 0, 0
	local fault_site
	local fault_deadline
	if cause == syscall and owner_address ~= 0 then
		local handled, fault = false, nil
		if blua32.tag(values) == value_tags.integer_tag then
			if (values == fault_control.raised or values == fault_control.raise_value) and depth ~= nil then
				local words<const>: *u32 = cop0.ebacking + (depth + 1) * 4
				local tag_address<const> = cop0.ebacking + cop0.ecapacity * 4 + depth + 1
				handled = true
				if values == fault_control.raise_value then
					local kinds<const>: *u8 = tag_address
					payload, tag = words[0], kinds[0]
					fault = explicit_error
					fault_site = cop0.epc
				else
					fault = words[0]
					-- Attribute a linked fault to its jump; a direct SVC to its issuing word.
					fault_site = instruction >= 2 and words[1] - 4 or cop0.epc - 4
					if instruction == 3 then fault_deadline = words[2] end
				end
			elseif values == fault_control.protect then
				handled = true
				protected.install(owner_address, depth, cop0.epc)
			elseif values == firmware_ids.prepare_cartridge_entry or values == firmware_ids.bind_live_image then
				handled = true
				fault = image_control.receive(owner_address, values, depth, instruction)
			end
		end
		if handled then
			if fault == nil then blua32.rfe() end
			transfer_fault = fault
		else
			local source<const>: *new_thread_record = owner_address
			source.saved_basis = cop0.ebasis
			source.saved_status = cop0.status
			source.saved_pc = cop0.epc
			source.saved_domain = cop0.edomain
			local header<const>: *u32 = cop0.ebacking + 4 * cop0.ebasis
			local pc, target, reason
			if values == thread_ids.resume then
				pc, target, reason = coroutine_transfer.resume(owner_address, header[abi.call_first], header[abi.call_count])
			elseif values == thread_ids.yield then
				pc, target, reason = coroutine_transfer.yield(owner_address, header[abi.call_first], header[abi.call_count])
			elseif values == thread_ids.finish then
				pc, target, reason = coroutine_transfer.finish(owner_address, header[abi.call_first], header[abi.call_count])
			elseif values == thread_ids.unwind then
				pc, target, reason = coroutine_transfer.unwind(owner_address, depth, instruction)
			end
			if pc then
				local destination<const>: *new_thread_record = target
				*current_thread = target
				cop0.ebacking = destination.stack_block
				cop0.ecapacity = destination.stack_capacity
				cop0.ebasis = destination.saved_basis
				cop0.edomain = destination.saved_domain
				cop0.status = destination.saved_status
				cop0.epc = pc
				blua32.rfe()
			end
			transfer_fault = reason
		end
	end
	if denied_window then
		local reservation<const> = frames.prepare_frame_space(layout.management_offset, owner_address, cop0.bad_address, 0, 0, cop0.event_cycles)
		if reservation == 0 then
			local context<const>: *stopped_thread = owner_address
			cop0.ebacking = context.stack_block
			cop0.ecapacity = context.stack_capacity
			blua32.rfe()
		end
		transfer_fault = reservation - 1
	end
	local reason<const> = transfer_fault or (cause == trap and invalid_argument or 0)
	local raised<const> = cause == trap or transfer_fault ~= nil
	if raised then
		if reason ~= explicit_error then
			-- Map the hardware trap to the stock diagnostic in guest software.
			local diagnostics<const>: *startup_root_head = layout.ram_base + layout.management_offset + layout.remark_head_offset
			local fault_ids<const>: *u32 = diagnostics.fault_ids
			payload, tag = fault_ids[reason], string_tag
		end
		local deadline<const> = fault_deadline or 0
		local caught<const>, resume_pc<const>, resume_context<const> = protected.catch_fault(owner_address, payload, tag, deadline)
		if caught then
			if resume_context then
				local resumed<const>: *new_thread_record = resume_context
				cop0.ebacking = resumed.stack_block
				cop0.ecapacity = resumed.stack_capacity
				cop0.ebasis = resumed.saved_basis
				cop0.edomain = resumed.saved_domain
				cop0.status = resumed.saved_status
				*current_thread = resume_context
			end
			if resume_pc then cop0.epc = resume_pc end
			blua32.rfe()
		end
	end
	local ready<const>: *word = monitor_ready
	if *ready ~= 0 then
		if raised then
			local thread<const>: *thread_storage_record = owner_address
			local error_tag<const>: *u8 = owner_address + offsetof(thread_storage_record.error_tag)
			thread.error_word = payload
			*error_tag = tag
		end
		local roots<const>: *root_descriptors = layout.ram_base + layout.management_offset + layout.root_banks_offset
		if owner_address ~= roots.monitor then
			-- A register window can exhaust its backing before the monitor reads
			-- CP0. Preserve the outer event while still on the fixed bank.
			local irq_mask<const>: *word = 0x08000008
			local system_control<const>: *word = 0x0801034c
			local system_status<const>: *word = 0x08010350
			local cart_select<const>: *word = 0x08010420
			local entry<const>: *monitor_entry_state = monitor_entry
			entry.status = cop0.status
			-- A physical Window fault is still visible in SYSTEM. The stock
			-- monitor presents the language error after recovery was denied.
			entry.cause = (denied_window or transfer_fault ~= nil) and trap or cause
			entry.epc = fault_site or cop0.epc
			entry.bad_address = cop0.bad_address
			entry.lua_fault_reason = reason
			entry.irq_mask = *irq_mask
			entry.cart_select = *cart_select
			entry.owns_supervisor_context = (*system_status & system_supervisor_resumable) == 0 and 1 or 0
			-- Let SYSTEM sample the same original cause, including its
			-- execution domain. Publishing waits for the monitor display.
			if (cause & nmi) == 0 then *system_control = system_supervisor_fault end
			entry.interrupted_thread = owner_address
			local owner<const>: *new_thread_record = owner_address
			owner.saved_pc = cop0.epc
			owner.saved_basis = cop0.ebasis
			owner.saved_domain = cop0.edomain
			owner.saved_status = cop0.status
			local monitor<const>: *new_thread_record = roots.monitor
			monitor.resumer = owner_address
			if activation.start(roots.monitor, vectors.managed_exception, -1) then
				*current_thread = roots.monitor
				blua32.rfe()
			end
		end
	end
	if exception_report.report(cause) then blua32.rfe() end
	while true do end
end

return {
	enter = enter,
	monitor_ready = monitor_ready, monitor_entry = monitor_entry, monitor_nmi_epc = monitor_nmi_epc, take_trap_value = take_trap_value,
}
