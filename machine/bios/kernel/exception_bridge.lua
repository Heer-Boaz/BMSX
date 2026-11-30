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
local capture_access<const> = require('kernel/capture_access')
local capture_cells<const> = require('kernel/gc_capture_trace').internal
local events<const> = require('kernel/interrupts')
local firmware_ids<const> = require('kernel/heap_control_ids')
local fault_control<const> = require('kernel/fault_control')
local thread_ids<const> = require('kernel/coroutine_control_ids')
local argument_strings<const> = require('kernel/allocate_string_slice')
local slices<const> = require('kernel/string_slice')
local gc_step<const> = require('kernel/gc_step')
local gc_explicit<const> = require('kernel/gc_collect_step')
local gc_maintenance<const> = require('kernel/gc_maintenance')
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

local trap_value<const> = function()
	local entry<const>: *monitor_entry_state = monitor_entry
	if entry.cause ~= trap then return nil end
	local error<const>: *value = entry.interrupted_thread + offsetof(new_thread_record.error_word)
	return *error
end

-- Collectors and coroutine transfers run on the exception backing. Publish
-- the issuing activation, not the kernel's own PC and register basis.
local park_continuation<const> = function(address)
	if address ~= 0 then
		local thread<const>: *new_thread_record = address
		thread.saved_basis = cop0.ebasis
		thread.saved_status = cop0.status
		thread.saved_pc = cop0.epc
		thread.saved_domain = cop0.edomain
	end
end

local enter<const> = function()
	local current_thread<const>: *addr = layout.current_thread_address
	local request, slot, width = 0, 0, 0
	local cause = cop0.cause
	local owner_address<const> = *current_thread
	if cause == syscall then
		local operands<const> = cop0.svc_operands
		slot = cop0.ebasis + (operands & 0xffff)
		local words<const>: *u32 = cop0.ebacking + 4 * slot
		request = words[0]
		width = operands >> 16
		if width == 0 and (request == firmware_ids.collect_vblank or request == firmware_ids.collect_vblank_idle)
			and ((cop0.epc - 4) ~ 0x80000000) < (abi.system_rom_size ~ 0x80000000) then
			park_continuation(owner_address)
			gc_maintenance.vblank_maintenance(layout.management_offset, request == firmware_ids.collect_vblank_idle and 1 or 0, 0)
			blua32.rfe()
		end
		if ((width == 2 and request == firmware_ids.collect_allocation_epoch)
			or ((width == 2 or width == 3) and request == firmware_ids.finish_allocation_mark))
			and ((cop0.epc - 4) ~ 0x80000000) < (abi.system_rom_size ~ 0x80000000) then
			park_continuation(owner_address)
			if width == 3 then
				words[0] = gc_step.assist(layout.management_offset, words[2], 0, words[1])
			elseif request == firmware_ids.finish_allocation_mark then
				words[0] = gc_step.finish_atomic(layout.management_offset, words[1], false)
			else
				words[0] = gc_step.finish_epoch(layout.management_offset, gc_step.step_words, 0, 0, words[1])
			end
			blua32.rfe()
		end
		if ((width == 1 and request == firmware_ids.collect_explicit_step)
			or (width == 2 and request == firmware_ids.collect_full_quantum))
			and ((cop0.epc - 4) ~ 0x80000000) < (abi.system_rom_size ~ 0x80000000) then
			park_continuation(owner_address)
			if request == firmware_ids.collect_explicit_step then
				words[0] = gc_explicit.collect_step() and 1 or 0
			else
				gc_step.step(layout.management_offset, words[1], owner_address, 1, 0)
			end
			blua32.rfe()
		end
		if (width == 2 or width == 4) and request == firmware_ids.intern_string_arguments
			and ((cop0.epc - 4) ~ 0x80000000) < (abi.system_rom_size ~ 0x80000000) then
			park_continuation(owner_address)
			local first, count, mode, deadline
			if width == 2 then
				local call<const>: *u32 = cop0.ebacking + 4 * cop0.ebasis
				first, count, mode, deadline = call[abi.call_first], call[abi.call_count], slices.chars_source, words[1]
			else
				first, count, mode, deadline = words[1], words[2], slices.concat_source, words[3]
			end
			local id<const>, fault<const> = argument_strings.intern_value_window(layout.management_offset,
				owner_address, first, count, mode, deadline)
			words[0], words[1] = id, fault
			blua32.rfe()
		end
		if request == firmware_ids.leave_monitor and width == 0 then
			local roots<const>: *root_descriptors = layout.ram_base + layout.management_offset + layout.root_banks_offset
			if owner_address == roots.monitor then
				local monitor<const>: *new_thread_record = owner_address
				local target<const>: *new_thread_record = monitor.resumer
				*current_thread = monitor.resumer
				monitor.resumer = 0
				local entry<const>: *monitor_entry_state = monitor_entry
				if entry.cause == trap then target.error_word, target.error_kind = 0, 0 end
				cop0.ebacking = target.stack_block
				cop0.ecapacity = target.stack_capacity
				cop0.ebasis = target.saved_basis
				cop0.edomain = target.saved_domain
				cop0.epc = target.saved_pc
				cop0.status = target.saved_status
				blua32.rfe()
			end
		end
		if request == firmware_ids.start_program and width == 3 and cop0.edomain == -1 and (cop0.status & 8) == 0 then
			park_continuation(owner_address)
			local domain<const> = words[2]
			if activation.start(owner_address, words[1], domain) then
				if domain ~= -1 then retire.retire_program(layout.management_offset, owner_address) end
				blua32.rfe()
			end
		end
		if request == firmware_ids.admit_cartridge and width == 7 and cop0.edomain == -1 and (cop0.status & 8) == 0 then
			park_continuation(owner_address)
			words[0] = image_control.admit_cartridge(cop0.ebacking + 4 * (slot + 1))
			blua32.rfe()
		end
		if request == firmware_ids.close_capture_scope and width == 2
			and ((cop0.epc - 4) ~ 0x80000000) < (abi.system_rom_size ~ 0x80000000) then
			retire.retire_open_cells(layout.management_offset + layout.control_offset,
				layout.management_offset + layout.arena_offset, owner_address, words[1])
			blua32.rfe()
		end
		if ((request == firmware_ids.read_open_capture and width == 3)
			or (request == firmware_ids.write_open_capture and width == 4))
			and ((cop0.epc - 4) ~ 0x80000000) < (abi.system_rom_size ~ 0x80000000) then
			if request == firmware_ids.read_open_capture then
				local tag<const>, word<const> = capture_cells.load_open_upvalue(words[1])
				local result<const> = words[2]
				local payload<const>: *u32 = result
				local kind<const>: *u32 = result + layout.value_cell_tag_offset
				*payload, *kind = word, tag
			else
				capture_access.write_open(words[1], words[2], words[3])
			end
			blua32.rfe()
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
	elseif cause == syscall and request == events.monitor_request and width == 0 and *pending ~= 0 then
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
		if (request == fault_control.raised or request == fault_control.raise_value) and width ~= 0 then
			local words<const>: *u32 = cop0.ebacking + (slot + 1) * 4
			handled = true
			if request == fault_control.raise_value then
				payload, tag = words[0], words[1]
				fault = explicit_error
				fault_site = cop0.epc
			else
				fault = words[0]
				-- Attribute a linked fault to its jump; a direct SVC to its issuing word.
				fault_site = width >= 3 and words[1] - 4 or cop0.epc - 4
				if width == 4 then fault_deadline = words[2] end
			end
		elseif request == fault_control.protect and width == 2 then
			handled = true
			protected.install(owner_address, slot, cop0.epc)
		elseif request == firmware_ids.bind_live_image then
			handled = true
			park_continuation(owner_address)
			fault = image_control.receive(owner_address, slot, width - 1)
		end
		if handled then
			if fault == nil then blua32.rfe() end
			transfer_fault = fault
		else
			local pc, target, reason
			if width == 1 and (request == thread_ids.resume or request == thread_ids.yield or request == thread_ids.finish) then
				park_continuation(owner_address)
				local call<const>: *u32 = cop0.ebacking + 4 * cop0.ebasis
				local first<const>, count<const> = call[abi.call_first], call[abi.call_count]
				if request == thread_ids.resume then
					pc, target, reason = coroutine_transfer.resume(owner_address, first, count)
				elseif request == thread_ids.yield then
					pc, target, reason = coroutine_transfer.yield(owner_address, first, count)
				else
					pc, target, reason = coroutine_transfer.finish(owner_address, first, count)
				end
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
		local reservation<const> = frames.reserve_backing(layout.management_offset, owner_address, cop0.bad_address, cop0.event_cycles, false)
		if reservation == 0 then
			local context<const>: *new_thread_record = owner_address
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
	if raised then
		local thread<const>: *new_thread_record = owner_address
		thread.error_word, thread.error_kind = payload, tag
	end
	local ready<const>: *word = monitor_ready
	if *ready ~= 0 then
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
	enter = enter, internal = { park_continuation = park_continuation },
	monitor_ready = monitor_ready, monitor_entry = monitor_entry, monitor_nmi_epc = monitor_nmi_epc, trap_value = trap_value,
}
