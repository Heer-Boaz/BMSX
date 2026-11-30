local _closure_layout<const> = require('kernel/closure_capture_create')
local types<const> = require('kernel/value_type')
local numeric_only<const> = require('kernel/value_order').numeric_only
local startup<const> = require('bmsx/startup')
local bytecode<const> = require('compiler/bytecode')
local isa<const> = require('bmsx/blua32')
local semantic<const> = require('compiler/semantic')
local syntax<const> = require('compiler/syntax')

local calls<const> = require('compiler/call')

local compiler<const> = {}
local no_stack_maps<const> = {}

-- Generated functions use the namespace operations, not the mutable public bindings.
local read_global<const> = require('kernel/named_global').read

local events<const> = require('kernel/interrupts')
local dispatch<const> = require('kernel/vblank_irq').dispatch

-- Loaded chunks may have a private _ENV. Hardware events belong to the
-- running cartridge, not to the chunk's environment.
local deliver_callback<const> = function()
	local flags<const> = dispatch(0)
	if flags then
		local cell<const>: *value = read_global(blua32.payload('irq'), types.string_tag)
		local handler<const> = *cell
		if handler then handler(flags) end
	end
end

-- Loaded chunks have no SSA type proof. Numeric policies belong to the
-- shared BIOS arithmetic entries, not to the loaded instruction stream.
local numeric_entry_pc<const> = {
	[syntax.binary_add] = startup.arith_add_pc,
	[syntax.binary_subtract] = startup.arith_sub_pc,
	[syntax.binary_multiply] = startup.arith_mul_pc,
	[syntax.binary_divide] = startup.arith_div_pc,
	[syntax.binary_floor_divide] = startup.arith_floor_divide_pc,
	[syntax.binary_modulus] = startup.arith_mod_pc,
	[syntax.binary_exponent] = startup.power_values_pc,
}

local numeric_entry_width<const> = {
	[syntax.binary_add] = startup.arith_add_width,
	[syntax.binary_subtract] = startup.arith_sub_width,
	[syntax.binary_multiply] = startup.arith_mul_width,
	[syntax.binary_divide] = startup.arith_div_width,
	[syntax.binary_floor_divide] = startup.arith_floor_divide_width,
	[syntax.binary_modulus] = startup.arith_mod_width,
	[syntax.binary_exponent] = startup.power_values_width,
}

local constant_register<const> = function(state, const_index)
	return state.constant_register_by_index[const_index]
end

local immediate_table_index<const> = function(expression, value)
	if expression.kind == syntax.number_literal_expression
		and value >= 1
		and value <= isa.max_ext_register_bc
		and value % 1 == 0 then
		return value
	end
end

local is_number_literal<const> = function(expression)
	return expression.kind == syntax.number_literal_expression
		or (
			expression.kind == syntax.unary_expression
			and expression.operator == syntax.unary_negate
			and expression.operand.kind == syntax.number_literal_expression
		)
end

local add_constant<const> = function(state, value)
	local indices = state.program.constant_index_by_value
	local key = value
	if blua32.tag(value) == types.float_tag then
		indices = state.program.float_constant_index_by_bits
		key = blua32.float_bits(value)
	end
	local index = indices[key]
	if index == nil then
		local const_pool<const> = state.program.const_pool
		index = #const_pool + 1
		const_pool[index] = value
		indices[key] = index
	end
	state.direct_constant_by_index[index] = true
	return index
end

local prepare_path_operands
local prepare_value_operands

prepare_path_operands = function(state, expression, writing)
	if expression.kind == syntax.identifier_expression then
		if expression.environment_key ~= nil then
			state.environment_constant_index = add_constant(
				state,
				state.program.environment
			)
			expression.constant_index = add_constant(
				state,
				expression.environment_key
			)
		elseif expression.global_key ~= nil then
			expression.constant_index = add_constant(state, expression.global_key)
		elseif expression.external_binding ~= nil then
			expression.constant_index = add_constant(state, expression.external_binding)
			expression.accessor_constant_index = add_constant(
				state, writing and state.program.external_scope.write or state.program.external_scope.read
			)
		end
		return
	end
	prepare_path_operands(state, expression.base)
	local key_value<const> = expression.key_value
	if expression.kind == syntax.index_expression and key_value == nil then
		prepare_value_operands(state, expression.index)
		return
	end
	if expression.kind == syntax.index_expression then
		local immediate_index<const> = immediate_table_index(
			expression.index,
			key_value
		)
		if immediate_index ~= nil and blua32.tag(key_value) == types.integer_tag then
			expression.immediate_index = immediate_index
			return
		end
	end
	expression.constant_index = add_constant(state, key_value)
end

prepare_value_operands = function(state, expression)
	local kind<const> = expression.kind
	if kind == syntax.identifier_expression
		or kind == syntax.member_expression
		or kind == syntax.index_expression then
		prepare_path_operands(state, expression)
		return
	end
	if kind == syntax.nil_literal_expression or kind == syntax.boolean_literal_expression
		or kind == syntax.vararg_expression then
		return
	end
	if kind == syntax.function_expression then
		return
	end
	if kind == syntax.table_constructor_expression then
		local fields<const> = expression.fields
		local array_size = 0
		for index = 1, #fields do
			local field<const> = fields[index]
			if field.key == nil then
				array_size = array_size + 1
			else
				prepare_value_operands(state, field.key)
			end
			prepare_value_operands(state, field.value)
		end
		local hash_size<const> = #fields - array_size
		if array_size > isa.max_ext_register_bc or hash_size > isa.max_ext_register_bc then
			error('Table constructor capacity exceeds ' .. isa.max_ext_register_bc .. ' slots per storage lane.')
		end
		expression.array_size, expression.hash_size = array_size, hash_size
		return
	end
	if kind == syntax.binary_expression then
		prepare_value_operands(state, expression.left)
		prepare_value_operands(state, expression.right)
		return
	end
	if kind == syntax.call_expression then
		if expression.intrinsic == nil then prepare_value_operands(state, expression.callee) end
		local method_name<const> = expression.method_name
		if method_name ~= nil then
			expression.method_constant_index = add_constant(state, method_name)
		end
		local arguments<const> = expression.arguments
		for index = 1, #arguments do
			prepare_value_operands(state, arguments[index])
		end
		return
	end
	if kind == syntax.unary_expression
		and expression.constant_value == nil then
		prepare_value_operands(state, expression.operand)
		return
	end
	local value<const> = expression.constant_value
	if is_number_literal(expression)
		and blua32.tag(value) == types.integer_tag
		and value >= isa.min_signed_bx
		and value <= isa.max_signed_bx then
		expression.immediate_number = value
		if value ~= 0 and value ~= 1 and value ~= -1 then
			return
		end
		return
	end
	expression.constant_index = add_constant(state, value)
end

local materialize_wide_immediates
materialize_wide_immediates = function(state, expression)
	local kind<const> = expression.kind
	if kind == syntax.identifier_expression then
		return
	end
	if kind == syntax.function_expression then
		return
	end
	if kind == syntax.table_constructor_expression then
		local fields<const> = expression.fields
		for index = 1, #fields do
			local field<const> = fields[index]
			if field.key ~= nil then materialize_wide_immediates(state, field.key) end
			materialize_wide_immediates(state, field.value)
		end
		return
	end
	if kind == syntax.member_expression or kind == syntax.index_expression then
		materialize_wide_immediates(state, expression.base)
		if kind == syntax.index_expression and expression.key_value == nil then
			materialize_wide_immediates(state, expression.index)
		end
		return
	end
	if kind == syntax.binary_expression then
		materialize_wide_immediates(state, expression.left)
		materialize_wide_immediates(state, expression.right)
		return
	end
	if kind == syntax.call_expression then
		if expression.intrinsic == nil then materialize_wide_immediates(state, expression.callee) end
		local arguments<const> = expression.arguments
		for index = 1, #arguments do
			materialize_wide_immediates(state, arguments[index])
		end
		return
	end
	if kind == syntax.unary_expression
		and expression.constant_value == nil then
		materialize_wide_immediates(state, expression.operand)
		return
	end
	local value<const> = expression.immediate_number
	if value ~= nil and value ~= 0 and value ~= 1 and value ~= -1 then
		expression.immediate_number = nil
		expression.constant_index = add_constant(state, value)
	end
end

local prepare_statement_operands
local prepare_block_operands<const> = function(state, block)
	local statements<const> = block.statements
	for index = 1, #statements do
		prepare_statement_operands(state, statements[index])
	end
end

prepare_statement_operands = function(state, statement)
	local kind<const> = statement.kind
	if kind == syntax.assignment_statement then
		local target<const> = statement.target
		prepare_path_operands(state, target, true)
		prepare_value_operands(state, statement.value)
		return
	end
	if kind == syntax.call_statement then
		prepare_value_operands(state, statement.expression)
		return
	end
	if kind == syntax.local_statement then
		if statement.initializer ~= nil then
			prepare_value_operands(state, statement.initializer)
		end
		return
	end
	if kind == syntax.if_statement then
		local clauses<const> = statement.clauses
		for index = 1, #clauses do
			local clause<const> = clauses[index]
			if clause.condition ~= nil then
				prepare_value_operands(state, clause.condition)
			end
			prepare_block_operands(state, clause.block)
		end
		return
	end
	if kind == syntax.while_statement or kind == syntax.numeric_for_statement then
		if state.delivery_constant == nil then
			state.delivery_constant = add_constant(state, deliver_callback)
			state.pending_constant = add_constant(state, events.callback_pending)
			state.zero_constant = add_constant(state, 0)
		end
	end
	if kind == syntax.while_statement then
		prepare_value_operands(state, statement.condition)
		prepare_block_operands(state, statement.block)
		return
	end
	if kind == syntax.numeric_for_statement then
		prepare_value_operands(state, statement.start_expression)
		prepare_value_operands(state, statement.limit_expression)
		local step_expression<const> = statement.step_expression
		if step_expression ~= nil then
			prepare_value_operands(state, step_expression)
			if not is_number_literal(step_expression) then
				statement.zero_constant_index = add_constant(state, 0)
			end
		end
		prepare_block_operands(state, statement.block)
		return
	end
	if kind == syntax.break_statement then
		return
	end
	local expressions<const> = statement.expressions
	for index = 1, #expressions do
		prepare_value_operands(state, expressions[index])
	end
end

local materialize_statement_immediates
local materialize_block_immediates<const> = function(state, block)
	local statements<const> = block.statements
	for index = 1, #statements do
		materialize_statement_immediates(state, statements[index])
	end
end

materialize_statement_immediates = function(state, statement)
	local kind<const> = statement.kind
	if kind == syntax.assignment_statement then
		materialize_wide_immediates(state, statement.target)
		materialize_wide_immediates(state, statement.value)
		return
	end
	if kind == syntax.call_statement then
		materialize_wide_immediates(state, statement.expression)
		return
	end
	if kind == syntax.local_statement then
		if statement.initializer ~= nil then
			materialize_wide_immediates(state, statement.initializer)
		end
		return
	end
	if kind == syntax.if_statement then
		local clauses<const> = statement.clauses
		for index = 1, #clauses do
			local clause<const> = clauses[index]
			if clause.condition ~= nil then
				materialize_wide_immediates(state, clause.condition)
			end
			materialize_block_immediates(state, clause.block)
		end
		return
	end
	if kind == syntax.while_statement then
		materialize_wide_immediates(state, statement.condition)
		materialize_block_immediates(state, statement.block)
		return
	end
	if kind == syntax.numeric_for_statement then
		materialize_wide_immediates(state, statement.start_expression)
		materialize_wide_immediates(state, statement.limit_expression)
		if statement.step_expression ~= nil then
			materialize_wide_immediates(state, statement.step_expression)
		end
		materialize_block_immediates(state, statement.block)
		return
	end
	if kind == syntax.break_statement then
		return
	end
	local expressions<const> = statement.expressions
	for index = 1, #expressions do
		materialize_wide_immediates(state, expressions[index])
	end
end

local prepare_codegen<const> = function(program, function_expression)
	local state<const> = {
		program = program,
		function_expression = function_expression,
		parameter_count = #function_expression.parameters,
		local_count = function_expression.local_count,
		direct_constant_by_index = {},
		required_constant_by_index = {},
		constant_register_by_index = {},
		constant_upvalue_by_index = {},
		immutable_upvalue_register_by_index = {},
	}
	prepare_block_operands(state, state.function_expression.body)
	return state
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
		return isa.call_first_local + binding.register
	end
	return state.local_register_base + binding.slot
end

local environment_register<const> = function(state)
	return constant_register(
		state,
		state.environment_constant_index
	)
end

local emit_software_call<const> = function(state, instructions, base, pc, width)
	local extent<const> = base + width
	if extent > state.max_stack then state.max_stack = extent end
	if base ~= 0 then bytecode.emit_add_base(instructions, base) end
	bytecode.emit_integer(instructions, 0, pc)
	bytecode.emit_abc(instructions, isa.op_jreg, 0, 0, isa.register_jump_link)
	if base ~= 0 then bytecode.emit_add_base(instructions, -base) end
end

-- A full pair feeds a BIOS word-ABI call, while a single-word projection
-- or a Lua-facing value uses the same result address.
local emit_pair_result<const> = function(words, target, address, selection)
	if selection == 'pair' then
		bytecode.emit_displaced_word(words, isa.op_load_mem_d, target, address, offsetof(namespace_value_pair.payload))
		bytecode.emit_displaced_word(words, isa.op_load_mem_d, target + 1, address, offsetof(namespace_value_pair.tag))
	elseif selection ~= nil then
		bytecode.emit_displaced_word(words, isa.op_load_mem_d, target, address, selection)
	else
		bytecode.emit_abc(words, isa.op_load_mem, target, address, isa.memory_value)
	end
end

local emit_capture<const> = function(state, words, register, capture, write, result_word_offset)
	local call<const> = reserve_register(state)
	local cell<const> = reserve_register(state)
	local offset<const> = sizeof(closure_record) + capture * 4
	if (offset >> 2) < (1 << isa.ext_bx_bits) then
		bytecode.emit_displaced_word(words, isa.op_load_mem_d, cell, isa.call_closure, offset)
	else
		bytecode.emit_integer(words, isa.call_index, offset)
		bytecode.emit_abc(words, isa.op_mov, cell, isa.call_closure, 0)
		bytecode.emit_abc(words, isa.op_add, cell, cell, isa.call_index)
		bytecode.emit_abc(words, isa.op_load_mem, cell, cell, isa.memory_word)
	end
	if write then
		local payload<const> = reserve_register(state)
		local tag<const> = reserve_register(state)
		bytecode.emit_abc(words, isa.op_mov, payload, register, isa.move_payload)
		bytecode.emit_abc(words, isa.op_mov, tag, register, isa.move_tag)
		emit_software_call(state, words, call, startup.write_capture_pc, startup.write_capture_width)
	else
		emit_software_call(state, words, call, startup.read_capture_pc, startup.read_capture_width)
		emit_pair_result(words, register, call, result_word_offset)
	end
	state.free_register = call
end

local emit_index<const> = function(state, words, target, receiver, key, immediate, result_word_offset)
	local call<const> = reserve_register(state)
	local arg<const>, arg_tag<const> = reserve_register(state), reserve_register(state)
	local index<const>, index_tag<const> = reserve_register(state), reserve_register(state)
	bytecode.emit_abc(words, isa.op_mov, arg, receiver, isa.move_payload)
	bytecode.emit_abc(words, isa.op_mov, arg_tag, receiver, isa.move_tag)
	if immediate then
		bytecode.emit_integer(words, index, key)
		bytecode.emit_integer(words, index_tag, types.integer_tag)
	else
		bytecode.emit_abc(words, isa.op_mov, index, key, isa.move_payload)
		bytecode.emit_abc(words, isa.op_mov, index_tag, key, isa.move_tag)
	end
	calls.table_call(state, words, call, state.table_read_transfers, startup.index_table_width)
	emit_pair_result(words, target, call, result_word_offset)
	state.free_register = call
end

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
local emit_value
local emit_value_register
local emit_path

-- Temporary destinations may be reused while their operands are evaluated.
-- Fixed destinations remain readable until the expression's final write.
-- A single-use immutable capture loads into that destination directly; reused
-- or loop-carried captures retain one fixed register for the function call.
emit_path = function(
	state,
	instruction_words,
	expression,
	target,
	target_is_temporary,
	result_word_offset
)
	if expression.kind == syntax.identifier_expression then
		if expression.upvalue ~= nil then
			local upvalue<const> = expression.upvalue
			if not upvalue.binding.is_const
				or (upvalue.direct_use_count == 1 and not upvalue.used_in_loop) then
				emit_capture(state, instruction_words, target, upvalue.upvalue_index, false, result_word_offset)
				return target
			end
			return state.immutable_upvalue_register_by_index[
				upvalue.upvalue_index
			]
		end
		if expression.environment_key ~= nil then
			emit_index(state, instruction_words, target, environment_register(state), constant_register(state, expression.constant_index), false, result_word_offset)
			return target
		end
		if expression.global_key ~= nil or expression.accessor_constant_index ~= nil then
			-- RAM chunks inherit the caller's execution image, so image-local
			-- Named globals and external locations require symbol resolution.
			local temporary_base<const> = state.free_register
			local use_target<const> = result_word_offset ~= 'pair' and target_is_temporary
				and target >= state.temporary_register_base
				and target + 1 == temporary_base
			local call_base = target
			if not use_target then
				call_base = reserve_register(state)
			end
			local name_register<const> = reserve_register(state)
			if expression.accessor_constant_index ~= nil then
				bytecode.emit_abc(instruction_words, isa.op_mov, call_base,
					constant_register(state, expression.accessor_constant_index), 0)
			end
			bytecode.emit_abc(instruction_words, isa.op_mov, name_register,
				constant_register(state, expression.constant_index), 0)
			if expression.global_key ~= nil then
				local name_tag<const> = reserve_register(state)
				bytecode.emit_abc(instruction_words, isa.op_mov, name_register, name_register, isa.move_payload)
				bytecode.emit_integer(instruction_words, name_tag, types.string_tag)
				emit_software_call(state, instruction_words, call_base, startup.read_named_global_pc, startup.read_named_global_width)
				emit_pair_result(instruction_words, target, call_base, result_word_offset)
			else
				calls.invoke(state, instruction_words, call_base, 1, 1)
				if not use_target then bytecode.emit_abc(instruction_words, isa.op_mov, target, call_base, 0) end
			end
			state.free_register = temporary_base
			return target
		end
		return identifier_register(state, expression)
	end
	local temporary_base<const> = state.free_register
	local base_register
	if target_is_temporary then
		base_register = emit_path(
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
		emit_index(state, instruction_words, target, base_register, index_register, false, result_word_offset)
		state.free_register = temporary_base
		return target
	end
	local immediate_index<const> = expression.immediate_index
	if immediate_index ~= nil then
		emit_index(state, instruction_words, target, base_register, immediate_index, true, result_word_offset)
		state.free_register = temporary_base
		return target
	end
	emit_index(state, instruction_words, target, base_register, constant_register(state, expression.constant_index), false, result_word_offset)
	state.free_register = temporary_base
	return target
end

local is_pair_read<const> = function(state, expression)
	return expression.kind == syntax.member_expression or expression.kind == syntax.index_expression
		or expression.kind == syntax.identifier_expression and (
			expression.global_key ~= nil or expression.environment_key ~= nil
				or expression.upvalue ~= nil and state.immutable_upvalue_register_by_index[expression.upvalue.upvalue_index] == nil)
end

local emit_truth_jump<const> = function(state, words, source, jump_on_truthy, source_is_tag)
	local saved<const> = state.free_register
	local tag = source
	if not source_is_tag then
		tag = reserve_register(state)
		bytecode.emit_abc(words, isa.op_mov, tag, source, isa.move_tag)
	end
	local threshold<const> = reserve_register(state)
	bytecode.emit_integer(words, threshold, types.true_tag)
	bytecode.emit_abc(words, isa.op_ilt, jump_on_truthy and 0 or 1, tag, threshold)
	local jump<const> = bytecode.emit_signed_abx(words, isa.op_jmp, 0, 0)
	state.free_register = saved
	return jump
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
		bytecode.emit_abc(
			instruction_words,
			isa.op_mov,
			result_target,
			left_register,
			0
		)
	end
	local operator<const> = expression.operator
	local jump_index<const> = emit_truth_jump(state, instruction_words, result_target, operator == syntax.binary_or, false)
	state.free_register = expression_temporary_base
	local right_register<const> = emit_value(
		state,
		instruction_words,
		expression.right,
		result_target,
		true
	)
	if right_register ~= result_target then
		bytecode.emit_abc(
			instruction_words,
			isa.op_mov,
			result_target,
			right_register,
			0
		)
	end
	bytecode.patch_branch(
		instruction_words,
		jump_index,
		#instruction_words - jump_index
	)
	if result_target ~= target then
		bytecode.emit_abc(
			instruction_words,
			isa.op_mov,
			target,
			result_target,
			0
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
	result_count
)
	local temporary_base<const> = state.free_register
	local intrinsic<const> = expression.intrinsic
	if intrinsic == 'register_basis' then
		bytecode.emit_abc(instruction_words, isa.op_mov, target, 0, isa.move_read_base)
		return target
	end
	if intrinsic == 'argument_count' then
		if result_count ~= 0 then
			bytecode.emit_abc(instruction_words, isa.op_mov, target, isa.call_count, 0)
		end
		return target
	end
	if intrinsic == 'rfe' then
		bytecode.emit_abc(instruction_words, isa.op_rfe, 0, 0, 0)
		return target
	end
	if intrinsic == 'svc' then
		local arguments<const> = expression.arguments
		local count<const> = #arguments
		if count == 1 then
			local source<const> = emit_value(state, instruction_words, arguments[1], target, target_is_temporary)
			bytecode.emit_abc(instruction_words, isa.op_svc, source, 0, 0)
		else
			for index = 1, count do
				local slot<const> = reserve_register(state)
				local source<const> = emit_value(state, instruction_words, arguments[index], slot, true)
				if source ~= slot then bytecode.emit_abc(instruction_words, isa.op_mov, slot, source, 0) end
				state.free_register = slot + 1
			end
			bytecode.emit_abc(instruction_words, isa.op_svc, temporary_base, count, 0)
		end
		state.free_register = temporary_base
		return target
	end
	if intrinsic ~= nil then
		local operand<const> = expression.arguments[1]
		if intrinsic ~= 'float_from_bits' and is_pair_read(state, operand) then
			local offset<const> = intrinsic == 'tag' and offsetof(namespace_value_pair.tag) or offsetof(namespace_value_pair.payload)
			emit_path(state, instruction_words, operand, target, target_is_temporary, offset)
		else
			local source<const> = emit_value(state, instruction_words, operand, target, target_is_temporary)
			local mode<const> = intrinsic == 'float_from_bits' and isa.move_float_from_bits
				or intrinsic == 'tag' and isa.move_tag or isa.move_payload
			bytecode.emit_abc(instruction_words, isa.op_mov, target, source, mode)
		end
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
		local receiver_register<const> = emit_value(
			state,
			instruction_words,
			expression.callee,
			self_register,
			true
		)
		if receiver_register ~= self_register then
			bytecode.emit_abc(
				instruction_words,
				isa.op_mov,
				self_register,
				receiver_register,
				0
			)
		end
		emit_index(state, instruction_words, call_base, self_register, constant_register(state, expression.method_constant_index), false)
	else
		local callee_register<const> = emit_value(
			state,
			instruction_words,
			expression.callee,
			call_base,
			true
		)
		if callee_register ~= call_base then
			bytecode.emit_abc(
				instruction_words,
				isa.op_mov,
				call_base,
				callee_register,
				0
			)
		end
	end
	local arguments<const> = expression.arguments
	local argument_count<const> = #arguments
	local supplied = argument_count
		+ (method_name ~= nil and 1 or 0)
	for index = 1, argument_count do
		local argument_target<const> = reserve_register(state)
		local argument<const> = arguments[index]
		local kind<const> = argument.kind
		if index == argument_count and (kind == syntax.vararg_expression or kind == syntax.call_expression)
			and argument.expands_results and argument.intrinsic == nil then
			if kind == syntax.vararg_expression then
				calls.arguments(instruction_words, argument_target, state.parameter_count, nil)
			else
				emit_call_expression(state, instruction_words, argument, argument_target, true, nil)
			end
			supplied = nil
		else
			local argument_register<const> = emit_value(
				state,
				instruction_words,
				argument,
				argument_target,
				true
			)
			if argument_register ~= argument_target then
				bytecode.emit_abc(
					instruction_words,
					isa.op_mov,
					argument_target,
					argument_register,
					0
				)
			end
		end
	end
	calls.invoke(state, instruction_words, call_base, supplied, result_count)
	if not use_target then
		bytecode.emit_abc(
			instruction_words,
			isa.op_mov,
			target,
			call_base,
			0
		)
	end
	state.free_register = temporary_base
	return target
end

local emit_pair_predicate<const> = function(state, instructions, call, equality, flag_value)
	local left<const>, left_tag<const> = call + 1, call + 2
	local right<const>, right_tag<const> = call + 3, call + 4
	local flag<const> = call + 5
	bytecode.emit_abc(instructions, isa.op_mov, left_tag, left, isa.move_tag)
	bytecode.emit_abc(instructions, isa.op_mov, left, left, isa.move_payload)
	bytecode.emit_abc(instructions, isa.op_mov, right_tag, right, isa.move_tag)
	bytecode.emit_abc(instructions, isa.op_mov, right, right, isa.move_payload)
	bytecode.emit_integer(instructions, flag, flag_value)
	emit_software_call(state, instructions, call, equality and startup.equal_values_pc or startup.order_values_pc,
		equality and startup.equal_values_width or startup.order_values_width)
end

local emit_comparison_expression<const> = function(state, instructions, expression, target, jump_on_truthy, jumps)
	local temporary_base<const> = state.free_register
	local call<const> = reserve_register(state)
	local left<const> = reserve_register(state)
	reserve_register(state) -- left tag
	local right<const> = reserve_register(state)
	reserve_register(state) -- right tag
	local flag<const> = reserve_register(state)
	local operator<const> = expression.operator
	local equality<const> = operator == syntax.binary_equal or operator == syntax.binary_not_equal
	local reversed<const> = operator == syntax.binary_greater or operator == syntax.binary_greater_equal
	local lhs<const>, rhs<const> = reversed and right or left, reversed and left or right
	-- Swap the argument lanes for greater-than without reordering evaluation.
	local x<const> = emit_value(state, instructions, expression.left, lhs, true)
	if x ~= lhs then bytecode.emit_abc(instructions, isa.op_mov, lhs, x, 0) end
	local y<const> = emit_value(state, instructions, expression.right, rhs, true)
	if y ~= rhs then bytecode.emit_abc(instructions, isa.op_mov, rhs, y, 0) end
	local special<const> = operator == syntax.binary_not_equal
		or operator == syntax.binary_less_equal or operator == syntax.binary_greater_equal
	emit_pair_predicate(state, instructions, call, equality, special and 1 or 0)
	bytecode.emit_integer(instructions, flag, 1)
	if jumps ~= nil then
		bytecode.emit_abc(instructions, isa.op_ieq, jump_on_truthy and 1 or 0, call, flag)
		jumps[#jumps + 1] = bytecode.emit_signed_abx(instructions, isa.op_jmp, 0, 0)
	else
		bytecode.emit_abc(instructions, isa.op_kfalse, target, 0, 0)
		bytecode.emit_abc(instructions, isa.op_ieq, 1, call, flag)
		bytecode.emit_abc(instructions, isa.op_ktrue, target, 0, 0)
	end
	state.free_register = temporary_base
	return target
end

local emit_table_store<const> = function(state, instructions, operands, fresh)
	local call<const> = reserve_register(state)
	for input = operands, operands + 2 do
		local payload<const>, tag<const> = reserve_register(state), reserve_register(state)
		bytecode.emit_abc(instructions, isa.op_mov, payload, input, isa.move_payload)
		bytecode.emit_abc(instructions, isa.op_mov, tag, input, isa.move_tag)
	end
	local transfers<const> = fresh and state.table_fresh_transfers or state.table_write_transfers
	calls.table_call(state, instructions, call, transfers, startup.assign_table_width)
end

local emit_concat_operands
emit_concat_operands = function(state, instructions, expression)
	if expression.kind == syntax.binary_expression and expression.operator == syntax.binary_concat then
		emit_concat_operands(state, instructions, expression.left)
		emit_concat_operands(state, instructions, expression.right)
	else
		local slot<const> = reserve_register(state)
		local produced<const> = emit_value(state, instructions, expression, slot, true)
		if produced ~= slot then bytecode.emit_abc(instructions, isa.op_mov, slot, produced, 0) end
		state.free_register = slot + 1
	end
end

local emit_numeric_pair<const> = function(state, words, expression, payload)
	if is_pair_read(state, expression) then
		emit_path(state, words, expression, payload, true, 'pair')
	else
		local source<const> = emit_value(state, words, expression, payload, true)
		bytecode.emit_abc(words, isa.op_mov, payload + 1, source, isa.move_tag)
		bytecode.emit_abc(words, isa.op_mov, payload, source, isa.move_payload)
	end
end

local emit_numeric_result<const> = function(words, target, call, float_only)
	if float_only then
		bytecode.emit_abc(words, isa.op_mov, target, call, isa.move_float_from_bits)
	else
		bytecode.emit_abc(words, isa.op_mov, target, call, 0)
		bytecode.emit_integer(words, call + 2, types.float_tag)
		bytecode.emit_abc(words, isa.op_ieq, 1, call + 1, call + 2)
		bytecode.emit_abc(words, isa.op_mov, target, call, isa.move_float_from_bits)
	end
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
		local temporary_base<const> = state.free_register
		local first<const> = target_is_temporary and target + 1 == temporary_base and target or temporary_base
		state.free_register = first
		emit_concat_operands(state, instruction_words, expression)
		local last<const> = state.free_register
		for input = first, last - 1 do
			local payload<const>, tag<const> = reserve_register(state), reserve_register(state)
			bytecode.emit_abc(instruction_words, isa.op_mov, payload, input, isa.move_payload)
			bytecode.emit_abc(instruction_words, isa.op_mov, tag, input, isa.move_tag)
		end
		local call<const> = reserve_register(state)
		local count<const> = reserve_register(state)
		bytecode.emit_integer(instruction_words, count, last - first)
		emit_software_call(state, instruction_words, call, startup.concat_values_pc, startup.concat_values_width)
		emit_pair_result(instruction_words, target, call, nil)
		state.free_register = temporary_base
		return target
	end
	local numeric_pc<const> = numeric_entry_pc[operator]
	if numeric_pc ~= nil then
		local temporary_base<const> = state.free_register
		local call<const> = reserve_register(state)
		local left<const> = reserve_register(state)
		reserve_register(state)
		local right<const> = reserve_register(state)
		reserve_register(state)
		emit_numeric_pair(state, instruction_words, expression.left, left)
		emit_numeric_pair(state, instruction_words, expression.right, right)
		emit_software_call(state, instruction_words, call, numeric_pc, numeric_entry_width[operator])
		emit_numeric_result(instruction_words, target, call,
			operator == syntax.binary_divide or operator == syntax.binary_exponent)
		state.free_register = temporary_base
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
	if operator ~= syntax.binary_bitwise_and then
		return emit_comparison_expression(state, instruction_words, expression, target)
	end
	local temporary_base<const> = state.free_register
	local left_register<const>, right_register<const> = reserve_register(state), reserve_register(state)
	local left<const> = emit_value(state, instruction_words, expression.left, left_register, true)
	if left ~= left_register then bytecode.emit_abc(instruction_words, isa.op_mov, left_register, left, 0) end
	local right<const> = emit_value(state, instruction_words, expression.right, right_register, true)
	if right ~= right_register then bytecode.emit_abc(instruction_words, isa.op_mov, right_register, right, 0) end
	local call<const> = reserve_register(state)
	local payload<const>, tag<const> = reserve_register(state), reserve_register(state)
	for operand = left_register, right_register do
		bytecode.emit_abc(instruction_words, isa.op_mov, payload, operand, isa.move_payload)
		bytecode.emit_abc(instruction_words, isa.op_mov, tag, operand, isa.move_tag)
		emit_software_call(state, instruction_words, call, startup.require_integer_pc, startup.require_integer_width)
		bytecode.emit_abc(instruction_words, isa.op_mov, operand, call, 0)
	end
	bytecode.emit_abc(instruction_words, isa.op_band, target, left_register, right_register)
	state.free_register = temporary_base
	return target
end

local emit_table_constructor<const> = function(state, instruction_words, expression, target, target_is_temporary)
	local temporary_base<const> = state.free_register
	-- A fixed destination can still be read by a field expression. Keep the
	-- new table unpublished until all fields have been evaluated and assigned.
	local table_register = target
	if not target_is_temporary or target + 1 ~= temporary_base then
		table_register = reserve_register(state)
	end
	local array_hint<const> = reserve_register(state)
	local hash_hint<const> = reserve_register(state)
	bytecode.emit_integer(instruction_words, array_hint, expression.array_size)
	bytecode.emit_integer(instruction_words, hash_hint, expression.hash_size)
	emit_software_call(state, instruction_words, table_register, startup.construct_table_pc, startup.construct_table_width)
	emit_pair_result(instruction_words, table_register, table_register, nil)

	local fields<const> = expression.fields
	local call<const> = table_register + 1
	-- Fresh array slots already contain nil. Only skip a literal list prefix:
	-- after a keyed field, a later nil can erase a value at that index.
	local first = 1
	while first <= #fields and fields[first].key == nil and fields[first].value.kind == syntax.nil_literal_expression do
		first = first + 1
	end
	-- A list prefix of numeric, boolean and nil literals cannot resize its backing
	-- or introduce a GC edge. Fill the preallocated lanes directly.
	local last, frontier = first - 1, 0
	while last < #fields do
		local field<const> = fields[last + 1]
		if field.key ~= nil or (not is_number_literal(field.value) and field.value.kind ~= syntax.boolean_literal_expression
			and field.value.kind ~= syntax.nil_literal_expression) then break end
		last = last + 1
		if last == frontier + 1 and field.value.kind ~= syntax.nil_literal_expression then frontier = last end
	end
	if last >= first then
		state.free_register = call
		local record<const> = reserve_register(state)
		local words<const> = reserve_register(state)
		local tags<const> = reserve_register(state)
		local stride<const> = reserve_register(state)
		local kind<const> = reserve_register(state)
		local word<const> = reserve_register(state)
		bytecode.emit_abc(instruction_words, isa.op_mov, record, table_register, isa.move_payload)
		bytecode.emit_displaced_word(instruction_words, isa.op_load_mem_d, words, record, offsetof(table_creation_header.array_storage))
		bytecode.emit_integer(instruction_words, tags, expression.array_size * 4 + first - 1)
		bytecode.emit_abc(instruction_words, isa.op_add, tags, words, tags)
		local last_tag, last_stride
		local word_base, tag_index, index = 1, first, first
		while index <= last do
			local literal<const> = fields[index].value
			local delta<const> = index - tag_index
			if delta ~= 0 then
				if delta ~= last_stride then bytecode.emit_integer(instruction_words, stride, delta); last_stride = delta end
				bytecode.emit_abc(instruction_words, isa.op_add, tags, tags, stride)
				tag_index = index
			end
			local number<const> = is_number_literal(literal)
			local tag<const> = number and blua32.tag(literal.constant_value) or (literal.value and types.true_tag or types.false_tag)
			if tag ~= last_tag then
				bytecode.emit_integer(instruction_words, kind, tag)
				last_tag = tag
			end
			if number and blua32.payload(literal.constant_value) ~= 0 then
				-- The displacement is an unsigned byte measured in words.
				-- Zero payloads need neither a store nor a base advance.
				if index - word_base > 255 then
					bytecode.emit_integer(instruction_words, word, (index - word_base) * 4)
					bytecode.emit_abc(instruction_words, isa.op_add, words, words, word)
					word_base = index
				end
				if literal.immediate_number ~= nil then
					bytecode.emit_integer(instruction_words, word, literal.immediate_number)
				else
					bytecode.emit_abc(instruction_words, isa.op_mov, word, constant_register(state, literal.constant_index), isa.move_payload)
				end
				bytecode.emit_displaced_word(instruction_words, isa.op_store_mem_d, word, words, (index - word_base) * 4)
			end
			bytecode.emit_abc(instruction_words, isa.op_store_mem, kind, tags, isa.memory_u8)
			repeat index = index + 1 until index > last or fields[index].value.kind ~= syntax.nil_literal_expression
		end
		if frontier ~= 0 then
			bytecode.emit_integer(instruction_words, word, frontier)
			bytecode.emit_displaced_word(instruction_words, isa.op_store_mem_d, word, record, offsetof(table_creation_header.length))
		end
		first = last + 1
	end

	local array_index = first
	for index = first, #fields do
		state.free_register = call
		local field<const> = fields[index]
		local receiver<const> = reserve_register(state)
		bytecode.emit_abc(instruction_words, isa.op_mov, receiver, table_register, 0)
		local key_register<const> = reserve_register(state)
		if field.key ~= nil then
			local key<const> = emit_value(state, instruction_words, field.key, key_register, true)
			if key_register ~= key then
				bytecode.emit_abc(instruction_words, isa.op_mov, key_register, key, 0)
			end
		else
			bytecode.emit_integer(instruction_words, key_register, array_index)
			array_index = array_index + 1
		end
		-- Each field contributes one Value. This fresh unpublished table has
		-- no metatable, so the store cannot select a callback.
		local value_register<const> = reserve_register(state)
		local value<const> = emit_value(state, instruction_words, field.value, value_register, true)
		if value_register ~= value then
			bytecode.emit_abc(instruction_words, isa.op_mov, value_register, value, 0)
		end
		emit_table_store(state, instruction_words, call, true)
	end
	if table_register ~= target then
		bytecode.emit_abc(instruction_words, isa.op_mov, target, table_register, 0)
	end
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
		local temporary_base<const> = state.free_register
		local result = target
		if not target_is_temporary or target + 1 ~= temporary_base then
			result = reserve_register(state)
		end
		local operand<const> = reserve_register(state)
		bytecode.emit_abc(instruction_words, isa.op_mov, operand,
			constant_register(state, expression.function_address_constant_index), 0)
		local kind_word<const> = reserve_register(state)
		bytecode.emit_integer(instruction_words, kind_word, types.integer_tag)
		local basis<const> = reserve_register(state)
		local parent<const> = reserve_register(state)
		bytecode.emit_abc(instruction_words, isa.op_mov, basis, 0, isa.move_read_base)
		bytecode.emit_abc(instruction_words, isa.op_mov, parent, isa.call_closure, 0)
		emit_software_call(state, instruction_words, result, startup.bind_function_pc, startup.bind_function_width)
		bytecode.emit_abc(instruction_words, isa.op_load_mem, target, result, isa.memory_value)
		state.free_register = temporary_base
		return target
	end
	if kind == syntax.table_constructor_expression then
		return emit_table_constructor(state, instruction_words, expression, target, target_is_temporary)
	end
	if kind == syntax.call_expression then
		return emit_call_expression(
			state,
			instruction_words,
			expression,
			target,
			target_is_temporary,
			1
		)
	end
	if kind == syntax.vararg_expression then
		calls.arguments(instruction_words, target, state.parameter_count, 1)
		return target
	end
	if kind == syntax.unary_expression
		and expression.constant_value == nil then
		if expression.operator == syntax.unary_length then
			local saved<const> = reserve_register(state)
			local operand<const> = emit_value(state, instruction_words, expression.operand, saved, true)
			local call<const> = reserve_register(state)
			local arg<const> = reserve_register(state)
			local other<const> = reserve_register(state)
			bytecode.emit_abc(instruction_words, isa.op_mov, arg, operand, isa.move_payload)
			bytecode.emit_abc(instruction_words, isa.op_mov, other, operand, isa.move_tag)
			emit_software_call(state, instruction_words, call, startup.measure_length_pc, startup.measure_length_width)
			bytecode.emit_integer(instruction_words, other, 0)
			bytecode.emit_abc(instruction_words, isa.op_ieq, 1, arg, other)
			local plain<const> = bytecode.emit_signed_abx(instruction_words, isa.op_jmp, 0, 0)
			bytecode.emit_abc(instruction_words, isa.op_load_mem, call, call, isa.memory_value)
			bytecode.emit_abc(instruction_words, isa.op_mov, arg, operand, 0)
			bytecode.emit_abc(instruction_words, isa.op_mov, other, operand, 0)
			calls.invoke(state, instruction_words, call, 2, 1)
			bytecode.patch_branch(instruction_words, plain, #instruction_words - plain)
			bytecode.emit_abc(instruction_words, isa.op_mov, target, call, 0)
			state.free_register = saved
			return target
		end
		if expression.operator == syntax.unary_not then
			local truthy<const> = {}
			emit_condition_jumps(state, instruction_words, expression.operand, true, truthy)
			bytecode.emit_abc(instruction_words, isa.op_ktrue, target, 0, 0)
			local done<const> = bytecode.emit_signed_abx(instruction_words, isa.op_jmp, 0, 0)
			patch_jumps(instruction_words, truthy)
			bytecode.emit_abc(instruction_words, isa.op_kfalse, target, 0, 0)
			bytecode.patch_branch(instruction_words, done, #instruction_words - done)
			return target
		end
		if expression.operator == syntax.unary_string_id then
			return emit_value(state, instruction_words, expression.operand, target, target_is_temporary)
		end
		local call<const> = reserve_register(state)
		local payload<const> = reserve_register(state)
		reserve_register(state) -- operand tag
		reserve_register(state) -- result tag comparison scratch
		emit_numeric_pair(state, instruction_words, expression.operand, payload)
		emit_software_call(state, instruction_words, call, startup.arith_neg_pc, startup.arith_neg_width)
		emit_numeric_result(instruction_words, target, call, false)
		state.free_register = call
		return target
	end
	if kind == syntax.nil_literal_expression then
		bytecode.emit_abc(instruction_words, isa.op_knil, target, 0, 0)
		return target
	end
	if kind == syntax.boolean_literal_expression then
		bytecode.emit_abc(
			instruction_words,
			expression.value and isa.op_ktrue or isa.op_kfalse,
			target,
			0,
			0
		)
		return target
	end
	local immediate_number<const> = expression.immediate_number
	if immediate_number ~= nil then
		bytecode.emit_integer(instruction_words, target, immediate_number)
		return target
	end
	return constant_register(
		state,
		expression.constant_index
	)
end

emit_value_register = function(state, instruction_words, expression)
	if expression.kind == syntax.identifier_expression
		and expression.environment_key == nil and expression.global_key == nil and expression.accessor_constant_index == nil then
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
	if expression.constant_value ~= nil
		and expression.immediate_number == nil then
		return constant_register(
			state,
			expression.constant_index
		)
	end
	local target<const> = reserve_register(state)
	return emit_value(state, instruction_words, expression, target, true)
end


local emit_assignment<const> = function(
	state,
	instruction_words,
	statement
)
	local target<const> = statement.target
	if target.kind == syntax.identifier_expression then
		if target.global_key ~= nil or target.accessor_constant_index ~= nil then
			local call_base<const> = reserve_register(state)
			local name_register<const> = reserve_register(state)
			local name_tag<const> = target.global_key ~= nil and reserve_register(state) or 0
			local value_target<const> = reserve_register(state)
			if target.accessor_constant_index ~= nil then
				bytecode.emit_abc(instruction_words, isa.op_mov, call_base,
					constant_register(state, target.accessor_constant_index), 0)
			end
			bytecode.emit_abc(instruction_words, isa.op_mov, name_register,
				constant_register(state, target.constant_index), 0)
			local value_register<const> = emit_value(
				state, instruction_words, statement.value, value_target, true
			)
			if value_register ~= value_target then
				bytecode.emit_abc(instruction_words, isa.op_mov, value_target, value_register, 0)
			end
			if target.global_key ~= nil then
				state.free_register = value_target + 1
				local value_tag<const> = reserve_register(state)
				bytecode.emit_integer(instruction_words, name_tag, types.string_tag)
				bytecode.emit_abc(instruction_words, isa.op_mov, name_register, name_register, isa.move_payload)
				bytecode.emit_abc(instruction_words, isa.op_mov, value_tag, value_target, isa.move_tag)
				bytecode.emit_abc(instruction_words, isa.op_mov, value_target, value_target, isa.move_payload)
				emit_software_call(state, instruction_words, call_base, startup.write_named_global_pc, startup.write_named_global_width)
			else
				calls.invoke(state, instruction_words, call_base, 2, 0)
			end
			state.free_register = call_base
			return
		end
		if target.upvalue ~= nil then
			local value_register<const> = emit_value_register(
				state,
				instruction_words,
				statement.value
			)
			emit_capture(state, instruction_words, value_register, target.upvalue.upvalue_index, true)
			return
		end
		if target.environment_key == nil then
			local target_register<const> = identifier_register(state, target)
			local value_register<const> = emit_value(
				state,
				instruction_words,
				statement.value,
				target_register,
				false
			)
			if value_register ~= target_register then
				bytecode.emit_abc(instruction_words, isa.op_mov, target_register, value_register, 0)
			end
			return
		end
	end

	-- Evaluate in source order and retain all three operands during the call.
	local operands<const> = state.free_register
	local receiver<const> = reserve_register(state)
	if target.environment_key ~= nil then
		bytecode.emit_abc(instruction_words, isa.op_mov, receiver, environment_register(state), 0)
	else
		local produced<const> = emit_path(state, instruction_words, target.base, receiver, true)
		if produced ~= receiver then
			bytecode.emit_abc(instruction_words, isa.op_mov, receiver, produced, 0)
		end
	end
	local key<const> = reserve_register(state)
	if target.kind == syntax.index_expression and target.key_value == nil then
		local produced<const> = emit_value(state, instruction_words, target.index, key, true)
		if produced ~= key then bytecode.emit_abc(instruction_words, isa.op_mov, key, produced, 0) end
	elseif target.immediate_index ~= nil then
		bytecode.emit_integer(instruction_words, key, target.immediate_index)
	else
		bytecode.emit_abc(instruction_words, isa.op_mov, key, constant_register(state, target.constant_index), 0)
	end
	local value<const> = reserve_register(state)
	local produced<const> = emit_value(state, instruction_words, statement.value, value, true)
	if produced ~= value then bytecode.emit_abc(instruction_words, isa.op_mov, value, produced, 0) end

	emit_table_store(state, instruction_words, operands, false)
	state.free_register = operands
end

local emit_local_statement<const> = function(state, instruction_words, statement)
	local target_register<const> = identifier_register(state, statement.name)
	local initializer<const> = statement.initializer
	if initializer == nil then
		bytecode.emit_abc(
			instruction_words,
			isa.op_knil,
			target_register,
			0,
			0
		)
		return
	end
	local value_register<const> = emit_value(
		state,
		instruction_words,
		initializer,
		target_register,
		true
	)
	if value_register ~= target_register then
		bytecode.emit_abc(
			instruction_words,
			isa.op_mov,
			target_register,
			value_register,
			0
		)
	end
end

local emit_return_statement<const> = function(state, instruction_words, statement)
	local expressions<const> = statement.expressions
	local expression_count<const> = #expressions
	if expression_count == 0 then
		bytecode.emit_return(instruction_words, 0, 0, state.capture_exits)
		return
	end
	if expression_count == 1 and expressions[1].kind == syntax.vararg_expression and expressions[1].expands_results then
		bytecode.emit_argument_return(instruction_words, state.parameter_count, nil, state.capture_exits)
		return
	end
	local return_target<const> = reserve_register(state)
	if expression_count == 1 and expressions[1].intrinsic == 'argument_suffix' then
		local start<const> = emit_value(state, instruction_words, expressions[1].arguments[1], return_target, true)
		bytecode.emit_argument_return(instruction_words, state.parameter_count, start, state.capture_exits)
		return
	end
	for index = 2, expression_count do
		reserve_register(state)
	end
	for index = 1, expression_count do
		local target_register<const> = return_target + index - 1
		local expression<const> = expressions[index]
		local kind<const> = expression.kind
		if index == expression_count and (kind == syntax.vararg_expression or kind == syntax.call_expression)
			and expression.expands_results and expression.intrinsic == nil then
			-- The final call or vararg owns the last temporary and sets the physical top.
			-- The return borrows the whole range, including the fixed prefix.
			if kind == syntax.vararg_expression then
				calls.arguments(instruction_words, target_register, state.parameter_count, nil)
			else
				emit_call_expression(state, instruction_words, expression, target_register, true, nil)
			end
			bytecode.emit_return(instruction_words, return_target, nil, state.capture_exits)
			return
		end
		local value_register<const> = emit_value(
			state,
			instruction_words,
			expression,
			target_register,
			true
		)
		if value_register ~= target_register then
			bytecode.emit_abc(
				instruction_words,
				isa.op_mov,
				target_register,
				value_register,
				0
			)
		end
	end
	bytecode.emit_return(instruction_words, return_target, expression_count, state.capture_exits)
end

local emit_statement
local emit_block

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

		if operator == syntax.binary_equal or operator == syntax.binary_not_equal
			or operator == syntax.binary_less or operator == syntax.binary_less_equal
			or operator == syntax.binary_greater or operator == syntax.binary_greater_equal then
			emit_comparison_expression(state, instruction_words, expression, nil, jump_on_truthy, jumps)
			return
		end
	end
	local temporary_base<const> = state.free_register
	local condition_register<const> = reserve_register(state)
	if is_pair_read(state, expression) then
		emit_path(state, instruction_words, expression, condition_register, true, offsetof(namespace_value_pair.tag))
		jumps[#jumps + 1] = emit_truth_jump(state, instruction_words, condition_register, jump_on_truthy, true)
		state.free_register = temporary_base
		return
	end
	local value_register<const> = emit_value(
		state,
		instruction_words,
		expression,
		condition_register,
		true
	)
	jumps[#jumps + 1] = emit_truth_jump(state, instruction_words, value_register, jump_on_truthy, false)
	state.free_register = temporary_base
end

local emit_if_statement<const> = function(state, instruction_words, statement)
	local end_jumps<const> = {}
	local clauses<const> = statement.clauses
	for index = 1, #clauses do
		local clause<const> = clauses[index]
		if clause.condition ~= nil then
			local next_clause_jumps<const> = {}
			emit_condition_jumps(
				state,
				instruction_words,
				clause.condition,
				false,
				next_clause_jumps
			)
			emit_block(state, instruction_words, clause.block)
			if index < #clauses then
				end_jumps[#end_jumps + 1] = bytecode.emit_signed_abx(
					instruction_words,
					isa.op_jmp,
					0,
					0
				)
			end
			patch_jumps(instruction_words, next_clause_jumps)
		else
			emit_block(state, instruction_words, clause.block)
		end
	end
	patch_jumps(instruction_words, end_jumps)
end

local emit_backedge_poll<const> = function(state, instructions)
	local tmp<const> = reserve_register(state)
	bytecode.emit_abc(instructions, isa.op_load_mem, tmp, constant_register(state, state.pending_constant), isa.memory_word)
	bytecode.emit_abc(instructions, isa.op_ieq, 1, tmp, constant_register(state, state.zero_constant))
	local clear<const> = bytecode.emit_signed_abx(instructions, isa.op_jmp, 0, 0)
	bytecode.emit_abc(instructions, isa.op_mov, tmp, constant_register(state, state.delivery_constant), 0)
	calls.invoke(state, instructions, tmp, 0, 0)
	bytecode.patch_branch(instructions, clear, #instructions - clear)
	state.free_register = tmp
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
	emit_block(state, instruction_words, statement.block)
	loop_stack[#loop_stack] = nil
	emit_backedge_poll(state, instruction_words)
	local back_jump<const> = bytecode.emit_signed_abx(
		instruction_words,
		isa.op_jmp,
		0,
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

-- A loop test consumes the same BIOS predicate word as a source comparison.
-- Its inputs already exist in the loop-control registers.
local emit_numeric_for_test<const> = function(state, words, left, right, expected)
	local call<const> = reserve_register(state)
	local lhs<const> = reserve_register(state)
	reserve_register(state) -- left tag
	local rhs<const> = reserve_register(state)
	reserve_register(state) -- right tag
	local flag<const> = reserve_register(state)
	bytecode.emit_abc(words, isa.op_mov, lhs, left, 0)
	bytecode.emit_abc(words, isa.op_mov, rhs, right, 0)
	emit_pair_predicate(state, words, call, false, numeric_only)
	bytecode.emit_integer(words, flag, 1)
	bytecode.emit_abc(words, isa.op_ieq, expected, call, flag)
	local jump<const> = bytecode.emit_signed_abx(words, isa.op_jmp, 0, 0)
	state.free_register = call
	return jump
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
		bytecode.emit_abc(
			instruction_words,
			isa.op_mov,
			index_register,
			start_register,
			0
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
		bytecode.emit_abc(
			instruction_words,
			isa.op_mov,
			limit_register,
			limit_value_register,
			0
		)
	end
	local step_expression<const> = statement.step_expression
	if step_expression == nil then
		bytecode.emit_abc(
			instruction_words,
			isa.op_k1,
			step_register,
			0,
			0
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
			bytecode.emit_abc(
				instruction_words,
				isa.op_mov,
				step_register,
				step_value_register,
				0
			)
		end
	end

	local positive_step
	if step_expression == nil then
		positive_step = true
	elseif is_number_literal(step_expression) then
		positive_step = step_expression.constant_value > 0
	end
	local loop_start<const> = #instruction_words + 1
	local exit_jumps<const> = {}
	if positive_step ~= nil then
		local exit_left_register = index_register
		local exit_right_register = limit_register
		if positive_step then
			exit_left_register = limit_register
			exit_right_register = index_register
		end
		exit_jumps[1] = emit_numeric_for_test(state, instruction_words, exit_left_register, exit_right_register, 1)
	else
		local zero_register<const> = constant_register(
			state,
			statement.zero_constant_index
		)
		local negative_check_jump<const> = emit_numeric_for_test(state, instruction_words, zero_register, step_register, 0)
		exit_jumps[1] = emit_numeric_for_test(state, instruction_words, limit_register, index_register, 1)
		local body_jump<const> = bytecode.emit_signed_abx(
			instruction_words,
			isa.op_jmp,
			0,
			0
		)
		bytecode.patch_branch(
			instruction_words,
			negative_check_jump,
			#instruction_words - negative_check_jump
		)
		exit_jumps[2] = emit_numeric_for_test(state, instruction_words, index_register, limit_register, 1)
		bytecode.patch_branch(
			instruction_words,
			body_jump,
			#instruction_words - body_jump
		)
	end

	local break_jumps<const> = {}
	local loop_stack<const> = state.loop_stack
	loop_stack[#loop_stack + 1] = break_jumps
	emit_block(state, instruction_words, statement.block)
	loop_stack[#loop_stack] = nil
	local advance<const> = reserve_register(state)
	local index_word<const>, index_tag<const> = reserve_register(state), reserve_register(state)
	local step_word<const>, step_tag<const> = reserve_register(state), reserve_register(state)
	bytecode.emit_abc(instruction_words, isa.op_mov, index_word, index_register, isa.move_payload)
	bytecode.emit_abc(instruction_words, isa.op_mov, index_tag, index_register, isa.move_tag)
	bytecode.emit_abc(instruction_words, isa.op_mov, step_word, step_register, isa.move_payload)
	bytecode.emit_abc(instruction_words, isa.op_mov, step_tag, step_register, isa.move_tag)
	emit_software_call(state, instruction_words, advance, startup.arith_add_pc, startup.arith_add_width)
	emit_numeric_result(instruction_words, index_register, advance, false)
	state.free_register = advance
	emit_backedge_poll(state, instruction_words)
	local back_jump<const> = bytecode.emit_signed_abx(
		instruction_words,
		isa.op_jmp,
		0,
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

local emit_break_statement<const> = function(state, instruction_words)
	local loop_stack<const> = state.loop_stack
	local break_jumps<const> = loop_stack[#loop_stack]
	break_jumps[#break_jumps + 1] = bytecode.emit_signed_abx(
		instruction_words,
		isa.op_jmp,
		0,
		0
	)
end

emit_statement = function(state, instruction_words, statement)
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
			0
		)
	elseif kind == syntax.local_statement then
		emit_local_statement(state, instruction_words, statement)
	elseif kind == syntax.if_statement then
		emit_if_statement(state, instruction_words, statement)
	elseif kind == syntax.while_statement then
		emit_while_statement(state, instruction_words, statement)
	elseif kind == syntax.numeric_for_statement then
		emit_numeric_for_statement(state, instruction_words, statement)
	elseif kind == syntax.break_statement then
		emit_break_statement(state, instruction_words)
	else
		emit_return_statement(state, instruction_words, statement)
	end
end

emit_block = function(state, instruction_words, block)
	local statements<const> = block.statements
	for index = 1, #statements do
		emit_statement(state, instruction_words, statements[index])
		state.free_register = state.temporary_register_base
	end
end

local compile_function<const> = function(state)
	local parameter_count<const> = state.parameter_count
	local instruction_words<const> = {}
	state.indirect_transfers = {}
	state.table_read_transfers, state.table_write_transfers, state.table_fresh_transfers = {}, {}, {}
	local semantic_state<const> = state.function_expression.semantic_state
	local upvalues<const> = semantic_state.upvalues
	if parameter_count ~= 0 then calls.arguments(instruction_words, isa.call_first_local, 0, parameter_count) end
	local fixed_register_count = isa.call_first_local + parameter_count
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
	fixed_register_count = fixed_register_count + state.local_count
	local constant_indices<const> = state.constant_indices
	for index = 1, #constant_indices do
		local const_index<const> = constant_indices[index]
		state.constant_register_by_index[const_index] = fixed_register_count
		fixed_register_count = fixed_register_count + 1
	end
	if state.is_root or #semantic_state.children > 0 then
		state.owner_register = fixed_register_count
		fixed_register_count = fixed_register_count + 1
	end
	state.caller_function_register = constant_register(state, state.function_expression.function_address_constant_index)
	local first_temporary_register<const> = fixed_register_count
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
			emit_capture(state, instruction_words, register, upvalue.upvalue_index, false)
		end
	end
	if state.is_root then
		emit_capture(state, instruction_words, state.owner_register, state.owner_upvalue_index, false)
		for index = 1, #constant_indices do
			local const_index<const> = constant_indices[index]
			emit_index(state, instruction_words, state.constant_register_by_index[const_index], state.owner_register, const_index, true)
		end
	else
		for index = 1, #constant_indices do
			local const_index<const> = constant_indices[index]
			emit_capture(state, instruction_words, state.constant_register_by_index[const_index], state.constant_upvalue_by_index[const_index], false)
		end
		if state.owner_register ~= nil then
			emit_capture(state, instruction_words, state.owner_register, state.owner_upvalue_index, false)
		end
	end
	if #semantic_state.children > 0 then state.capture_exits = {} end
	local statements<const> = state.function_expression.body.statements
	emit_block(state, instruction_words, state.function_expression.body)
	if #statements == 0
		or statements[#statements].kind ~= syntax.return_statement then
		bytecode.emit_return(instruction_words, 0, 0, state.capture_exits)
	end

	if state.capture_exits then
		for i = 1, #state.capture_exits do
			local branch<const> = state.capture_exits[i]
			bytecode.patch_branch(instruction_words, branch, #instruction_words - branch)
		end
		-- The open result tuple can extend beyond the static temporaries. Borrow
		-- the slots past its end, which the published header describes, keeping
		-- the link and tuple live across close_scope.
		local top<const>, base<const>, one<const> = isa.call_work, isa.call_source, isa.call_one
		bytecode.emit_abc(instruction_words, isa.op_mov, base, 0, isa.move_read_base)
		bytecode.emit_abc(instruction_words, isa.op_add, top, isa.call_first, isa.call_count)
		bytecode.emit_abc(instruction_words, isa.op_sub, top, top, base)
		bytecode.emit_integer(instruction_words, one, first_temporary_register)
		bytecode.emit_abc(instruction_words, isa.op_ilt, 1, top, one)
		bytecode.emit_abc(instruction_words, isa.op_mov, top, one, 0)
		bytecode.emit_abc(instruction_words, isa.op_mov, top, base, isa.move_write_indexed)
		bytecode.emit_abc(instruction_words, isa.op_add, top, top, base)
		bytecode.emit_abc(instruction_words, isa.op_mov, 0, top, isa.move_set_base)
		bytecode.emit_abc(instruction_words, isa.op_mov, 2, 0, 0)
		emit_software_call(state, instruction_words, 1, startup.close_scope_pc, startup.close_scope_width)
		bytecode.emit_abc(instruction_words, isa.op_mov, 0, 0, isa.move_set_base)
		bytecode.emit_abc(instruction_words, isa.op_jreg, isa.call_link, 0, 0)
		state.max_stack = state.max_stack + 1 + startup.close_scope_width
	end

	calls.finish_transfers(instruction_words, state)
	return {
		instruction_words = instruction_words,
		stack_maps = no_stack_maps,
		parameter_count = parameter_count,
		is_vararg = state.function_expression.is_vararg,
		max_stack = state.max_stack,
		upvalue_records = state.upvalue_records,
	}
end

local collect_functions
collect_functions = function(function_expression, out)
	out[#out + 1] = function_expression
	local children<const> = function_expression.semantic_state.children
	for index = 1, #children do
		collect_functions(children[index], out)
	end
end

local binding_register<const> = function(state, binding)
	if binding.kind == 'parameter' then
		return isa.call_first_local + binding.register
	end
	return state.local_register_base + binding.slot
end

local sort_numbers<const> = function(values)
	for index = 2, #values do
		local value<const> = values[index]
		local insertion_index = index
		while insertion_index > 1 and values[insertion_index - 1] > value do
			values[insertion_index] = values[insertion_index - 1]
			insertion_index = insertion_index - 1
		end
		values[insertion_index] = value
	end
end

local collect_required_constants<const> = function(state)
	local indices<const> = {}
	local required<const> = state.required_constant_by_index
	for const_index in pairs(required) do
		indices[#indices + 1] = const_index
	end
	sort_numbers(indices)
	state.constant_indices = indices
end

local fixed_register_count<const> = function(state)
	local count = isa.call_first_local + state.parameter_count + state.local_count
	local upvalues<const> = state.function_expression.semantic_state.upvalues
	for index = 1, #upvalues do
		local upvalue<const> = upvalues[index]
		if upvalue.binding.is_const
		and (upvalue.direct_use_count > 1 or upvalue.used_in_loop) then
			count = count + 1
		end
	end
	for _ in pairs(state.required_constant_by_index) do
		count = count + 1
	end
	if state.parent == nil
		or #state.function_expression.semantic_state.children > 0 then
		count = count + 1
	end
	return count
end

local prepare_required_constants<const> = function(states)
	for index = 1, #states do
		local state<const> = states[index]
		local required<const> = {}
		for const_index in pairs(state.direct_constant_by_index) do
			required[const_index] = true
		end
		state.required_constant_by_index = required
	end
	for index = #states, 1, -1 do
		local state<const> = states[index]
		if fixed_register_count(state) > isa.max_wide_operand then
			materialize_block_immediates(
				state,
				state.function_expression.body
			)
			for const_index in pairs(state.direct_constant_by_index) do
				state.required_constant_by_index[const_index] = true
			end
		end
		collect_required_constants(state)
		local parent<const> = state.parent
		if parent ~= nil then
			local parent_required<const> = parent.required_constant_by_index
			for const_index in pairs(state.required_constant_by_index) do
				parent_required[const_index] = true
			end
		end
	end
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
				index = binding_register(parent, upvalue.index),
			}
		else
			records[index] = {
				in_stack = false,
				index = upvalue.index,
			}
		end
	end
	local constant_indices<const> = state.constant_indices
	for index = 1, #constant_indices do
		local const_index<const> = constant_indices[index]
		local record_index<const> = #records
		state.constant_upvalue_by_index[const_index] = record_index
		records[record_index + 1] = {
			in_stack = true,
			index = parent.constant_register_by_index[const_index],
		}
	end
	state.owner_upvalue_index = #records
	records[state.owner_upvalue_index + 1] = {
		in_stack = true,
		index = parent.owner_register,
	}
	state.upvalue_records = records
end

function compiler.compile(chunk, chunk_name, root_const_pool_register, environment, external_scope)
	local root_function<const> = semantic.bind(
		chunk,
		chunk_name,
		environment ~= nil,
		external_scope and external_scope.names
	)
	local function_expressions<const> = {}
	collect_functions(root_function, function_expressions)
	local program<const> = {
		const_pool = {},
		constant_index_by_value = {},
		float_constant_index_by_bits = {},
		environment = environment,
		external_scope = external_scope,
	}
	local states<const> = {}
	local state_by_semantic<const> = {}
	for index = 1, #function_expressions do
		local function_expression<const> = function_expressions[index]
		local state<const> = prepare_codegen(program, function_expression)
		states[index] = state
		state_by_semantic[function_expression.semantic_state] = state
	end
	local const_pool<const> = program.const_pool
	local const_relocations<const> = {}
	for index = 1, #states do
		local state<const> = states[index]
		local function_expression<const> = state.function_expression
		local const_index<const> = #const_pool + 1
		const_pool[const_index] = false
		function_expression.function_address_constant_index = const_index
		state.direct_constant_by_index[const_index] = true
		const_relocations[#const_relocations + 1] = {
			const_index = const_index,
			proto_index = index,
		}
	end
	for index = 2, #states do
		local state<const> = states[index]
		local parent<const> = state_by_semantic[state.function_expression.semantic_state.parent]
		state.parent = parent
		parent.direct_constant_by_index[
			state.function_expression.function_address_constant_index
		] = true
	end
	prepare_required_constants(states)
	local max_stack<const> = isa.max_ext_register_a + 1
	local root_state<const> = states[1]
	root_state.is_root = true
	root_state.owner_upvalue_index = 0
	root_state.upvalue_records = {
		{
			in_stack = true,
			index = root_const_pool_register,
		},
	}
	local protos<const> = {}
	for index = 1, #states do
		local state<const> = states[index]
		if index > 1 then
			build_upvalue_records(state)
		end
		local proto<const> = compile_function(state)
		if proto.max_stack > max_stack then
			error('[load:' .. chunk_name .. '] function or expression needs too many registers')
		end
		protos[index] = proto
	end
	program.protos = protos
	program.root_proto_index = 1
	program.const_relocations = const_relocations
	return program
end

return compiler
