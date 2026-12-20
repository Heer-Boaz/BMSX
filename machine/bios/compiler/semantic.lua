module<const>
local syntax<const> = require('compiler/syntax')

local pointer_types<const> = require('bmsx/blua32').pointer_types
local semantic<const> = {}
-- The functions of the blua32 namespace are fast functions.
local blua32_functions<const> = { float_bits = __bmsx_float_bits, float_from_bits = __bmsx_float_from_bits }

local fail<const> = function(state, message, node)
	-- Generated syntax has one source position for the whole chunk.
	local context<const> = state.context
	if context.origin then node = context.origin end
	error('[load:' .. context.chunk_name .. '] ' .. message .. ' at '
		.. tostring(node.line) .. ':' .. tostring(node.column))
end

local bind_value
local bind_statement
local bind_block
local bind_function

-- One active declaration stack and name index for the chunk (lj_parse.c:
-- var_add/var_remove). Generated symbols are keys, not spellings. Only a
-- declaration or a capture needs storage, never an occurrence of its name.
local name_key<const> = function(identifier)
	if identifier.kind == syntax.generated_symbol then return identifier end
	return identifier.name
end

local declare<const> = function(state, key, kind, is_const, slot, register)
	local visible<const> = state.visible
	local declarations<const> = state.declarations
	local binding<const> = {
		key = key,
		kind = kind,
		function_state = state,
		previous = visible[key],
		is_const = is_const,
		slot = slot,
		register = register,
	}
	visible[key] = binding
	declarations[#declarations + 1] = binding
	return binding
end

local leave_scope<const> = function(state, depth, slots)
	local declarations<const> = state.declarations
	local first_capture
	for index = #declarations, depth + 1, -1 do
		local binding<const> = declarations[index]
		state.visible[binding.key] = binding.previous
		declarations[index] = nil
		if binding.captured or binding.closes then first_capture = binding.slot end
	end
	state.active_slots = slots
	return first_capture
end

local reserve_local_slot<const> = function(state)
	local slot<const> = state.active_slots
	state.active_slots = slot + 1
	if state.active_slots > state.local_count then state.local_count = state.active_slots end
	return slot
end

local bind_local_identifier<const> = function(state, identifier, is_const)
	return declare(state, name_key(identifier), syntax.local_variable, is_const, reserve_local_slot(state), nil)
end

-- Pass the resolved declaration through intervening functions. Each has
-- exactly one upvalue descriptor for it, including forwarding captures.
local resolve_upvalue
resolve_upvalue = function(state, binding)
	local existing<const> = state.upvalue_by_binding[binding]
	if existing then return existing end
	local parent<const> = state.parent
	local in_stack<const> = binding.function_state == parent
	local index = binding
	if in_stack then
		binding.captured = true
		parent.needs_close = true
	else
		index = resolve_upvalue(parent, binding).upvalue_index
	end
	local upvalues<const> = state.upvalues
	local upvalue<const> = {
		kind = syntax.upvalue,
		binding = binding,
		pointer = binding.pointer,
		in_stack = in_stack,
		index = index,
		upvalue_index = #upvalues,
		direct_use_count = 0,
		used_in_loop = false,
	}
	upvalues[#upvalues + 1] = upvalue
	state.upvalue_by_binding[binding] = upvalue
	return upvalue
end

local bind_identifier<const> = function(state, expression)
	local key<const> = name_key(expression)
	local declaration<const> = state.visible[key]
	if declaration ~= nil and declaration.kind == syntax.local_variable then
		if declaration.function_state == state then return declaration end
		local upvalue<const> = resolve_upvalue(state, declaration)
		upvalue.direct_use_count = upvalue.direct_use_count + 1
		if state.loop_depth > 0 then upvalue.used_in_loop = true end
		return upvalue
	end
	if expression.kind == syntax.identifier_expression then
		if declaration == nil and state.context.external_names ~= nil then
			local external<const> = state.context.external_names[key]
			if external ~= nil then
				if external.is_type then
					fail(state, "Struct type '" .. key .. "' is not a runtime value.", expression)
				end
				if not external.available then
					fail(state, "no live location for '" .. key .. "'", expression)
				end
				expression.external_binding = external
				if external.pointer_type then expression.pointer = pointer_types[external.pointer_type] end
				return expression
			end
		end
		if declaration ~= nil then
			expression.global_const = declaration.is_const
		else
			local access<const> = state.global_access
			if access == 'undeclared' then
				fail(state, "variable '" .. key .. "' not declared", expression)
			end
			expression.global_const = access == 'const'
		end
		if state.context.has_environment then
			expression.environment_key = key
		else
			expression.global_key = key
		end
		return expression
	end
	fail(
		state,
		"unknown local or function parameter '"
			.. expression.name .. "'",
		expression
	)
end

local bind_path<const> = function(state, expression)
	local kind<const> = expression.kind
	if kind == syntax.identifier_expression or kind == syntax.generated_symbol then
		return bind_identifier(state, expression)
	end
	if kind == syntax.member_expression or kind == syntax.index_expression or kind == syntax.dereference_expression then
		local base<const> = bind_value(state, expression.base)
		expression.base = base
		if kind == syntax.dereference_expression and not base.pointer then
			fail(state, 'pointer dereference requires a typed pointer', expression)
		end
		if kind ~= syntax.member_expression and base.pointer then expression.memory = base.pointer end
		if kind == syntax.index_expression then
			local index<const> = bind_value(state, expression.index)
			expression.index = index
			expression.key_value = index.constant_value
		end
		return expression
	end
	fail(state, 'paths must start at a visible binding', expression)
end

local bind_values<const> = function(state, expressions)
	for i = 1, #expressions do expressions[i] = bind_value(state, expressions[i]) end
end

bind_value = function(state, expression)
	local kind<const> = expression.kind
	if kind == syntax.identifier_expression or kind == syntax.generated_symbol
		or kind == syntax.member_expression or kind == syntax.index_expression or kind == syntax.dereference_expression then
		local path<const> = bind_path(state, expression)
		if kind == syntax.member_expression then
			local base<const> = path.base
			if base.kind == syntax.identifier_expression
				and (base.global_key == 'blua32' or base.environment_key == 'blua32') then
				local fast_function<const> = blua32_functions[path.key_value]
				if fast_function then
					return { kind = syntax.host_literal_expression, constant_value = fast_function, line = path.line, column = path.column }
				end
			end
		end
		return path
	elseif kind == syntax.table_expression then
		for i = 1, #expression.fields do
			local field<const> = expression.fields[i]
			if field.key then field.key = bind_value(state, field.key) end
			field.value = bind_value(state, field.value)
		end
	elseif kind == syntax.vararg_expression then
		expression.expands_results = not expression.parenthesized
		if not state.function_expression.vararg then fail(state, "cannot use '...' outside a vararg function", expression) end
	elseif kind == syntax.function_expression then
		bind_function(state.context, state, expression)
	elseif kind == syntax.binary_expression then
		expression.left = bind_value(state, expression.left)
		expression.right = bind_value(state, expression.right)
	elseif kind == syntax.call_expression then
		expression.expands_results = not expression.parenthesized
		local callee<const> = bind_value(state, expression.callee)
		expression.callee = callee
		bind_values(state, expression.arguments)
	elseif kind == syntax.unary_expression then
		if expression.operator == syntax.unary_negate and expression.operand.kind == syntax.number_literal_expression then
			expression.constant_value = -expression.operand.constant_value
		else
			expression.operand = bind_value(state, expression.operand)
		end
	end
	return expression
end

local bind_target<const> = function(state, target)
	if target.parenthesized then fail(state, 'expected assignable variable', target) end
	local resolved<const> = bind_path(state, target)
	if resolved.memory then
		local external<const> = resolved.base.external_binding
		if external and external.read_only then fail(state, 'cannot write to rodata', target) end
		return resolved
	end
	local binding
	if resolved.kind == syntax.local_variable then
		binding = resolved
	elseif resolved.kind == syntax.upvalue then
		binding = resolved.binding
	end
	if binding ~= nil then
		binding.written = true
	else
		binding = resolved.external_binding
	end
	if binding ~= nil and binding.is_const then
		fail(state, "cannot assign to const local '" .. target.name .. "'", target)
	end
	if resolved.global_const then
		fail(state, "attempt to assign to const variable '" .. target.name .. "'", target)
	end
	return resolved
end

-- lparser.c globalstatflag: the values see the scope before the names; each
-- initialized global is read back first, to fault unless it is still nil.
local bind_global_statement<const> = function(state, statement)
	local collective<const> = statement.collective
	if collective ~= nil then
		state.global_access = collective.is_const and 'const' or 'declared'
		return
	end
	local targets<const> = statement.targets
	if not statement.recursive then bind_values(state, statement.expressions) end
	for i = 1, #targets do
		local target<const> = targets[i]
		declare(state, target.name, syntax.global_statement, target.is_const, nil, nil)
	end
	if state.global_access == 'implicit' then state.global_access = 'undeclared' end
	if #statement.expressions == 0 then return end
	for i = 1, #targets do bind_identifier(state, targets[i]) end
	if statement.recursive then bind_values(state, statement.expressions) end
end

local bind_if_statement<const> = function(state, statement)
	local clauses<const> = statement.clauses
	for index = 1, #clauses do
		local clause<const> = clauses[index]
		if clause.condition ~= nil then
			clause.condition = bind_value(state, clause.condition)
		end
		bind_block(state, clause.block)
	end
end

local bind_while_statement<const> = function(state, statement)
	state.loop_depth = state.loop_depth + 1
	statement.condition = bind_value(state, statement.condition)
	bind_block(state, statement.block)
	state.loop_depth = state.loop_depth - 1
end

local bind_numeric_for_statement<const> = function(state, statement)
	statement.start_expression = bind_value(state, statement.start_expression)
	statement.limit_expression = bind_value(state, statement.limit_expression)
	local step_expression<const> = statement.step_expression
	if step_expression ~= nil then
		statement.step_expression = bind_value(state, step_expression)
	end
	local depth<const>, slots<const> = #state.declarations, state.active_slots
	statement.variable = bind_local_identifier(state, statement.variable, true)
	statement.limit_local_slot = reserve_local_slot(state)
	statement.step_local_slot = reserve_local_slot(state)
	state.loop_depth = state.loop_depth + 1
	bind_block(state, statement.block)
	state.loop_depth = state.loop_depth - 1
	local index_capture<const> = leave_scope(state, depth, slots)
	if index_capture ~= nil then statement.block.first_capture_slot = index_capture end
end

local bind_generic_for_statement<const> = function(state, statement)
	local exprs<const> = statement.expressions
	bind_values(state, statement.expressions)
	local fourth<const> = exprs[4]
	statement.has_closing = (fourth and fourth.kind ~= syntax.nil_literal_expression
		and not (fourth.kind == syntax.boolean_literal_expression and not fourth.value))
		or (#exprs < 4 and exprs[#exprs].expands_results)
	if statement.has_closing then state.needs_close = true end
	-- Lua 5.5 forlist: the iterator, state and closing value, then the variables;
	-- the first variable is the control.
	local depth<const>, slots<const> = #state.declarations, state.active_slots
	statement.base_slot = reserve_local_slot(state)
	for i = 1, 2 do reserve_local_slot(state) end
	for i = 1, #statement.names do bind_local_identifier(state, statement.names[i], i == 1) end
	-- The iterator call window spans the control and two slots after it.
	for i = #statement.names + 1, 3 do reserve_local_slot(state) end
	state.loop_depth = state.loop_depth + 1
	bind_block(state, statement.block, statement.has_closing)
	state.loop_depth = state.loop_depth - 1
	local captured<const> = leave_scope(state, depth, slots)
	if captured ~= nil then statement.block.first_capture_slot = captured end
end

bind_statement = function(state, statement)
	local kind<const> = statement.kind
	if kind == syntax.assignment_statement then
		for i = 1, #statement.targets do statement.targets[i] = bind_target(state, statement.targets[i]) end
		bind_values(state, statement.expressions)
	elseif kind == syntax.call_statement then
		statement.expression = bind_value(state, statement.expression)
	elseif kind == syntax.local_statement then
		if not statement.recursive then bind_values(state, statement.expressions) end
		for i = 1, #statement.names do
			local name<const> = statement.names[i]
			local binding<const> = bind_local_identifier(state, name, statement.is_const or name.is_const)
			if name.pointer_type then
				binding.pointer = pointer_types[name.pointer_type]
				if not binding.pointer then fail(state, "unknown scalar pointer type '" .. name.pointer_type .. "'", name) end
			end
			statement.names[i] = binding
			if name == statement.closing then
				statement.closing = binding
				binding.closes = true
				state.inside_tbc = true
				state.needs_close = true
			end
		end
		if statement.recursive then bind_values(state, statement.expressions) end
	elseif kind == syntax.global_statement then
		bind_global_statement(state, statement)
	elseif kind == syntax.return_statement then
		bind_values(state, statement.expressions)
		local call<const> = statement.expressions[1]
		if not state.inside_tbc and #statement.expressions == 1 and call.kind == syntax.call_expression
			and call.expands_results then call.tail = true end
	elseif kind == syntax.block then
		bind_block(state, statement)
	elseif kind == syntax.if_statement then
		bind_if_statement(state, statement)
	elseif kind == syntax.while_statement then
		bind_while_statement(state, statement)
	elseif kind == syntax.generic_for_statement then
		bind_generic_for_statement(state, statement)
	elseif kind == syntax.numeric_for_statement then
		bind_numeric_for_statement(state, statement)
	elseif kind == syntax.break_statement then
		if state.loop_depth == 0 then
			fail(state, 'break outside loop', statement)
		end
	else
		fail(state, 'unsupported function statement', statement)
	end
end

bind_block = function(state, block, closing)
	local inside_tbc<const> = state.inside_tbc
	if closing then state.inside_tbc = true end
	local depth<const>, slots<const> = #state.declarations, state.active_slots
	local access<const> = state.global_access
	local statements<const> = block.statements
	for index = 1, #statements do
		local statement<const> = statements[index]
		if statement.kind == syntax.return_statement and index ~= #statements then
			fail(state, 'return must be the final block statement', statement)
		end
		bind_statement(state, statement)
	end
	block.first_capture_slot = leave_scope(state, depth, slots)
	state.inside_tbc = inside_tbc
	state.global_access = access
end

bind_function = function(context, parent, expression)
	local state<const> = {
		context = context,
		function_expression = expression,
		parent = parent,
		visible = context.visible,
		declarations = context.declarations,
		active_slots = 0,
		local_count = 0,
		global_access = parent and parent.global_access or 'implicit',
		loop_depth = 0,
		upvalues = {},
		upvalue_by_binding = {},
	}
	expression.semantic_state = state
	local depth<const> = #state.declarations
	local parameters<const> = expression.parameters
	for index = 1, #parameters do
		local parameter<const> = parameters[index]
		local key<const> = name_key(parameter)
		local prior<const> = state.visible[key]
		if prior and prior.function_state == state then
			fail(state, "duplicate function parameter '" .. parameter.name .. "'", parameter)
		end
		declare(state, key, syntax.local_variable, false, nil, index - 1)
	end
	bind_block(state, expression.body)
	leave_scope(state, depth, 0)
end

function semantic.bind(chunk, chunk_name, has_environment, external_names)
	local root<const> = {
		kind = syntax.function_expression,
		parameters = {}, vararg = true,
		body = chunk.body,
	}
	bind_function({
		chunk_name = chunk_name,
		visible = {},
		declarations = {},
		origin = chunk.origin,
		has_environment = has_environment,
		external_names = external_names,
	}, nil, root)
	return root
end

return semantic
