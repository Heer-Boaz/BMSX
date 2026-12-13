module<const>
local number_type<const> = __bmsx_number_type
local bytecode<const> = require('compiler/bytecode')
local isa<const> = require('bmsx/blua32')

-- Both frontends build the same function records. The root always captures
-- the pool from the second argument of create_root_closure in load.lua.
local codegen<const> = {
	root_upvalues = { { in_stack = true, immutable = true, index = 1 } },
}

-- Each prototype appends one contiguous K range while emitting its body.
-- Like lj_parse.c, intern per function; float keys use bits, not Lua equality.
local constant<const> = function(state, value)
	local indices = state.constants
	local key = value
	if number_type(value) == 'float' then
		if not state.floats then state.floats = {} end
		indices = state.floats
		key = blua32.float_bits(value)
	end
	local index = indices[key]
	if index == nil then
		local pool<const> = state.program.const_pool
		index = #pool - state.constant_base
		pool[#pool + 1] = value
		indices[key] = index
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

-- A negative operand denotes K[-1-operand], as in the host encoder.
function codegen.short_operand(state, value)
	if value ~= nil then
		local index<const> = constant(state, value)
		if index <= isa.max_short_operand then return -1 - index end
	end
end

function codegen.load_value(state, instruction_words, target, value)
	if number_type(value) == 'integer' and value >= isa.min_signed_d and value <= isa.max_signed_d then
		bytecode.emit_ad(instruction_words, isa.op_ksmi, target, value)
	else
		bytecode.emit_ad(instruction_words, isa.op_loadk, target, constant(state, value))
	end
end

-- A field uses an 8-bit K, an integer key an immediate. Other keys,
-- including fields outside the short range, use a temporary register.
local table_key<const> = function(state, words, key)
	local kind<const> = type(key)
	if kind == 'string' then
		local index<const> = constant(state, key)
		if index <= isa.max_short_operand then return isa.op_getfield, index end
	elseif kind == 'number' and key >= 1 and key <= isa.max_short_operand and key % 1 == 0 then
		return isa.op_geti, key
	end
	local register<const> = reserve_register(state)
	bytecode.emit_ad(words, isa.op_loadk, register, constant(state, key))
	return isa.op_gett, register
end

local emit_store<const> = function(words, base, kind, key, value)
	local op = isa.op_sett
	if kind == isa.op_getfield then op = isa.op_setfield
	elseif kind == isa.op_geti then op = isa.op_seti end
	if value < 0 then
		-- SETTK, SETFIELDK and SETIK follow their register variants.
		op = op + 1
		value = -1 - value
	end
	bytecode.emit_abc(words, op, base, key, value)
end

function codegen.compare(words, target, op, expected, left, right)
	bytecode.emit_ad(words, isa.op_kbool, target, 0)
	bytecode.emit_compare(words, op, expected, left, right)
	bytecode.emit_ad(words, isa.op_kbool, target, 1)
end

function codegen.finish(state, instruction_words, address_slot, vararg)
	local program<const> = state.program
	local proto<const> = {
		instruction_words = instruction_words,
		address_slot = address_slot,
		constant_base = state.constant_base,
		constant_count = #state.program.const_pool - state.constant_base,
		parameter_count = state.parameter_count,
		vararg = vararg,
		max_stack = state.max_stack,
		upvalue_records = state.upvalue_records,
	}
	if proto.max_stack > isa.max_function_slots then
		error('[load:' .. program.chunk_name .. '] function or expression needs too many registers')
	end
	if proto.constant_count > isa.max_d + 1 then
		error('[load:' .. program.chunk_name .. '] function has too many constants')
	end
	local protos<const> = program.protos
	protos[#protos + 1] = proto
end

codegen.constant = constant
codegen.reserve_register = reserve_register
codegen.table_key = table_key
codegen.emit_store = emit_store
return codegen
