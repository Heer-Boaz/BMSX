local isa<const> = require('bmsx/blua32')
local startup<const> = require('bmsx/startup')
local bc<const> = require('compiler/bytecode')
local stack_maps<const> = require('compiler/stack_maps')
local tags<const> = require('kernel/value_type')
local _function_layout<const> = require('kernel/system_image_bind')

local src<const>, dst<const> = isa.call_source, isa.call_destination
local count<const>, limit<const> = isa.call_remaining, isa.call_limit
local index<const>, value<const>, one<const> = isa.call_index, isa.call_word, isa.call_one

-- All indices are word offsets in the current window. The result
-- destination precedes its source on overlap; outgoing storage is disjoint.
local place<const> = function(code, requested)
	local copy_end<const> = requested == nil and limit or index
	bc.emit_abc(code, isa.op_add, copy_end, dst, count)
	if requested ~= nil then
		bc.emit_integer(code, limit, 2 * requested)
		bc.emit_abc(code, isa.op_add, limit, dst, limit)
		bc.emit_abc(code, isa.op_ilt, 1, limit, copy_end)
		bc.emit_abc(code, isa.op_mov, copy_end, limit, 0)
	end
	bc.emit_integer(code, one, 1)
	local loop<const> = #code
	bc.emit_abc(code, isa.op_ilt, 0, dst, copy_end)
	local done<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bc.emit_abc(code, isa.op_mov, value, src, isa.move_read_indexed)
	bc.emit_abc(code, isa.op_add, src, src, one)
	bc.emit_abc(code, isa.op_mov, dst, value, isa.move_write_indexed)
	bc.emit_abc(code, isa.op_add, dst, dst, one)
	local back<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bc.patch_signed_abx(code, back, loop - back)
	bc.patch_signed_abx(code, done, #code - done)
	if requested ~= nil then
		bc.emit_integer(code, value, 0)
		local pad<const> = #code
		bc.emit_abc(code, isa.op_ilt, 0, dst, limit)
		local filled<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bc.emit_abc(code, isa.op_mov, dst, value, isa.move_write_indexed)
		bc.emit_abc(code, isa.op_add, dst, dst, one)
		local next_slot<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bc.patch_signed_abx(code, next_slot, pad - next_slot)
		bc.patch_signed_abx(code, filled, #code - filled)
	end
end

-- The caller supplies dense pairs starting at FirstLocal. Normalize them
-- before any constant, capture or temporary reuses an incoming lane.
local enter<const> = function(code, formals, retains_extras)
	local first_extra<const> = isa.call_first_local + 2 * formals
	local extent
	if retains_extras then
		extent = bc.emit_signed_abx(code, isa.op_ksmi, isa.call_extra_lane, 0)
		bc.emit_integer(code, index, formals)
		bc.emit_abc(code, isa.op_sub, isa.call_extra_count, isa.call_count, index)
		bc.emit_integer(code, value, 0)
		bc.emit_abc(code, isa.op_ilt, 1, isa.call_extra_count, value)
		bc.emit_integer(code, isa.call_extra_count, 0)
		-- The destination can overlap the incoming open tail. Copy from its end.
		bc.emit_abc(code, isa.op_add, count, isa.call_extra_count, isa.call_extra_count)
		bc.emit_integer(code, index, first_extra)
		bc.emit_abc(code, isa.op_add, src, index, count)
		bc.emit_abc(code, isa.op_add, dst, isa.call_extra_lane, count)
		bc.emit_integer(code, one, 1)
		local loop<const> = #code
		bc.emit_abc(code, isa.op_ilt, 0, index, src)
		local done<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bc.emit_abc(code, isa.op_sub, src, src, one)
		bc.emit_abc(code, isa.op_sub, dst, dst, one)
		bc.emit_abc(code, isa.op_mov, value, src, isa.move_read_indexed)
		bc.emit_abc(code, isa.op_mov, dst, value, isa.move_write_indexed)
		local back<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bc.patch_signed_abx(code, back, loop - back)
		bc.patch_signed_abx(code, done, #code - done)
	end
	if formals ~= 0 then
		local full<const> = {}
		for n = formals, 1, -1 do
			bc.emit_integer(code, index, n)
			bc.emit_abc(code, isa.op_ilt, 0, isa.call_count, index)
			full[n] = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bc.emit_integer(code, isa.call_first_local + 2 * (n - 1), 0)
			bc.emit_integer(code, isa.call_first_local + 2 * (n - 1) + 1, 0)
		end
		for n = 1, formals do bc.patch_signed_abx(code, full[n], #code - full[n]) end
	end
	return extent
end

local arguments<const> = function(code, destination, requested, borrow)
	bc.emit_abc(code, isa.op_add, count, isa.call_extra_count, isa.call_extra_count)
	bc.emit_abc(code, isa.op_mov, src, isa.call_extra_lane, 0)
	if borrow then bc.emit_abc(code, isa.op_add, limit, src, count)
	else
		bc.emit_integer(code, dst, destination)
		place(code, requested)
	end
end

local invoke<const> = function(state, code, base, supplied, requested, destination, suffix_home, borrow_result)
	local first<const> = base + isa.call_first_local
	local extent = base + isa.call_work + startup.indirect_entry_width
	-- The resolver and argument vector occupy the same child window.
	-- Even an argument written directly into its final lane contributes
	-- to the static extent below the parent's retained extras.
	if supplied ~= nil and supplied > 0 and first + 2 * supplied > extent then
		extent = first + 2 * supplied
	end
	if extent > state.max_stack then state.max_stack = extent end
	if supplied ~= nil then bc.emit_integer(code, base + isa.call_count, supplied)
	else
		-- The producer lends [src, limit); the fixed prefix is already
		-- in the staging window. Count pairs, not the physical gap.
		bc.emit_abc(code, isa.op_sub, count, limit, src)
		if state.reads_extra_tuple then
			bc.emit_abc(code, isa.op_mov, base + isa.call_source, src, 0)
		else
			bc.emit_integer(code, dst, suffix_home)
			place(code, nil)
		end
		if suffix_home ~= first then
			bc.emit_integer(code, index, suffix_home - first)
			bc.emit_abc(code, isa.op_add, count, count, index)
		end
		bc.emit_integer(code, one, 1)
		bc.emit_abc(code, isa.op_shr, base + isa.call_count, count, one)
	end
	-- The callable already identifies this activation during its prologue;
	-- loading a constant from the chunk's pool would itself need a call.
	-- Every loaded closure captures the arena owner, including the chunk
	-- root; the prototype word is its linked function record address.
	bc.emit_displaced_word(code, isa.op_load_mem_d, value, isa.call_closure, offsetof(closure_record.prototype))
	local retains_extras<const> = state.reads_extra_tuple
	local child<const> = isa.call_work
	if retains_extras then
		-- The staging lanes belong to the parent. Never open a child on
		-- those lanes when the parent's live extra tuple follows them.
		bc.emit_abc(code, isa.op_add, child, isa.call_extra_count, isa.call_extra_count)
		bc.emit_abc(code, isa.op_add, child, isa.call_extra_lane, child)
		if supplied == nil then
			bc.emit_abc(code, isa.op_ilt, 1, child, limit)
			bc.emit_abc(code, isa.op_mov, child, limit, 0)
		end
		bc.emit_integer(code, index, isa.call_count)
		bc.emit_abc(code, isa.op_add, index, child, index)
		bc.emit_abc(code, isa.op_mov, index, base + isa.call_count, isa.move_write_indexed)
		bc.emit_integer(code, index, isa.call_closure)
		bc.emit_abc(code, isa.op_add, index, child, index)
		bc.emit_integer(code, one, 1)
		bc.emit_abc(code, isa.op_mov, index, base + isa.call_closure, isa.move_write_indexed)
		bc.emit_abc(code, isa.op_add, index, index, one)
		bc.emit_abc(code, isa.op_mov, index, base + isa.call_closure_tag, isa.move_write_indexed)
		bc.emit_abc(code, isa.op_add, index, index, one)
		bc.emit_abc(code, isa.op_mov, index, child, isa.move_write_indexed)
		bc.emit_abc(code, isa.op_add, index, index, one)
		bc.emit_abc(code, isa.op_mov, index, value, isa.move_write_indexed)
		if supplied ~= 0 then
			bc.emit_integer(code, src, first)
			bc.emit_integer(code, dst, isa.call_first_local)
			bc.emit_abc(code, isa.op_add, dst, dst, child)
			if suffix_home then
				if suffix_home ~= first then
					bc.emit_integer(code, count, suffix_home - first)
					place(code, nil)
				end
				bc.emit_abc(code, isa.op_mov, src, base + isa.call_source, 0)
				bc.emit_abc(code, isa.op_add, count, base + isa.call_count, base + isa.call_count)
				if suffix_home ~= first then
					bc.emit_integer(code, index, suffix_home - first)
					bc.emit_abc(code, isa.op_sub, count, count, index)
				end
			else
				bc.emit_abc(code, isa.op_add, count, base + isa.call_count, base + isa.call_count)
			end
			place(code, nil)
		end
		bc.emit_abc(code, isa.op_mov, value, 0, isa.move_read_base)
		bc.emit_abc(code, isa.op_add, value, value, child)
		bc.emit_abc(code, isa.op_mov, 0, value, isa.move_set_base)
	else
		bc.emit_integer(code, base + isa.call_frame_delta, base)
		bc.emit_abc(code, isa.op_mov, base + isa.call_caller_function, value, 0)
		bc.emit_add_base(code, base)
	end
	local transfers<const> = state.indirect_transfers
	local continuation<const> = bc.emit_signed_abx(code, isa.op_jal, isa.call_link, 0)
	transfers[#transfers + 1] = continuation
	stack_maps.record(state, continuation, base)
	if retains_extras then
		bc.emit_abc(code, isa.op_mov, value, 0, isa.move_read_base)
		bc.emit_abc(code, isa.op_sub, value, value, isa.call_frame_delta)
		bc.emit_abc(code, isa.op_mov, 0, value, isa.move_set_base)
	else
		bc.emit_add_base(code, -base)
	end
	if requested ~= 0 then
		if retains_extras then
			bc.emit_integer(code, index, isa.call_count)
			bc.emit_abc(code, isa.op_add, index, child, index)
			bc.emit_abc(code, isa.op_mov, count, index, isa.move_read_indexed)
			bc.emit_abc(code, isa.op_add, count, count, count)
			bc.emit_integer(code, src, isa.call_first_local)
			bc.emit_abc(code, isa.op_add, src, src, child)
		else
			bc.emit_abc(code, isa.op_add, count, base + isa.call_count, base + isa.call_count)
			bc.emit_integer(code, src, first)
		end
		if borrow_result then bc.emit_abc(code, isa.op_add, limit, src, count)
		else
			bc.emit_integer(code, dst, destination)
			place(code, requested)
		end
	end
end

-- Both a tail call and a return retire the current frame. Place the
-- fixed prefix and borrowed [src, limit) suffix directly in its wire
-- lanes, without materializing the intermediate concatenated vector.
local place_return_vector<const> = function(code, first, suffix_home)
	local prefix<const> = suffix_home - first
	for lane = 0, prefix - 1, 2 do
		bc.emit_move_pair(code, isa.call_first_local + lane, first + lane)
	end
	bc.emit_abc(code, isa.op_sub, count, limit, src)
	bc.emit_integer(code, one, 1)
	bc.emit_abc(code, isa.op_shr, isa.call_count, count, one)
	if prefix ~= 0 then
		bc.emit_integer(code, index, prefix >> 1)
		bc.emit_abc(code, isa.op_add, isa.call_count, isa.call_count, index)
	end
	bc.emit_integer(code, dst, isa.call_first_local + prefix)
	place(code, nil)
end

-- The caller has finished evaluating the callable and operands. Retire
-- its locals and incoming extras, keeping the unwind link and basis delta
-- for the inherited continuation. No suspended caller frame remains.
local tail_invoke<const> = function(state, code, base, supplied, suffix_home)
	local first<const> = base + isa.call_first_local
	bc.emit_move_pair(code, isa.call_closure, base + isa.call_closure)
	if supplied ~= nil then
		bc.emit_integer(code, isa.call_count, supplied)
		for i = 0, supplied - 1 do
			bc.emit_move_pair(code, isa.call_first_local + 2 * i, first + 2 * i)
		end
	else
		place_return_vector(code, first, suffix_home)
	end
	local extent<const> = isa.call_work + startup.indirect_entry_width
	if extent > state.max_stack then state.max_stack = extent end
	local transfers<const> = state.indirect_transfers
	transfers[#transfers + 1] = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
end

-- The result count is in values; Source and Limit are word offsets.
-- A captured frame closes its cells before these copies reuse homes.
local finish_return<const> = function(code)
	bc.emit_integer(code, dst, isa.call_first_local)
	bc.emit_abc(code, isa.op_add, count, isa.call_count, isa.call_count)
	place(code, nil)
	bc.emit_abc(code, isa.op_jreg, isa.call_link, 0, 0)
end

local return_range<const> = function(code, exits)
	if exits then
		exits[#exits + 1] = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
	else
		finish_return(code)
	end
end

local return_values<const> = function(code, first, supplied, exits, suffix_home)
	if suffix_home then
		place_return_vector(code, first, suffix_home)
		bc.emit_abc(code, isa.op_jreg, isa.call_link, 0, 0)
		return
	end
	if supplied ~= nil then
		bc.emit_integer(code, isa.call_count, supplied)
		if not exits then
			for i = 0, supplied - 1 do bc.emit_move_pair(code, isa.call_first_local + 2 * i, first + 2 * i) end
			bc.emit_abc(code, isa.op_jreg, isa.call_link, 0, 0)
			return
		end
	end
	bc.emit_integer(code, src, first)
	if supplied == nil then
		bc.emit_abc(code, isa.op_sub, isa.call_count, limit, src)
		bc.emit_integer(code, one, 1)
		bc.emit_abc(code, isa.op_shr, isa.call_count, isa.call_count, one)
	end
	return_range(code, exits)
end

local return_arguments<const> = function(code, skip, exits)
	bc.emit_abc(code, isa.op_mov, isa.call_count, isa.call_extra_count, 0)
	bc.emit_abc(code, isa.op_mov, src, isa.call_extra_lane, 0)
	if skip ~= nil then
		bc.emit_integer(code, index, 0)
		bc.emit_abc(code, isa.op_ilt, 1, skip, index)
		local negative<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bc.emit_abc(code, isa.op_sub, isa.call_count, isa.call_count, skip)
		bc.emit_abc(code, isa.op_add, index, skip, skip)
		bc.emit_abc(code, isa.op_add, src, src, index)
		local valid<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bc.patch_signed_abx(code, negative, #code - negative)
		bc.emit_integer(code, isa.call_count, 0)
		bc.patch_signed_abx(code, valid, #code - valid)
		bc.emit_integer(code, index, 0)
		bc.emit_abc(code, isa.op_ilt, 1, isa.call_count, index)
		bc.emit_integer(code, isa.call_count, 0)
	end
	return_range(code, exits)
end

-- The generated function returns before reaching its transfer stubs.
local patch_transfers<const> = function(code, transfers)
	for i = 1, #transfers do
		local branch<const> = transfers[i]
		bc.patch_signed_abx(code, branch, #code - branch)
	end
end

local finish_transfers<const> = function(code, state)
	local transfers<const> = state.indirect_transfers
	if #transfers == 0 then return end
	patch_transfers(code, transfers)
	local scratch<const> = isa.call_work
	bc.emit_integer(code, scratch + 1, tags.closure_tag)
	bc.emit_abc(code, isa.op_ieq, 0, isa.call_closure_tag, scratch + 1)
	local not_closure<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bc.emit_displaced_word(code, isa.op_load_mem_d, scratch, isa.call_closure, offsetof(closure_record.code))
	bc.emit_abc(code, isa.op_jreg, scratch, 0, 0)
	bc.patch_signed_abx(code, not_closure, #code - not_closure)
	local auxiliary<const>, bits<const> = scratch + 1, scratch + 2
	bc.emit_integer(code, auxiliary, tags.code_tag)
	bc.emit_abc(code, isa.op_ieq, 0, isa.call_closure_tag, auxiliary)
	local not_function<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
	-- Ignore the socket bit when testing the aperture; preserve it in
	-- the address and set bit 30 only for the cartridge bus read.
	bc.emit_abc(code, isa.op_mov, scratch, isa.call_closure, 0)
	bc.emit_integer(code, auxiliary, 1)
	bc.emit_abc(code, isa.op_shl, bits, scratch, auxiliary)
	bc.emit_integer(code, auxiliary, 29)
	bc.emit_abc(code, isa.op_shr, bits, bits, auxiliary)
	bc.emit_integer(code, auxiliary, 0)
	bc.emit_abc(code, isa.op_ieq, 1, bits, auxiliary)
	local system_function<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bc.emit_integer(code, auxiliary, 1)
	bc.emit_integer(code, bits, 30)
	bc.emit_abc(code, isa.op_shl, auxiliary, auxiliary, bits)
	bc.emit_abc(code, isa.op_bor, scratch, scratch, auxiliary)
	bc.patch_signed_abx(code, system_function, #code - system_function)
	bc.emit_displaced_word(code, isa.op_load_mem_d, scratch, scratch, offsetof(launch_function_record.code))
	bc.emit_abc(code, isa.op_jreg, scratch, 0, 0)
	bc.patch_signed_abx(code, not_function, #code - not_function)
	bc.emit_abc(code, isa.op_mov, scratch + 1, isa.call_closure, 0)
	bc.emit_abc(code, isa.op_mov, scratch + 2, isa.call_closure_tag, 0)
	bc.emit_add_base(code, scratch)
	bc.emit_integer(code, 0, startup.indirect_entry_pc)
	bc.emit_abc(code, isa.op_jreg, 0, 0, isa.register_jump_link)
	bc.emit_add_base(code, -scratch)
	bc.emit_abc(code, isa.op_jreg, scratch, 0, 0)
end

return { enter = enter, finish_return = finish_return, return_arguments = return_arguments, return_values = return_values, invoke = invoke, tail_invoke = tail_invoke, arguments = arguments, finish_transfers = finish_transfers }
