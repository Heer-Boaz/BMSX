module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local frames<const> = require('kernel/thread_frame_storage')
local thread_ids<const> = require('kernel/coroutine_control_ids')
local retire<const> = require('kernel/thread_retire')
local abi<const> = require('bmsx/blua32')
local entries<const> = require('bmsx/startup')
local yieldable<const> = require('kernel/coroutine_yieldable')
local types<const> = require('kernel/value_type')

local maximum_values<const> = 0x00400000 // sizeof(u32)
local new<const>, running<const>, normal<const>, suspended<const>, dead<const>, failed<const> = 0, 1, 2, 3, 4, 5
local false_tag<const>, true_tag<const>, string_tag<const> = 1, 2, 5
local out_of_memory<const>, invalid_argument<const> = 9, 10

rodata resume_refusal: string[2] = {
	'cannot resume non-suspended coroutine',
	'cannot resume coroutine across a hardware exception',
}

-- Transfers run on XBACKING. Both stacks are stopped; each value is two
-- consecutive words and frame indices count words, not values.
local copy_values<const> = function(source, first, output, count)
	local thread<const>: *new_thread_record = source
	local input_words<const>: *u32 = thread.stack_block + 4 * first
	local output_words<const>: *u32 = output
	for lane = 0, 2 * count - 1 do output_words[lane] = input_words[lane] end
end

local deliver<const> = function(destination, source, first, supplied, status, payload, tag, deadline, at_safe_point)
	local context<const>: *new_thread_record = destination
	local basis<const> = context.saved_basis
	local prepend<const> = status ~= 0 and 1 or 0
	local count<const> = supplied + prepend
	local stop<const> = basis + abi.call_first_local + 2 * count
	if stop > context.stack_capacity then
		if stop > maximum_values then return nil end
		if frames.reserve_backing(layout.management_offset, destination, stop, deadline, at_safe_point) ~= 0 then return nil end
	end
	-- Re-read the backing after admission: it may have moved.
	local header<const>: *u32 = context.stack_block + 4 * basis
	local result<const> = context.stack_block + 4 * (basis + abi.call_first_local)
	local output<const>: *u32 = result
	if prepend ~= 0 then output[0], output[1] = 0, status end
	if supplied ~= 0 then
		if source == 0 then output[2 * prepend], output[2 * prepend + 1] = payload, tag
		else copy_values(source, first, result + 8 * prepend, supplied) end
	end
	header[abi.call_count] = count
	return header[abi.call_link]
end

local fail<const> = function(interrupted, raised, tag, deadline) -- protected_return:127–140
	local source<const>: *new_thread_record = interrupted
	local destination<const> = source.resumer
	local context<const>: *new_thread_record = destination
	-- Admission can fail on a target that never ran, or on an already
	-- suspended target. Its saved basis and PC still belong to that
	-- thread, not to the resumer whose exception latches are active.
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
	-- Supply the same dense vector as an ordinary call to coroutine_entry(fn, ...).
	local extra<const> = prototype.maximum
	local extent<const> = extra + 2 * count
	if extent > maximum_values then return nil end
	if extent > context.stack_capacity then
		if frames.reserve_backing(layout.management_offset, target, extent, 0, true) ~= 0 then return nil end
	end
	local words<const>: *u32 = context.stack_block
	words[abi.call_first_local], words[abi.call_first_local + 1] = entry & ~layout.thread_entry_code_bit, code and types.code_tag or types.closure_tag
	if count ~= 0 then copy_values(interrupted, first, context.stack_block + 4 * (abi.call_first_local + 2), count) end
	words[abi.call_count] = count + 1
	words[abi.call_link], words[abi.call_frame_delta], words[abi.call_caller_function] = 0, 0, 0
	words[abi.call_closure], words[abi.call_closure_tag] = fn, types.code_tag
	context.saved_pc = prototype.code
	context.saved_status = cop0.status
	context.saved_domain = domain
	context.saved_basis = 0
	context.entry = 0
	return prototype.code
end

local resume<const> = function(interrupted, first, count)
	if count == 0 then return nil, interrupted, invalid_argument end
	local source<const>: *new_thread_record = interrupted
	local argument<const>: *u32 = source.stack_block + 4 * first
	if argument[1] ~= types.thread_tag then return nil, interrupted, invalid_argument end
	local target<const> = argument[0]
	first, count = first + 2, count - 1
	local destination<const>: *new_thread_record = target
	local status<const> = destination.status
	if status ~= new and status ~= suspended then
		local header<const>: *addr = 32
		local image<const>: *immutable_image_operands = *header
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
	local diagnostics<const>: *root_head_input = layout.ram_base + layout.management_offset + layout.remark_head_offset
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
