local isa<const> = require('bmsx/blua32')

local bytecode<const> = {}

local operand_mask<const> = (1 << isa.max_operand_bits) - 1
local op_mask<const> = (1 << isa.max_op_bits) - 1
local b_shift<const> = isa.max_operand_bits
local a_shift<const> = b_shift + isa.max_operand_bits
local op_shift<const> = a_shift + isa.max_operand_bits
local ext_shift<const> = op_shift + isa.max_op_bits
local ext_b_shift<const> = isa.ext_c_bits
local ext_a_shift<const> = ext_b_shift + isa.ext_b_bits
local ext_mask<const> = (1 << (ext_a_shift + isa.ext_a_bits)) - 1
local bx_mask<const> = (1 << isa.max_bx_bits) - 1
local ext_bx_mask<const> = (1 << isa.ext_bx_bits) - 1
local base_bx_bits<const> = isa.max_bx_bits + isa.ext_bx_bits
local base_bx_mask<const> = (1 << base_bx_bits) - 1
local base_sbx_sign_bit<const> = 1 << (base_bx_bits - 1)
local wide_bx_mask<const> = (1 << (base_bx_bits + isa.max_operand_bits)) - 1
local base_b_bits<const> = isa.max_operand_bits + isa.ext_b_bits
local base_b_sign_bit<const> = 1 << (base_b_bits - 1)
local base_b_mask<const> = (1 << base_b_bits) - 1

local pack_word<const> = function(op, a, b, c, ext)
	return ((ext & ext_mask) << ext_shift)
		| ((op & op_mask) << op_shift)
		| ((a & operand_mask) << a_shift)
		| ((b & operand_mask) << b_shift)
		| (c & operand_mask)
end

local write_signed_abx<const> = function(
	instruction_words,
	instruction_index,
	op,
	a,
	sbx,
	has_wide
)
	local raw_bx<const> = sbx & (has_wide and wide_bx_mask or base_bx_mask)
	if has_wide then
		instruction_words[instruction_index - 1] = pack_word(
			isa.op_wide,
			a >> isa.max_operand_bits,
			raw_bx >> base_bx_bits,
			0,
			0
		)
	end
	local bx_low<const> = raw_bx & bx_mask
	local bx_ext<const> = (raw_bx >> isa.max_bx_bits) & ext_bx_mask
	instruction_words[instruction_index] = pack_word(
		op,
		a,
		bx_low >> isa.max_operand_bits,
		bx_low,
		bx_ext
	)
end

function bytecode.emit_abc(instruction_words, op, a, b, c)
	local a_ext<const> = (a >> isa.max_operand_bits) & ((1 << isa.ext_a_bits) - 1)
	local b_ext<const> = (b >> isa.max_operand_bits) & ((1 << isa.ext_b_bits) - 1)
	local c_ext<const> = (c >> isa.max_operand_bits) & ((1 << isa.ext_c_bits) - 1)
	local a_wide<const> = a >> (isa.max_operand_bits + isa.ext_a_bits)
	local b_wide<const> = b >> (isa.max_operand_bits + isa.ext_b_bits)
	local c_wide<const> = c >> (isa.max_operand_bits + isa.ext_c_bits)
	if a_wide ~= 0 or b_wide ~= 0 or c_wide ~= 0 then
		instruction_words[#instruction_words + 1] = pack_word(
			isa.op_wide,
			a_wide,
			b_wide,
			c_wide,
			0
		)
	end
	local ext<const> = (a_ext << ext_a_shift) | (b_ext << ext_b_shift) | c_ext
	instruction_words[#instruction_words + 1] = pack_word(op, a, b, c, ext)
end

-- Displaced memory words use the extension byte for the word offset,
-- not register bits. High register bits therefore go directly into WIDE.
function bytecode.emit_displaced_word(code, op, value, base, offset)
	local high_value<const> = value >> isa.max_operand_bits
	local high_base<const> = base >> isa.max_operand_bits
	if high_value ~= 0 or high_base ~= 0 then
		code[#code + 1] = pack_word(isa.op_wide, high_value, high_base, 0, 0)
	end
	code[#code + 1] = pack_word(op, value, base, isa.memory_word, offset >> 2)
end

function bytecode.emit_signed_abx(instruction_words, op, a, sbx)
	local has_wide<const> = a >> isa.max_operand_bits ~= 0
		or sbx < -base_sbx_sign_bit
		or sbx >= base_sbx_sign_bit
	local instruction_index<const> = #instruction_words + (has_wide and 2 or 1)
	write_signed_abx(
		instruction_words,
		instruction_index,
		op,
		a,
		sbx,
		has_wide
	)
	return instruction_index
end

function bytecode.emit_add_base(instruction_words, offset)
	local raw<const> = offset & ((offset < -base_b_sign_bit or offset >= base_b_sign_bit)
		and isa.max_ext_register_bc or base_b_mask)
	bytecode.emit_abc(instruction_words, isa.op_mov, 0, raw, isa.move_add_base)
end

function bytecode.emit_integer(instruction_words, target, value)
	if value == 0 then
		bytecode.emit_abc(instruction_words, isa.op_k0, target, 0, 0)
	elseif value == 1 then
		bytecode.emit_abc(instruction_words, isa.op_k1, target, 0, 0)
	else
		bytecode.emit_signed_abx(instruction_words, isa.op_ksmi, target, value)
	end
end

-- Runtime-compiled code lives in the 256 KiB compiler arena, so a branch
-- displacement always fits the base signed Bx field. A WIDE prefix here can
-- therefore only belong to the condition register and is already present.

function bytecode.patch_branch(instruction_words, instruction_index, sbx)
	local instruction_word<const> = instruction_words[instruction_index]
	local op<const> = (instruction_word >> op_shift) & op_mask
	local a = (instruction_word >> a_shift) & operand_mask
	local previous_word<const> = instruction_words[instruction_index - 1]
	local has_wide<const> = previous_word ~= nil
		and ((previous_word >> op_shift) & op_mask) == isa.op_wide
	if has_wide then
		a = a | (
			((previous_word >> a_shift) & operand_mask)
			<< isa.max_operand_bits
		)
	end
	write_signed_abx(
		instruction_words,
		instruction_index,
		op,
		a,
		sbx,
		has_wide
	)
end

-- Return a borrowed tuple. The caller consumes it before reusing the outgoing
-- window; no stack copy, host result latch or activation pop is involved.
function bytecode.emit_return_link(code, exits)
	if exits then
		exits[#exits + 1] = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	else
		bytecode.emit_abc(code, isa.op_jreg, isa.call_link, 0, 0)
	end
end

function bytecode.emit_return(code, first, count, exits)
	if count == 0 then
		bytecode.emit_integer(code, isa.call_count, 0)
		bytecode.emit_integer(code, isa.call_first, 0)
	else
		-- An open tuple's producer leaves its end in the Limit slot.
		if count == nil then bytecode.emit_abc(code, isa.op_mov, isa.call_count, isa.call_limit, 0) end
		bytecode.emit_integer(code, isa.call_first, first)
		if count == nil then
			bytecode.emit_abc(code, isa.op_sub, isa.call_count, isa.call_count, isa.call_first)
		else bytecode.emit_integer(code, isa.call_count, count) end
		bytecode.emit_abc(code, isa.op_mov, isa.call_closure, 0, isa.move_read_base)
		bytecode.emit_abc(code, isa.op_add, isa.call_first, isa.call_first, isa.call_closure)
	end
	bytecode.emit_return_link(code, exits)
end

-- Forward the suffix of the original arguments directly, even if the body has
-- overwritten its formal parameters. A negative skip is an unsigned overshoot.
function bytecode.emit_argument_return(code, parameters, skip, exits)
	if skip == nil then
		if parameters == 0 then
			bytecode.emit_return_link(code, exits)
			return
		end
		bytecode.emit_integer(code, isa.call_closure, parameters)
		bytecode.emit_abc(code, isa.op_le, 1, isa.call_count, isa.call_closure)
		local empty<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bytecode.emit_abc(code, isa.op_sub, isa.call_count, isa.call_count, isa.call_closure)
		bytecode.emit_abc(code, isa.op_add, isa.call_first, isa.call_first, isa.call_closure)
		bytecode.emit_return_link(code, exits)
		bytecode.patch_branch(code, empty, #code - empty)
		bytecode.emit_return(code, 0, 0, exits)
		return
	end
	if parameters ~= 0 then
		bytecode.emit_integer(code, isa.call_closure, parameters)
		bytecode.emit_abc(code, isa.op_sub, isa.call_count, isa.call_count, isa.call_closure)
		bytecode.emit_abc(code, isa.op_add, isa.call_first, isa.call_first, isa.call_closure)
	end
	bytecode.emit_integer(code, isa.call_closure, 0)
	bytecode.emit_abc(code, isa.op_lt, 1, skip, isa.call_closure)
	local negative<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bytecode.emit_abc(code, isa.op_le, 1, isa.call_count, skip)
	local empty<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bytecode.emit_abc(code, isa.op_add, isa.call_first, isa.call_first, skip)
	bytecode.emit_abc(code, isa.op_sub, isa.call_count, isa.call_count, skip)
	bytecode.emit_return_link(code, exits)
	bytecode.patch_branch(code, negative, #code - negative)
	bytecode.patch_branch(code, empty, #code - empty)
	bytecode.emit_return(code, 0, 0, exits)
end

function bytecode.write_instruction_words(instruction_words, address)
	local target: *u32 = address
	for index = 1, #instruction_words do
		local word<const> = instruction_words[index]
		*target = word
		target = target + isa.instruction_bytes
	end
end

return bytecode
