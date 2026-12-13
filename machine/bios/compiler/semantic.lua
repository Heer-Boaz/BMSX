module<const>
local syntax<const> = require('compiler/syntax')

local semantic<const> = {}
local numeric_word_moves<const> = { float_bits = true, float_from_bits = true }

local fail<const> = function(chunk_name, message, node)
	error('[load:' .. chunk_name .. '] ' .. message .. ' at '
		.. tostring(node.line) .. ':' .. tostring(node.column))
end

local identifier_display_name<const> = function(identifier)
	local name<const> = identifier.name
	if type(name) == 'table' then
		return name.name
	end
	return name
end

local literal_value<const> = function(state, expression)
	local kind<const> = expression.kind
	if kind == syntax.number_literal_expression
		or kind == syntax.string_literal_expression then
		return expression.value
	end
	if kind == syntax.unary_expression then
		local operand<const> = expression.operand
		if expression.operator == syntax.unary_negate
			and operand.kind == syntax.number_literal_expression then
			return -operand.value
		end
	end
	fail(state.chunk_name, 'unsupported literal expression', expression)
end

local bind_value
local bind_path
local bind_statement
local bind_block
local bind_function

local begin_scope<const> = function(state)
	local scope<const> = {
		previous = state.scope,
		bindings = {},
	}
	state.scope = scope
	return scope
end

local end_scope<const> = function(state, scope)
	local bindings<const> = scope.bindings
	local first_capture
	for index = #bindings, 1, -1 do
		local binding<const> = bindings[index]
		state.local_binding_by_key[binding.key] = binding.previous
		if binding.captured or binding.closes then first_capture = binding.slot end
	end
	state.scope = scope.previous
	return first_capture
end

-- lparser.c searchvar: the innermost collective declaration decides; without
-- one, any global declaration in scope leaves free names undeclared. The scope
-- chain continues into the enclosing functions.
local free_name_access<const> = function(state)
	local declared = false
	local scope = state.scope
	while scope ~= nil do
		local collective<const> = scope.collective
		if collective ~= nil then return collective end
		if scope.declares_globals then declared = true end
		scope = scope.previous
	end
	return declared and 'undeclared' or 'implicit'
end

-- The innermost visible declaration of a name, in this function or an enclosing one.
local find_declaration<const> = function(state, key)
	local current = state
	repeat
		local binding<const> = current.local_binding_by_key[key] or current.parameter_binding_by_key[key]
		if binding ~= nil then return binding end
		current = current.parent
	until current == nil
	return nil
end

local reserve_local_slot<const> = function(state)
	local slot<const> = state.local_count
	state.local_count = slot + 1
	return slot
end

local bind_local_identifier<const> = function(state, identifier, is_const)
	local key<const> = identifier.name
	local binding<const> = {
		key = key,
		function_state = state,
		kind = 'local',
		slot = reserve_local_slot(state),
		is_const = is_const,
		previous = state.local_binding_by_key[key],
	}
	state.local_binding_by_key[key] = binding
	local bindings<const> = state.scope.bindings
	bindings[#bindings + 1] = binding
	identifier.binding = binding
end

-- A declared global names the global itself: it has no storage of its own.
local bind_global_identifier<const> = function(state, identifier)
	local key<const> = identifier.name
	local binding<const> = {
		key = key,
		function_state = state,
		kind = 'global',
		is_const = identifier.is_const,
		previous = state.local_binding_by_key[key],
	}
	state.local_binding_by_key[key] = binding
	local bindings<const> = state.scope.bindings
	bindings[#bindings + 1] = binding
end

local bind_parameters<const> = function(state)
	local parameters<const> = state.function_expression.parameters
	for index = 1, #parameters do
		local parameter<const> = parameters[index]
		local key<const> = parameter.name
		if state.parameter_binding_by_key[key] ~= nil then
			fail(
				state.chunk_name,
				"duplicate function parameter '"
					.. identifier_display_name(parameter) .. "'",
				parameter
			)
		end
		local binding<const> = {
			key = key,
			function_state = state,
			kind = 'parameter',
			register = index - 1,
			is_const = false,
		}
		state.parameter_binding_by_key[key] = binding
		parameter.binding = binding
	end
end

local add_upvalue<const> = function(state, binding, in_stack, index)
	local upvalue = state.upvalue_by_binding[binding]
	if upvalue ~= nil then
		return upvalue
	end
	local upvalues<const> = state.upvalues
	upvalue = {
		binding = binding,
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

local resolve_upvalue
resolve_upvalue = function(state, key)
	local parent<const> = state.parent
	if parent == nil then
		return nil
	end
	local binding<const> = parent.local_binding_by_key[key]
		or parent.parameter_binding_by_key[key]
	if binding ~= nil then
		binding.captured = true
		parent.needs_close = true
		return add_upvalue(state, binding, true, binding)
	end
	local parent_upvalue<const> = resolve_upvalue(parent, key)
	if parent_upvalue == nil then
		return nil
	end
	return add_upvalue(
		state,
		parent_upvalue.binding,
		false,
		parent_upvalue.upvalue_index
	)
end

local bind_identifier<const> = function(state, expression)
	local key<const> = expression.name
	local declaration<const> = find_declaration(state, key)
	if declaration ~= nil and declaration.kind ~= 'global' then
		if declaration.function_state == state then
			expression.binding = declaration
			return
		end
		local upvalue<const> = resolve_upvalue(state, key)
		upvalue.direct_use_count = upvalue.direct_use_count + 1
		if state.loop_depth > 0 then
			upvalue.used_in_loop = true
		end
		expression.upvalue = upvalue
		return
	end
	if type(key) == 'string' then
		if declaration == nil and state.external_names ~= nil then
			local external<const> = state.external_names[key]
			if external ~= nil then
				if external.is_type then
					fail(state.chunk_name, "Struct type '" .. key .. "' is not a runtime value.", expression)
				end
				if not external.available then
					fail(state.chunk_name, "no live location for '" .. key .. "'", expression)
				end
				expression.external_binding = external
				return
			end
		end
		if declaration ~= nil then
			expression.global_const = declaration.is_const
		else
			local access<const> = free_name_access(state)
			if access == 'undeclared' then
				fail(state.chunk_name, "variable '" .. key .. "' not declared", expression)
			end
			expression.global_const = access == 'const'
		end
		if state.has_environment then
			expression.environment_key = key
		else
			expression.global_key = key
		end
		return
	end
	fail(
		state.chunk_name,
		"unknown local or function parameter '"
			.. identifier_display_name(expression) .. "'",
		expression
	)
end

bind_path = function(state, expression)
	local kind<const> = expression.kind
	if kind == syntax.identifier_expression then
		bind_identifier(state, expression)
		return
	end
	if kind == syntax.member_expression then
		bind_value(state, expression.base)
		expression.key_value = expression.identifier
		return
	end
	if kind == syntax.index_expression then
		bind_value(state, expression.base)
		local index<const> = expression.index
		bind_value(state, index)
		if index.constant_value ~= nil then
			expression.key_value = index.constant_value
		end
		return
	end
	fail(state.chunk_name, 'paths must start at a visible binding', expression)
end

bind_value = function(state, expression)
	local kind<const> = expression.kind
	if kind == syntax.identifier_expression
		or kind == syntax.member_expression
		or kind == syntax.index_expression then
		bind_path(state, expression)
		return
	end
	if kind == syntax.table_expression then
		for i = 1, #expression.fields do
			local field<const> = expression.fields[i]
			if field.key then bind_value(state, field.key) end
			bind_value(state, field.value)
		end
		return
	end
	if kind == syntax.vararg_expression then
		expression.expands_results = not expression.parenthesized
		if not state.function_expression.vararg then fail(state.chunk_name, "cannot use '...' outside a vararg function", expression) end
		return
	end
	if kind == syntax.function_expression then
		local children<const> = state.children
		children[#children + 1] = expression
		bind_function(state, expression)
		return
	end
	if kind == syntax.nil_literal_expression
		or kind == syntax.boolean_literal_expression then
		return
	end
	if kind == syntax.binary_expression then
		bind_value(state, expression.left)
		bind_value(state, expression.right)
		return
	end
	if kind == syntax.call_expression then
		expression.expands_results = not expression.parenthesized
		expression.word_move = nil
		bind_value(state, expression.callee)
		local arguments<const> = expression.arguments
		for index = 1, #arguments do bind_value(state, arguments[index]) end
		local callee<const> = expression.callee
		if expression.method_name == nil and callee.kind == syntax.member_expression then
			local base<const> = callee.base
			if base.kind == syntax.identifier_expression
				and (base.global_key == 'blua32' or base.environment_key == 'blua32')
				and numeric_word_moves[callee.identifier] then
				if #arguments ~= 1 then fail(state.chunk_name, 'numeric word move expects one argument', expression) end
				expression.word_move = callee.identifier
				expression.expands_results = false
			end
		end
		return
	end
	if kind == syntax.unary_expression then
		local operator<const> = expression.operator
		local operand_kind<const> = expression.operand.kind
		if operator == syntax.unary_negate
			and operand_kind == syntax.number_literal_expression then
			expression.constant_value = literal_value(state, expression)
		else
			bind_value(state, expression.operand)
		end
		return
	end
	expression.constant_value = literal_value(state, expression)
end

local bind_target<const> = function(state, target)
	if target.parenthesized then fail(state.chunk_name, 'expected assignable variable', target) end
	bind_path(state, target)
	if target.kind == syntax.identifier_expression then
		local binding = target.binding
		if binding == nil and target.upvalue ~= nil then
			binding = target.upvalue.binding
		end
		if binding ~= nil then
			binding.written = true
		else
			binding = target.external_binding
		end
		if binding ~= nil and binding.is_const then
			fail(
				state.chunk_name,
				"cannot assign to const local '"
					.. identifier_display_name(target) .. "'",
				target
			)
		end
		if target.global_const then
			fail(state.chunk_name, "attempt to assign to const variable '" .. identifier_display_name(target) .. "'", target)
		end
	end
end

local bind_expressions<const> = function(state, statement)
	for i = 1, #statement.expressions do bind_value(state, statement.expressions[i]) end
end

-- lparser.c globalstatflag: the values see the scope before the names; each
-- initialized global is read back first, to fault unless it is still nil.
local bind_global_statement<const> = function(state, statement)
	local scope<const> = state.scope
	local collective<const> = statement.collective
	if collective ~= nil then
		scope.collective = collective.is_const and 'const' or 'declared'
		return
	end
	local targets<const> = statement.targets
	if not statement.recursive then bind_expressions(state, statement) end
	for i = 1, #targets do bind_global_identifier(state, targets[i]) end
	scope.declares_globals = true
	if #statement.expressions == 0 then return end
	local checks<const> = {}
	for i = 1, #targets do
		local target<const> = targets[i]
		bind_identifier(state, target)
		local check<const> = {kind = syntax.identifier_expression, name = target.name, line = target.line, column = target.column}
		bind_identifier(state, check)
		checks[i] = check
	end
	statement.checks = checks
	if statement.recursive then bind_expressions(state, statement) end
end

local bind_if_statement<const> = function(state, statement)
	local clauses<const> = statement.clauses
	for index = 1, #clauses do
		local clause<const> = clauses[index]
		if clause.condition ~= nil then
			bind_value(state, clause.condition)
		end
		bind_block(state, clause.block)
	end
end

local bind_while_statement<const> = function(state, statement)
	state.loop_depth = state.loop_depth + 1
	bind_value(state, statement.condition)
	bind_block(state, statement.block)
	state.loop_depth = state.loop_depth - 1
end

local bind_numeric_for_statement<const> = function(state, statement)
	bind_value(state, statement.start_expression)
	bind_value(state, statement.limit_expression)
	local step_expression<const> = statement.step_expression
	if step_expression ~= nil then
		bind_value(state, step_expression)
	end
	local scope<const> = begin_scope(state)
	bind_local_identifier(state, statement.variable, true)
	statement.limit_local_slot = reserve_local_slot(state)
	statement.step_local_slot = reserve_local_slot(state)
	state.loop_depth = state.loop_depth + 1
	bind_block(state, statement.block)
	state.loop_depth = state.loop_depth - 1
	local index_capture<const> = end_scope(state, scope)
	if index_capture ~= nil then statement.block.first_capture_slot = index_capture end
end

local bind_generic_for_statement<const> = function(state, statement)
	local exprs<const> = statement.expressions
	bind_expressions(state, statement)
	local fourth<const> = exprs[4]
	statement.has_closing = (fourth and fourth.kind ~= syntax.nil_literal_expression
		and not (fourth.kind == syntax.boolean_literal_expression and not fourth.value))
		or (#exprs < 4 and exprs[#exprs].expands_results)
	if statement.has_closing then state.needs_close = true end
	-- Lua 5.5 forlist: the iterator, state and closing value, then the variables;
	-- the first variable is the control.
	statement.base_slot = reserve_local_slot(state)
	for i = 1, 2 do reserve_local_slot(state) end
	local scope<const> = begin_scope(state)
	for i = 1, #statement.names do bind_local_identifier(state, statement.names[i], i == 1) end
	-- The iterator call window spans the control and two slots after it.
	for i = #statement.names + 1, 3 do reserve_local_slot(state) end
	state.loop_depth = state.loop_depth + 1
	bind_block(state, statement.block)
	state.loop_depth = state.loop_depth - 1
	local captured<const> = end_scope(state, scope)
	if captured ~= nil then statement.block.first_capture_slot = captured end
end

bind_statement = function(state, statement)
	local kind<const> = statement.kind
	if kind == syntax.assignment_statement then
		for i = 1, #statement.targets do bind_target(state, statement.targets[i]) end
		bind_expressions(state, statement)
	elseif kind == syntax.call_statement then
		bind_value(state, statement.expression)
	elseif kind == syntax.local_statement then
		if not statement.recursive then bind_expressions(state, statement) end
		for i = 1, #statement.names do
			local name<const> = statement.names[i]
			bind_local_identifier(state, name, name.is_const)
		end
		if statement.closing ~= nil then
			statement.closing.binding.closes = true
			state.needs_close = true
		end
		if statement.recursive then bind_expressions(state, statement) end
	elseif kind == syntax.global_statement then
		bind_global_statement(state, statement)
	elseif kind == syntax.return_statement then
		bind_expressions(state, statement)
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
			fail(state.chunk_name, 'break outside loop', statement)
		end
	else
		fail(state.chunk_name, 'unsupported function statement', statement)
	end
end

bind_block = function(state, block)
	local scope<const> = begin_scope(state)
	local statements<const> = block.statements
	for index = 1, #statements do
		local statement<const> = statements[index]
		if statement.kind == syntax.return_statement and index ~= #statements then
			fail(state.chunk_name, 'return must be the final block statement', statement)
		end
		bind_statement(state, statement)
	end
	block.first_capture_slot = end_scope(state, scope)
end

bind_function = function(parent, function_expression)
	local state<const> = {
		chunk_name = parent.chunk_name,
		function_expression = function_expression,
		parent = parent,
		children = {},
		parameter_binding_by_key = {},
		local_binding_by_key = {},
		local_count = 0,
		-- Global declarations stay in scope inside nested functions.
		scope = parent.scope,
		has_environment = parent.has_environment,
		external_names = parent.external_names,
		loop_depth = 0,
		upvalues = {},
		upvalue_by_binding = {},
	}
	function_expression.semantic_state = state
	bind_parameters(state)
	bind_block(state, function_expression.body)
	function_expression.local_count = state.local_count
end

function semantic.bind(chunk, chunk_name, has_environment, external_names)
	local root_function<const> = {
		kind = syntax.function_expression,
		parameters = {}, vararg = true,
		body = chunk.body,
		line = chunk.line,
		column = chunk.column,
	}
	local root_state<const> = {
		chunk_name = chunk_name,
		function_expression = root_function,
		parent = nil,
		children = {},
		parameter_binding_by_key = {},
		local_binding_by_key = {},
		local_count = 0,
		scope = nil,
		has_environment = has_environment,
		external_names = external_names,
		loop_depth = 0,
		upvalues = {},
		upvalue_by_binding = {},
	}
	root_function.semantic_state = root_state
	bind_block(root_state, root_function.body)
	root_function.local_count = root_state.local_count
	return root_function
end

return semantic
