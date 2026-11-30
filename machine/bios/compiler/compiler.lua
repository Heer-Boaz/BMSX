local types<const> = require('kernel/value_type')
local numeric_only<const> = require('kernel/value_order').numeric_only
local startup<const> = require('bmsx/startup')
local maps<const> = require('compiler/stack_maps')
local bytecode<const> = require('compiler/bytecode')
local isa<const> = require('bmsx/blua32')
local semantic<const> = require('compiler/semantic')
local syntax<const> = require('compiler/syntax')

local calls<const> = require('compiler/call')

local compiler<const> = {}

-- Generated functions use the namespace operations, not the mutable public bindings.
local read_global<const> = require('kernel/named_global').read

local events<const> = require('kernel/interrupts')
local dispatch<const> = require('kernel/vblank_irq').dispatch

-- Loaded chunks may have a private _ENV. Hardware events belong to the
-- running cartridge, not to the chunk's environment.
local deliver_callback<const> = function()
	local flags<const> = dispatch(0)
	if flags then
		local payload<const>, tag<const> = read_global(blua32.payload('irq'), types.string_tag)
		local handler<const> = blua32.value_from_words(payload, tag)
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
	if kind == syntax.vararg_expression then
		state.reads_extra_tuple = true
		return
	end
	if kind == syntax.nil_literal_expression or kind == syntax.boolean_literal_expression then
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
		if expression.intrinsic == nil then prepare_value_operands(state, expression.callee)
		elseif expression.intrinsic == 'argument_suffix' then state.reads_extra_tuple = true end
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
		direct_constant_by_index = {},
		required_constant_by_index = {},
		constant_register_by_index = {},
		constant_upvalue_by_index = {},
		immutable_upvalue_register_by_index = {},
	}
	prepare_block_operands(state, state.function_expression.body)
	return state
end

local reserve_lanes<const> = function(state, width)
	local register<const> = state.free_register
	local free_register<const> = register + width
	state.free_register = free_register
	local temporaries<const> = state.temporary_roots
	for lane = register, free_register - 1 do temporaries[lane] = nil end
	if free_register > state.max_stack then
		state.max_stack = free_register
	end
	return register
end

local environment_register<const> = function(state)
	return constant_register(
		state,
		state.environment_constant_index
	)
end

local emit_software_call<const> = function(state, instructions, base, pc, width, exit_map)
	local extent<const> = base + width
	if extent > state.max_stack then state.max_stack = extent end
	if base ~= 0 then bytecode.emit_add_base(instructions, base) end
	bytecode.emit_integer(instructions, 0, pc)
	bytecode.emit_abc(instructions, isa.op_jreg, 0, 0, isa.register_jump_link)
	local continuation<const> = #instructions
	if exit_map then
		exit_map.pc_offset = continuation * isa.instruction_bytes
		state.stack_maps[#state.stack_maps + 1] = exit_map
	else maps.record(state, continuation, base) end
	state.stack_maps[#state.stack_maps].lent_delta = exit_map and isa.stack_map_saved_basis or base
	if base ~= 0 then bytecode.emit_add_base(instructions, -base) end
end

-- Project directly from the two returned words; neither names a result cell.
local emit_pair_result<const> = function(words, target, base, selection)
	if selection == nil then
		bytecode.emit_move_pair(words, target, base)
	else
		bytecode.emit_abc(words, isa.op_mov, target, base + (selection >> 2), 0)
	end
end

local emit_capture<const> = function(state, words, register, capture, write, result_word_offset)
	local call<const> = reserve_lanes(state, 1)
	local cell<const> = reserve_lanes(state, 1)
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
		local payload<const> = reserve_lanes(state, 1)
		local tag<const> = reserve_lanes(state, 1)
		bytecode.emit_move_pair(words, payload, register)
		emit_software_call(state, words, call, startup.write_capture_pc, startup.write_capture_width)
	else
		emit_software_call(state, words, call, startup.read_capture_pc, startup.read_capture_width)
		emit_pair_result(words, register, call, result_word_offset)
	end
	state.free_register = call
end

local emit_index<const> = function(state, words, target, receiver, key, immediate, result_word_offset)
	local call<const> = reserve_lanes(state, isa.call_first_local)
	bytecode.emit_integer(words, call + isa.call_closure, startup.index_table)
	bytecode.emit_integer(words, call + isa.call_closure_tag, types.code_tag)
	local arg<const> = reserve_lanes(state, 2)
	local index<const> = reserve_lanes(state, 2)
	bytecode.emit_move_pair(words, arg, receiver)
	if immediate then
		bytecode.emit_integer(words, index, key)
		bytecode.emit_integer(words, index + 1, types.integer_tag)
	else
		bytecode.emit_move_pair(words, index, key)
	end
	calls.invoke(state, words, call, 2, 1, arg)
	emit_pair_result(words, target, arg, result_word_offset)
	state.free_register = call
end

local patch_jumps<const> = function(instruction_words, jumps)
	local target_index<const> = #instruction_words + 1
	for index = 1, #jumps do
		local jump_index<const> = jumps[index]
		bytecode.patch_signed_abx(
			instruction_words,
			jump_index,
			target_index - jump_index - 1
		)
	end
end

local emit_condition_jumps
local emit_value
local emit_pair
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
			local home<const> = state.immutable_upvalue_register_by_index[upvalue.upvalue_index]
			return result_word_offset ~= nil and home + (result_word_offset >> 2) or home
		end
		if expression.environment_key ~= nil then
			emit_index(state, instruction_words, target, environment_register(state), constant_register(state, expression.constant_index), false, result_word_offset)
			return target
		end
		if expression.accessor_constant_index ~= nil then
			local base<const> = reserve_lanes(state, isa.call_first_local + 2)
			bytecode.emit_move_pair(instruction_words, base + isa.call_closure, constant_register(state, expression.accessor_constant_index))
			bytecode.emit_move_pair(instruction_words, base + isa.call_first_local, constant_register(state, expression.constant_index))
			calls.invoke(state, instruction_words, base, 1, 1, base + isa.call_first_local)
			emit_pair_result(instruction_words, target, base + isa.call_first_local, result_word_offset)
			state.free_register = base
			return target
		end
		if expression.global_key ~= nil then
			-- RAM chunks inherit the caller's execution image, so image-local
			-- Named globals and external locations require symbol resolution.
			local temporary_base<const> = state.free_register
			local use_target<const> = result_word_offset ~= nil and target_is_temporary
				and target >= state.temporary_register_base
				and target + 1 == temporary_base
			local call_base = target
			if not use_target then
				call_base = reserve_lanes(state, 1)
			end
			local name_register<const> = reserve_lanes(state, 1)
			bytecode.emit_abc(instruction_words, isa.op_mov, name_register,
				constant_register(state, expression.constant_index), 0)
			local name_tag<const> = reserve_lanes(state, 1)
			bytecode.emit_integer(instruction_words, name_tag, types.string_tag)
			emit_software_call(state, instruction_words, call_base, startup.read_named_global_pc, startup.read_named_global_width)
			emit_pair_result(instruction_words, target, call_base, result_word_offset)
			state.free_register = temporary_base
			return target
		end
		local home<const> = expression.binding.lane
		return result_word_offset ~= nil and home + (result_word_offset >> 2) or home
	end
	local temporary_base<const> = state.free_register
	local base_register<const> = reserve_lanes(state, 2)
	emit_pair(state, instruction_words, expression.base, base_register, true)
	if expression.kind == syntax.index_expression and expression.key_value == nil then
		local index_register<const> = reserve_lanes(state, 2)
		emit_pair(state, instruction_words, expression.index, index_register, true)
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

local is_path<const> = function(expression)
	return expression.kind == syntax.member_expression or expression.kind == syntax.index_expression
		or expression.kind == syntax.identifier_expression
end

local emit_truth_jump<const> = function(state, words, tag, jump_on_truthy)
	local threshold<const> = reserve_lanes(state, 1)
	bytecode.emit_integer(words, threshold, types.true_tag)
	bytecode.emit_abc(words, isa.op_ilt, jump_on_truthy and 0 or 1, tag, threshold)
	local jump<const> = bytecode.emit_signed_abx(words, isa.op_jmp, 0, 0)
	state.free_register = threshold
	return jump
end

local emit_logical_expression<const> = function(state, words, expression, target, temporary)
	local saved<const> = state.free_register
	local result = target
	if not temporary then
		result = reserve_lanes(state, 2)
	end
	emit_pair(state, words, expression.left, result, true)
	local skip<const> = emit_truth_jump(state, words, result + 1, expression.operator == syntax.binary_or)
	emit_pair(state, words, expression.right, result, true)
	bytecode.patch_signed_abx(words, skip, #words - skip)
	bytecode.emit_move_pair(words, target, result)
	state.free_register = saved
	return target
end

local emit_call_expression
emit_call_expression = function(
	state,
	instruction_words,
	expression,
	target,
	target_is_temporary,
	result_count,
	tail,
	borrow_result
)
	local temporary_base<const> = state.free_register
	local intrinsic<const> = expression.intrinsic
	if intrinsic == 'register_basis' then
		bytecode.emit_abc(instruction_words, isa.op_mov, target, 0, isa.move_read_base)
		bytecode.emit_integer(instruction_words, target + 1, types.integer_tag)
		return target
	end
	if intrinsic == 'argument_count' then
		if result_count ~= 0 then
			bytecode.emit_abc(instruction_words, isa.op_mov, target, isa.call_count, 0)
			bytecode.emit_integer(instruction_words, target + 1, types.integer_tag)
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
				local slot<const> = reserve_lanes(state, 2)
				local source<const> = emit_value(state, instruction_words, arguments[index], slot, true)
				if source ~= slot then bytecode.emit_abc(instruction_words, isa.op_mov, slot, source, 0) end
				state.free_register = slot + 1
			end
			bytecode.emit_abc(instruction_words, isa.op_svc, temporary_base, count, 0)
		end
		maps.record(state, #instruction_words, temporary_base)
		state.free_register = temporary_base
		return target
	end
	if intrinsic ~= nil then
		local operand<const> = expression.arguments[1]
		if intrinsic ~= 'float_from_bits' and is_path(operand) then
			local offset<const> = intrinsic == 'tag' and offsetof(value_pair_words.tag) or offsetof(value_pair_words.payload)
			local source<const> = emit_path(state, instruction_words, operand, target, target_is_temporary, offset)
			if source ~= target then bytecode.emit_abc(instruction_words, isa.op_mov, target, source, 0) end
		else
			local pair<const> = reserve_lanes(state, 2)
			emit_pair(state, instruction_words, operand, pair, true)
			local source<const> = intrinsic == 'tag' and pair + 1 or pair
			bytecode.emit_abc(instruction_words, isa.op_mov, target, source, 0)
		end
		bytecode.emit_integer(instruction_words, target + 1, intrinsic == 'float_from_bits' and types.float_tag or types.integer_tag)
		state.free_register = temporary_base
		return target
	end
	-- The callee owns this window. The callable and each argument are
	-- evaluated directly into its header and argument lanes.
	local call_base<const> = reserve_lanes(state, isa.call_first_local)
	local first<const> = call_base + isa.call_first_local
	local method_name<const> = expression.method_name
	local callable<const> = call_base + isa.call_closure
	if method_name ~= nil then
		reserve_lanes(state, 2)
		emit_pair(state, instruction_words, expression.callee, first, true)
		emit_index(state, instruction_words, callable, first, constant_register(state, expression.method_constant_index), false, nil)
		state.temporary_roots[callable] = isa.stack_map_pair_bit | callable
	else
		emit_pair(state, instruction_words, expression.callee, callable, true)
	end
	local arguments<const> = expression.arguments
	local argument_count<const> = #arguments
	local suffix_home
	local supplied = argument_count + (method_name ~= nil and 1 or 0)
	for index = 1, argument_count do
		local argument_target<const> = reserve_lanes(state, 2)
		local argument<const> = arguments[index]
		local kind<const> = argument.kind
		if index == argument_count and (kind == syntax.vararg_expression or kind == syntax.call_expression)
			and argument.expands_results and argument.intrinsic == nil then
			suffix_home = argument_target
			if kind == syntax.vararg_expression then
				calls.arguments(instruction_words, argument_target, nil, true)
			else
				emit_call_expression(state, instruction_words, argument, argument_target, true, nil, false, true)
			end
			supplied = nil
		else
			emit_pair(state, instruction_words, argument, argument_target, true)
		end
	end
	if tail then calls.tail_invoke(state, instruction_words, call_base, supplied, suffix_home)
	else calls.invoke(state, instruction_words, call_base, supplied, result_count, target, suffix_home, borrow_result) end
	state.free_register = temporary_base
	return target
end

local emit_pair_predicate<const> = function(state, instructions, call, equality, flag_value)
	local flag<const> = call + 5
	bytecode.emit_integer(instructions, flag, flag_value)
	emit_software_call(state, instructions, call, equality and startup.equal_values_pc or startup.order_values_pc,
		equality and startup.equal_values_width or startup.order_values_width)
end

local emit_comparison_expression<const> = function(state, instructions, expression, target, jump_on_truthy, jumps)
	local temporary_base<const> = state.free_register
	local call<const> = reserve_lanes(state, 1)
	local left<const> = reserve_lanes(state, 2)
	local right<const> = reserve_lanes(state, 2)
	local flag<const> = reserve_lanes(state, 1)
	local operator<const> = expression.operator
	local equality<const> = operator == syntax.binary_equal or operator == syntax.binary_not_equal
	local reversed<const> = operator == syntax.binary_greater or operator == syntax.binary_greater_equal
	local lhs<const>, rhs<const> = reversed and right or left, reversed and left or right
	-- Swap the argument lanes for greater-than without reordering evaluation.
	emit_pair(state, instructions, expression.left, lhs, true)
	emit_pair(state, instructions, expression.right, rhs, true)
	local special<const> = operator == syntax.binary_not_equal
		or operator == syntax.binary_less_equal or operator == syntax.binary_greater_equal
	emit_pair_predicate(state, instructions, call, equality, special and 1 or 0)
	bytecode.emit_integer(instructions, flag, 1)
	if jumps ~= nil then
		bytecode.emit_abc(instructions, isa.op_ieq, jump_on_truthy and 1 or 0, call, flag)
		jumps[#jumps + 1] = bytecode.emit_signed_abx(instructions, isa.op_jmp, 0, 0)
	else
		bytecode.emit_abc(instructions, isa.op_add, target + 1, call, flag)
		bytecode.emit_integer(instructions, target, 0)
	end
	state.free_register = temporary_base
	return target
end

local emit_concat_operands
emit_concat_operands = function(state, instructions, expression)
	if expression.kind == syntax.binary_expression and expression.operator == syntax.binary_concat then
		emit_concat_operands(state, instructions, expression.left)
		emit_concat_operands(state, instructions, expression.right)
	else
		local slot<const> = reserve_lanes(state, 2)
		emit_pair(state, instructions, expression, slot, true)
	end
end

emit_pair = function(state, words, expression, target, temporary)
	local source<const> = emit_value(state, words, expression, target, temporary)
	bytecode.emit_move_pair(words, target, source)
	if target >= state.temporary_register_base then state.temporary_roots[target] = isa.stack_map_pair_bit | target end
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
		local first<const> = temporary_base
		emit_concat_operands(state, instruction_words, expression)
		local word_count<const> = state.free_register - first
		local call<const> = reserve_lanes(state, 1)
		local count<const> = reserve_lanes(state, 1)
		bytecode.emit_integer(instruction_words, count, word_count >> 1)
		emit_software_call(state, instruction_words, call, startup.concat_values_pc, startup.concat_values_width)
		bytecode.emit_abc(instruction_words, isa.op_mov, target, call, 0)
		bytecode.emit_integer(instruction_words, target + 1, types.string_tag)
		state.free_register = temporary_base
		return target
	end
	local numeric_pc<const> = numeric_entry_pc[operator]
	if numeric_pc ~= nil then
		local temporary_base<const> = state.free_register
		local call<const> = reserve_lanes(state, 1)
		local left<const> = reserve_lanes(state, 2)
		local right<const> = reserve_lanes(state, 2)
		emit_pair(state, instruction_words, expression.left, left, true)
		emit_pair(state, instruction_words, expression.right, right, true)
		emit_software_call(state, instruction_words, call, numeric_pc, numeric_entry_width[operator])
		if operator == syntax.binary_divide or operator == syntax.binary_exponent then
			bytecode.emit_abc(instruction_words, isa.op_mov, target, call, 0)
			bytecode.emit_integer(instruction_words, target + 1, types.float_tag)
		else
			bytecode.emit_move_pair(instruction_words, target, call)
		end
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
	local left<const> = reserve_lanes(state, 2)
	local right<const> = reserve_lanes(state, 2)
	emit_pair(state, instruction_words, expression.left, left, true)
	emit_pair(state, instruction_words, expression.right, right, true)
	bytecode.emit_abc(instruction_words, isa.op_band, target, left, right)
	bytecode.emit_integer(instruction_words, target + 1, types.integer_tag)
	state.free_register = temporary_base
	return target
end

local emit_table_constructor<const> = function(state, instruction_words, expression, target, target_is_temporary)
	local temporary_base<const> = state.free_register
	-- A fixed destination can still be read by a field expression. Keep the
	-- new table unpublished until all fields have been evaluated and assigned.
	local table_register = target
	if not target_is_temporary or target + 1 ~= temporary_base then
		table_register = reserve_lanes(state, 1)
	end
	local array_hint<const> = reserve_lanes(state, 1)
	local hash_hint<const> = reserve_lanes(state, 1)
	bytecode.emit_integer(instruction_words, array_hint, expression.array_size)
	bytecode.emit_integer(instruction_words, hash_hint, expression.hash_size)
	emit_software_call(state, instruction_words, table_register, startup.construct_table_pc, startup.construct_table_width)

	state.temporary_roots[table_register] = table_register | (types.table_tag << isa.stack_map_root_tag_shift)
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
		local record<const> = reserve_lanes(state, 1)
		local words<const> = reserve_lanes(state, 1)
		local tags<const> = reserve_lanes(state, 1)
		local stride<const> = reserve_lanes(state, 1)
		local kind<const> = reserve_lanes(state, 1)
		local word<const> = reserve_lanes(state, 1)
		bytecode.emit_abc(instruction_words, isa.op_mov, record, table_register, 0)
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
					bytecode.emit_abc(instruction_words, isa.op_mov, word, constant_register(state, literal.constant_index), 0)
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
		reserve_lanes(state, isa.call_first_local)
		bytecode.emit_integer(instruction_words, call + isa.call_closure, startup.assign_table)
		bytecode.emit_integer(instruction_words, call + isa.call_closure_tag, types.code_tag)
		local receiver<const> = reserve_lanes(state, 2)
		bytecode.emit_abc(instruction_words, isa.op_mov, receiver, table_register, 0)
		bytecode.emit_integer(instruction_words, receiver + 1, types.table_tag)
		local key<const> = reserve_lanes(state, 2)
		if field.key ~= nil then
			emit_pair(state, instruction_words, field.key, key, true)
		else
			bytecode.emit_integer(instruction_words, key, array_index)
			bytecode.emit_integer(instruction_words, key + 1, types.integer_tag)
			array_index = array_index + 1
		end
		local value<const> = reserve_lanes(state, 2)
		emit_pair(state, instruction_words, field.value, value, true)
		local extra<const> = reserve_lanes(state, 2)
		bytecode.emit_integer(instruction_words, extra, -1)
		bytecode.emit_integer(instruction_words, extra + 1, types.integer_tag)
		calls.invoke(state, instruction_words, call, 4, 0, 0)
	end
	if table_register ~= target then bytecode.emit_abc(instruction_words, isa.op_mov, target, table_register, 0) end
	bytecode.emit_integer(instruction_words, target + 1, types.table_tag)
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
	if kind == syntax.nil_literal_expression or kind == syntax.boolean_literal_expression then
		bytecode.emit_integer(instruction_words, target, 0)
		bytecode.emit_integer(instruction_words, target + 1, kind == syntax.nil_literal_expression and types.nil_tag
			or expression.value and types.true_tag or types.false_tag)
		return target
	end
	if expression.constant_value ~= nil then
		if expression.immediate_number == nil then return constant_register(state, expression.constant_index) end
		bytecode.emit_integer(instruction_words, target, expression.immediate_number)
		bytecode.emit_integer(instruction_words, target + 1, types.integer_tag)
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
		local temporary_base<const> = state.free_register
		local call<const> = reserve_lanes(state, isa.call_first_local)
		bytecode.emit_integer(instruction_words, call + isa.call_closure, startup.bind_function)
		bytecode.emit_integer(instruction_words, call + isa.call_closure_tag, types.code_tag)
		local prototype<const> = reserve_lanes(state, 2)
		bytecode.emit_move_pair(instruction_words, prototype, constant_register(state, expression.function_address_constant_index))
		local basis<const> = reserve_lanes(state, 2)
		bytecode.emit_abc(instruction_words, isa.op_mov, basis, 0, isa.move_read_base)
		bytecode.emit_integer(instruction_words, basis + 1, types.integer_tag)
		local parent<const> = reserve_lanes(state, 2)
		bytecode.emit_move_pair(instruction_words, parent, isa.call_closure)
		calls.invoke(state, instruction_words, call, 3, 1, target)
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
			1, false
		)
	end
	if kind == syntax.vararg_expression then
		calls.arguments(instruction_words, target, 1)
		return target
	end
	if kind == syntax.unary_expression
		and expression.constant_value == nil then
		if expression.operator == syntax.unary_length then
			local saved<const> = reserve_lanes(state, 2)
			emit_pair(state, instruction_words, expression.operand, saved, true)
			local call<const> = reserve_lanes(state, 1)
			local arg<const> = reserve_lanes(state, 1)
			local flag<const> = reserve_lanes(state, 1)
			bytecode.emit_move_pair(instruction_words, arg, saved)
			emit_software_call(state, instruction_words, call, startup.measure_length_pc, startup.measure_length_width)
			bytecode.emit_integer(instruction_words, flag, 0)
			bytecode.emit_abc(instruction_words, isa.op_ieq, 1, arg, flag)
			local plain<const> = bytecode.emit_signed_abx(instruction_words, isa.op_jmp, 0, 0)
			local first<const> = call + isa.call_first_local
			bytecode.emit_move_pair(instruction_words, call + isa.call_closure, call)
			bytecode.emit_move_pair(instruction_words, first, saved)
			bytecode.emit_move_pair(instruction_words, first + 2, saved)
			calls.invoke(state, instruction_words, call, 2, 1, target)
			local done<const> = bytecode.emit_signed_abx(instruction_words, isa.op_jmp, 0, 0)
			bytecode.patch_signed_abx(instruction_words, plain, #instruction_words - plain)
			bytecode.emit_abc(instruction_words, isa.op_mov, target, call, 0)
			bytecode.emit_integer(instruction_words, target + 1, types.integer_tag)
			bytecode.patch_signed_abx(instruction_words, done, #instruction_words - done)
			state.free_register = saved
			return target
		end
		if expression.operator == syntax.unary_not then
			local truthy<const> = {}
			emit_condition_jumps(state, instruction_words, expression.operand, true, truthy)
			bytecode.emit_integer(instruction_words, target + 1, types.true_tag)
			local done<const> = bytecode.emit_signed_abx(instruction_words, isa.op_jmp, 0, 0)
			patch_jumps(instruction_words, truthy)
			bytecode.emit_integer(instruction_words, target + 1, types.false_tag)
			bytecode.patch_signed_abx(instruction_words, done, #instruction_words - done)
			bytecode.emit_integer(instruction_words, target, 0)
			return target
		end
		if expression.operator == syntax.unary_string_id then
			return emit_value(state, instruction_words, expression.operand, target, target_is_temporary)
		end
		local call<const> = reserve_lanes(state, 1)
		local payload<const> = reserve_lanes(state, 2)
		reserve_lanes(state, 1) -- result tag comparison scratch
		emit_pair(state, instruction_words, expression.operand, payload, true)
		emit_software_call(state, instruction_words, call, startup.arith_neg_pc, startup.arith_neg_width)
		bytecode.emit_move_pair(instruction_words, target, call)
		state.free_register = call
		return target
	end

end

local emit_assignment<const> = function(
	state,
	instruction_words,
	statement
)
	local target<const> = statement.target
	if target.kind == syntax.identifier_expression then
		if target.accessor_constant_index ~= nil then
			local base<const> = reserve_lanes(state, isa.call_first_local + 4)
			local first<const> = base + isa.call_first_local
			bytecode.emit_move_pair(instruction_words, base + isa.call_closure, constant_register(state, target.accessor_constant_index))
			bytecode.emit_move_pair(instruction_words, first, constant_register(state, target.constant_index))
			emit_pair(state, instruction_words, statement.value, first + 2, true)
			calls.invoke(state, instruction_words, base, 2, 0)
			state.free_register = base
			return
		end
		if target.global_key ~= nil then
			local call<const> = reserve_lanes(state, 1)
			local name<const> = reserve_lanes(state, 2)
			local value<const> = reserve_lanes(state, 2)
			bytecode.emit_move_pair(instruction_words, name, constant_register(state, target.constant_index))
			emit_pair(state, instruction_words, statement.value, value, true)
			emit_software_call(state, instruction_words, call, startup.write_named_global_pc, startup.write_named_global_width)
			state.free_register = call
			return
		end
		if target.upvalue ~= nil then
			local value_register<const> = reserve_lanes(state, 2)
			emit_pair(state, instruction_words, statement.value, value_register, true)
			emit_capture(state, instruction_words, value_register, target.upvalue.upvalue_index, true, nil)
			state.free_register = value_register
			return
		end
		if target.environment_key == nil then
			local target_register<const> = target.binding.lane
			emit_pair(state, instruction_words, statement.value, target_register, false)
			return
		end
	end

	-- Evaluate directly into the callable’s incoming pair lanes.
	local call<const> = reserve_lanes(state, isa.call_first_local)
	bytecode.emit_integer(instruction_words, call + isa.call_closure, startup.assign_table)
	bytecode.emit_integer(instruction_words, call + isa.call_closure_tag, types.code_tag)
	local receiver<const> = reserve_lanes(state, 2)
	if target.environment_key ~= nil then
		bytecode.emit_move_pair(instruction_words, receiver, constant_register(state, state.environment_constant_index))
	else
		emit_pair(state, instruction_words, target.base, receiver, true)
	end
	local key<const> = reserve_lanes(state, 2)
	if target.kind == syntax.index_expression and target.key_value == nil then
		emit_pair(state, instruction_words, target.index, key, true)
	elseif target.immediate_index ~= nil then
		bytecode.emit_integer(instruction_words, key, target.immediate_index)
		bytecode.emit_integer(instruction_words, key + 1, types.integer_tag)
	else
		bytecode.emit_move_pair(instruction_words, key, constant_register(state, target.constant_index))
	end
	local value<const> = reserve_lanes(state, 2)
	emit_pair(state, instruction_words, statement.value, value, true)
	local extra<const> = reserve_lanes(state, 2)
	bytecode.emit_integer(instruction_words, extra, 0)
	bytecode.emit_integer(instruction_words, extra + 1, types.integer_tag)
	calls.invoke(state, instruction_words, call, 4, 0, 0)
	state.free_register = call
end

local emit_local_statement<const> = function(state, instruction_words, statement)
	local target_register<const> = statement.name.binding.lane
	local initializer<const> = statement.initializer
	if initializer == nil then
		bytecode.emit_integer(instruction_words, target_register, 0)
		bytecode.emit_integer(instruction_words, target_register + 1, types.nil_tag)
	else
		emit_pair(state, instruction_words, initializer, target_register, false)
	end
end

local emit_return_statement<const> = function(state, instruction_words, statement)
	local expressions<const> = statement.expressions
	local expression_count<const> = #expressions
	if expression_count == 0 then
		calls.return_values(instruction_words, 0, 0, state.capture_exits)
		return
	end
	if expression_count == 1 and expressions[1].kind == syntax.vararg_expression and expressions[1].expands_results then
		calls.return_arguments(instruction_words, nil, state.capture_exits)
		return
	end
	local return_target<const> = reserve_lanes(state, 2 * expression_count)
	if expression_count == 1 and expressions[1].intrinsic == 'argument_suffix' then
		local start<const> = emit_value(state, instruction_words, expressions[1].arguments[1], return_target, true)
		calls.return_arguments(instruction_words, start, state.capture_exits)
		return
	end
	for index = 1, expression_count do
		local target_register<const> = return_target + 2 * (index - 1)
		local expression<const> = expressions[index]
		local kind<const> = expression.kind
		if index == expression_count and (kind == syntax.vararg_expression or kind == syntax.call_expression)
			and expression.expands_results and expression.intrinsic == nil then
			-- When no capture-close call intervenes, RET consumes the
			-- producer's span directly. A close needs its published tuple.
			local borrow<const> = state.capture_exits == nil
			if kind == syntax.vararg_expression then
				calls.arguments(instruction_words, target_register, nil, borrow)
			else
				local tail<const> = expression_count == 1 and state.capture_exits == nil
				emit_call_expression(state, instruction_words, expression, target_register, true, nil, tail, borrow)
				if tail then return end
			end
			calls.return_values(instruction_words, return_target, nil, state.capture_exits, borrow and target_register)
			return
		end
		emit_pair(state, instruction_words, expression, target_register, true)
	end
	calls.return_values(instruction_words, return_target, expression_count, state.capture_exits)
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
	local condition_register<const> = reserve_lanes(state, 1)
	if is_path(expression) then
		local tag<const> = emit_path(state, instruction_words, expression, condition_register, true, offsetof(value_pair_words.tag))
		jumps[#jumps + 1] = emit_truth_jump(state, instruction_words, tag, jump_on_truthy)
		state.free_register = temporary_base
		return
	end
	reserve_lanes(state, 1)
	emit_pair(state, instruction_words, expression, condition_register, true)
	jumps[#jumps + 1] = emit_truth_jump(state, instruction_words, condition_register + 1, jump_on_truthy)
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
	local tmp<const> = reserve_lanes(state, 1)
	bytecode.emit_abc(instructions, isa.op_load_mem, tmp, constant_register(state, state.pending_constant), isa.memory_word)
	bytecode.emit_abc(instructions, isa.op_ieq, 1, tmp, constant_register(state, state.zero_constant))
	local clear<const> = bytecode.emit_signed_abx(instructions, isa.op_jmp, 0, 0)
	bytecode.emit_move_pair(instructions, tmp + isa.call_closure, constant_register(state, state.delivery_constant))
	calls.invoke(state, instructions, tmp, 0, 0)
	bytecode.patch_signed_abx(instructions, clear, #instructions - clear)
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
	bytecode.patch_signed_abx(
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
	local call<const> = reserve_lanes(state, 1)
	local lhs<const> = reserve_lanes(state, 2)
	local rhs<const> = reserve_lanes(state, 2)
	local flag<const> = reserve_lanes(state, 1)
	bytecode.emit_move_pair(words, lhs, left)
	bytecode.emit_move_pair(words, rhs, right)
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
	local index_register<const> = statement.variable.binding.lane
	local limit_register<const> = statement.limit_lane
	local step_register<const> = statement.step_lane
	local active<const> = state.active_roots
	local first_control<const> = #active + 1
	emit_pair(state, instruction_words, statement.start_expression, index_register, false)
	active[first_control] = isa.stack_map_pair_bit | index_register
	emit_pair(state, instruction_words, statement.limit_expression, limit_register, false)
	active[first_control + 1] = isa.stack_map_pair_bit | limit_register
	local step_expression<const> = statement.step_expression
	if step_expression == nil then
		bytecode.emit_integer(instruction_words, step_register, 1)
		bytecode.emit_integer(instruction_words, step_register + 1, types.integer_tag)
	else
		emit_pair(state, instruction_words, step_expression, step_register, false)
	end

	active[first_control + 2] = isa.stack_map_pair_bit | step_register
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
		local zero_register<const> = reserve_lanes(state, 2)
		bytecode.emit_integer(instruction_words, zero_register, 0)
		bytecode.emit_integer(instruction_words, zero_register + 1, types.integer_tag)
		local negative_check_jump<const> = emit_numeric_for_test(state, instruction_words, zero_register, step_register, 0)
		state.free_register = zero_register
		exit_jumps[1] = emit_numeric_for_test(state, instruction_words, limit_register, index_register, 1)
		local body_jump<const> = bytecode.emit_signed_abx(
			instruction_words,
			isa.op_jmp,
			0,
			0
		)
		bytecode.patch_signed_abx(
			instruction_words,
			negative_check_jump,
			#instruction_words - negative_check_jump
		)
		exit_jumps[2] = emit_numeric_for_test(state, instruction_words, index_register, limit_register, 1)
		bytecode.patch_signed_abx(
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
	local advance<const> = reserve_lanes(state, 1)
	local index_word<const> = reserve_lanes(state, 2)
	local step_word<const> = reserve_lanes(state, 2)
	bytecode.emit_move_pair(instruction_words, index_word, index_register)
	bytecode.emit_move_pair(instruction_words, step_word, step_register)
	emit_software_call(state, instruction_words, advance, startup.arith_add_pc, startup.arith_add_width)
	bytecode.emit_move_pair(instruction_words, index_register, advance)
	state.free_register = advance
	emit_backedge_poll(state, instruction_words)
	local back_jump<const> = bytecode.emit_signed_abx(
		instruction_words,
		isa.op_jmp,
		0,
		0
	)
	bytecode.patch_signed_abx(
		instruction_words,
		back_jump,
		loop_start - back_jump - 1
	)
	patch_jumps(instruction_words, exit_jumps)
	patch_jumps(instruction_words, break_jumps)
	for i = #active, first_control, -1 do active[i] = nil end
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
		local target<const> = reserve_lanes(state, 2)
		emit_call_expression(
			state,
			instruction_words,
			statement.expression,
			target,
			true,
			0, false
		)
	elseif kind == syntax.local_statement then
		emit_local_statement(state, instruction_words, statement)
		local active<const> = state.active_roots
		active[#active + 1] = isa.stack_map_pair_bit | statement.name.binding.lane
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
	local active<const> = state.active_roots
	local enclosing<const> = #active
	local statements<const> = block.statements
	for index = 1, #statements do
		emit_statement(state, instruction_words, statements[index])
		state.free_register = state.temporary_register_base
	end
	for i = #active, enclosing + 1, -1 do active[i] = nil end
end

local compile_function<const> = function(state)
	local parameter_count<const> = state.parameter_count
	local instruction_words<const> = {}
	local stack_maps<const> = {}
	state.indirect_transfers = {}
	local semantic_state<const> = state.function_expression.semantic_state
	local upvalues<const> = semantic_state.upvalues
	local extra_lane_instruction<const> = calls.enter(instruction_words, parameter_count, state.reads_extra_tuple)
	local constant_indices<const> = state.register_constants
	local first_temporary_register<const> = state.temporary_register_base
	state.free_register = first_temporary_register
	state.max_stack = first_temporary_register
	state.loop_stack = {}
	-- Capture reads and pool lookups can suspend before the prologue has
	-- populated the remaining homes. Publish only the pairs already installed.
	local initialized<const> = { isa.stack_map_pair_bit | isa.call_closure }
	for i = 1, parameter_count do
		initialized[#initialized + 1] = isa.stack_map_pair_bit | state.function_expression.parameters[i].binding.lane
	end
	local tuples<const> = {}
	state.active_roots, state.root_tuples, state.stack_maps = initialized, tuples, stack_maps
	state.temporary_roots = {}
	if state.reads_extra_tuple then
		tuples[1] = { first = isa.call_extra_lane, count = isa.call_extra_count }
	end

	for index = 1, #upvalues do
		local upvalue<const> = upvalues[index]
		if upvalue.binding.is_const
		and (upvalue.direct_use_count > 1 or upvalue.used_in_loop) then
			local register<const> = state.immutable_upvalue_register_by_index[
				upvalue.upvalue_index
			]
			emit_capture(state, instruction_words, register, upvalue.upvalue_index, false, nil)
			initialized[#initialized + 1] = isa.stack_map_pair_bit | register
		end
	end
	if state.is_root then
		emit_capture(state, instruction_words, state.owner_register, state.owner_upvalue_index, false, nil)
		initialized[#initialized + 1] = isa.stack_map_pair_bit | state.owner_register
		for index = 1, #constant_indices do
			local const_index<const> = constant_indices[index]
			emit_index(state, instruction_words, state.constant_register_by_index[const_index], state.owner_register, const_index, true, nil)
			initialized[#initialized + 1] = isa.stack_map_pair_bit | state.constant_register_by_index[const_index]
		end
	else
		for index = 1, #constant_indices do
			local const_index<const> = constant_indices[index]
			emit_capture(state, instruction_words, state.constant_register_by_index[const_index], state.constant_upvalue_by_index[const_index], false, nil)
			initialized[#initialized + 1] = isa.stack_map_pair_bit | state.constant_register_by_index[const_index]
		end
	end
	if state.opens_cells then state.capture_exits = {} end
	local statements<const> = state.function_expression.body.statements
	emit_block(state, instruction_words, state.function_expression.body)
	if #statements == 0
		or statements[#statements].kind ~= syntax.return_statement then
		calls.return_values(instruction_words, 0, 0, state.capture_exits)
	end

	if state.capture_exits then
		for i = 1, #state.capture_exits do
			local branch<const> = state.capture_exits[i]
			bytecode.patch_signed_abx(instruction_words, branch, #instruction_words - branch)
		end
		-- The open result tuple can extend beyond the static temporaries. Borrow
		-- the slots past its end, which the published header describes, keeping
		-- the link and tuple live across close_scope.
		local top<const>, base<const>, one<const> = isa.call_work, isa.call_destination, isa.call_one
		bytecode.emit_abc(instruction_words, isa.op_mov, base, 0, isa.move_read_base)
		bytecode.emit_abc(instruction_words, isa.op_add, top, isa.call_count, isa.call_count)
		bytecode.emit_abc(instruction_words, isa.op_add, top, top, isa.call_source)
		bytecode.emit_integer(instruction_words, one, first_temporary_register)
		bytecode.emit_abc(instruction_words, isa.op_ilt, 1, top, one)
		bytecode.emit_abc(instruction_words, isa.op_mov, top, one, 0)
		bytecode.emit_abc(instruction_words, isa.op_mov, top, base, isa.move_write_indexed)
		bytecode.emit_abc(instruction_words, isa.op_add, top, top, base)
		bytecode.emit_abc(instruction_words, isa.op_mov, 0, top, isa.move_set_base)
		bytecode.emit_abc(instruction_words, isa.op_mov, 2, 0, 0)
		emit_software_call(state, instruction_words, 1, startup.close_scope_pc, startup.close_scope_width, {
			roots = { isa.stack_map_pair_bit | isa.call_closure },
			tuples = { { first = isa.call_source, count = isa.call_count } },
		})
		bytecode.emit_abc(instruction_words, isa.op_mov, 0, 0, isa.move_set_base)
		calls.finish_return(instruction_words)
		state.max_stack = state.max_stack + 1 + startup.close_scope_width
	end

	calls.finish_transfers(instruction_words, state)
	if extra_lane_instruction then
		bytecode.patch_signed_abx(instruction_words, extra_lane_instruction, state.max_stack)
	end
	return {
		instruction_words = instruction_words,
		stack_maps = stack_maps,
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
	if state.parent == nil then
		state.register_constants = indices
	else
		local used<const> = {}
		for i = 1, #indices do
			local index<const> = indices[i]
			if state.direct_constant_by_index[index] then used[#used + 1] = index end
		end
		state.register_constants = used
	end
end

-- Assign permanent homes before deciding which constants require a
-- register. The immediate-width decision consumes this actual frontier;
-- it does not recalculate a second version of the activation layout.
local assign_binding_lanes<const> = function(state)
	local next_lane = isa.call_first_local
	local parameters<const> = state.function_expression.parameters
	for i = 1, #parameters do
		parameters[i].binding.lane = next_lane
		next_lane = next_lane + 2
	end
	local semantic_state<const> = state.function_expression.semantic_state
	for index = 1, #semantic_state.upvalues do
		local upvalue<const> = semantic_state.upvalues[index]
		if upvalue.binding.is_const and (upvalue.direct_use_count > 1 or upvalue.used_in_loop) then
			state.immutable_upvalue_register_by_index[upvalue.upvalue_index] = next_lane
			next_lane = next_lane + 2
		end
	end
	-- The binding, its capture descriptor and any root map name exactly
	-- this payload lane. The semantic pass assigns no register numbers.
	local locals<const> = semantic_state.locals
	for i = 1, #locals do
		local binding<const> = locals[i]
		binding.lane = next_lane
		next_lane = next_lane + 2
		local loop<const> = binding.numeric_for
		if loop ~= nil then
			loop.limit_lane, loop.step_lane = next_lane, next_lane + 2
			next_lane = next_lane + 4
		end
	end
	if state.parent == nil then
		state.owner_register = next_lane
		next_lane = next_lane + 2
	end
	return next_lane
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
		local constants_base<const> = assign_binding_lanes(state)
		collect_required_constants(state)
		if constants_base + 2 * #state.register_constants > isa.max_wide_operand then
			materialize_block_immediates(
				state,
				state.function_expression.body
			)
			for const_index in pairs(state.direct_constant_by_index) do
				state.required_constant_by_index[const_index] = true
			end
			collect_required_constants(state)
		end
		local indices<const> = state.register_constants
		for i = 1, #indices do
			state.constant_register_by_index[indices[i]] = constants_base + 2 * (i - 1)
		end
		state.temporary_register_base = constants_base + 2 * #indices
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
			parent.opens_cells = true
			records[index] = {
				in_stack = true,
				index = upvalue.index.lane,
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
		if parent.is_root then
			parent.opens_cells = true
			records[record_index + 1] = { in_stack = true, index = parent.constant_register_by_index[const_index] }
		else
			records[record_index + 1] = { in_stack = false, index = parent.constant_upvalue_by_index[const_index] }
		end
	end
	state.owner_upvalue_index = #records
	records[state.owner_upvalue_index + 1] = {
		in_stack = false,
		index = parent.owner_upvalue_index,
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
	for index = 2, #states do
		local state<const> = states[index]
		local function_expression<const> = state.function_expression
		local const_index<const> = #const_pool + 1
		const_pool[const_index] = false
		function_expression.function_address_constant_index = const_index
		const_relocations[#const_relocations + 1] = {
			const_index = const_index,
			proto_index = index,
		}
		local parent<const> = state_by_semantic[function_expression.semantic_state.parent]
		state.parent = parent
		parent.direct_constant_by_index[const_index] = true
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
	-- Bind every child to the actual parent cell or physical lane before
	-- emitting the parent. Only a new stack cell requires a close exit.
	for index = 2, #states do build_upvalue_records(states[index]) end
	local protos<const> = {}
	for index = 1, #states do
		local state<const> = states[index]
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
