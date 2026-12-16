module<const>
local bytecode<const> = require('compiler/bytecode')
local codegen<const> = require('compiler/codegen')
local isa<const> = require('bmsx/blua32')

-- A closed function has positional parameters and literal captures, no
-- lexical scope. Its expression stack is the live prefix of the temporary
-- registers. Emit in evaluation order; no node or stack entry per operand.
local builder<const> = {}
local reserve<const> = codegen.reserve_register

function builder.new(parameter_count, name)
	return codegen.begin({
		program = { chunk_name = name, upvalues = {} },
		upvalue_records = {},
		parameter_count = parameter_count,
		free_register = parameter_count,
		max_stack = parameter_count,
	})
end

-- Push a parameter or a field of that parameter directly into the next slot.
function builder.argument(self, index, key)
	local slot<const> = reserve(self)
	if key == nil then
		bytecode.emit_ad(self.words, isa.op_mov, slot, index - 1)
	else
		local op<const>, operand<const> = codegen.table_key(self, self.words, key)
		bytecode.emit_abc(self.words, op, slot, index - 1, operand)
		self.free_register = slot + 1
	end
end

function builder.literal(self, value)
	codegen.load_value(self, self.words, reserve(self), value)
end

function builder.field(self, key)
	local base<const> = self.free_register - 1
	local op<const>, operand<const> = codegen.table_key(self, self.words, key)
	bytecode.emit_abc(self.words, op, base, base, operand)
	self.free_register = base + 1
end

-- Consume receiver and value, in that order.
function builder.store(self, key)
	local base<const> = self.free_register - 2
	local op<const>, operand<const> = codegen.table_key(self, self.words, key)
	codegen.emit_store(self.words, base, op, operand, base + 1)
	self.free_register = base
end

-- CALL A,B,C: B results + 1, C arguments + 1.
function builder.call(self, arguments, results)
	local base<const> = self.free_register - arguments - 1
	bytecode.emit_abc(self.words, isa.op_call, base, results + 1, arguments + 1)
	self.free_register = base + results
	if self.free_register > self.max_stack then self.max_stack = self.free_register end
end

function builder.equal(self, value)
	local left<const> = self.free_register - 1
	local words<const> = self.words
	local op, operand = codegen.equal_constant(self, 0, value)
	if not op then
		op, operand = isa.op_iseqv, reserve(self)
		codegen.load_value(self, words, operand, value)
	end
	local result<const> = reserve(self)
	codegen.emit_comparison_value(words, result, op, left, operand)
	bytecode.emit_ad(words, isa.op_mov, left, result)
	self.free_register = left + 1
end

function builder.negate(self)
	local slot<const> = self.free_register - 1
	bytecode.emit_ad(self.words, isa.op_not, slot, slot)
end

-- On the taken edge keep the actual Lua value. The next operand reuses
-- the slot on fallthrough. Chain pending branches in the unpatched D field
-- of the JMP each test takes (lj_parse.c), never in a second list of
-- instruction addresses.
function builder.branch(self, truthy, previous)
	local slot<const> = self.free_register - 1
	self.free_register = slot
	local words<const> = self.words
	bytecode.emit_ad(words, truthy and isa.op_ist or isa.op_isf, 0, slot)
	bytecode.emit_ad(words, isa.op_jmp, 0, previous)
	return #words
end

builder.join = bytecode.patch_chain

-- All remaining expressions are results. The generated function itself
-- is the root, not a chunk which must run to create another closure.
function builder.finish(self)
	local base<const> = self.parameter_count
	codegen.emit_return(self.words, base, self.free_register - base)
	return codegen.root(self.program, codegen.finish(self, false))
end

return builder
