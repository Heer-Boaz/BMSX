module<const>
local isa<const> = require('bmsx/blua32')

local bytecode<const> = {}

-- One 32-bit word in LuaJIT's lj_bc.h layout: OP(8) A(8) C(8) B(8), or
-- OP(8) A(8) D(16). Jumps keep J + jump_bias in D, counted in words from the
-- successor instruction.

function bytecode.emit_abc(instruction_words, op, a, b, c)
	instruction_words[#instruction_words + 1] = op | (a << 8) | (c << 16) | (b << 24)
end

function bytecode.emit_ad(instruction_words, op, a, d)
	instruction_words[#instruction_words + 1] = op | (a << 8) | ((d & 0xffff) << 16)
end

-- A comparison skips its successor unless the result equals expected; the
-- negated variant directly follows each comparison opcode.
function bytecode.emit_compare(instruction_words, op, expected, left, right)
	bytecode.emit_abc(instruction_words, expected ~= 0 and op or op + 1, 0, left, right)
end

function bytecode.emit_jump(instruction_words, op, a, j)
	bytecode.emit_ad(instruction_words, op, a, j + isa.jump_bias)
	return #instruction_words
end

-- Runtime-compiled code lives in the 256 KiB compiler arena; a function's
-- jumps fit the 16-bit J field.
function bytecode.patch_branch(instruction_words, instruction_index, j)
	local word<const> = instruction_words[instruction_index]
	instruction_words[instruction_index] = (word & 0xffff) | ((j + isa.jump_bias) << 16)
end

function bytecode.emit_closure_address_register(instruction_words, target, address_register)
	bytecode.emit_ad(instruction_words, isa.op_closurereg, target, address_register)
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
