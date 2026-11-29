module<const>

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
end

bss monitor_entry: monitor_entry_state
bss monitor_nmi_epc: addr

local frame_width<const> = function(address)
	local entry<const>: *launch_function_record = address
	local width = entry.maximum
	if width == 0 then width = 1 end
	return width
end

-- The fixed vector has no Closure. Root its tagged trap argument if this
-- transfer needs to collect in order to prepare the interrupted stack.
local prepare<const> = function(width, argument)
	local interrupted_port<const>: *addr = layout.interrupted_context_address
	local interrupted<const> = *interrupted_port
	local thread<const>: *thread_storage_record = interrupted
	local values<const> = (thread.stack_top & frame_window_mask) + width
	local depth<const> = (thread.frame_depth & control_count_mask) + 1
	if values <= thread.stack_capacity and depth <= (thread.frame_capacity & control_count_mask) then return true end
	local management<const> = layout.management_offset
	local root = 0
	if argument then
		root = operand_roots.single_value_scope(management, thread.error_tag & 0xff, thread.error_word)
	end
	-- There is no issuing allocation allowance in the fixed vector. If
	-- backing remains unavailable the direct target cannot be entered.
	return frames.prepare_frame_space(management, interrupted, values, depth, root, 0) == 0
end

local take_trap_value<const> = function()
	local current_thread<const>: *addr = layout.current_thread_address
	local entry<const>: *monitor_entry_state = monitor_entry
	if entry.cause ~= trap then return nil end
	local error<const>: *value = *current_thread + offsetof(thread_storage_record.error_word)
	local raised<const> = *error
	*error = nil
	return raised
end

-- These are System program entry points, not CPU service ordinals.
local transfer_context<const> = function(address, operand, slot, count)
	local context<const>: *stopped_thread = address
	local depth<const> = context.frame_depth & control_count_mask
	local frame<const>: *stopped_frame = layout.ram_base + ((context.frame_block + (depth - 1) * sizeof(stopped_frame)) & ram_word_mask)
	if operand == thread_ids.resume then
		local pc<const>, thread<const>, reason<const> = coroutine_transfer.resume(address, frame)
		return true, pc, thread, reason
	elseif operand == thread_ids.yield then
		local pc<const>, thread<const>, reason<const> = coroutine_transfer.yield(address, frame)
		return true, pc, thread, reason
	elseif operand == thread_ids.finish then
		local pc<const>, thread<const>, reason<const> = coroutine_transfer.finish(address, frame)
		return true, pc, thread, reason
	end
	if operand == thread_ids.unwind then
		if count ~= 1 then return true, nil, address, invalid_argument end
		local words<const>, tags<const> = frames.internal.value_planes(address, (frame.stack_base & frame_window_mask) + slot + 1)
		local word<const>: *u32 = words
		local tag<const>: *u8 = tags
		local retained<const> = *word
		if *tag ~= value_tags.integer_tag or retained < 1 or retained >= depth then return true, nil, address, invalid_argument end
		local block<const>: *stopped_frame = layout.ram_base + (context.frame_block & ram_word_mask)
		for index = retained - 1, depth - 1 do
			if (block[index].flags & exception_frame) ~= 0 then return true, nil, address, invalid_argument end
		end
		local pc<const> = block[retained - 1].pc
		local management<const> = layout.management_offset
		retire.retire_thread_frames(management + layout.control_offset, management + layout.arena_offset, address, retained)
		return true, pc, address, nil
	end
	return false, nil, nil, nil
end

local enter<const> = function()
	local current_thread<const>: *addr = layout.current_thread_address
	local values, depth, instruction
	local cause = cop0.cause
	local interrupted<const>: *addr = layout.interrupted_context_address
	if cause == syscall and *interrupted ~= 0 then
		local owner<const> = *interrupted
		local context<const>: *stopped_thread = owner
		local index<const> = (context.frame_depth & control_count_mask) - 1
		local frame<const>: *stopped_frame = layout.ram_base + ((context.frame_block + index * sizeof(stopped_frame)) & ram_word_mask)
		local operands<const> = cop0.svc_operands
		local slot<const> = (frame.register_base & frame_window_mask) + (operands & 0xffff)
		local words<const>, tags<const> = frames.internal.value_planes(owner, (frame.stack_base & frame_window_mask) + slot)
		local kind<const>: *u8 = tags
		local word<const>: *u32 = words
		if *kind == value_tags.integer_tag then values = *word end
		local width<const> = operands >> 16
		if width ~= 0 then depth, instruction = slot, width - 1 end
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
	if cause == syscall and *interrupted ~= 0 then
		local handled, fault = false, nil
		if blua32.tag(values) == value_tags.integer_tag then
			if (values == fault_control.raised or values == fault_control.raise_value) and depth ~= nil then
				local owner<const> = *interrupted
				local context<const>: *stopped_thread = owner
				local frame_depth<const> = context.frame_depth & control_count_mask
				local frame<const>: *stopped_frame = layout.ram_base + ((context.frame_block + (frame_depth - 1) * sizeof(stopped_frame)) & ram_word_mask)
				local word_address<const>, tag_address<const> = frames.internal.value_planes(owner, (frame.stack_base & frame_window_mask) + depth + 1)
				local words<const>: *u32 = word_address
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
				protected.install(*interrupted, depth, cop0.epc)
			elseif values == firmware_ids.prepare_cartridge_entry or values == firmware_ids.bind_live_image then
				handled = true
				fault = image_control.receive(*interrupted, values, depth, instruction)
			end
		end
		if handled then
			if fault == nil then blua32.rfe() end
			transfer_fault = fault
		else
			local handled<const>, pc<const>, thread<const>, reason<const> = transfer_context(*interrupted, values, depth, instruction)
			if handled then
				*interrupted = thread
				if pc then
					*current_thread = thread
					cop0.epc = pc
					blua32.rfe()
				end
				transfer_fault = reason
			end
		end
	end
	if denied_window then
		local request<const> = cop0.window_request
		local reservation<const> = frames.prepare_frame_space(layout.management_offset, *interrupted, cop0.bad_address, request & control_count_mask, 0, cop0.event_cycles)
		if (request & 0x80000000) == 0 then blua32.rfe() end
		if reservation == 0 then
			local context<const>: *stopped_thread = *interrupted
			local index<const> = (context.frame_depth & control_count_mask) - 1
			local frame<const>: *stopped_frame = layout.ram_base + ((context.frame_block + index * sizeof(stopped_frame)) & ram_word_mask)
			-- Only the top frame grows. Admit the backing already reserved for it,
			-- rather than trapping again on each successive register operand.
			local end_slot<const> = context.stack_capacity
			frame.stack_capacity = (frame.stack_capacity & ~frame_window_mask) | (end_slot - (frame.stack_base & frame_window_mask))
			context.stack_top = end_slot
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
		local caught<const>, resume_pc<const>, resume_context<const> = protected.catch_fault(*interrupted, payload, tag, deadline)
		if caught then
			if resume_context then
				*interrupted = resume_context
				*current_thread = resume_context
			end
			if resume_pc then cop0.epc = resume_pc end
			blua32.rfe()
		end
	end
	local ready<const>: *word = monitor_ready
	if *ready ~= 0 then
		if raised then
			local thread<const>: *thread_storage_record = *interrupted
			local error_tag<const>: *u8 = *interrupted + offsetof(thread_storage_record.error_tag)
			thread.error_word = payload
			*error_tag = tag
		end
		if prepare(frame_width(vectors.managed_exception), raised) then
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
			local owner<const>: *thread_storage_record = *interrupted
			local records<const>: *stopped_frame = owner.frame_block
			records[owner.frame_depth & control_count_mask].head = 0
			cop0.exception_target = vectors.managed_exception
		end
	end
	if exception_report.report(cause) then blua32.rfe() end
	while true do end
end

return {
	enter = enter, prepare = prepare, frame_width = frame_width,
	monitor_ready = monitor_ready, monitor_entry = monitor_entry, monitor_nmi_epc = monitor_nmi_epc, take_trap_value = take_trap_value,
	internal = { transfer_context = transfer_context },
}
