module<const>
local bytecode<const> = require('compiler/bytecode')
local codegen<const> = require('compiler/codegen')
local load_compiler<const> = require('compiler/load')
local isa<const> = require('bmsx/blua32')

-- A closed function has positional parameters and literal captures, no
-- lexical scope. Its expression stack is the live prefix of the temporary
-- registers. Emit in evaluation order; no node or stack entry per operand.
local builder<const> = {}
local reserve<const> = codegen.reserve_register

function builder.new(parameter_count, name)
	return {
		program = { chunk_name = name, protos = {}, const_pool = {} },
		words = {},
		constant_base = 0,
		constants = {},
		upvalue_records = codegen.root_upvalues,
		parameter_count = parameter_count,
		free_register = parameter_count,
		max_stack = parameter_count,
	}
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
	local slot<const> = reserve(self)
	if value == nil then
		bytecode.emit_ad(self.words, isa.op_loadnil, slot, 1)
	elseif type(value) == 'boolean' then
		bytecode.emit_ad(self.words, isa.op_kbool, slot, value and 1 or 0)
	else
		codegen.load_value(self, self.words, slot, value)
	end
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

function builder.call(self, arguments, results)
	local base<const> = self.free_register - arguments - 1
	bytecode.emit_abc(self.words, isa.op_call, base,
		arguments + isa.fixed_value_count_bias, results + isa.fixed_value_count_bias)
	self.free_register = base + results
	if self.free_register > self.max_stack then self.max_stack = self.free_register end
end

function builder.equal(self, value)
	local left<const> = self.free_register - 1
	local right = codegen.short_operand(self, value)
	if not right then
		right = self.free_register
		builder.literal(self, value)
	end
	local result<const> = reserve(self)
	codegen.compare(self.words, result, isa.op_eq, 1, left, right)
	bytecode.emit_ad(self.words, isa.op_mov, left, result)
	self.free_register = left + 1
end

function builder.negate(self)
	local slot<const> = self.free_register - 1
	bytecode.emit_ad(self.words, isa.op_not, slot, slot)
end

-- On the taken edge keep the actual Lua value. The next operand reuses
-- the slot on fallthrough. Chain pending branches in their unpatched D
-- fields (lj_parse.c), never in a second list of instruction addresses.
function builder.branch(self, truthy, previous)
	local slot<const> = self.free_register - 1
	self.free_register = slot
	bytecode.emit_ad(self.words, truthy and isa.op_jmpif or isa.op_jmpifnot, slot, previous)
	return #self.words
end

builder.join = bytecode.patch_chain

-- All remaining expressions are results. The generated function itself
-- is the root, not a chunk which must run to create another closure.
function builder.finish(self)
	local program<const> = self.program
	local base<const> = self.parameter_count
	local count<const> = self.free_register - base
	if count == 0 then reserve(self) end
	bytecode.emit_ad(self.words, isa.op_ret, base, count + isa.fixed_value_count_bias)
	codegen.finish(self, self.words, nil, false)
	return load_compiler.link(program)
end

return builder
