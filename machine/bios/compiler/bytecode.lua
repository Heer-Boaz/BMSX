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

function bytecode.emit_jump(instruction_words, op, a, j)
	bytecode.emit_ad(instruction_words, op, a, j + isa.jump_bias)
	return #instruction_words
end

function bytecode.patch_branch(instruction_words, instruction_index, j)
	local word<const> = instruction_words[instruction_index]
	instruction_words[instruction_index] = (word & 0xffff) | ((j + isa.jump_bias) << 16)
end

-- Pending expression exits link backwards through D until the join.
function bytecode.patch_chain(state, head)
	local words<const> = state.words
	while head ~= 0 do
		local previous<const> = words[head] >> 16
		bytecode.patch_branch(words, head, #words - head)
		head = previous
	end
end

return bytecode
