module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local frames<const> = require('kernel/thread_frame_storage')
local thread_ids<const> = require('kernel/coroutine_control_ids')
local retire<const> = require('kernel/thread_retire')
local abi<const> = require('bmsx/blua32')
local entries<const> = require('bmsx/startup')
local yieldable<const> = require('kernel/coroutine_yieldable')
local types<const> = require('kernel/value_type')

local maximum_values<const> = 0x00400000 // 5
local new<const>, running<const>, normal<const>, suspended<const>, dead<const>, failed<const> = 0, 1, 2, 3, 4, 5
local false_tag<const>, true_tag<const>, string_tag<const> = 1, 2, 5
local out_of_memory<const>, invalid_argument<const> = 9, 10

rodata resume_refusal: string[2] = {
	'cannot resume non-suspended coroutine',
	'cannot resume coroutine across a hardware exception',
}

-- Same physical Value planes on both sides of the transfer. A copy is
-- between distinct Thread backings, and follows any receiving relocation.
local copy_values<const> = function(source, first, output_word_address, output_tag_address, count)
	local input_word_address<const>, input_tag_address<const> = frames.internal.value_planes(source, first)
	local input_words<const>: *u32 = input_word_address
	local input_tags<const>: *u8 = input_tag_address
	local output_words<const>: *u32 = output_word_address
	local output_tags<const>: *u8 = output_tag_address
	for i = 0, count - 1 do
		output_words[i] = input_words[i]
		output_tags[i] = input_tags[i]
	end
end

-- A suspended software call retains its incoming header. Publish the outgoing
-- tuple in that same header; its caller performs fixed/open result placement.
-- Count and First are already word fields in the suspended call header.
local deliver<const> = function(destination, source, first, supplied, status, payload, tag, deadline, at_safe_point)
	local context<const>: *new_thread_record = destination
	local basis<const> = context.saved_basis
	local result<const> = basis + abi.call_first_local
	local prepend<const> = status ~= 0 and 1 or 0
	local count<const> = supplied + prepend
	local stop<const> = result + count
	if stop > context.stack_capacity then
		if stop > maximum_values then return nil end
		if frames.reserve_backing(layout.management_offset, destination, stop, deadline, at_safe_point) ~= 0 then return nil end
	end
	local word_address<const>, tag_address<const> = frames.internal.value_planes(destination, basis)
	local words<const>: *u32 = word_address
	local tags<const>: *u8 = tag_address
	if prepend ~= 0 then words[abi.call_first_local], tags[abi.call_first_local] = 0, status end
	if supplied ~= 0 then
		local out<const> = abi.call_first_local + prepend
		if source == 0 then words[out], tags[out] = payload, tag
		else copy_values(source, first, word_address + 4 * out, tag_address + out, supplied) end
	end
	words[abi.call_count], words[abi.call_first] = count, result
	return words[abi.call_link]
end

local fail<const> = function(interrupted, raised, tag, deadline) -- protected_return:127–140
	local source<const>: *new_thread_record = interrupted
	local destination<const> = source.resumer
	if destination == 0 then return nil, nil end
	local context<const>: *new_thread_record = destination
	-- A failed coroutine will never execute RFE. Retain the issuing
	-- instruction, not the resumable successor of a software exception.
	source.saved_pc = cop0.cause == (8 << 2) and cop0.epc - 4 or cop0.epc
	source.saved_basis = cop0.ebasis
	source.saved_domain = cop0.edomain
	source.status = failed
	source.error_word, source.error_kind = raised, tag
	local pc<const> = deliver(destination, 0, 0, 1, false_tag, raised, tag, deadline, false)
	if not pc then return nil, nil end
	context.status = running
	source.resumer = 0
	return pc, destination
end

local first_resume<const> = function(interrupted, target, first, count, domain) -- TS:4699–4704 C++:1434–1442; install the ordinary entry wrapper
	local context<const>: *new_thread_record = target
	local entry<const> = context.entry
	local code<const> = (entry & layout.thread_entry_code_bit) ~= 0
	local fn<const> = entries.coroutine_entry
	local prototype<const>: *launch_function_record = fn
	local first_slot<const> = abi.call_first_local
	local argc<const> = count + 1
	local basis<const> = first_slot + argc
	local extent<const> = basis + prototype.maximum
	if extent > maximum_values then return nil end
	if extent > context.stack_capacity then
		if frames.reserve_backing(layout.management_offset, target, extent, 0, true) ~= 0 then return nil end
	end
	local word_address<const>, tag_address<const> = frames.internal.value_planes(target, 0)
	local words<const>: *u32 = word_address
	local tags<const>: *u8 = tag_address
	words[first_slot], tags[first_slot] = entry & ~layout.thread_entry_code_bit, code and types.code_tag or types.closure_tag
	if count ~= 0 then copy_values(interrupted, first, word_address + 4 * (first_slot + 1), tag_address + first_slot + 1, count) end
	words[abi.call_work], tags[abi.call_work] = basis, types.integer_tag
	words[basis + abi.call_count], tags[basis + abi.call_count] = argc, types.integer_tag
	words[basis + abi.call_first], tags[basis + abi.call_first] = first_slot, types.integer_tag
	words[basis + abi.call_parent], tags[basis + abi.call_parent] = 0, types.integer_tag
	words[basis + abi.call_caller_function] = 0
	context.saved_pc = prototype.code
	context.saved_status = cop0.status
	context.saved_domain = domain
	context.saved_basis = basis
	context.entry = 0
	return prototype.code
end

local resume<const> = function(interrupted, first, count)
	if count == 0 then return nil, interrupted, invalid_argument end
	local target_word<const>, target_kind<const> = frames.internal.value_planes(interrupted, first)
	local word<const>: *u32 = target_word
	local kind<const>: *u8 = target_kind
	if *kind ~= types.thread_tag then return nil, interrupted, invalid_argument end
	local target<const> = *word
	first, count = first + 1, count - 1
	local source<const>: *new_thread_record = interrupted
	local destination<const>: *new_thread_record = target
	local status<const> = destination.status
	if status ~= new and status ~= suspended then
		local header<const>: *addr = 32
		local image<const>: *boot_image = *header
		local constants<const>: *constant_record = image.constants
		local ordinal<const>: *u32 = &resume_refusal[0]
		local pc<const> = deliver(interrupted, 0, 0, 1, false_tag, constants[*ordinal].word, string_tag, 0, true)
		if not pc then return nil, interrupted, out_of_memory end
		return pc, interrupted, nil
	end
	-- Backing admission can collect. Keep both saved activations in their
	-- original states until the destination tuple has been installed.
	destination.resumer = interrupted
	local pc
	if status == new then
		pc = first_resume(interrupted, target, first, count, cop0.edomain)
	else pc = deliver(target, interrupted, first, count, 0, 0, 0, 0, true) end
	if pc then
		source.status = normal
		destination.status = running
		return pc, target, nil
	end
	local diagnostics<const>: *startup_root_head = layout.ram_base + layout.management_offset + layout.remark_head_offset
	local faults<const>: *u32 = diagnostics.fault_ids
	local resume_pc<const>, owner<const> = fail(target, faults[out_of_memory], string_tag, 0)
	if resume_pc then return resume_pc, owner, nil end
	return nil, interrupted, out_of_memory
end

local return_to_resumer<const> = function(interrupted, destination, first, count, finished)
	local source<const>: *new_thread_record = interrupted
	local context<const>: *new_thread_record = destination
	local pc<const> = deliver(destination, interrupted, first, count, true_tag, 0, 0, 0, true)
	if not pc then return nil, destination, out_of_memory end
	context.status = running
	-- Delivery may allocate while it still borrows the source tuple.
	source.status = finished and dead or suspended
	source.resumer = 0
	return pc, destination, nil
end

local yield<const> = function(interrupted, first, count) -- TS:4643–4661,4669–4674 C++:1383–1400,1405–1410
	local source<const>: *new_thread_record = interrupted
	local resumer<const> = source.resumer
	if resumer == 0 or not yieldable(interrupted) then
		return cop0.epc, interrupted, nil
	end
	local pc<const>, destination<const>, reason<const> = return_to_resumer(interrupted, resumer, first, count, false)
	return pc, destination, reason
end

local finish<const> = function(interrupted, first, count)
	local source<const>: *new_thread_record = interrupted
	local resumer<const> = source.resumer
	if resumer == 0 then return nil, interrupted, invalid_argument end
	local pc<const>, destination<const>, reason<const> = return_to_resumer(interrupted, resumer, first, count, true)
	return pc, destination, reason
end

return {
	resume = resume, yield = yield, finish = finish, fail = fail,
	internal = { copy_values = copy_values, deliver = deliver, first_resume = first_resume, return_to_resumer = return_to_resumer },
}
