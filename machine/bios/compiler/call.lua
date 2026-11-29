local isa<const> = require('bmsx/blua32')
local startup<const> = require('bmsx/startup')
local bc<const> = require('compiler/bytecode')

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
		bc.emit_abc(code, isa.op_lt, 1, index, count)
		bc.emit_abc(code, isa.op_mov, value, src, isa.move_read_indexed)
		bc.emit_abc(code, isa.op_mov, dst, value, isa.move_write_indexed)
		return
	end
	local copy_end<const> = requested == nil and limit or index
	bc.emit_abc(code, isa.op_add, copy_end, dst, count)
	if requested ~= nil then
		bc.emit_integer(code, limit, requested)
		bc.emit_abc(code, isa.op_add, limit, dst, limit)
		bc.emit_abc(code, isa.op_lt, 1, limit, copy_end)
		bc.emit_abc(code, isa.op_mov, copy_end, limit, 0)
	end
	bc.emit_integer(code, one, 1)
	local loop<const> = #code
	bc.emit_abc(code, isa.op_lt, 0, dst, copy_end)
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
		bc.emit_abc(code, isa.op_lt, 0, dst, limit)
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
			bc.emit_abc(code, isa.op_lt, 1, count, value)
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
	local resolver<const> = isa.call_parent + 1
	local footprint<const> = first + (supplied or 0) + resolver + width
	if footprint > state.max_stack then state.max_stack = footprint end
	if supplied ~= nil then
		local base_delta<const> = first + supplied
		bc.emit_integer(code, work, base_delta)
		bc.emit_integer(code, base_delta + isa.call_count, supplied)
		bc.emit_abc(code, isa.op_mov, base_delta + isa.call_parent, 0, isa.move_read_base)
		bc.emit_integer(code, index, first)
		bc.emit_abc(code, isa.op_add, base_delta + isa.call_first, base_delta + isa.call_parent, index)
		bc.emit_abc(code, isa.op_mov, base_delta + isa.call_closure, base, 0)
		bc.emit_add_base(code, base_delta)
	else
		bc.emit_abc(code, isa.op_mov, work, limit, 0)
		bc.emit_integer(code, index, first)
		bc.emit_abc(code, isa.op_sub, count, work, index)
		bc.emit_abc(code, isa.op_mov, dst, 0, isa.move_read_base)
		bc.emit_abc(code, isa.op_add, limit, index, dst)
		store_header(code, isa.call_count, count)
		store_header(code, isa.call_first, limit)
		store_header(code, isa.call_closure, base)
		store_header(code, isa.call_parent, dst)
		bc.emit_abc(code, isa.op_add, src, dst, work)
		bc.emit_abc(code, isa.op_mov, 0, src, isa.move_set_base)
	end
	bc.emit_abc(code, isa.op_mov, resolver + 1, isa.call_closure, 0)
	bc.emit_add_base(code, resolver)
	bc.emit_integer(code, 0, startup.indirect_entry_pc)
	bc.emit_abc(code, isa.op_jreg, 0, 0, isa.register_jump_link)
	bc.emit_add_base(code, -resolver)
	bc.emit_abc(code, isa.op_jreg, resolver, isa.call_link, isa.register_jump_link)
	if supplied == nil then bc.emit_abc(code, isa.op_mov, 0, isa.call_parent, isa.move_set_base)
	else bc.emit_add_base(code, -(first + supplied)) end
	if requested == 1 and supplied ~= nil then
		local base_delta<const> = first + supplied
		bc.emit_integer(code, value, 0)
		bc.emit_abc(code, isa.op_eq, 1, base_delta + isa.call_count, value)
		local empty<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bc.emit_abc(code, isa.op_sub, src, base_delta + isa.call_first, base_delta + isa.call_parent)
		bc.emit_abc(code, isa.op_mov, base, src, isa.move_read_indexed)
		local done<const> = bc.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bc.patch_branch(code, empty, #code - empty)
		bc.emit_abc(code, isa.op_knil, base, 0, 0)
		bc.patch_branch(code, done, #code - done)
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

return { invoke = invoke, arguments = arguments }
