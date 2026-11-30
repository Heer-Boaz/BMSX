local isa<const> = require('bmsx/blua32')
local startup<const> = require('bmsx/startup')
local bc<const> = require('compiler/bytecode')
local tags<const> = require('kernel/value_type')
local _closure_layout<const> = require('kernel/closure_capture_create')
local _function_layout<const> = require('kernel/system_image_bind')

local work<const>, src<const>, dst<const> = isa.call_work, isa.call_source, isa.call_destination
local count<const>, limit<const> = isa.call_remaining, isa.call_limit
local index<const>, value<const>, one<const> = isa.call_index, isa.call_word, isa.call_one

-- The outgoing tuple precedes the callee window. In the parent's basis all
-- input and result slots have nonnegative indices, including open tuples.
local load_header<const> = function(code, reg, field)
	bc.emit_integer(code, index, field)
	bc.emit_abc(code, isa.op_add, index, work, index)
	bc.emit_abc(code, isa.op_mov, reg, index, isa.move_read_indexed)
end

local store_header<const> = function(code, field, reg)
	bc.emit_integer(code, index, field)
	bc.emit_abc(code, isa.op_add, index, work, index)
	bc.emit_abc(code, isa.op_mov, index, reg, isa.move_write_indexed)
end

-- src, dst and limit are parent-relative. Copy forward: input and local
-- windows are disjoint; returned slots start at or above the receiving slot.
local place<const> = function(code, requested)
	if requested == 1 then
		bc.emit_abc(code, isa.op_knil, value, 0, 0)
		bc.emit_integer(code, index, 0)
		bc.emit_abc(code, isa.op_ilt, 1, index, count)
		bc.emit_abc(code, isa.op_mov, value, src, isa.move_read_indexed)
		bc.emit_abc(code, isa.op_mov, dst, value, isa.move_write_indexed)
		return
	end
	local copy_end<const> = requested == nil and limit or index
	bc.emit_abc(code, isa.op_add, copy_end, dst, count)
	if requested ~= nil then
		bc.emit_integer(code, limit, requested)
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
	bc.patch_branch(code, back, loop - back)
	bc.patch_branch(code, done, #code - done)
	if requested ~= nil then
		bc.emit_abc(code, isa.op_knil, value, 0, 0)
		local pad<const> = #code
		bc.emit_abc(code, isa.op_ilt, 0, dst, limit)
		local filled<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bc.emit_abc(code, isa.op_mov, dst, value, isa.move_write_indexed)
		bc.emit_abc(code, isa.op_add, dst, dst, one)
		local next_slot<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bc.patch_branch(code, next_slot, pad - next_slot)
		bc.patch_branch(code, filled, #code - filled)
	end
end

local tuple_source<const> = function(code)
	load_header(code, count, isa.call_count)
	load_header(code, src, isa.call_first)
	bc.emit_abc(code, isa.op_mov, index, 0, isa.move_read_base)
	bc.emit_abc(code, isa.op_sub, src, src, index)
end

local arguments<const> = function(code, destination, skip, requested)
	bc.emit_abc(code, isa.op_mov, 0, isa.call_parent, isa.move_set_base)
	tuple_source(code)
	if skip ~= 0 then
		bc.emit_integer(code, index, skip)
		bc.emit_abc(code, isa.op_add, src, src, index)
		bc.emit_abc(code, isa.op_sub, count, count, index)
		if requested == nil then
			bc.emit_integer(code, value, 0)
			bc.emit_abc(code, isa.op_ilt, 1, count, value)
			bc.emit_integer(code, count, 0)
		end
	end
	bc.emit_integer(code, dst, destination)
	bc.emit_abc(code, isa.op_add, dst, dst, work)
	place(code, requested)
	if requested == nil then
		-- The copy ran in the parent's basis. Hand the open end to the next
		-- instruction in this window's own Limit slot, relative to its basis.
		bc.emit_abc(code, isa.op_sub, limit, limit, work)
		bc.emit_integer(code, index, limit)
		bc.emit_abc(code, isa.op_add, index, index, work)
		bc.emit_abc(code, isa.op_mov, index, limit, isa.move_write_indexed)
	end
	bc.emit_abc(code, isa.op_mov, index, 0, isa.move_read_base)
	bc.emit_abc(code, isa.op_add, index, index, work)
	bc.emit_abc(code, isa.op_mov, 0, index, isa.move_set_base)
end

local invoke<const> = function(state, code, base, supplied, requested)
	local width<const> = startup.indirect_entry_width
	local first<const> = base + 1
	-- Resolve the callable above the persistent incoming header, where the
	-- receiver's inputs stay rooted while the firmware routine uses its slots.
	local resolver<const> = isa.call_caller_function + 1
	local footprint<const> = first + (supplied or 0) + resolver + width
	if footprint > state.max_stack then state.max_stack = footprint end
	if supplied ~= nil then
		local base_delta<const> = first + supplied
		bc.emit_integer(code, work, base_delta)
		bc.emit_integer(code, base_delta + isa.call_count, supplied)
		bc.emit_abc(code, isa.op_mov, base_delta + isa.call_parent, 0, isa.move_read_base)
		bc.emit_abc(code, isa.op_mov, base_delta + isa.call_closure, base, isa.move_payload)
		bc.emit_abc(code, isa.op_mov, base_delta + isa.call_closure_tag, base, isa.move_tag)
		bc.emit_abc(code, isa.op_mov, base_delta + isa.call_caller_function, state.caller_function_register, 0)
		bc.emit_add_base(code, base_delta)
	else
		bc.emit_abc(code, isa.op_mov, work, limit, 0)
		bc.emit_integer(code, index, first)
		bc.emit_abc(code, isa.op_sub, count, work, index)
		bc.emit_abc(code, isa.op_mov, dst, 0, isa.move_read_base)
		store_header(code, isa.call_count, count)
		bc.emit_abc(code, isa.op_mov, value, base, isa.move_payload)
		store_header(code, isa.call_closure, value)
		bc.emit_abc(code, isa.op_mov, value, base, isa.move_tag)
		store_header(code, isa.call_closure_tag, value)
		store_header(code, isa.call_parent, dst)
		store_header(code, isa.call_caller_function, state.caller_function_register)
		bc.emit_abc(code, isa.op_add, src, dst, work)
		bc.emit_abc(code, isa.op_mov, 0, src, isa.move_set_base)
	end
	local transfers<const> = state.indirect_transfers
	transfers[#transfers + 1] = bc.emit_signed_abx(code, isa.op_jal, isa.call_link, 0)
	if supplied == nil then bc.emit_abc(code, isa.op_mov, 0, isa.call_parent, isa.move_set_base)
	else bc.emit_add_base(code, -(first + supplied)) end
	if supplied ~= nil and requested ~= nil and requested >= 1 and requested <= 3 and requested <= supplied + 1 then
		local base_delta<const> = first + supplied
		local source<const> = base_delta + isa.call_first
		local threshold<const> = base_delta + isa.call_link
		bc.emit_abc(code, isa.op_sub, source, source, base_delta + isa.call_parent)
		-- Returned arguments may overlap this receiving range. Copy forward.
		for result = 0, requested - 1 do
			if result ~= 0 then
				bc.emit_integer(code, threshold, 1)
				bc.emit_abc(code, isa.op_add, source, source, threshold)
			end
			if result ~= 1 then bc.emit_integer(code, threshold, result) end
			bc.emit_abc(code, isa.op_knil, base + result, 0, 0)
			bc.emit_abc(code, isa.op_ilt, 1, threshold, base_delta + isa.call_count)
			bc.emit_abc(code, isa.op_mov, base + result, source, isa.move_read_indexed)
		end
	elseif requested ~= 0 then
		if supplied == nil then tuple_source(code)
		else
			local delta<const> = first + supplied
			bc.emit_abc(code, isa.op_mov, count, delta + isa.call_count, 0)
			bc.emit_abc(code, isa.op_sub, src, delta + isa.call_first, delta + isa.call_parent)
		end
		bc.emit_integer(code, dst, base)
		-- With open results, place leaves the end in the Limit slot.
		place(code, requested)
	end
end

local table_call<const> = function(state, code, base, transfers, width)
	local extent<const> = base + width
	if extent > state.max_stack then state.max_stack = extent end
	if base ~= 0 then bc.emit_add_base(code, base) end
	transfers[#transfers + 1] = bc.emit_signed_abx(code, isa.op_jal, isa.call_link, 0)
	if base ~= 0 then bc.emit_add_base(code, -base) end
end

-- The generated function returns before reaching its transfer stubs.
local patch_transfers<const> = function(code, transfers)
	for i = 1, #transfers do
		local branch<const> = transfers[i]
		bc.patch_branch(code, branch, #code - branch)
	end
end

local finish_table_transfer<const> = function(code, transfers, pc, scratch, last_formal)
	if #transfers == 0 then return end
	patch_transfers(code, transfers)
	-- Preserve both the original link and the incoming table operands.
	if last_formal ~= nil then bc.emit_integer(code, scratch - 1, last_formal) end
	bc.emit_integer(code, scratch, pc)
	bc.emit_abc(code, isa.op_jreg, scratch, 0, 0)
end

local finish_transfers<const> = function(code, state)
	finish_table_transfer(code, state.table_read_transfers, startup.index_table_pc, 5)
	finish_table_transfer(code, state.table_write_transfers, startup.assign_table_pc, 8, 0)
	finish_table_transfer(code, state.table_fresh_transfers, startup.assign_table_pc, 8, -1)
	local transfers<const> = state.indirect_transfers
	if #transfers == 0 then return end
	patch_transfers(code, transfers)
	local scratch<const> = isa.call_caller_function + 1
	-- Argument slots end exactly at the callee basis.
	bc.emit_abc(code, isa.op_mov, scratch, 0, isa.move_read_base)
	bc.emit_abc(code, isa.op_sub, isa.call_first, scratch, isa.call_count)
	bc.emit_integer(code, scratch + 1, tags.closure_tag)
	bc.emit_abc(code, isa.op_ieq, 0, isa.call_closure_tag, scratch + 1)
	local not_closure<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bc.emit_displaced_word(code, isa.op_load_mem_d, scratch, isa.call_closure, offsetof(closure_record.code))
	bc.emit_abc(code, isa.op_jreg, scratch, 0, 0)
	bc.patch_branch(code, not_closure, #code - not_closure)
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
	bc.patch_branch(code, system_function, #code - system_function)
	bc.emit_displaced_word(code, isa.op_load_mem_d, scratch, scratch, offsetof(launch_function_record.code))
	bc.emit_abc(code, isa.op_jreg, scratch, 0, 0)
	bc.patch_branch(code, not_function, #code - not_function)
	bc.emit_abc(code, isa.op_mov, scratch + 1, isa.call_closure, 0)
	bc.emit_abc(code, isa.op_mov, scratch + 2, isa.call_closure_tag, 0)
	bc.emit_add_base(code, scratch)
	bc.emit_integer(code, 0, startup.indirect_entry_pc)
	bc.emit_abc(code, isa.op_jreg, 0, 0, isa.register_jump_link)
	bc.emit_add_base(code, -scratch)
	bc.emit_abc(code, isa.op_jreg, scratch, 0, 0)
end

return { invoke = invoke, arguments = arguments, table_call = table_call, finish_transfers = finish_transfers }
