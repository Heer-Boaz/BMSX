module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local frames<const> = require('kernel/thread_frame_storage')
local abi<const> = require('bmsx/blua32')
local entries<const> = require('bmsx/startup')
local yieldable<const> = require('kernel/coroutine_yieldable')
local types<const> = require('kernel/value_type')

local word_mask<const> = 0x003ffffc
local window_mask<const> = 0x000fffff
local control_count_mask<const> = 0x0003ffff
local exception_frame<const> = 1 << 1
local execution_bank_mask<const> = (1 << 3) | (1 << 4)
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
local deliver<const> = function(destination, source, first, supplied, status, payload, tag, deadline)
	local context<const>: *stopped_thread = destination
	local block<const>: *stopped_frame = context.frame_block
	local frame<const>: *stopped_frame = &block[(context.frame_depth & control_count_mask) - 1]
	local origin<const> = frame.stack_base & window_mask
	local basis<const> = frame.register_base & window_mask
	local result<const> = basis + abi.call_first_local
	local prepend<const> = status ~= 0 and 1 or 0
	local count<const> = supplied + prepend
	local stop<const> = result + count
	if stop > (frame.stack_capacity & window_mask) then
		local end_slot<const> = origin + stop
		if end_slot > maximum_values then return nil end
		if end_slot > context.stack_capacity and frames.prepare_frame_space(layout.management_offset, destination, end_slot, 0, 0, deadline) ~= 0 then return nil end
		frame.stack_capacity = (frame.stack_capacity & ~window_mask) | stop
		context.stack_top = end_slot
	end
	local word_address<const>, tag_address<const> = frames.internal.value_planes(destination, origin + basis)
	local words<const>: *u32 = word_address
	local tags<const>: *u8 = tag_address
	if prepend ~= 0 then words[abi.call_first_local], tags[abi.call_first_local] = 0, status end
	if supplied ~= 0 then
		local out<const> = abi.call_first_local + prepend
		if source == 0 then words[out], tags[out] = payload, tag
		else copy_values(source, first, word_address + 4 * out, tag_address + out, supplied) end
	end
	words[abi.call_count], words[abi.call_first] = count, result
	tags[abi.call_count], tags[abi.call_first] = types.integer_tag, types.integer_tag
	frame.top = (frame.top & ~window_mask) | stop
	return words[abi.call_link]
end

local fail<const> = function(interrupted, raised, tag, deadline) -- protected_return:127–140
	local source<const>: *stopped_thread = interrupted
	local destination<const> = source.resumer
	if destination == 0 then return nil, nil end
	local context<const>: *stopped_thread = destination
	source.status = failed
	source.error_word, source.error_kind = raised, tag
	context.status = running
	local pc<const> = deliver(destination, 0, 0, 1, false_tag, raised, tag, deadline)
	if not pc then return nil, nil end
	source.resumer = 0
	return pc, destination
end

local first_resume<const> = function(interrupted, target, first, count, bank) -- TS:4699–4704 C++:1434–1442; install the ordinary entry wrapper
	local context<const>: *stopped_thread = target
	local entry<const> = context.entry
	local code<const> = (entry & layout.thread_entry_code_bit) ~= 0
	local fn<const> = entries.coroutine_entry
	local prototype<const>: *system_entry_record = fn
	local first_slot<const> = abi.call_first_local
	local argc<const> = count + 1
	local basis<const> = first_slot + argc
	local extent<const> = basis + prototype.maximum
	if extent > maximum_values then return nil end
	if extent > context.stack_capacity or (context.frame_capacity & control_count_mask) < 2 then
		if frames.prepare_frame_space(layout.management_offset, target, extent, 2, code and 0 or entry, 0) ~= 0 then return nil end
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
	local frame<const>: *stopped_frame = context.frame_block
	-- The wrapper executes in System ROM without changing the cartridge bank.
	frame.fn, frame.pc, frame.flags, frame.head = fn, prototype.code, bank, 0
	frame.stack_base, frame.stack_capacity, frame.register_base = 0, extent, basis
	frame.top = basis + abi.call_first_local
	context.stack_top, context.frame_depth = extent, 1
	context.entry = 0
	return prototype.code
end

local incoming<const> = function(owner, frame_address)
	local frame<const>: *stopped_frame = frame_address
	local origin<const> = frame.stack_base & window_mask
	local address<const> = frames.internal.value_planes(owner, origin + (frame.register_base & window_mask))
	local words<const>: *u32 = address
	return origin + words[abi.call_first], words[abi.call_count]
end

local resume<const> = function(interrupted, frame_address) -- TS:4676–4711 C++:1412–1449
	local source<const>: *stopped_thread = interrupted
	local arguments<const>, argc<const> = incoming(interrupted, frame_address)
	local target_address<const> = frames.internal.value_planes(interrupted, arguments)
	local target_word<const>: *u32 = target_address
	local target<const> = *target_word
	local destination<const>: *stopped_thread = target
	local block<const>: *stopped_frame = layout.ram_base + (source.frame_block & word_mask)
	local crossing_exception = false
	for i = 0, (source.frame_depth & control_count_mask) - 1 do
		if (block[i].flags & exception_frame) ~= 0 then
			crossing_exception = true
			break
		end
	end
	local status
	if not crossing_exception then status = destination.status end
	if crossing_exception or (status ~= new and status ~= suspended) then
		local header<const>: *addr = 32
		local image<const>: *boot_image = *header
		local constants<const>: *constant_record = image.constants
		local ordinal<const>: *u32 = &resume_refusal[crossing_exception and 1 or 0]
		local pc<const> = deliver(interrupted, 0, 0, 1, false_tag, constants[*ordinal].word, string_tag, 0)
		if not pc then return nil, interrupted, out_of_memory end
		return pc, interrupted, nil
	end
	local first<const>, count<const> = arguments + 1, argc - 1
	source.status = normal
	destination.resumer, destination.status = interrupted, running
	local pc
	if status == new then
		local issuer<const>: *stopped_frame = frame_address
		pc = first_resume(interrupted, target, first, count, issuer.flags & execution_bank_mask)
	else pc = deliver(target, interrupted, first, count, 0, 0, 0, 0) end
	if pc then return pc, target, nil end
	local diagnostics<const>: *startup_root_head = layout.ram_base + layout.management_offset + layout.remark_head_offset
	local faults<const>: *u32 = diagnostics.fault_ids
	local resume_pc<const>, owner<const> = fail(target, faults[out_of_memory], string_tag, 0)
	if resume_pc then return resume_pc, owner, nil end
	return nil, interrupted, out_of_memory
end

local return_to_resumer<const> = function(interrupted, destination, first, count, finished)
	local source<const>: *stopped_thread = interrupted
	local context<const>: *stopped_thread = destination
	source.status = finished and dead or suspended
	context.status = running
	local pc<const> = deliver(destination, interrupted, first, count, true_tag, 0, 0, 0)
	if not pc then return nil, destination, out_of_memory end
	source.resumer = 0
	if finished then source.stack_top, source.frame_depth = 0, 0 end
	return pc, destination, nil
end

local yield<const> = function(interrupted, frame_address) -- TS:4643–4661,4669–4674 C++:1383–1400,1405–1410
	local source<const>: *stopped_thread = interrupted
	local frame<const>: *stopped_frame = frame_address
	local resumer<const> = source.resumer
	if resumer == 0 or not yieldable(interrupted) then
		return frame.pc, interrupted, nil
	end
	local first<const>, count<const> = incoming(interrupted, frame_address)
	local pc<const>, destination<const>, reason<const> = return_to_resumer(interrupted, resumer, first, count, false)
	return pc, destination, reason
end

local finish<const> = function(interrupted, frame_address)
	local source<const>: *stopped_thread = interrupted
	local resumer<const> = source.resumer
	if resumer == 0 then return nil, interrupted, invalid_argument end
	local first<const>, count<const> = incoming(interrupted, frame_address)
	local pc<const>, destination<const>, reason<const> = return_to_resumer(interrupted, resumer, first, count, true)
	return pc, destination, reason
end

return {
	resume = resume, yield = yield, finish = finish, fail = fail,
	internal = { incoming = incoming, copy_values = copy_values, deliver = deliver, first_resume = first_resume, return_to_resumer = return_to_resumer },
}
