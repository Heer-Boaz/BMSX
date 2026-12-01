local syntax<const> = require('compiler/syntax')
local tags<const> = require('kernel/value_type')

-- Resident compilation has the same declared source boundary as AOT compilation.
-- These tables are compiler data, not guest values or a runtime type fallback.
local contracts<const> = {}
local primitive_kind<const> = {
	['nil'] = 0, bool = 1, i32 = 2, u32 = 3, f32 = 4, word = 5, addr = 6,
	string = 7, table = 8, thread = 9, fn = 10, value = 15,
}
local effect_bit<const> = {
	read_heap = 1, write_heap = 2, alloc = 4, gc = 8, suspend = 16,
	trap = 32, callback = 64, mmio = 128, unsafe = 256,
}
local dynamic_effects<const> = 511
local alloc_effects<const> = 63
local type_nil<const> = { name = 'nil', kind = 0, nullable = false }
local type_bool<const> = { name = 'bool', kind = 1, nullable = false }
local type_i32<const> = { name = 'i32', kind = 2, nullable = false }
local type_f32<const> = { name = 'f32', kind = 4, nullable = false }
local type_table<const> = { name = 'table', kind = 8, nullable = false }
local type_value<const> = { name = 'value', kind = 15, nullable = false }
local type_string<const> = { name = 'string', kind = 7, nullable = false }

local fail<const> = function(state, node, message)
	error('[load:' .. state.chunk_name .. '] ' .. message .. ' at '
		.. tostring(node.line) .. ':' .. tostring(node.column))
end

local expand_effects<const> = function(mask)
	if (mask & 4) ~= 0 then mask = mask | alloc_effects end
	if (mask & 2) ~= 0 then mask = mask | 1 end
	return mask
end

local resolve_type
local resolve_signature
local same_type
local same_signature
local infer
local check_function
local check_block
local require_type

resolve_type = function(state, node, reference)
	if type(reference) ~= 'table' or type(reference.name) ~= 'string'
		or type(reference.nullable) ~= 'boolean' then
		fail(state, node, 'a concrete type reference is required')
	end
	if reference.resolved then return reference end
	local kind<const> = primitive_kind[reference.name]
	if kind == nil then
		local bindings<const> = state.type_bindings
		local nominal<const> = bindings ~= nil and bindings[reference.name]
		if nominal == nil then fail(state, node, "unknown type '" .. reference.name .. "'") end
		reference.kind = nominal.kind
		reference.descriptor = nominal.descriptor
	else
		reference.kind = kind
	end
	if reference.nullable and reference.kind ~= 7 and reference.kind ~= 8
		and reference.kind ~= 9 and reference.kind ~= 10 and reference.kind ~= 11 and reference.kind ~= 12 then
		fail(state, node, 'only managed references and callable types may be nullable')
	end
	if reference.kind == 10 then
		resolve_signature(state, node, reference.signature)
	end
	reference.resolved = true
	return reference
end

resolve_signature = function(state, node, signature)
	if type(signature) ~= 'table' or type(signature.parameters) ~= 'table'
		or type(signature.results) ~= 'table' or type(signature.effects) ~= 'table'
		or type(signature.variadic) ~= 'boolean' or type(signature.open_results) ~= 'boolean' then
		fail(state, node, 'a complete parameter, result and effect contract is required')
	end
	if signature.resolved then return signature end
	if signature.resolving then fail(state, node, 'a callable type cannot contain itself by value') end
	signature.resolving = true
	for index = 1, #signature.parameters do
		resolve_type(state, node, signature.parameters[index])
	end
	for index = 1, #signature.results do
		resolve_type(state, node, signature.results[index])
	end
	local mask = 0
	for index = 1, #signature.effects do
		local name<const> = signature.effects[index]
		local bit<const> = effect_bit[name]
		if bit == nil then fail(state, node, "unknown effect '" .. tostring(name) .. "'") end
		if (mask & bit) ~= 0 then fail(state, node, "duplicate effect '" .. name .. "'") end
		mask = mask | bit
	end
	signature.effect_mask = expand_effects(mask)
	signature.resolving = nil
	signature.resolved = true
	return signature
end

same_signature = function(actual, expected, subset)
	if #actual.parameters ~= #expected.parameters or #actual.results ~= #expected.results
		or actual.variadic ~= expected.variadic or actual.open_results ~= expected.open_results then return false end
	if subset then
		if (actual.effect_mask & ~expected.effect_mask) ~= 0 then return false end
	elseif actual.effect_mask ~= expected.effect_mask then return false end
	for index = 1, #actual.parameters do
		if not same_type(actual.parameters[index], expected.parameters[index], false) then return false end
	end
	for index = 1, #actual.results do
		if not same_type(actual.results[index], expected.results[index], false) then return false end
	end
	return true
end

same_type = function(actual, expected, assignment)
	if assignment and actual.kind == 0 and expected.nullable then return true end
	if actual.kind ~= expected.kind then return false end
	if actual.nullable ~= expected.nullable and (not assignment or actual.nullable) then return false end
	if actual.kind == 10 then return same_signature(actual.signature, expected.signature, assignment) end
	return actual.name == expected.name
end

local add_effects<const> = function(state, node, effects)
	state.observed_effects = state.observed_effects | effects
	if (effects & ~state.signature.effect_mask) ~= 0 then
		fail(state, node, 'operation exceeds the declared effects')
	end
end

local intrinsic_name<const> = function(expression)
	if expression.kind == syntax.identifier_expression then
		if expression.global_key ~= nil then return expression.global_key end
		return expression.environment_key
	end
	if expression.kind == syntax.member_expression then
		local base<const> = expression.base
		if base.kind == syntax.identifier_expression and (base.global_key ~= nil or base.environment_key ~= nil) then
			return (base.global_key or base.environment_key) .. '.' .. expression.identifier
		end
	end
	return nil
end

local numeric<const> = function(reference)
	return reference.kind == 2 or reference.kind == 3 or reference.kind == 4
end

local boxable_type
boxable_type = function(reference)
	if reference.kind == 3 or reference.kind == 5 or reference.kind == 6 or reference.kind == 13 then return false end
	if reference.kind ~= 10 then return true end
	local signature<const> = reference.signature
	for index = 1, #signature.parameters do
		if not boxable_type(signature.parameters[index]) then return false end
	end
	for index = 1, #signature.results do
		if not boxable_type(signature.results[index]) then return false end
	end
	return true
end

local admits_nil<const> = function(reference)
	return reference.kind == 0 or reference.kind == 15 or reference.nullable
end

-- Conversion facts belong to a consumer edge, never to the intrinsic type of
-- the expression. The backend can omit a check only with an actual type proof.
require_type = function(state, node, actual, expected)
	if same_type(actual, expected, true) then return end
	if expected.kind == 15 and boxable_type(actual) then
		node.conversion = { kind = 'box', source = actual, target = expected }
		return
	end
	if actual.kind == 15 and boxable_type(expected) then
		node.conversion = { kind = 'check', source = actual, target = expected }
		local effects = 32
		if expected.kind == 11 or expected.kind == 12 then effects = effects | 1 end
		if expected.kind == 10 then
			effects = effects | 1
			local signature<const> = expected.signature
			for index = 1, #signature.parameters do
				if signature.parameters[index].kind == 10 then effects = effects | alloc_effects end
			end
			for index = 1, #signature.results do
				if signature.results[index].kind == 10 then effects = effects | alloc_effects end
			end
		end
		add_effects(state, node, effects)
		return
	end
	fail(state, node, 'expected ' .. expected.name .. ', received ' .. actual.name)
end

local infer_call<const> = function(state, expression, expected)
	local arguments<const> = expression.arguments
	if expression.intrinsic ~= nil then
		if not state.unsafe_allowed then fail(state, expression, 'raw machine operations require an unsafe source scope') end
		add_effects(state, expression, effect_bit.unsafe)
		for index = 1, #arguments do infer(state, arguments[index], nil) end
		local operation<const> = expression.intrinsic
		if operation == 'svc' then add_effects(state, expression, 56); return {}, false end
		if operation == 'rfe' then return {}, false end
		if operation == 'float_from_bits' then return { type_f32 }, false end
		if operation == 'argument_suffix' then return {}, true end
		return { type_i32 }, false
	end
	local callee<const> = infer(state, expression.callee, nil)
	if callee.kind == 15 or expression.method_name ~= nil and callee.kind == 8 then
		for index = 1, #arguments do
			require_type(state, arguments[index], infer(state, arguments[index], type_value), type_value)
		end
		add_effects(state, expression, dynamic_effects)
		expression.dynamic_call = true
		return {}, true
	end
	if callee.kind ~= 10 or callee.nullable or expression.method_name ~= nil then
		fail(state, expression, 'this call requires a known non-null callable or a declared dynamic receiver')
	end
	local signature<const> = callee.signature
	local count<const> = #arguments
	if not signature.variadic and count > #signature.parameters then
		fail(state, expression, 'fixed call argument arity disagrees with its signature')
	end
	for index = count + 1, #signature.parameters do
		if not admits_nil(signature.parameters[index]) then
			fail(state, expression, 'missing required argument ' .. tostring(index))
		end
	end
	expression.supplied_parameters = math.max(count, #signature.parameters)
	for index = 1, count do
		local parameter<const> = signature.parameters[index] or type_value
		require_type(state, arguments[index], infer(state, arguments[index], parameter), parameter)
	end
	add_effects(state, expression, signature.effect_mask)
	expression.call_signature = signature
	return signature.results, signature.open_results
end

infer = function(state, expression, expected)
	local kind<const> = expression.kind
	local result
	if kind == syntax.nil_literal_expression then result = type_nil
	elseif kind == syntax.boolean_literal_expression then result = type_bool
	elseif kind == syntax.string_literal_expression then result = type_string
	elseif kind == syntax.number_literal_expression then
		result = blua32.tag(expression.value) == tags.integer_tag and type_i32 or type_f32
		if expected ~= nil and expected.kind == 3 then
			fail(state, expression, 'unsigned resident literals require their exact source spelling')
		end
	elseif kind == syntax.identifier_expression then
		local binding = expression.binding
		if binding == nil and expression.upvalue ~= nil then binding = expression.upvalue.binding end
		if binding ~= nil then
			result = binding.value_type
			if result == nil then fail(state, expression, 'binding has no resolved local type') end
			if binding.mutable_capture then add_effects(state, expression, 1) end
		else
			-- Named global/environment lookup is an explicitly dynamic API.
			result = type_value
			add_effects(state, expression, dynamic_effects)
		end
	elseif kind == syntax.member_expression or kind == syntax.index_expression then
		local base<const> = infer(state, expression.base, nil)
		if base.kind ~= 8 and base.kind ~= 15 then fail(state, expression, 'this value has no dynamic Table fields') end
		if kind == syntax.index_expression then
			require_type(state, expression.index, infer(state, expression.index, type_value), type_value)
		end
		add_effects(state, expression, dynamic_effects)
		result = type_value
	elseif kind == syntax.function_expression then
		check_function(state, expression, expected)
		result = { name = 'fn', kind = 10, nullable = false, signature = expression.signature }
		add_effects(state, expression, alloc_effects)
	elseif kind == syntax.call_expression then
		local results<const>, open<const> = infer_call(state, expression, expected)
		expression.result_types, expression.open_results = results, open
		if #results == 0 then
			if not open then fail(state, expression, 'a zero-result call is not a value') end
			result = type_value
		else result = results[1] end
	elseif kind == syntax.vararg_expression then
		if not state.signature.variadic then fail(state, expression, 'variadic values require ...: value') end
		result = type_value
	elseif kind == syntax.table_constructor_expression then
		for index = 1, #expression.fields do
			local field<const> = expression.fields[index]
			if field.key ~= nil and field.key.kind ~= syntax.string_literal_expression then
				require_type(state, field.key, infer(state, field.key, type_value), type_value)
			end
			require_type(state, field.value, infer(state, field.value, type_value), type_value)
		end
		add_effects(state, expression, alloc_effects)
		result = type_table
	elseif kind == syntax.unary_expression then
		local operand<const> = infer(state, expression.operand, expected)
		if expression.operator == syntax.unary_not then
			result = type_bool
		elseif expression.operator == syntax.unary_length then
			if operand.kind ~= 7 and operand.kind ~= 8 and operand.kind ~= 12 and operand.kind ~= 15 then
				fail(state, expression, 'length requires a string, table or array')
			end
			add_effects(state, expression, (operand.kind == 8 or operand.kind == 15) and dynamic_effects or 1)
			result = type_i32
		elseif expression.operator == syntax.unary_string_id then
			require_type(state, expression.operand, operand, type_string); result = type_string
		elseif numeric(operand) then result = operand
		elseif operand.kind == 15 then add_effects(state, expression, dynamic_effects); result = type_value
		else fail(state, expression, 'unary arithmetic requires a concrete numeric type') end
	elseif kind == syntax.binary_expression then
		local operator<const> = expression.operator
		local logical<const> = operator == syntax.binary_and or operator == syntax.binary_or
		local left<const> = infer(state, expression.left, logical and expected or nil)
		local right<const> = infer(state, expression.right, logical and expected or left)
		local equality<const> = operator == syntax.binary_equal or operator == syntax.binary_not_equal
		if logical then
			if expected ~= nil then
				require_type(state, expression.left, left, expected)
				require_type(state, expression.right, right, expected)
				result = expected
			elseif same_type(left, right, false) then result = left
			elseif left.kind == 15 or right.kind == 15 then
				require_type(state, expression.left, left, type_value)
				require_type(state, expression.right, right, type_value)
				result = type_value
			elseif operator == syntax.binary_or and left.nullable
				and same_type(right, left, true) then result = right
			elseif left.kind ~= 0 and left.kind ~= 1 and not left.nullable then
				result = operator == syntax.binary_or and left or right
			elseif left.kind == 0 then
				result = operator == syntax.binary_or and right or left
			else fail(state, expression, 'operand selection needs compatible known types or a declared consumer context') end
		elseif equality and (left.kind == 0 and right.nullable or right.kind == 0 and left.nullable) then
			result = type_bool
		else
			local operand_type = left
			if left.kind == 15 or right.kind == 15 then
				operand_type = type_value
				require_type(state, expression.left, left, type_value)
				require_type(state, expression.right, right, type_value)
			else require_type(state, expression.right, right, left) end
			if equality or operator >= syntax.binary_less and operator <= syntax.binary_greater_equal then
				if not equality and not numeric(operand_type) and operand_type.kind ~= 7 and operand_type.kind ~= 15 then
					fail(state, expression, 'ordered comparison requires numeric, string or explicit Value operands')
				end
				if operand_type.kind == 15 or operand_type.kind == 8 then add_effects(state, expression, dynamic_effects) end
				result = type_bool
			elseif operand_type.kind == 15 then add_effects(state, expression, dynamic_effects); result = type_value
			elseif operator == syntax.binary_concat then
				require_type(state, expression.left, left, type_string)
				add_effects(state, expression, alloc_effects); result = type_string
			elseif numeric(operand_type) then
				if operator == syntax.binary_divide or operator == syntax.binary_exponent then result = type_f32
				else result = operand_type end
				if operator == syntax.binary_floor_divide or operator == syntax.binary_modulus then add_effects(state, expression, 32) end
			else fail(state, expression, 'arithmetic requires concrete numeric operands') end
		end
	else fail(state, expression, 'no type rule exists for this expression') end
	expression.value_type = result
	return result
end

local check_return<const> = function(state, statement)
	local actual<const> = {}
	local consumers<const> = {}
	statement.result_conversions = consumers
	local expressions<const> = statement.expressions
	local open = false
	for index = 1, #expressions do
		local expression<const> = expressions[index]
		local expected<const> = state.signature.results[#actual + 1]
		if index == #expressions and expression.kind == syntax.call_expression and expression.expands_results then
			local results<const>, tail<const> = infer_call(state, expression, expected)
			expression.result_types, expression.open_results = results, tail
			for result_index = 1, #results do
				actual[#actual + 1] = results[result_index]
				consumers[#actual] = { line = expression.line, column = expression.column }
			end
			open = tail
		elseif index == #expressions and expression.kind == syntax.vararg_expression and expression.expands_results then
			infer(state, expression, type_value); open = true
		else actual[#actual + 1] = infer(state, expression, expected); consumers[#actual] = expression end
	end
	local signature<const> = state.signature
	if open and not signature.open_results or #actual < #signature.results
		or not signature.open_results and #actual ~= #signature.results then
		fail(state, statement, 'return tuple disagrees with the declared result contract')
	end
	for index = 1, #actual do
		require_type(state, consumers[index], actual[index], signature.results[index] or type_value)
	end
end

check_block = function(state, block)
	local returns = false
	for index = 1, #block.statements do
		local statement<const> = block.statements[index]
		local kind<const> = statement.kind
		if kind == syntax.local_statement then
			local reference = statement.type_ref
			if reference ~= nil then reference = resolve_type(state, statement, reference) end
			if statement.initializer ~= nil then
				local actual<const> = infer(state, statement.initializer, reference)
				if reference == nil then reference = actual else require_type(state, statement.initializer, actual, reference) end
			elseif reference == nil then fail(state, statement, 'an uninitialized local requires a concrete type') end
			statement.name.binding.value_type = reference
			if statement.name.binding.mutable_capture then add_effects(state, statement, alloc_effects) end
		elseif kind == syntax.assignment_statement then
			local target<const> = statement.target
			local binding = target.binding
			if binding == nil and target.upvalue ~= nil then binding = target.upvalue.binding end
			if binding ~= nil then
				require_type(state, statement.value, infer(state, statement.value, binding.value_type), binding.value_type)
				if binding.mutable_capture then add_effects(state, statement, 3) end
			else
				infer(state, target, nil)
				require_type(state, statement.value, infer(state, statement.value, type_value), type_value)
				add_effects(state, statement, dynamic_effects)
			end
		elseif kind == syntax.call_statement then
			local results<const>, open<const> = infer_call(state, statement.expression, nil)
			statement.expression.result_types, statement.expression.open_results = results, open
		elseif kind == syntax.return_statement then check_return(state, statement); returns = true
		elseif kind == syntax.if_statement then
			local all_return = true
			local has_else = false
			for clause_index = 1, #statement.clauses do
				local clause<const> = statement.clauses[clause_index]
				if clause.condition ~= nil then
					infer(state, clause.condition, nil)
				else has_else = true end
				if not check_block(state, clause.block) then all_return = false end
			end
			if has_else and all_return then returns = true end
		elseif kind == syntax.while_statement then
			infer(state, statement.condition, nil)
			check_block(state, statement.block)
		elseif kind == syntax.numeric_for_statement then
			local reference<const> = infer(state, statement.start_expression, nil)
			if reference.kind ~= 2 and reference.kind ~= 4 then fail(state, statement, 'numeric for controls require i32 or f32') end
			require_type(state, statement.limit_expression, infer(state, statement.limit_expression, reference), reference)
			if statement.step_expression ~= nil then
				require_type(state, statement.step_expression, infer(state, statement.step_expression, reference), reference)
			end
			statement.variable.binding.value_type = reference
			if statement.variable.binding.mutable_capture then add_effects(state, statement, alloc_effects) end
			check_block(state, statement.block)
		elseif kind ~= syntax.break_statement then fail(state, statement, 'no contract rule exists for this statement') end
	end
	return returns
end

check_function = function(parent, expression, expected)
	local signature = expression.signature
	if signature == nil then
		if expected == nil or expected.kind ~= 10 then
			fail(parent, expression, 'a function boundary requires a complete signature and effects')
		end
		signature = expected.signature
		expression.signature = signature
	end
	resolve_signature(parent, expression, signature)
	if #signature.parameters ~= #expression.parameters then
		fail(parent, expression, 'function parameter count disagrees with its declared contract')
	end
	expression.is_vararg = signature.variadic
	local state<const> = { chunk_name = parent.chunk_name, signature = signature,
		type_bindings = parent.type_bindings, unsafe_allowed = expression.unsafe == true,
		observed_effects = 0 }
	for index = 1, #expression.parameters do
		expression.parameters[index].binding.value_type = signature.parameters[index]
		if expression.parameters[index].binding.mutable_capture then add_effects(state, expression, alloc_effects) end
	end
	local returns<const> = check_block(state, expression.body)
	if not returns and #signature.results ~= 0 then
		fail(state, expression, 'fallthrough does not satisfy the declared result tuple')
	end
	expression.observed_effects = state.observed_effects
end

function contracts.check(root, chunk_name, type_bindings)
	check_function({ chunk_name = chunk_name, type_bindings = type_bindings }, root, nil)
end

contracts.resolve_type = resolve_type
contracts.resolve_signature = resolve_signature
contracts.same_type = same_type
contracts.expand_effects = expand_effects
contracts.effect_bit = effect_bit
contracts.dynamic_effects = dynamic_effects
contracts.boxable_type = boxable_type
contracts.admits_nil = admits_nil
return contracts
