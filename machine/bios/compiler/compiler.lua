module<const>
local codegen<const> = require('compiler/codegen')
local bytecode<const> = require('compiler/bytecode')
local isa<const> = require('bmsx/blua32')
local semantic<const> = require('compiler/semantic')
local syntax<const> = require('compiler/syntax')

local compiler<const> = {}

-- Boot-only registers are cleared after firmware initialization. Retain the
-- primitives, not the mutable public getglobal/setglobal bindings.
local getglobal<const> = __bmsx_getglobal
local setglobal<const> = __bmsx_setglobal

local emit_abc<const> = bytecode.emit_abc
local emit_ad<const> = bytecode.emit_ad
local emit_jump<const> = bytecode.emit_jump
local load_value<const> = codegen.load_value
local reserve_register<const> = codegen.reserve_register
local table_key<const> = codegen.table_key
local emit_store<const> = codegen.emit_store

local opcode_by_binary_operator<const> = {
	[syntax.binary_add] = isa.op_addvv,
	[syntax.binary_subtract] = isa.op_subvv,
	[syntax.binary_multiply] = isa.op_mulvv,
	[syntax.binary_divide] = isa.op_divvv,
	[syntax.binary_floor_divide] = isa.op_idivvv,
	[syntax.binary_modulus] = isa.op_modvv,
	[syntax.binary_bitwise_and] = isa.op_band,
	[syntax.binary_shift_left] = isa.op_shl,
	[syntax.binary_shift_right] = isa.op_shr,
	[syntax.binary_arithmetic_shift_left] = isa.op_sal,
	[syntax.binary_arithmetic_shift_right] = isa.op_sar,
}

-- A shift by an integer constant 0..31 and a floor division by an integer
-- constant 2^C name C as a literal.
local literal_opcode_by_binary_operator<const> = {
	[syntax.binary_floor_divide] = isa.op_idivp2,
	[syntax.binary_shift_left] = isa.op_shli,
	[syntax.binary_shift_right] = isa.op_shri,
	[syntax.binary_arithmetic_shift_left] = isa.op_sali,
	[syntax.binary_arithmetic_shift_right] = isa.op_sari,
}

local comparison_operators<const> = {
	[syntax.binary_equal] = true,
	[syntax.binary_not_equal] = true,
	[syntax.binary_less] = true,
	[syntax.binary_less_equal] = true,
	[syntax.binary_greater] = true,
	[syntax.binary_greater_equal] = true,
}

local opcode_by_unary_operator<const> = {
	[syntax.unary_negate] = isa.op_unm,
	[syntax.unary_not] = isa.op_not,
	[syntax.unary_length] = isa.op_len,
}

local binding_register<const> = function(state, binding)
	return binding.register or state.local_register_base + binding.slot
end

-- nil, false and true are literals without a constant_value.
local is_literal<const> = function(expression)
	local kind<const> = expression.kind
	return expression.constant_value ~= nil
		or kind == syntax.nil_literal_expression
		or kind == syntax.boolean_literal_expression
end

local literal_value<const> = function(expression)
	if expression.kind == syntax.boolean_literal_expression then return expression.value end
	return expression.constant_value
end

-- The accessor and the location it reads or writes, as the first two slots of a call.
local emit_accessor<const> = function(state, words, path, base, writing)
	local accessor, key
	if path.global_key ~= nil then
		accessor, key = writing and setglobal or getglobal, path.global_key
	else
		local scope<const> = state.program.external_scope
		accessor, key = writing and scope.write or scope.read, path.external_binding
	end
	load_value(state, words, base, accessor)
	load_value(state, words, reserve_register(state), key)
end

local emit_value
local emit_value_register
local emit_results
local emit_path
local compile_function

-- An expression may borrow a local or capture. List consumers need the
-- actual value in their consecutive result slots before evaluating the next one.
local emit_into<const> = function(state, words, expression, target, temporary)
	local source<const> = emit_value(state, words, expression, target, temporary)
	if source ~= target then emit_ad(words, isa.op_mov, target, source) end
end

-- Temporary destinations may be reused while their operands are evaluated.
-- Fixed destinations remain readable until the expression's final write.
-- A single-use immutable capture loads into that destination directly; reused
-- or loop-carried captures retain one fixed register for the function call.
emit_path = function(state, words, expression, target, target_is_temporary)
	if expression.kind == syntax.identifier_expression then
		if expression.environment_key ~= nil then
			local free<const> = state.free_register
			load_value(state, words, target, state.program.environment)
			local op<const>, key<const> = table_key(state, words, expression.environment_key)
			emit_abc(words, op, target, target, key)
			state.free_register = free
			return target
		end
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
		emit_accessor(state, words, expression, call_base, false)
		emit_abc(words, isa.op_call, call_base, 2, 2)
		if not use_target then
			emit_ad(words, isa.op_mov, target, call_base)
		end
		state.free_register = temporary_base
		return target
	end
	local temporary_base<const> = state.free_register
	local base_register
	if target_is_temporary then
		base_register = emit_value(state, words, expression.base, target, true)
	else
		base_register = emit_value_register(state, words, expression.base)
	end
	if expression.kind == syntax.index_expression and expression.key_value == nil then
		local index_register
		if base_register == target then
			index_register = emit_value_register(state, words, expression.index)
		else
			index_register = emit_value(state, words, expression.index, target, target_is_temporary)
		end
		emit_abc(words, isa.op_tgetv, target, base_register, index_register)
		state.free_register = temporary_base
		return target
	end
	local op<const>, key<const> = table_key(state, words, expression.key_value)
	emit_abc(words, op, target, base_register, key)
	state.free_register = temporary_base
	return target
end

-- lj_parse.c bcemit_branch and jmp_patchtestreg: the test copies the left
-- value into the destination on the edge it takes (ISTC, ISFC), or only tests
-- it when it is already there. The right operand then writes the destination.
local emit_logical_expression<const> = function(state, words, expression, target, target_is_temporary)
	local temporary_base<const> = state.free_register
	local scratch = target
	if not target_is_temporary then
		scratch = reserve_register(state)
	end
	local left_register<const> = emit_value(state, words, expression.left, scratch, true)
	local conjunction<const> = expression.operator == syntax.binary_and
	if left_register ~= target then
		emit_ad(words, conjunction and isa.op_isfc or isa.op_istc, target, left_register)
	else
		emit_ad(words, conjunction and isa.op_isf or isa.op_ist, 0, target)
	end
	local jump_index<const> = emit_jump(words, isa.op_jmp, 0, 0)
	state.free_register = temporary_base
	emit_into(state, words, expression.right, target, target_is_temporary)
	bytecode.patch_branch(words, jump_index, #words - jump_index)
	state.free_register = temporary_base
	return target
end

-- CALL A,B,C: B results + 1 (0: MULTRES), C arguments + 1. CALLM adds the
-- MULTRES values to C fixed arguments. CALLT and CALLMT keep the count in D.
local emit_call_expression<const> = function(state, words, expression, target, target_is_temporary, result_operand)
	local temporary_base<const> = state.free_register
	local use_target<const> = target_is_temporary
		and target >= state.temporary_register_base
		and target + 1 == temporary_base
	local call_base = target
	if not use_target then
		call_base = reserve_register(state)
	end
	local method_name<const> = expression.method_name
	local arguments<const> = expression.arguments
	local argument_count<const> = #arguments
	local fixed_count = argument_count
	if method_name ~= nil then
		-- lj_parse.c bcemit_method: the receiver is the first argument.
		local self_register<const> = reserve_register(state)
		emit_into(state, words, expression.callee, self_register, true)
		local op<const>, key<const> = table_key(state, words, method_name)
		emit_abc(words, op, call_base, self_register, key)
		state.free_register = self_register + 1
		fixed_count = fixed_count + 1
	else
		emit_into(state, words, expression.callee, call_base, true)
	end
	local open = false
	for index = 1, argument_count do
		local argument_target<const> = reserve_register(state)
		local argument<const> = arguments[index]
		if index == argument_count and argument.expands_results then
			emit_results(state, words, argument, argument_target, 0)
			open = true
			fixed_count = fixed_count - 1
		else
			emit_into(state, words, argument, argument_target, true)
		end
	end
	if expression.tail then
		if state.function_expression.semantic_state.needs_close then
			emit_jump(words, isa.op_uclo, 0, 0)
		end
		if open then
			emit_ad(words, isa.op_callmt, call_base, fixed_count)
		else
			emit_ad(words, isa.op_callt, call_base, fixed_count + 1)
		end
	elseif open then
		emit_abc(words, isa.op_callm, call_base, result_operand, fixed_count)
	else
		emit_abc(words, isa.op_call, call_base, result_operand, fixed_count + 1)
	end
	if not use_target then
		emit_ad(words, isa.op_mov, target, call_base)
	end
	state.free_register = temporary_base
	return target
end

-- The operand is the result count + 1; 0 leaves the count in MULTRES. The
-- caller has reserved the last temporary as base.
emit_results = function(state, words, expression, base, operand)
	if expression.kind == syntax.vararg_expression then
		emit_abc(words, isa.op_varg, base, operand, state.parameter_count)
	else
		emit_call_expression(state, words, expression, base, true, operand)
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
	codegen.emit_table_new(words, base, open and array < 2 and 2 or array, count - array)
	local free<const> = state.free_register
	local ordinal = 0
	for i = 1, count do
		local field<const> = fields[i]
		if i == count and open then
			-- TSETM A,D: the MULTRES values from A go into table A-1 from array index kn(D).
			emit_results(state, words, field.value, reserve_register(state), 0)
			emit_ad(words, isa.op_tsetm, base + 1, codegen.number_constant(state, array))
		else
			local kind, key
			if not field.key then
				ordinal = ordinal + 1
				kind, key = table_key(state, words, ordinal)
			elseif field.key.constant_value ~= nil then
				kind, key = table_key(state, words, field.key.constant_value)
			else
				kind, key = isa.op_tgetv, emit_value_register(state, words, field.key)
			end
			emit_store(words, base, kind, key, emit_value_register(state, words, field.value))
		end
		state.free_register = free
	end
	state.free_register = saved
	if target ~= base then emit_ad(words, isa.op_mov, target, base) end
	return target
end

-- lj_parse.c bcemit_comp: the comparison that holds when the expression
-- equals expected, its operands evaluated. > and >= swap the operands of <
-- and <=; each negated comparison directly follows its opcode.
local comparison<const> = function(state, words, expression, expected)
	local operator<const> = expression.operator
	local left, right = expression.left, expression.right
	local negated = expected and 0 or 1
	if operator == syntax.binary_equal or operator == syntax.binary_not_equal then
		if operator == syntax.binary_not_equal then negated = 1 - negated end
		if is_literal(left) and not is_literal(right) then left, right = right, left end
		local register<const> = emit_value_register(state, words, left)
		if is_literal(right) then
			local op<const>, constant<const> = codegen.equal_constant(state, negated, literal_value(right))
			return op, register, constant
		end
		return isa.op_iseqv + negated, register, emit_value_register(state, words, right)
	end
	local a, d = emit_value_register(state, words, left), emit_value_register(state, words, right)
	if operator == syntax.binary_greater or operator == syntax.binary_greater_equal then a, d = d, a end
	local strict<const> = operator == syntax.binary_less or operator == syntax.binary_greater
	return (strict and isa.op_islt or isa.op_isle) + negated, a, d
end

local emit_comparison_expression<const> = function(state, words, expression, target, target_is_temporary)
	local temporary_base<const> = state.free_register
	local op<const>, a<const>, d<const> = comparison(state, words, expression, true)
	-- d may be a constant index; a spare register then costs one MOV.
	local result_target = target
	if not target_is_temporary and (a == target or d == target) then
		result_target = reserve_register(state)
	end
	codegen.emit_comparison_value(words, result_target, op, a, d)
	if result_target ~= target then
		emit_ad(words, isa.op_mov, target, result_target)
	end
	state.free_register = temporary_base
	return target
end

local emit_binary_expression<const> = function(state, words, expression, target, target_is_temporary)
	local operator<const> = expression.operator
	if operator == syntax.binary_concat then
		-- CAT A,B,C concatenates the range B..C.
		local base<const> = state.free_register
		local node = expression
		while true do
			local pair<const> = node.kind == syntax.binary_expression and node.operator == syntax.binary_concat
			local slot<const> = reserve_register(state)
			emit_into(state, words, pair and node.left or node, slot, true)
			if not pair then break end
			node = node.right
		end
		emit_abc(words, isa.op_cat, target, base, state.free_register - 1)
		state.free_register = base
		return target
	end
	if operator == syntax.binary_and or operator == syntax.binary_or then
		return emit_logical_expression(state, words, expression, target, target_is_temporary)
	end
	if comparison_operators[operator] then
		return emit_comparison_expression(state, words, expression, target, target_is_temporary)
	end
	local temporary_base<const> = state.free_register
	local literal_opcode<const> = literal_opcode_by_binary_operator[operator]
	local count<const> = literal_opcode
		and codegen.literal_count(expression.right.constant_value, literal_opcode == isa.op_idivp2)
	if count then
		emit_abc(words, literal_opcode, target, emit_value_register(state, words, expression.left), count)
		state.free_register = temporary_base
		return target
	end
	local opcode<const> = opcode_by_binary_operator[operator]
	-- One number constant selects VN or NV of ADD..IDIV; the others have only the VV form.
	local constant_forms<const> = opcode < isa.op_pow
	local right = constant_forms and codegen.number_operand(state, expression.right.constant_value)
	local left = not right and constant_forms and codegen.number_operand(state, expression.left.constant_value)
	if not left then left = emit_value_register(state, words, expression.left) end
	if not right then right = emit_value_register(state, words, expression.right) end
	codegen.emit_arithmetic(words, opcode, target, left, right)
	state.free_register = temporary_base
	return target
end

-- Address operands are evaluated before assignment values, just like table
-- destinations. Dereference borrows its base; indexing retains one address.
local emit_address<const> = function(state, words, path)
	local base<const> = emit_value_register(state, words, path.base)
	if not path.index then return base end
	local address<const> = reserve_register(state)
	local index<const> = emit_value(state, words, path.index, address, true)
	if path.memory.shift == 0 then
		emit_abc(words, isa.op_addvv, address, base, index)
	else
		emit_abc(words, isa.op_shli, address, index, path.memory.shift)
		emit_abc(words, isa.op_addvv, address, base, address)
	end
	return address
end

emit_value = function(state, words, expression, target, target_is_temporary)
	local kind<const> = expression.kind
	if expression.memory then
		local free<const> = state.free_register
		emit_abc(words, expression.memory.load, target, emit_address(state, words, expression), 0)
		state.free_register = free
		return target
	end
	if kind == syntax.table_expression then return emit_table(state, words, expression, target, target_is_temporary) end
	if kind == syntax.vararg_expression then
		emit_abc(words, isa.op_varg, target, 2, state.parameter_count)
		return target
	end
	if kind == syntax.local_variable then return binding_register(state, expression) end
	if kind == syntax.upvalue then
		if expression.register then return expression.register end
		emit_ad(words, isa.op_uget, target, expression.upvalue_index)
		return target
	end
	if kind == syntax.identifier_expression
		or kind == syntax.member_expression
		or kind == syntax.index_expression then
		return emit_path(state, words, expression, target, target_is_temporary)
	end
	if kind == syntax.binary_expression then
		return emit_binary_expression(state, words, expression, target, target_is_temporary)
	end
	if kind == syntax.function_expression then
		-- lj_parse.c parse_body: the child is complete before FNEW names it.
		local kgc<const> = state.kgc
		kgc[#kgc + 1] = compile_function(state.program, expression, state)
		emit_ad(words, isa.op_fnew, target, #kgc - 1)
		return target
	end
	if kind == syntax.call_expression then
		return emit_call_expression(state, words, expression, target, target_is_temporary, 2)
	end
	if kind == syntax.unary_expression and expression.constant_value == nil then
		local operand_register<const> = emit_value(state, words, expression.operand, target, target_is_temporary)
		emit_ad(words, opcode_by_unary_operator[expression.operator], target, operand_register)
		return target
	end
	load_value(state, words, target, literal_value(expression))
	return target
end

emit_value_register = function(state, words, expression)
	if expression.kind == syntax.local_variable then return binding_register(state, expression) end
	if expression.kind == syntax.upvalue and expression.register then return expression.register end
	local target<const> = reserve_register(state)
	return emit_value(state, words, expression, target, true)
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
				-- VARG writes only its fixed destination window, unlike CALL's scratch frame.
				if count > 0 then emit_abc(words, isa.op_varg, target, count + 1, state.parameter_count) end
			else
				local result<const> = reserve_register(state)
				emit_results(state, words, exp, result, count + 1)
				for j = 2, count do reserve_register(state) end
				if result ~= target then
					for j = 0, count - 1 do emit_ad(words, isa.op_mov, target + j, result + j) end
				end
			end
			supplied = wanted
		elseif supplied < wanted then
			if temporaries then reserve_register(state) end
			emit_into(state, words, exp, target, temporaries)
			supplied = supplied + 1
		else
			local discard<const> = reserve_register(state)
			if exp.kind == syntax.call_expression then
				emit_call_expression(state, words, exp, discard, true, 1)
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
		codegen.load_nil(words, base + supplied, missing)
	end
end

local emit_assignment<const> = function(state, words, statement)
	local targets<const>, exprs<const> = statement.targets, statement.expressions
	local n<const> = #targets
	local first<const> = targets[1]
	if n == 1 and #exprs == 1 then
		if first.kind == syntax.local_variable then
			emit_into(state, words, exprs[1], binding_register(state, first), false)
			return
		end
		if first.kind == syntax.upvalue and is_literal(exprs[1]) then
			codegen.emit_upvalue_constant(state, words, first.upvalue_index, literal_value(exprs[1]))
			return
		end
	end
	-- Evaluate indexed destinations before RHS expressions. Rename a borrowed
	-- local only when a later destination will overwrite it (lj_parse:assign_hazard).
	for i = 1, n do
		local t<const> = targets[i]
		if t.memory then
			t.base_register = emit_address(state, words, t)
		elseif t.base then
			t.base_register = emit_value_register(state, words, t.base)
			if t.kind == syntax.index_expression and t.key_value == nil then
				t.key_register = emit_value_register(state, words, t.index)
			end
		elseif t.kind == syntax.local_variable and i > 1 then
			local reg<const> = binding_register(state, t)
			local old
			for j = 1, i - 1 do
				local lhs<const> = targets[j]
				if lhs.base_register == reg or lhs.key_register == reg then
					if old == nil then
						old = reserve_register(state)
						emit_ad(words, isa.op_mov, old, reg)
					end
					if lhs.base_register == reg then lhs.base_register = old end
					if lhs.key_register == reg then lhs.key_register = old end
				end
			end
		end
	end
	local values
	if n == 1 and #exprs == 1 then
		values = emit_value_register(state, words, exprs[1])
	else
		values = state.free_register
		emit_adjusted(state, words, exprs, n, values)
	end
	-- A global declaration's initialization (lparser.c initglobal) faults unless
	-- the global is still nil, checked name by name as it stores, last name first.
	local initializing_global<const> = statement.kind == syntax.global_statement
	for i = n, 1, -1 do
		local t<const>, value<const> = targets[i], values + i - 1
		if initializing_global then
			local free<const> = state.free_register
			emit_ad(words, isa.op_errnnil, emit_value_register(state, words, t), 0)
			state.free_register = free
		end
		if t.kind == syntax.local_variable then
			emit_ad(words, isa.op_mov, binding_register(state, t), value)
		elseif t.kind == syntax.upvalue then
			emit_ad(words, isa.op_usetv, t.upvalue_index, value)
		elseif t.memory then
			emit_abc(words, t.memory.store, value, t.base_register, 0)
		elseif t.global_key ~= nil or t.external_binding ~= nil then
			local base<const> = reserve_register(state)
			emit_accessor(state, words, t, base, true)
			emit_ad(words, isa.op_mov, reserve_register(state), value)
			emit_abc(words, isa.op_call, base, 1, 3)
			state.free_register = base
		else
			local free<const> = state.free_register
			local base = t.base_register
			if t.environment_key ~= nil then
				base = reserve_register(state)
				load_value(state, words, base, state.program.environment)
			end
			local kind, key = isa.op_tgetv, t.key_register
			if key == nil then kind, key = table_key(state, words, t.environment_key or t.key_value) end
			emit_store(words, base, kind, key, value)
			state.free_register = free
		end
	end
end

-- lj_parse.c parse_return: UCLO closes the captured locals first.
local emit_close<const> = function(state, words)
	if state.function_expression.semantic_state.needs_close then
		emit_jump(words, isa.op_uclo, 0, 0)
	end
end

local emit_return_statement<const> = function(state, words, statement)
	local base<const> = state.free_register
	local expressions<const> = statement.expressions
	for i = 1, #expressions do
		local target<const> = reserve_register(state)
		local exp<const> = expressions[i]
		if i == #expressions and exp.expands_results then
			emit_results(state, words, exp, target, 0)
			-- lparser.c retstat: a native target of a tail call resumes at this return.
			if not exp.tail then emit_close(state, words) end
			emit_ad(words, isa.op_retm, base, i - 1)
			return
		end
		emit_into(state, words, exp, target, true)
	end
	emit_close(state, words)
	codegen.emit_return(words, base, #expressions)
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
		if comparison_operators[operator] then
			local temporary_base<const> = state.free_register
			local op<const>, a<const>, d<const> = comparison(state, instruction_words, expression, jump_on_truthy)
			emit_ad(instruction_words, op, a, d)
			jumps[#jumps + 1] = emit_jump(instruction_words, isa.op_jmp, 0, 0)
			state.free_register = temporary_base
			return
		end
	end
	-- IST and ISF test the value where it is; the JMP they take follows.
	local temporary_base<const> = state.free_register
	local value_register<const> = emit_value_register(state, instruction_words, expression)
	emit_ad(instruction_words, jump_on_truthy and isa.op_ist or isa.op_isf, 0, value_register)
	jumps[#jumps + 1] = emit_jump(instruction_words, isa.op_jmp, 0, 0)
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
			end_jumps[#end_jumps + 1] = bytecode.emit_jump(instruction_words, close and isa.op_uclo or isa.op_jmp, close or 0, 0)
		elseif close then
			bytecode.emit_jump(instruction_words, isa.op_uclo, close, 0)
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
		close and isa.op_uclo or isa.op_jmp,
		close or 0,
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

local emit_numeric_for_statement<const> = function(state, words, statement)
	local index_register<const> = binding_register(state, statement.variable)
	emit_into(state, words, statement.start_expression, index_register, true)
	emit_into(state, words, statement.limit_expression, state.local_register_base + statement.limit_local_slot, true)
	local step_register<const> = state.local_register_base + statement.step_local_slot
	local step_expression<const> = statement.step_expression
	if step_expression == nil then
		emit_ad(words, isa.op_kshort, step_register, 1)
	else
		emit_into(state, words, step_expression, step_register, true)
	end

	local prepare<const> = emit_jump(words, isa.op_fori, index_register, 0)
	local body<const> = #words + 1
	local break_jumps<const> = {}
	local loop_stack<const> = state.loop_stack
	loop_stack[#loop_stack + 1] = break_jumps
	local close<const> = emit_block(state, words, statement.block)
	loop_stack[#loop_stack] = nil
	-- A captured index still contains this iteration's value, not the next one.
	if close then emit_jump(words, isa.op_uclo, close, 0) end
	local back<const> = emit_jump(words, isa.op_forl, index_register, 0)
	bytecode.patch_branch(words, back, body - back - 1)
	bytecode.patch_branch(words, prepare, #words - prepare)
	patch_jumps(words, break_jumps)
end

local emit_generic_for_statement<const> = function(state, words, statement)
	local control<const> = state.local_register_base + statement.base_slot + 3
	emit_adjusted(state, words, statement.expressions, 4, control - 3)
	state.free_register = state.temporary_register_base
	local prepare<const> = emit_jump(words, isa.op_isnext, control, 0)
	local body<const> = #words + 1
	-- The closing value sits below the control.
	local close<const> = statement.has_closing and (control - 1)
	local breaks<const>, loops<const> = {}, state.loop_stack
	loops[#loops + 1] = breaks
	local body_close<const> = emit_block(state, words, statement.block, close)
	loops[#loops] = nil
	if body_close then emit_jump(words, isa.op_uclo, body_close, 0) end
	bytecode.patch_branch(words, prepare, #words - prepare)
	-- As CALL: B results + 1, C the iterator's two arguments + 1.
	emit_abc(words, isa.op_itern, control, #statement.names + 1, 3)
	local back<const> = emit_jump(words, isa.op_iterl, control, 0)
	bytecode.patch_branch(words, back, body - back - 1)
	if close then emit_jump(words, isa.op_uclo, close, 0) end
	patch_jumps(words, breaks)
end

local emit_break_statement<const> = function(state, instruction_words, break_level)
	local loop_stack<const> = state.loop_stack
	local break_jumps<const> = loop_stack[#loop_stack]
	break_jumps[#break_jumps + 1] = bytecode.emit_jump(
		instruction_words,
		break_level and isa.op_uclo or isa.op_jmp,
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
			1
		)
	elseif kind == syntax.global_statement then
		if #statement.expressions > 0 then emit_assignment(state, instruction_words, statement) end
	elseif kind == syntax.local_statement then
		emit_adjusted(state, instruction_words, statement.expressions, #statement.names, binding_register(state, statement.names[1]))
		-- lparser.c checktoclose: the variable is marked once all values are in place.
		if statement.closing ~= nil then
			bytecode.emit_ad(instruction_words, isa.op_tbc, binding_register(state, statement.closing), 0)
		end
	elseif kind == syntax.block then
		local close<const> = emit_block(state, instruction_words, statement, break_level)
		if close then bytecode.emit_jump(instruction_words, isa.op_uclo, close, 0) end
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
	local close<const> = slot and (state.local_register_base + slot)
	local statements<const> = block.statements
	for index = 1, #statements do
		emit_statement(state, instruction_words, statements[index], break_level or close)
		state.free_register = state.temporary_register_base
	end
	return close
end

local upvalue_records<const> = function(expression, parent)
	local records<const> = {}
	local upvalues<const> = expression.semantic_state.upvalues
	for index = 1, #upvalues do
		local upvalue<const> = upvalues[index]
		if upvalue.in_stack then
			local record = binding_register(parent, upvalue.index) | isa.uv_local
			if not upvalue.binding.written then record = record | isa.uv_immutable end
			records[index] = record
		else
			records[index] = upvalue.index
		end
	end
	return records
end

compile_function = function(program, expression, parent)
	local semantic_state<const> = expression.semantic_state
	local parameter_count<const> = #expression.parameters
	local state<const> = codegen.begin({
		program = program,
		function_expression = expression,
		parameter_count = parameter_count,
		parent = parent,
		upvalue_records = upvalue_records(expression, parent),
		loop_stack = {},
	})
	local words<const> = state.words
	local upvalues<const> = semantic_state.upvalues
	local fixed_register_count = parameter_count
	for index = 1, #upvalues do
		local upvalue<const> = upvalues[index]
		if upvalue.binding.is_const
		and (upvalue.direct_use_count > 1 or upvalue.used_in_loop) then
			upvalue.register = fixed_register_count
			fixed_register_count = fixed_register_count + 1
			emit_ad(words, isa.op_uget, upvalue.register, upvalue.upvalue_index)
		end
	end
	state.local_register_base = fixed_register_count
	local first_temporary_register<const> = fixed_register_count + semantic_state.local_count
	state.temporary_register_base = first_temporary_register
	state.free_register = first_temporary_register
	state.max_stack = first_temporary_register
	local statements<const> = expression.body.statements
	emit_block(state, words, expression.body)
	if #statements == 0
		or statements[#statements].kind ~= syntax.return_statement then
		emit_close(state, words)
		codegen.emit_return(words, 0, 0)
	end
	return codegen.finish(state, expression.vararg)
end

function compiler.compile(chunk, chunk_name, environment, external_scope)
	local root<const> = semantic.bind(chunk, chunk_name, environment ~= nil, external_scope and external_scope.names)
	local program<const> = {
		chunk_name = chunk_name,
		environment = environment,
		external_scope = external_scope,
		upvalues = {},
	}
	return codegen.root(program, compile_function(program, root, nil))
end

return compiler
