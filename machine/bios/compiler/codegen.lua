module<const>
local number_type<const> = __bmsx_number_type
local closure<const> = __bmsx_closure
local bytecode<const> = require('compiler/bytecode')
local isa<const> = require('bmsx/blua32')

local emit_abc<const> = bytecode.emit_abc
local emit_ad<const> = bytecode.emit_ad

-- Both frontends build the same prototypes, as lj_parse.c does: bc[0] is the
-- function header, strings and child prototypes go to kgc, numbers to kn.
-- Any other value a chunk refers to is an upvalue of its root function.
local codegen<const> = {}

function codegen.begin(state)
	state.words = { 0 }
	state.kgc = {}
	state.strings = {}
	state.kn = {}
	state.numbers = {}
	state.floats = {}
	state.host_upvalues = {}
	return state
end

-- lj_parse.c const_str.
local string_constant<const> = function(state, value)
	local strings<const> = state.strings
	local index = strings[value]
	if index == nil then
		local kgc<const> = state.kgc
		index = #kgc
		kgc[index + 1] = value
		strings[value] = index
	end
	return index
end

-- lj_parse.c const_num: float keys use bits, not Lua equality.
local number_constant<const> = function(state, value)
	local indices = state.numbers
	local key = value
	if number_type(value) == 'float' then
		indices = state.floats
		key = blua32.float_bits(value)
	end
	local index = indices[key]
	if index == nil then
		local kn<const> = state.kn
		index = #kn
		kn[index + 1] = value
		indices[key] = index
	end
	return index
end

-- The root function owns the value; every function between it and the user
-- passes the upvalue down, as lj_parse.c var_lookup_ does for a local.
local host_upvalue
host_upvalue = function(state, value)
	local indices<const> = state.host_upvalues
	local index = indices[value]
	if index == nil then
		local records<const> = state.upvalue_records
		index = #records
		local parent<const> = state.parent
		if parent then
			records[index + 1] = host_upvalue(parent, value)
		else
			records[index + 1] = 0
			state.program.upvalues[index + 1] = value
		end
		indices[value] = index
	end
	return index
end

local reserve_register<const> = function(state)
	local register<const> = state.free_register
	local free_register<const> = register + 1
	state.free_register = free_register
	if free_register > state.max_stack then
		state.max_stack = free_register
	end
	return register
end

-- lj_parse.c expr_toreg_nobranch for a known value.
local load_value<const> = function(state, words, target, value)
	local kind<const> = type(value)
	if kind == 'string' then
		emit_ad(words, isa.op_kstr, target, string_constant(state, value))
	elseif kind == 'number' then
		if number_type(value) == 'integer' and value >= isa.min_signed_d and value <= isa.max_signed_d then
			emit_ad(words, isa.op_kshort, target, value)
		else
			emit_ad(words, isa.op_knum, target, number_constant(state, value))
		end
	elseif value == nil then
		emit_ad(words, isa.op_kpri, target, isa.pri_nil)
	elseif kind == 'boolean' then
		emit_ad(words, isa.op_kpri, target, value and isa.pri_true or isa.pri_false)
	else
		emit_ad(words, isa.op_uget, target, host_upvalue(state, value))
	end
end

function codegen.load_nil(words, base, count)
	if count == 1 then
		emit_ad(words, isa.op_kpri, base, isa.pri_nil)
	else
		emit_ad(words, isa.op_knil, base, base + count - 1)
	end
end

-- A number constant in an 8-bit operand: -1-index, as the K side of VN or NV.
function codegen.number_operand(state, value)
	if type(value) == 'number' then
		local index<const> = number_constant(state, value)
		if index <= isa.max_short_operand then return -1 - index end
	end
end

-- The literal C of a shift by an integer constant 0..31 or, for power, of a
-- floor division by an integer constant 2^C.
function codegen.literal_count(value, power)
	if type(value) ~= 'number' or number_type(value) ~= 'integer' then return end
	if not power then return value >= 0 and value < 32 and value or nil end
	if value <= 0 or value & (value - 1) ~= 0 then return end
	local count = 0
	while value > 1 do
		value = value >> 1
		count = count + 1
	end
	return count
end

-- lj_parse.c bcemit_arith: the VN and NV groups precede VV. NV keeps the
-- variable in B and the constant in C.
function codegen.emit_arithmetic(words, op, target, left, right)
	if right < 0 then
		emit_abc(words, op - 2 * isa.arithmetic_kind_stride, target, left, -1 - right)
	elseif left < 0 then
		emit_abc(words, op - isa.arithmetic_kind_stride, target, right, -1 - left)
	else
		emit_abc(words, op, target, left, right)
	end
end

-- lj_parse.c bcemit_comp: ISEQS, ISEQN and ISEQP name the constant in D. Each
-- negated comparison directly follows its opcode (negated: 0 or 1).
function codegen.equal_constant(state, negated, value)
	local kind<const> = type(value)
	if kind == 'string' then
		return isa.op_iseqs + negated, string_constant(state, value)
	elseif kind == 'number' then
		return isa.op_iseqn + negated, number_constant(state, value)
	elseif value == nil then
		return isa.op_iseqp + negated, isa.pri_nil
	elseif kind == 'boolean' then
		return isa.op_iseqp + negated, value and isa.pri_true or isa.pri_false
	end
end

-- lj_parse.c bcemit_store for an upvalue: USETS, USETN and USETP.
function codegen.emit_upvalue_constant(state, words, upvalue_index, value)
	local kind<const> = type(value)
	if kind == 'string' then
		emit_ad(words, isa.op_usets, upvalue_index, string_constant(state, value))
	elseif kind == 'number' then
		emit_ad(words, isa.op_usetn, upvalue_index, number_constant(state, value))
	elseif value == nil then
		emit_ad(words, isa.op_usetp, upvalue_index, isa.pri_nil)
	else
		emit_ad(words, isa.op_usetp, upvalue_index, value and isa.pri_true or isa.pri_false)
	end
end

-- A field uses an 8-bit string constant, a small integer key the literal
-- itself. Other keys, including strings outside the short range, use a
-- temporary register.
local table_key<const> = function(state, words, key)
	local kind<const> = type(key)
	if kind == 'string' then
		local index<const> = string_constant(state, key)
		if index <= isa.max_short_operand then return isa.op_tgets, index end
	elseif kind == 'number' and key >= 0 and key <= isa.max_short_operand and key % 1 == 0 then
		return isa.op_tgetb, key
	end
	local register<const> = reserve_register(state)
	load_value(state, words, register, key)
	return isa.op_tgetv, register
end

-- TSETV, TSETS and TSETB follow TGETV, TGETS and TGETB: base[key] = value.
function codegen.emit_store(words, base, kind, key, value)
	emit_abc(words, kind + isa.op_tsetv - isa.op_tgetv, value, base, key)
end

-- TNEW D: the array size and the hash size as a power of two.
function codegen.emit_table_new(words, target, array, hash)
	local hash_bits = 0
	if hash > 0 then
		hash_bits = 1
		while (1 << hash_bits) < hash do hash_bits = hash_bits + 1 end
	end
	if array > isa.tnew_array_max then array = isa.tnew_array_max end
	emit_ad(words, isa.op_tnew, target, array | (hash_bits << isa.tnew_array_bits))
end

-- A comparison as a value. The true value comes first: the operands are
-- complete, and target is not one of them. The comparison takes its JMP.
function codegen.emit_comparison_value(words, target, op, a, d)
	emit_ad(words, isa.op_kpri, target, isa.pri_true)
	emit_ad(words, op, a, d)
	bytecode.emit_jump(words, isa.op_jmp, 0, 1)
	emit_ad(words, isa.op_kpri, target, isa.pri_false)
end

function codegen.emit_return(words, base, count)
	if count == 0 then
		emit_ad(words, isa.op_ret0, base, 1)
	elseif count == 1 then
		emit_ad(words, isa.op_ret1, base, 2)
	else
		emit_ad(words, isa.op_ret, base, count + 1)
	end
end

-- lj_parse.c fs_finish: the description __bmsx_closure builds a prototype from.
function codegen.finish(state, vararg)
	local name<const> = state.program.chunk_name
	if state.max_stack > isa.max_function_slots then
		error('[load:' .. name .. '] function or expression needs too many registers')
	end
	if #state.kgc > isa.max_d + 1 or #state.kn > isa.max_d + 1 then
		error('[load:' .. name .. '] function has too many constants')
	end
	if #state.upvalue_records > isa.max_upvalues then
		error('[load:' .. name .. '] function has too many upvalues')
	end
	local words<const> = state.words
	words[1] = (vararg and isa.op_funcv or isa.op_funcf) | (state.max_stack << 8)
	return { words, state.kgc, state.kn, state.upvalue_records, state.parameter_count }
end

-- lua_load: the root function, with the values its chunk refers to.
function codegen.root(program, proto)
	return closure(proto, program.upvalues)
end

codegen.string_constant = string_constant
codegen.number_constant = number_constant
codegen.reserve_register = reserve_register
codegen.load_value = load_value
codegen.table_key = table_key
return codegen
