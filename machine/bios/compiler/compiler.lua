module<const>
local number_type<const> = __bmsx_number_type
local bytecode<const> = require('compiler/bytecode')
local isa<const> = require('bmsx/blua32')
local semantic<const> = require('compiler/semantic')
local syntax<const> = require('compiler/syntax')

local compiler<const> = {}

local op_getup<const> = isa.op_getup
-- Boot-only registers are cleared after firmware initialization. Retain the
-- primitives, not the mutable public getglobal/setglobal bindings.
local getglobal<const> = __bmsx_getglobal
local setglobal<const> = __bmsx_setglobal

local opcode_by_binary_operator<const> = {
	[syntax.binary_add] = isa.op_add,
	[syntax.binary_subtract] = isa.op_sub,
	[syntax.binary_multiply] = isa.op_mul,
	[syntax.binary_divide] = isa.op_div,
	[syntax.binary_floor_divide] = isa.op_floor_divide,
	[syntax.binary_modulus] = isa.op_mod,
	[syntax.binary_bitwise_and] = isa.op_band,
}

local opcode_by_comparison_operator<const> = {
	[syntax.binary_equal] = isa.op_eq,
	[syntax.binary_not_equal] = isa.op_eq,
	[syntax.binary_less] = isa.op_lt,
	[syntax.binary_less_equal] = isa.op_le,
	[syntax.binary_greater] = isa.op_lt,
	[syntax.binary_greater_equal] = isa.op_le,
}

local opcode_by_unary_operator<const> = {
	[syntax.unary_negate] = isa.op_unm,
	[syntax.unary_not] = isa.op_not,
	[syntax.unary_length] = isa.op_len,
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

local identifier_register<const> = function(state, expression)
	local binding<const> = expression.binding
	if binding.kind == 'parameter' then
		return binding.register
	end
	return state.local_register_base + binding.slot
end

-- A field uses an 8-bit K, an integer key an immediate. Other keys,
-- including fields outside the short range, use a temporary register.
local table_key<const> = function(state, words, key)
	if type(key) == 'string' then
		local index<const> = constant(state, key)
		if index <= isa.max_short_operand then return isa.op_getfield, index end
	elseif key >= 1 and key <= isa.max_short_operand and key % 1 == 0 then
		return isa.op_geti, key
	end
	local register<const> = reserve_register(state)
	bytecode.emit_ad(words, isa.op_loadk, register, constant(state, key))
	return isa.op_gett, register
end

local emit_accessor<const> = function(state, words, path, base, writing)
	local accessor, key
	if path.global_key ~= nil then
		accessor, key = writing and setglobal or getglobal, path.global_key
	else
		local scope<const> = state.program.external_scope
		accessor, key = writing and scope.write or scope.read, path.external_binding
	end
	bytecode.emit_ad(words, isa.op_loadk, base, constant(state, accessor))
	bytecode.emit_ad(words, isa.op_loadk, reserve_register(state), constant(state, key))
end

local emit_value
local emit_value_register
local emit_results
local emit_path

-- An expression may borrow a local or capture. List consumers need the
-- actual value in their consecutive result slots before evaluating the next one.
local emit_into<const> = function(state, words, expression, target, temporary)
	local source<const> = emit_value(state, words, expression, target, temporary)
	if source ~= target then bytecode.emit_ad(words, isa.op_mov, target, source) end
end

-- Temporary destinations may be reused while their operands are evaluated.
-- Fixed destinations remain readable until the expression's final write.
-- A single-use immutable capture loads into that destination directly; reused
-- or loop-carried captures retain one fixed register for the function call.
emit_path = function(
	state,
	instruction_words,
	expression,
	target,
	target_is_temporary
)
	if expression.kind == syntax.identifier_expression then
		if expression.upvalue ~= nil then
			local upvalue<const> = expression.upvalue
			if not upvalue.binding.is_const
			or (upvalue.direct_use_count == 1 and not upvalue.used_in_loop) then
				bytecode.emit_ad(
					instruction_words,
					op_getup,
					target,
					upvalue.upvalue_index
				)
				return target
			end
			return state.immutable_upvalue_register_by_index[
				upvalue.upvalue_index
			]
		end
		if expression.environment_key ~= nil then
			local free<const> = state.free_register
			bytecode.emit_ad(instruction_words, isa.op_loadk, target, constant(state, state.program.environment))
			local op<const>, key<const> = table_key(state, instruction_words, expression.environment_key)
			bytecode.emit_abc(instruction_words, op, target, target, key)
			state.free_register = free
			return target
		end
		if expression.global_key ~= nil or expression.external_binding ~= nil then
			-- RAM chunks inherit the caller's execution image, so image-local
			-- GETGL ordinals cannot represent named globals or external locations.
			local temporary_base<const> = state.free_register
			local use_target<const> = target_is_temporary
				and target >= state.temporary_register_base
				and target + 1 == temporary_base
			local call_base = target
			if not use_target then
				call_base = reserve_register(state)
			end
			emit_accessor(state, instruction_words, expression, call_base, false)
			bytecode.emit_abc(instruction_words, isa.op_call, call_base,
				1 + isa.fixed_value_count_bias, 1 + isa.fixed_value_count_bias)
			if not use_target then
				bytecode.emit_ad(instruction_words, isa.op_mov, target, call_base)
			end
			state.free_register = temporary_base
			return target
		end
		return identifier_register(state, expression)
	end
	local temporary_base<const> = state.free_register
	local base_register
	if target_is_temporary then
		base_register = emit_value(
			state,
			instruction_words,
			expression.base,
			target,
			true
		)
	else
		base_register = emit_value_register(
			state,
			instruction_words,
			expression.base
		)
	end
	if expression.kind == syntax.index_expression
		and expression.key_value == nil then
		local index_register
		if base_register == target then
			index_register = emit_value_register(
				state,
				instruction_words,
				expression.index
			)
		else
			index_register = emit_value(
				state,
				instruction_words,
				expression.index,
				target,
				target_is_temporary
			)
		end
		bytecode.emit_abc(
			instruction_words,
			isa.op_gett,
			target,
			base_register,
			index_register
		)
		state.free_register = temporary_base
		return target
	end
	local op<const>, key<const> = table_key(state, instruction_words, expression.key_value)
	bytecode.emit_abc(instruction_words, op, target, base_register, key)
	state.free_register = temporary_base
	return target
end

local emit_logical_expression<const> = function(
	state,
	instruction_words,
	expression,
	target,
	target_is_temporary
)
	local temporary_base<const> = state.free_register
	local result_target = target
	if not target_is_temporary then
		result_target = reserve_register(state)
	end
	local expression_temporary_base<const> = state.free_register
	local left_register<const> = emit_value(
		state,
		instruction_words,
		expression.left,
		result_target,
		true
	)
	if left_register ~= result_target then
		bytecode.emit_ad(
			instruction_words,
			isa.op_mov,
			result_target,
			left_register
		)
	end
	local operator<const> = expression.operator
	local jump_index<const> = bytecode.emit_jump(
		instruction_words,
		operator == syntax.binary_and and isa.op_jmpifnot or isa.op_jmpif,
		result_target,
		0
	)
	state.free_register = expression_temporary_base
	local right_register<const> = emit_value(
		state,
		instruction_words,
		expression.right,
		result_target,
		true
	)
	if right_register ~= result_target then
		bytecode.emit_ad(
			instruction_words,
			isa.op_mov,
			result_target,
			right_register
		)
	end
	bytecode.patch_branch(
		instruction_words,
		jump_index,
		#instruction_words - jump_index
	)
	if result_target ~= target then
		bytecode.emit_ad(
			instruction_words,
			isa.op_mov,
			target,
			result_target
		)
	end
	state.free_register = temporary_base
	return target
end

local emit_call_expression<const> = function(
	state,
	instruction_words,
	expression,
	target,
	target_is_temporary,
	result_operand
)
	local temporary_base<const> = state.free_register
	if expression.word_move ~= nil then
		local source<const> = emit_value(state, instruction_words, expression.arguments[1], target, target_is_temporary)
		local op<const> = expression.word_move == 'float_bits' and isa.op_movfi or isa.op_movif
		bytecode.emit_ad(instruction_words, op, target, source)
		state.free_register = temporary_base
		return target
	end
	local use_target<const> = target_is_temporary
		and target >= state.temporary_register_base
		and target + 1 == temporary_base
	local call_base = target
	if not use_target then
		call_base = reserve_register(state)
	end
	local method_name<const> = expression.method_name
	if method_name ~= nil then
		local self_register<const> = reserve_register(state)
		emit_into(state, instruction_words, expression.callee, self_register, true)
		local op<const>, key<const> = table_key(state, instruction_words, method_name)
		bytecode.emit_abc(instruction_words, op, call_base, self_register, key)
		state.free_register = self_register + 1
	else
		emit_into(state, instruction_words, expression.callee, call_base, true)
	end
	local arguments<const> = expression.arguments
	local argument_count<const> = #arguments
	local argument_operand = argument_count + isa.fixed_value_count_bias
		+ (method_name ~= nil and 1 or 0)
	for index = 1, argument_count do
		local argument_target<const> = reserve_register(state)
		local argument<const> = arguments[index]
		if index == argument_count and argument.expands_results then
			emit_results(state, instruction_words, argument, argument_target, 0)
			argument_operand = 0
		else
			emit_into(state, instruction_words, argument, argument_target, true)
		end
	end
	bytecode.emit_abc(
		instruction_words,
		isa.op_call,
		call_base,
		argument_operand,
		result_operand
	)
	if not use_target then
		bytecode.emit_ad(
			instruction_words,
			isa.op_mov,
			target,
			call_base
		)
	end
	state.free_register = temporary_base
	return target
end

-- The producer sets the top for an open result; a fixed operand includes
-- the zero-result case. The caller has reserved the last temporary as base.
emit_results = function(state, words, expression, base, operand)
	if expression.kind == syntax.vararg_expression then
		bytecode.emit_ad(words, isa.op_vararg, base, operand)
	else
		emit_call_expression(state, words, expression, base, true, operand)
	end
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

-- A negative operand denotes K[-1-operand], as in the host encoder.
local short_operand<const> = function(state, expression)
	if expression.constant_value ~= nil then
		local index<const> = constant(state, expression.constant_value)
		if index <= isa.max_short_operand then return -1 - index end
	end
end

local emit_table<const> = function(state, words, expression, target, temporary)
	local saved<const> = state.free_register
	local fields<const>, array<const> = expression.fields, expression.array_count
	local count<const> = #fields
	local last<const> = fields[count]
	local open<const> = last and not last.key and last.value.expands_results
	-- A nonempty constructor is not visible to its destination until all RHS fields finish.
	local base = target
	if count > 0 and not (temporary and target >= state.temporary_register_base and target + 1 == saved) then
		base = reserve_register(state)
	end
	local list<const>, hash<const> = open and array < 2 and 2 or array, count - array
	bytecode.emit_abc(words, isa.op_newt, base, list < isa.max_short_operand and list or isa.max_short_operand,
		hash < isa.max_short_operand and hash or isa.max_short_operand)
	local free<const> = state.free_register
	local ordinal = 0
	for i = 1, count do
		local field<const> = fields[i]
		if i == count and open then
			emit_results(state, words, field.value, reserve_register(state), 0)
			bytecode.emit_ad(words, isa.op_setlist, base, array - 1)
		else
			local kind, key
			if not field.key then
				ordinal = ordinal + 1
				kind, key = table_key(state, words, ordinal)
			elseif field.key.constant_value ~= nil then
				kind, key = table_key(state, words, field.key.constant_value)
			else
				kind, key = isa.op_gett, emit_value_register(state, words, field.key)
			end
			local value<const> = short_operand(state, field.value) or emit_value_register(state, words, field.value)
			emit_store(words, base, kind, key, value)
		end
		state.free_register = free
	end
	state.free_register = saved
	if target ~= base then bytecode.emit_ad(words, isa.op_mov, target, base) end
	return target
end

-- BLua32 has VK and KV, not KK. Select one short operand, without
-- reordering evaluation when > and >= reverse the comparison.
local binary_operands<const> = function(state, words, expression)
	local right = short_operand(state, expression.right)
	local left = not right and short_operand(state, expression.left)
	if not left then left = emit_value_register(state, words, expression.left) end
	if not right then right = emit_value_register(state, words, expression.right) end
	local operator<const> = expression.operator
	if operator == syntax.binary_greater or operator == syntax.binary_greater_equal then
		return right, left
	end
	return left, right
end

local emit_comparison_expression<const> = function(
	state,
	instruction_words,
	expression,
	target,
	target_is_temporary
)
	local temporary_base<const> = state.free_register
	local left_register<const>, right_register<const>
		= binary_operands(
			state,
			instruction_words,
			expression
		)
	local result_target = target
	if not target_is_temporary
		and (left_register == target or right_register == target) then
		result_target = reserve_register(state)
	end
	local operator<const> = expression.operator
	bytecode.emit_ad(instruction_words, isa.op_kbool, result_target, 0)
	bytecode.emit_compare(
		instruction_words,
		opcode_by_comparison_operator[operator],
		operator == syntax.binary_not_equal and 0 or 1,
		left_register,
		right_register
	)
	bytecode.emit_ad(instruction_words, isa.op_kbool, result_target, 1)
	if result_target ~= target then
		bytecode.emit_ad(
			instruction_words,
			isa.op_mov,
			target,
			result_target
		)
	end
	state.free_register = temporary_base
	return target
end

local emit_binary_expression<const> = function(
	state,
	instruction_words,
	expression,
	target,
	target_is_temporary
)
	local operator<const> = expression.operator
	if operator == syntax.binary_concat then
		local base<const> = state.free_register
		local node = expression
		while true do
			local pair<const> = node.kind == syntax.binary_expression and node.operator == syntax.binary_concat
			local slot<const> = reserve_register(state)
			local part<const> = emit_value(state, instruction_words, pair and node.left or node, slot, true)
			if part ~= slot then bytecode.emit_ad(instruction_words, isa.op_mov, slot, part) end
			if not pair then break end
			node = node.right
		end
		bytecode.emit_abc(instruction_words, isa.op_concatn, target, base, state.free_register - base)
		state.free_register = base
		return target
	end
	if operator == syntax.binary_and or operator == syntax.binary_or then
		return emit_logical_expression(
			state,
			instruction_words,
			expression,
			target,
			target_is_temporary
		)
	end
	local opcode<const> = opcode_by_binary_operator[operator]
	if opcode == nil then
		return emit_comparison_expression(
			state,
			instruction_words,
			expression,
			target,
			target_is_temporary
		)
	end
	local temporary_base<const> = state.free_register
	local left<const>, right<const> = binary_operands(state, instruction_words, expression)
	bytecode.emit_binary(instruction_words, opcode, target, left, right, isa.arithmetic_kind_stride)
	state.free_register = temporary_base
	return target
end

emit_value = function(
	state,
	instruction_words,
	expression,
	target,
	target_is_temporary
)
	local kind<const> = expression.kind
	if kind == syntax.table_expression then return emit_table(state, instruction_words, expression, target, target_is_temporary) end
	if kind == syntax.vararg_expression then
		bytecode.emit_ad(instruction_words, isa.op_vararg, target, 1 + isa.fixed_value_count_bias)
		return target
	end
	if kind == syntax.identifier_expression
		or kind == syntax.member_expression
		or kind == syntax.index_expression then
		return emit_path(
			state,
			instruction_words,
			expression,
			target,
			target_is_temporary
		)
	end
	if kind == syntax.binary_expression then
		return emit_binary_expression(
			state,
			instruction_words,
			expression,
			target,
			target_is_temporary
		)
	end
	if kind == syntax.function_expression then
		local pool<const> = state.program.const_pool
		local slot<const> = #pool + 1
		pool[slot] = false -- Relocated to the child record by the linker.
		expression.address_slot = slot
		bytecode.emit_ad(instruction_words, isa.op_closure, target, slot - 1 - state.constant_base)
		return target
	end
	if kind == syntax.call_expression then
		return emit_call_expression(
			state,
			instruction_words,
			expression,
			target,
			target_is_temporary,
			1 + isa.fixed_value_count_bias
		)
	end
	if kind == syntax.unary_expression
		and expression.constant_value == nil then
		local operand_register<const> = emit_value(
			state,
			instruction_words,
			expression.operand,
			target,
			target_is_temporary
		)
		bytecode.emit_ad(
			instruction_words,
			opcode_by_unary_operator[expression.operator],
			target,
			operand_register
		)
		return target
	end
	if kind == syntax.nil_literal_expression then
		bytecode.emit_ad(instruction_words, isa.op_loadnil, target, 1)
		return target
	end
	if kind == syntax.boolean_literal_expression then
		bytecode.emit_ad(
			instruction_words,
			isa.op_kbool,
			target,
			expression.value and 1 or 0
		)
		return target
	end
	local value<const> = expression.constant_value
	if number_type(value) == 'integer' and value >= isa.min_signed_d and value <= isa.max_signed_d then
		bytecode.emit_ad(instruction_words, isa.op_ksmi, target, value)
	else
		bytecode.emit_ad(instruction_words, isa.op_loadk, target, constant(state, value))
	end
	return target
end

emit_value_register = function(state, instruction_words, expression)
	if expression.kind == syntax.identifier_expression
		and expression.environment_key == nil and expression.global_key == nil and expression.external_binding == nil then
		local upvalue<const> = expression.upvalue
		if upvalue == nil then
			return identifier_register(state, expression)
		end
		if upvalue.binding.is_const
		and (upvalue.direct_use_count > 1 or upvalue.used_in_loop) then
			return state.immutable_upvalue_register_by_index[
				upvalue.upvalue_index
			]
		end
	end
	local target<const> = reserve_register(state)
	return emit_value(state, instruction_words, expression, target, true)
end

-- Lua's expression-list adjustment: only the last unparenthesized call or
-- vararg can supply more than one result. Unused expressions still execute.
local emit_adjusted<const> = function(state, words, expressions, wanted, base)
	local temporaries<const> = base == state.free_register
	local supplied = 0
	for i = 1, #expressions do
		local exp<const> = expressions[i]
		local target<const> = base + supplied
		if i == #expressions and exp.expands_results then
			local count<const> = wanted - supplied
			if not temporaries and exp.kind == syntax.vararg_expression then
				-- VARARG writes only its fixed destination window, unlike CALL's scratch frame.
				if count > 0 then bytecode.emit_ad(words, isa.op_vararg, target, count + isa.fixed_value_count_bias) end
			else
				local result<const> = reserve_register(state)
				emit_results(state, words, exp, result, count + isa.fixed_value_count_bias)
				for j = 2, count do reserve_register(state) end
				if result ~= target then
					for j = 0, count - 1 do bytecode.emit_ad(words, isa.op_mov, target + j, result + j) end
				end
			end
			supplied = wanted
		elseif supplied < wanted then
			if temporaries then reserve_register(state) end
			emit_into(state, words, exp, target, temporaries)
			supplied = supplied + 1
		else
			local discard<const> = reserve_register(state)
			if exp.kind == syntax.call_expression and exp.word_move == nil then
				emit_call_expression(state, words, exp, discard, true, isa.fixed_value_count_bias)
			else
				emit_value(state, words, exp, discard, true)
			end
			state.free_register = discard
		end
	end
	local missing<const> = wanted - supplied
	if missing > 0 then
		if temporaries then
			for i = 1, missing do reserve_register(state) end
		end
		bytecode.emit_ad(words, isa.op_loadnil, base + supplied, missing)
	end
end

local emit_assignment<const> = function(state, words, statement)
	local targets<const>, exprs<const> = statement.targets, statement.expressions
	local n<const> = #targets
	local first<const> = targets[1]
	if n == 1 and #exprs == 1 and first.binding then
		emit_into(state, words, exprs[1], identifier_register(state, first), false)
		return
	end
	-- Evaluate indexed destinations before RHS expressions. Rename a borrowed
	-- local only when a later destination will overwrite it (lj_parse:assign_hazard).
	for i = 1, n do
		local t<const> = targets[i]
		if t.base then
			t.table_register = emit_value_register(state, words, t.base)
			if t.kind == syntax.index_expression and t.key_value == nil then
				t.key_register = emit_value_register(state, words, t.index)
			end
		elseif t.binding and i > 1 then
			local reg<const> = identifier_register(state, t)
			local old
			for j = 1, i - 1 do
				local lhs<const> = targets[j]
				if lhs.table_register == reg or lhs.key_register == reg then
					if old == nil then
						old = reserve_register(state)
						bytecode.emit_ad(words, isa.op_mov, old, reg)
					end
					if lhs.table_register == reg then lhs.table_register = old end
					if lhs.key_register == reg then lhs.key_register = old end
				end
			end
		end
	end
	local values
	if n == 1 and #exprs == 1 then
		values = (first.base or first.environment_key) and short_operand(state, exprs[1])
			or emit_value_register(state, words, exprs[1])
	else
		values = state.free_register
		emit_adjusted(state, words, exprs, n, values)
	end
	-- A global declaration's initialization (lparser.c initglobal) faults unless
	-- the global is still nil, checked name by name as it stores, last name first.
	local checks<const> = statement.checks
	for i = n, 1, -1 do
		local t<const>, value<const> = targets[i], values + i - 1
		if checks ~= nil then
			local free<const> = state.free_register
			bytecode.emit_ad(words, isa.op_errnnil, emit_value_register(state, words, checks[i]), 0)
			state.free_register = free
		end
		if t.binding then
			bytecode.emit_ad(words, isa.op_mov, identifier_register(state, t), value)
		elseif t.upvalue then
			bytecode.emit_ad(words, isa.op_setup, value, t.upvalue.upvalue_index)
		elseif t.global_key ~= nil or t.external_binding ~= nil then
			local base<const> = reserve_register(state)
			emit_accessor(state, words, t, base, true)
			bytecode.emit_ad(words, isa.op_mov, reserve_register(state), value)
			bytecode.emit_abc(words, isa.op_call, base, 2 + isa.fixed_value_count_bias, isa.fixed_value_count_bias)
			state.free_register = base
		else
			local free<const> = state.free_register
			local base = t.table_register
			if t.environment_key ~= nil then
				base = reserve_register(state)
				bytecode.emit_ad(words, isa.op_loadk, base, constant(state, state.program.environment))
			end
			local kind, key = isa.op_gett, t.key_register
			if key == nil then kind, key = table_key(state, words, t.environment_key or t.key_value) end
			emit_store(words, base, kind, key, value)
			state.free_register = free
		end
	end
end

local emit_return<const> = function(state, words, base, results)
	if state.function_expression.semantic_state.needs_close then
		bytecode.emit_jump(words, isa.op_jmp, 1, 0)
	end
	bytecode.emit_ad(words, isa.op_ret, base, results)
end

local emit_return_statement<const> = function(state, words, statement)
	local base<const> = state.free_register
	local expressions<const> = statement.expressions
	for i = 1, #expressions do
		local target<const> = reserve_register(state)
		local exp<const> = expressions[i]
		if i == #expressions and exp.expands_results then
			emit_results(state, words, exp, target, 0)
			emit_return(state, words, base, 0)
			return
		end
		emit_into(state, words, exp, target, true)
	end
	emit_return(state, words, base, #expressions + isa.fixed_value_count_bias)
end

local emit_statement
local emit_block

local patch_jumps<const> = function(instruction_words, jumps)
	local target_index<const> = #instruction_words + 1
	for index = 1, #jumps do
		local jump_index<const> = jumps[index]
		bytecode.patch_branch(
			instruction_words,
			jump_index,
			target_index - jump_index - 1
		)
	end
end

local emit_condition_jumps
emit_condition_jumps = function(
	state,
	instruction_words,
	expression,
	jump_on_truthy,
	jumps
)
	local kind<const> = expression.kind
	if kind == syntax.unary_expression
		and expression.operator == syntax.unary_not then
		emit_condition_jumps(
			state,
			instruction_words,
			expression.operand,
			not jump_on_truthy,
			jumps
		)
		return
	end
	if kind == syntax.binary_expression then
		local operator<const> = expression.operator
		if operator == syntax.binary_and then
			if jump_on_truthy then
				local false_jumps<const> = {}
				emit_condition_jumps(
					state,
					instruction_words,
					expression.left,
					false,
					false_jumps
				)
				emit_condition_jumps(
					state,
					instruction_words,
					expression.right,
					true,
					jumps
				)
				patch_jumps(instruction_words, false_jumps)
				return
			end
			emit_condition_jumps(
				state,
				instruction_words,
				expression.left,
				false,
				jumps
			)
			emit_condition_jumps(
				state,
				instruction_words,
				expression.right,
				false,
				jumps
			)
			return
		end
		if operator == syntax.binary_or then
			if jump_on_truthy then
				emit_condition_jumps(
					state,
					instruction_words,
					expression.left,
					true,
					jumps
				)
				emit_condition_jumps(
					state,
					instruction_words,
					expression.right,
					true,
					jumps
				)
				return
			end
			local true_jumps<const> = {}
			emit_condition_jumps(
				state,
				instruction_words,
				expression.left,
				true,
				true_jumps
			)
			emit_condition_jumps(
				state,
				instruction_words,
				expression.right,
				false,
				jumps
			)
			patch_jumps(instruction_words, true_jumps)
			return
		end
		local comparison_opcode<const> = opcode_by_comparison_operator[operator]
		if comparison_opcode ~= nil then
			local temporary_base<const> = state.free_register
			local left_register<const>, right_register<const>
				= binary_operands(
					state,
					instruction_words,
					expression
				)
			local expected_result = jump_on_truthy
			if operator == syntax.binary_not_equal then
				expected_result = not expected_result
			end
			bytecode.emit_compare(
				instruction_words,
				comparison_opcode,
				expected_result and 1 or 0,
				left_register,
				right_register
			)
			jumps[#jumps + 1] = bytecode.emit_jump(
				instruction_words,
				isa.op_jmp,
				0,
				0
			)
			state.free_register = temporary_base
			return
		end
	end
	local temporary_base<const> = state.free_register
	local condition_register<const> = reserve_register(state)
	local value_register<const> = emit_value(
		state,
		instruction_words,
		expression,
		condition_register,
		true
	)
	if value_register ~= condition_register then
		bytecode.emit_ad(
			instruction_words,
			isa.op_mov,
			condition_register,
			value_register
		)
	end
	jumps[#jumps + 1] = bytecode.emit_jump(
		instruction_words,
		jump_on_truthy and isa.op_jmpif or isa.op_jmpifnot,
		condition_register,
		0
	)
	state.free_register = temporary_base
end

local emit_if_statement<const> = function(state, instruction_words, statement, break_level)
	local end_jumps<const> = {}
	local clauses<const> = statement.clauses
	for index = 1, #clauses do
		local clause<const> = clauses[index]
		local next_clause_jumps
		if clause.condition ~= nil then
			next_clause_jumps = {}
			emit_condition_jumps(state, instruction_words, clause.condition, false, next_clause_jumps)
		end
		local close<const> = emit_block(state, instruction_words, clause.block, break_level)
		if index < #clauses then
			end_jumps[#end_jumps + 1] = bytecode.emit_jump(instruction_words, isa.op_jmp, close, 0)
		elseif close ~= 0 then
			bytecode.emit_jump(instruction_words, isa.op_jmp, close, 0)
		end
		if next_clause_jumps then patch_jumps(instruction_words, next_clause_jumps) end
	end
	patch_jumps(instruction_words, end_jumps)
end

local emit_while_statement<const> = function(state, instruction_words, statement)
	local loop_start<const> = #instruction_words + 1
	local exit_jumps<const> = {}
	emit_condition_jumps(
		state,
		instruction_words,
		statement.condition,
		false,
		exit_jumps
	)
	local break_jumps<const> = {}
	local loop_stack<const> = state.loop_stack
	loop_stack[#loop_stack + 1] = break_jumps
	local close<const> = emit_block(state, instruction_words, statement.block)
	loop_stack[#loop_stack] = nil
	local back_jump<const> = bytecode.emit_jump(
		instruction_words,
		isa.op_jmp,
		close,
		0
	)
	bytecode.patch_branch(
		instruction_words,
		back_jump,
		loop_start - back_jump - 1
	)
	patch_jumps(instruction_words, exit_jumps)
	patch_jumps(instruction_words, break_jumps)
end

local emit_numeric_for_statement<const> = function(
	state,
	instruction_words,
	statement
)
	local index_register<const> = identifier_register(state, statement.variable)
	local limit_register<const> = state.local_register_base
		+ statement.limit_local_slot
	local step_register<const> = state.local_register_base
		+ statement.step_local_slot
	local start_register<const> = emit_value(
		state,
		instruction_words,
		statement.start_expression,
		index_register,
		true
	)
	if start_register ~= index_register then
		bytecode.emit_ad(
			instruction_words,
			isa.op_mov,
			index_register,
			start_register
		)
	end
	local limit_value_register<const> = emit_value(
		state,
		instruction_words,
		statement.limit_expression,
		limit_register,
		true
	)
	if limit_value_register ~= limit_register then
		bytecode.emit_ad(
			instruction_words,
			isa.op_mov,
			limit_register,
			limit_value_register
		)
	end
	local step_expression<const> = statement.step_expression
	if step_expression == nil then
		bytecode.emit_ad(
			instruction_words,
			isa.op_ksmi,
			step_register,
			1
		)
	else
		local step_value_register<const> = emit_value(
			state,
			instruction_words,
			step_expression,
			step_register,
			true
		)
		if step_value_register ~= step_register then
			bytecode.emit_ad(
				instruction_words,
				isa.op_mov,
				step_register,
				step_value_register
			)
		end
	end

	local prepare<const> = bytecode.emit_jump(instruction_words, isa.op_forprep, index_register, 0)
	local body<const> = #instruction_words + 1
	local break_jumps<const> = {}
	local loop_stack<const> = state.loop_stack
	loop_stack[#loop_stack + 1] = break_jumps
	local close<const> = emit_block(state, instruction_words, statement.block)
	loop_stack[#loop_stack] = nil
	-- A captured index still contains this iteration's value, not the next one.
	if close ~= 0 then bytecode.emit_jump(instruction_words, isa.op_jmp, close, 0) end
	local back<const> = bytecode.emit_jump(instruction_words, isa.op_forloop, index_register, 0)
	bytecode.patch_branch(instruction_words, back, body - back - 1)
	bytecode.patch_branch(instruction_words, prepare, #instruction_words - prepare)
	patch_jumps(instruction_words, break_jumps)
end

local emit_generic_for_statement<const> = function(state, words, statement)
	local control<const> = state.local_register_base + statement.base_slot + 3
	emit_adjusted(state, words, statement.expressions, 4, control - 3)
	state.free_register = state.temporary_register_base
	local prepare<const> = bytecode.emit_jump(words, isa.op_isnext, control, 0)
	local body<const> = #words + 1
	-- The closing value sits below the control.
	local close<const> = statement.has_closing and control
	local breaks<const>, loops<const> = {}, state.loop_stack
	loops[#loops + 1] = breaks
	local body_close<const> = emit_block(state, words, statement.block, close)
	loops[#loops] = nil
	if body_close ~= 0 then bytecode.emit_jump(words, isa.op_jmp, body_close, 0) end
	bytecode.patch_branch(words, prepare, #words - prepare)
	bytecode.emit_abc(words, isa.op_itern, control, 2 + isa.fixed_value_count_bias, #statement.names + isa.fixed_value_count_bias)
	local back<const> = bytecode.emit_jump(words, isa.op_iterl, control, 0)
	bytecode.patch_branch(words, back, body - back - 1)
	if close then bytecode.emit_jump(words, isa.op_jmp, close, 0) end
	patch_jumps(words, breaks)
end

local emit_break_statement<const> = function(state, instruction_words, break_level)
	local loop_stack<const> = state.loop_stack
	local break_jumps<const> = loop_stack[#loop_stack]
	break_jumps[#break_jumps + 1] = bytecode.emit_jump(
		instruction_words,
		isa.op_jmp,
		break_level or 0,
		0
	)
end

emit_statement = function(state, instruction_words, statement, break_level)
	local kind<const> = statement.kind
	if kind == syntax.assignment_statement then
		emit_assignment(state, instruction_words, statement)
	elseif kind == syntax.call_statement then
		local target<const> = reserve_register(state)
		emit_call_expression(
			state,
			instruction_words,
			statement.expression,
			target,
			true,
			isa.fixed_value_count_bias
		)
	elseif kind == syntax.global_statement then
		if statement.checks ~= nil then emit_assignment(state, instruction_words, statement) end
	elseif kind == syntax.local_statement then
		emit_adjusted(state, instruction_words, statement.expressions, #statement.names, identifier_register(state, statement.names[1]))
		-- lparser.c checktoclose: the variable is marked once all values are in place.
		if statement.closing ~= nil then
			bytecode.emit_ad(instruction_words, isa.op_tbc, identifier_register(state, statement.closing), 0)
		end
	elseif kind == syntax.block then
		local close<const> = emit_block(state, instruction_words, statement, break_level)
		if close ~= 0 then bytecode.emit_jump(instruction_words, isa.op_jmp, close, 0) end
	elseif kind == syntax.if_statement then
		emit_if_statement(state, instruction_words, statement, break_level)
	elseif kind == syntax.while_statement then
		emit_while_statement(state, instruction_words, statement)
	elseif kind == syntax.generic_for_statement then
		emit_generic_for_statement(state, instruction_words, statement)
	elseif kind == syntax.numeric_for_statement then
		emit_numeric_for_statement(state, instruction_words, statement)
	elseif kind == syntax.break_statement then
		emit_break_statement(state, instruction_words, break_level)
	else
		emit_return_statement(state, instruction_words, statement)
	end
end

emit_block = function(state, instruction_words, block, break_level)
	local slot<const> = block.first_capture_slot
	local close<const> = slot and (1 + state.local_register_base + slot)
	local statements<const> = block.statements
	for index = 1, #statements do
		emit_statement(state, instruction_words, statements[index], break_level or close)
		state.free_register = state.temporary_register_base
	end
	return close or 0
end

local compile_function<const> = function(state)
	local parameter_count<const> = state.parameter_count
	local instruction_words<const> = {}
	local semantic_state<const> = state.function_expression.semantic_state
	local upvalues<const> = semantic_state.upvalues
	local fixed_register_count = parameter_count
	for index = 1, #upvalues do
		local upvalue<const> = upvalues[index]
		if upvalue.binding.is_const
		and (upvalue.direct_use_count > 1 or upvalue.used_in_loop) then
			state.immutable_upvalue_register_by_index[
				upvalue.upvalue_index
			] = fixed_register_count
			fixed_register_count = fixed_register_count + 1
		end
	end
	state.local_register_base = fixed_register_count
	local first_temporary_register<const> = state.local_register_base + state.local_count
	state.temporary_register_base = first_temporary_register
	state.free_register = first_temporary_register
	state.max_stack = first_temporary_register
	state.loop_stack = {}
	for index = 1, #upvalues do
		local upvalue<const> = upvalues[index]
		if upvalue.binding.is_const
		and (upvalue.direct_use_count > 1 or upvalue.used_in_loop) then
			local register<const> = state.immutable_upvalue_register_by_index[
				upvalue.upvalue_index
			]
			bytecode.emit_ad(
				instruction_words,
				op_getup,
				register,
				upvalue.upvalue_index
			)
		end
	end
	local statements<const> = state.function_expression.body.statements
	emit_block(state, instruction_words, state.function_expression.body)
	if #statements == 0
		or statements[#statements].kind ~= syntax.return_statement then
		local return_register<const> = reserve_register(state)
		emit_return(state, instruction_words, return_register, isa.fixed_value_count_bias)
	end

	return {
		instruction_words = instruction_words,
		address_slot = state.function_expression.address_slot,
		constant_base = state.constant_base,
		constant_count = #state.program.const_pool - state.constant_base,
		parameter_count = parameter_count, vararg = state.function_expression.vararg,
		max_stack = state.max_stack,
		upvalue_records = state.upvalue_records,
	}
end

local binding_register<const> = function(state, binding)
	if binding.kind == 'parameter' then
		return binding.register
	end
	return state.local_register_base + binding.slot
end

local build_upvalue_records<const> = function(state)
	local records<const> = {}
	local semantic_state<const> = state.function_expression.semantic_state
	local parent<const> = state.parent
	local upvalues<const> = semantic_state.upvalues
	for index = 1, #upvalues do
		local upvalue<const> = upvalues[index]
		if upvalue.in_stack then
			records[index] = {
				in_stack = true,
				immutable = not upvalue.binding.written,
				index = binding_register(parent, upvalue.index),
			}
		else
			records[index] = {
				in_stack = false,
				index = upvalue.index,
			}
		end
	end
	state.owner_upvalue_index = #records
	records[#records + 1] = { in_stack = false, index = parent.owner_upvalue_index }
	state.upvalue_records = records
end

local compile_tree
compile_tree = function(program, expression, parent)
	local state<const> = {
		program = program,
		function_expression = expression,
		parameter_count = #expression.parameters,
		local_count = expression.local_count,
		parent = parent,
		constant_base = #program.const_pool,
		constants = {},
		immutable_upvalue_register_by_index = {},
	}
	if parent then
		build_upvalue_records(state)
	else
		state.owner_upvalue_index = 0
		state.upvalue_records = {
			{ in_stack = true, immutable = true, index = program.root_const_pool_register },
		}
	end
	local proto<const> = compile_function(state)
	if proto.max_stack > isa.max_function_slots then
		error('[load:' .. program.chunk_name .. '] function or expression needs too many registers')
	end
	if proto.constant_count > isa.max_d + 1 then
		error('[load:' .. program.chunk_name .. '] function has too many constants')
	end
	local protos<const> = program.protos
	protos[#protos + 1] = proto
	local children<const> = expression.semantic_state.children
	for index = 1, #children do compile_tree(program, children[index], state) end
end

function compiler.compile(chunk, chunk_name, root_const_pool_register, environment, external_scope)
	local root<const> = semantic.bind(chunk, chunk_name, environment ~= nil, external_scope and external_scope.names)
	local program<const> = {
		protos = {},
		const_pool = {},
		chunk_name = chunk_name,
		root_const_pool_register = root_const_pool_register,
		environment = environment,
		external_scope = external_scope,
	}
	compile_tree(program, root, nil)
	return program
end

return compiler
