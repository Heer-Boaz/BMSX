module<const>
local lexer<const> = require('compiler/lexer')
local syntax<const> = require('compiler/syntax')
local token<const> = require('compiler/token')

local parser<const> = {}

local fail<const> = function(state, message, line, column)
	error('[load:' .. state.chunk_name .. '] ' .. message .. ' at '
		.. tostring(line) .. ':' .. tostring(column))
end

local match<const> = function(state, kind)
	if state.token_kind ~= kind then
		return false
	end
	lexer.next(state)
	return true
end

local expect<const> = function(state, kind)
	if state.token_kind ~= kind then
		fail(
			state,
			"expected '" .. token.name[kind] .. "'",
			state.token_line,
			state.token_column
		)
	end
	lexer.next(state)
end

local consume_identifier<const> = function(state)
	if state.token_kind ~= token.identifier then
		fail(
			state,
			"expected '" .. token.name[token.identifier] .. "'",
			state.token_line,
			state.token_column
		)
	end
	local name<const> = state.token_lexeme
	local line<const> = state.token_line
	local column<const> = state.token_column
	lexer.next(state)
	return name, line, column
end

local identifier_expression<const> = function(name, line, column)
	return {
		kind = syntax.identifier_expression,
		name = name,
		line = line,
		column = column,
	}
end

local parse_expression
local parse_function_expression
local parse_statement
local parse_block
local parse_unary_expression
local parse_multiplicative_expression
local parse_additive_expression
local parse_concat_expression
local parse_shift_expression
local parse_bitwise_and_expression
local parse_comparison_expression
local parse_and_expression
local parse_or_expression

local end_terminators<const> = {
	[token.keyword_end] = true,
}

local if_clause_terminators<const> = {
	[token.keyword_else] = true,
	[token.keyword_elseif] = true,
	[token.keyword_end] = true,
}

local return_terminators<const> = {
	[token.semicolon] = true,
	[token.keyword_else] = true,
	[token.keyword_elseif] = true,
	[token.keyword_end] = true,
	[token.eof] = true,
}

local eof_terminators<const> = {
	[token.eof] = true,
}

local additive_operator_by_token<const> = {
	[token.plus] = syntax.binary_add,
	[token.minus] = syntax.binary_subtract,
}

local multiplicative_operator_by_token<const> = {
	[token.star] = syntax.binary_multiply,
	[token.slash] = syntax.binary_divide,
	[token.floor_divide] = syntax.binary_floor_divide,
	[token.percent] = syntax.binary_modulus,
}

local comparison_operator_by_token<const> = {
	[token.equal_equal] = syntax.binary_equal,
	[token.not_equal] = syntax.binary_not_equal,
	[token.less] = syntax.binary_less,
	[token.less_equal] = syntax.binary_less_equal,
	[token.greater] = syntax.binary_greater,
	[token.greater_equal] = syntax.binary_greater_equal,
}

local shift_operator_by_token<const> = {
	[token.shift_left] = syntax.binary_shift_left,
	[token.shift_right] = syntax.binary_shift_right,
	[token.arithmetic_shift_left] = syntax.binary_arithmetic_shift_left,
	[token.arithmetic_shift_right] = syntax.binary_arithmetic_shift_right,
}

local bitwise_and_operator_by_token<const> = {
	[token.ampersand] = syntax.binary_bitwise_and,
}

local and_operator_by_token<const> = {
	[token.keyword_and] = syntax.binary_and,
}

local or_operator_by_token<const> = {
	[token.keyword_or] = syntax.binary_or,
}

local parse_expression_list<const> = function(state)
	local values<const> = {}
	repeat
		values[#values + 1] = parse_expression(state)
	until not match(state, token.comma)
	return values
end

local parse_table<const> = function(state)
	local node<const> = {kind = syntax.table_expression, fields = {}, array_count = 0,
		line = state.token_line, column = state.token_column}
	expect(state, token.left_brace)
	while state.token_kind ~= token.right_brace do
		local key, value
		if match(state, token.left_bracket) then
			key = parse_expression(state)
			expect(state, token.right_bracket)
			expect(state, token.equal)
			value = parse_expression(state)
		else
			local first<const> = state.token_kind
			value = parse_expression(state)
			if first == token.identifier and value.kind == syntax.identifier_expression and match(state, token.equal) then
				key = {kind = syntax.string_literal_expression, constant_value = value.name, line = value.line, column = value.column}
				value = parse_expression(state)
			else
				node.array_count = node.array_count + 1
			end
		end
		node.fields[#node.fields + 1] = {key = key, value = value}
		if not match(state, token.comma) and not match(state, token.semicolon) then break end
	end
	expect(state, token.right_brace)
	return node
end

local parse_primary_expression<const> = function(state)
	local kind<const> = state.token_kind
	if kind == token.identifier then
		local expression<const> = identifier_expression(
			state.token_lexeme,
			state.token_line,
			state.token_column
		)
		lexer.next(state)
		return expression
	end
	if kind == token.number then
		local expression<const> = {
			kind = syntax.number_literal_expression,
			constant_value = state.token_literal,
			line = state.token_line,
			column = state.token_column,
		}
		lexer.next(state)
		return expression
	end
	if kind == token.string then
		local expression<const> = {
			kind = syntax.string_literal_expression,
			constant_value = state.token_literal,
			line = state.token_line,
			column = state.token_column,
		}
		lexer.next(state)
		return expression
	end
	if kind == token.keyword_false or kind == token.keyword_true then
		local expression<const> = {
			kind = syntax.boolean_literal_expression,
			value = kind == token.keyword_true,
			line = state.token_line,
			column = state.token_column,
		}
		lexer.next(state)
		return expression
	end
	if kind == token.keyword_nil then
		local expression<const> = {
			kind = syntax.nil_literal_expression,
			line = state.token_line,
			column = state.token_column,
		}
		lexer.next(state)
		return expression
	end
	if kind == token.dots then
		local expression<const> = {kind = syntax.vararg_expression, line = state.token_line, column = state.token_column}
		lexer.next(state)
		return expression
	end
	if kind == token.left_brace then return parse_table(state) end
	if kind == token.keyword_function then
		lexer.next(state)
		return parse_function_expression(state)
	end
	if match(state, token.left_parenthesis) then
		local expression<const> = parse_expression(state)
		expect(state, token.right_parenthesis)
		expression.parenthesized = true
		return expression
	end
	fail(
		state,
		'unsupported expression',
		state.token_line,
		state.token_column
	)
end

local parse_field<const> = function(state, base)
	return {kind = syntax.member_expression, base = base, key_value = consume_identifier(state),
		line = base.line, column = base.column}
end

local parse_prefix_expression<const> = function(state)
	local prefix<const> = state.token_kind == token.identifier or state.token_kind == token.left_parenthesis
	local expression = parse_primary_expression(state)
	if not prefix then return expression end
	while true do
		if match(state, token.dot) then
			expression = parse_field(state, expression)
		elseif match(state, token.left_bracket) then
			local index<const> = parse_expression(state)
			expect(state, token.right_bracket)
			expression = {
				kind = syntax.index_expression,
				base = expression,
				index = index,
				line = expression.line,
				column = expression.column,
			}
		else
			local method_name
			if match(state, token.colon) then
				method_name = consume_identifier(state)
			end
			local arguments
			if match(state, token.left_parenthesis) then
				arguments = state.token_kind == token.right_parenthesis and {} or parse_expression_list(state)
				expect(state, token.right_parenthesis)
			elseif state.token_kind == token.left_brace or state.token_kind == token.string then
				arguments = {parse_primary_expression(state)}
			elseif method_name ~= nil then
				fail(state, 'expected method arguments', state.token_line, state.token_column)
			else
				return expression
			end
			expression = {
				kind = syntax.call_expression,
				callee = expression,
				arguments = arguments,
				method_name = method_name,
				line = expression.line,
				column = expression.column,
			}
		end
	end
end

parse_unary_expression = function(state)
	local kind<const> = state.token_kind
	local operator
	if kind == token.star then
		local line<const>, column<const> = state.token_line, state.token_column
		lexer.next(state)
		return { kind = syntax.dereference_expression, base = parse_unary_expression(state), line = line, column = column }
	end
	if kind == token.minus then
		operator = syntax.unary_negate
	elseif kind == token.keyword_not then
		operator = syntax.unary_not
	elseif kind == token.hash then
		operator = syntax.unary_length
	else
		return parse_prefix_expression(state)
	end
	local line<const> = state.token_line
	local column<const> = state.token_column
	lexer.next(state)
	return {
		kind = syntax.unary_expression,
		operator = operator,
		operand = parse_unary_expression(state),
		line = line,
		column = column,
	}
end

local parse_left_associative_expression<const> = function(
	state,
	parse_operand,
	operator_by_token
)
	local expression = parse_operand(state)
	while true do
		local operator<const> = operator_by_token[state.token_kind]
		if operator == nil or (state.token_kind == token.star and state.starts_line) then
			return expression
		end
		lexer.next(state)
		expression = {
			kind = syntax.binary_expression,
			operator = operator,
			left = expression,
			right = parse_operand(state),
			line = expression.line,
			column = expression.column,
		}
	end
end

parse_multiplicative_expression = function(state)
	return parse_left_associative_expression(
		state,
		parse_unary_expression,
		multiplicative_operator_by_token
	)
end

parse_additive_expression = function(state)
	return parse_left_associative_expression(
		state,
		parse_multiplicative_expression,
		additive_operator_by_token
	)
end

parse_concat_expression = function(state)
	local left<const> = parse_additive_expression(state)
	if not match(state, token.concat) then return left end
	return {kind = syntax.binary_expression, operator = syntax.binary_concat, left = left,
		right = parse_concat_expression(state), line = left.line, column = left.column}
end

parse_shift_expression = function(state)
	return parse_left_associative_expression(
		state,
		parse_concat_expression,
		shift_operator_by_token
	)
end

parse_bitwise_and_expression = function(state)
	return parse_left_associative_expression(
		state,
		parse_shift_expression,
		bitwise_and_operator_by_token
	)
end

parse_comparison_expression = function(state)
	return parse_left_associative_expression(
		state,
		parse_bitwise_and_expression,
		comparison_operator_by_token
	)
end

parse_and_expression = function(state)
	return parse_left_associative_expression(
		state,
		parse_comparison_expression,
		and_operator_by_token
	)
end

parse_or_expression = function(state)
	return parse_left_associative_expression(
		state,
		parse_and_expression,
		or_operator_by_token
	)
end

parse_expression = function(state)
	return parse_or_expression(state)
end

local parse_assignment_or_call_statement<const> = function(state)
	local expression<const> = parse_unary_expression(state)
	if state.token_kind == token.equal or state.token_kind == token.comma then
		local targets<const> = {expression}
		while match(state, token.comma) do targets[#targets + 1] = parse_unary_expression(state) end
		expect(state, token.equal)
		return {kind = syntax.assignment_statement, targets = targets, expressions = parse_expression_list(state),
			line = expression.line, column = expression.column}
	end
	if expression.kind == syntax.call_expression and not expression.parenthesized then
		return {kind = syntax.call_statement, expression = expression, line = expression.line, column = expression.column}
	end
	fail(state, 'expected assignment or function call', expression.line, expression.column)
end

-- '<' Name '>' after the '<'; a name's own attribute overrides the one before
-- the list (Lua 5.5 §3.3.7).
local parse_attribute<const> = function(state)
	local attribute<const>, line<const>, column<const> = consume_identifier(state)
	if attribute ~= 'const' and attribute ~= 'close' then
		fail(state, "unknown attribute '" .. attribute .. "'", line, column)
	end
	expect(state, token.greater)
	return attribute
end

local parse_local_statement<const> = function(state)
	local line<const>, column<const> = state.token_line, state.token_column
	expect(state, token.keyword_local)
	local recursive<const> = match(state, token.keyword_function)
	local default<const> = not recursive and match(state, token.less) and parse_attribute(state)
	local names<const> = {}
	local closing
	repeat
		local name<const>, row<const>, col<const> = consume_identifier(state)
		local identifier<const> = identifier_expression(name, row, col)
		names[#names + 1] = identifier
		if recursive then
			return {kind = syntax.local_statement, names = names, expressions = {parse_function_expression(state)},
				recursive = true, line = line, column = column}
		end
		local attribute<const> = match(state, token.less) and parse_attribute(state) or default
		if match(state, token.colon) then
			expect(state, token.star)
			identifier.pointer_type = consume_identifier(state)
		end
		if attribute == 'close' then
			if closing ~= nil then fail(state, 'multiple to-be-closed variables in local list', row, col) end
			closing = identifier
		end
		if attribute then identifier.is_const = true end
	until not match(state, token.comma)
	return {kind = syntax.local_statement, names = names, expressions = match(state, token.equal) and parse_expression_list(state) or {},
		closing = closing, line = line, column = column}
end

local parse_global_attribute<const> = function(state)
	local line<const>, column<const> = state.token_line, state.token_column
	if parse_attribute(state) == 'close' then fail(state, 'global variables cannot be to-be-closed', line, column) end
	return true
end

-- global [attrib] Name [attrib] {',' Name [attrib]} ['=' explist], global [attrib] '*',
-- global function Name body (lparser.c globalstatflag).
local parse_global_statement<const> = function(state)
	local line<const>, column<const> = state.token_line, state.token_column
	lexer.next(state)
	if match(state, token.keyword_function) then
		local identifier<const> = identifier_expression(consume_identifier(state))
		return {kind = syntax.global_statement, targets = {identifier}, expressions = {parse_function_expression(state)},
			recursive = true, line = line, column = column}
	end
	local default<const> = match(state, token.less) and parse_global_attribute(state) or false
	if match(state, token.star) then
		return {kind = syntax.global_statement, targets = {}, expressions = {}, collective = {is_const = default},
			line = line, column = column}
	end
	local targets<const> = {}
	repeat
		local identifier<const> = identifier_expression(consume_identifier(state))
		identifier.is_const = match(state, token.less) and parse_global_attribute(state) or default
		targets[#targets + 1] = identifier
	until not match(state, token.comma)
	return {kind = syntax.global_statement, targets = targets, expressions = match(state, token.equal) and parse_expression_list(state) or {},
		line = line, column = column}
end

-- 'global' is a declaration only before '<', a Name, '*' or 'function'.
local global_statement_starts<const> = {
	[token.less] = true,
	[token.identifier] = true,
	[token.star] = true,
	[token.keyword_function] = true,
}

local parse_return_statement<const> = function(state)
	local line<const>, column<const> = state.token_line, state.token_column
	expect(state, token.keyword_return)
	return {kind = syntax.return_statement, line = line, column = column,
		expressions = return_terminators[state.token_kind] and {} or parse_expression_list(state)}
end

local parse_if_statement<const> = function(state)
	local line<const> = state.token_line
	local column<const> = state.token_column
	expect(state, token.keyword_if)
	local clauses<const> = {}
	while true do
		local condition<const> = parse_expression(state)
		expect(state, token.keyword_then)
		clauses[#clauses + 1] = {
			condition = condition,
			block = parse_block(state, if_clause_terminators),
		}
		if not match(state, token.keyword_elseif) then
			break
		end
	end
	if match(state, token.keyword_else) then
		clauses[#clauses + 1] = {
			block = parse_block(state, end_terminators),
		}
	end
	expect(state, token.keyword_end)
	return {
		kind = syntax.if_statement,
		clauses = clauses,
		line = line,
		column = column,
	}
end

local parse_for_statement<const> = function(state)
	local line<const> = state.token_line
	local column<const> = state.token_column
	expect(state, token.keyword_for)
	local name<const>, name_line<const>, name_column<const>
		= consume_identifier(state)
	local first<const> = identifier_expression(name, name_line, name_column)
	if not match(state, token.equal) then
		local names<const> = {first}
		while match(state, token.comma) do
			names[#names + 1] = identifier_expression(consume_identifier(state))
		end
		expect(state, token.keyword_in)
		local expressions<const> = parse_expression_list(state)
		expect(state, token.keyword_do)
		local block<const> = parse_block(state, end_terminators)
		expect(state, token.keyword_end)
		return {kind = syntax.generic_for_statement, names = names, expressions = expressions,
			block = block, line = line, column = column}
	end
	local start_expression<const> = parse_expression(state)
	expect(state, token.comma)
	local limit_expression<const> = parse_expression(state)
	local step_expression
	if match(state, token.comma) then
		step_expression = parse_expression(state)
	end
	expect(state, token.keyword_do)
	local block<const> = parse_block(state, end_terminators)
	expect(state, token.keyword_end)
	return {
		kind = syntax.numeric_for_statement,
		variable = first,
		start_expression = start_expression,
		limit_expression = limit_expression,
		step_expression = step_expression,
		block = block,
		line = line,
		column = column,
	}
end

local parse_while_statement<const> = function(state)
	local line<const> = state.token_line
	local column<const> = state.token_column
	expect(state, token.keyword_while)
	local condition<const> = parse_expression(state)
	expect(state, token.keyword_do)
	local block<const> = parse_block(state, end_terminators)
	expect(state, token.keyword_end)
	return {
		kind = syntax.while_statement,
		condition = condition,
		block = block,
		line = line,
		column = column,
	}
end

local parse_break_statement<const> = function(state)
	local statement<const> = {
		kind = syntax.break_statement,
		line = state.token_line,
		column = state.token_column,
	}
	expect(state, token.keyword_break)
	return statement
end

parse_statement = function(state)
	if state.token_kind == token.keyword_do then
		lexer.next(state)
		local block<const> = parse_block(state, end_terminators)
		expect(state, token.keyword_end)
		return block
	end
	if state.token_kind == token.keyword_if then
		return parse_if_statement(state)
	end
	if state.token_kind == token.keyword_for then
		return parse_for_statement(state)
	end
	if state.token_kind == token.keyword_while then
		return parse_while_statement(state)
	end
	if state.token_kind == token.keyword_break then
		return parse_break_statement(state)
	end
	if state.token_kind == token.keyword_function then
		local line<const>, column<const> = state.token_line, state.token_column
		lexer.next(state)
		local target = identifier_expression(consume_identifier(state))
		while match(state, token.dot) do target = parse_field(state, target) end
		local method<const> = match(state, token.colon)
		if method then target = parse_field(state, target) end
		return {kind = syntax.assignment_statement, targets = {target}, expressions = {parse_function_expression(state, method)},
			line = line, column = column}
	end
	if state.token_kind == token.keyword_local then
		return parse_local_statement(state)
	end
	if state.token_kind == token.keyword_return then
		return parse_return_statement(state)
	end
	if state.token_kind == token.identifier and state.token_lexeme == 'global'
		and global_statement_starts[lexer.lookahead(state)] then
		return parse_global_statement(state)
	end
	return parse_assignment_or_call_statement(state)
end

parse_block = function(state, terminators)
	local line<const> = state.token_line
	local column<const> = state.token_column
	local statements<const> = {}
	while terminators[state.token_kind] == nil and state.token_kind ~= token.eof do
		if not match(state, token.semicolon) then
			statements[#statements + 1] = parse_statement(state)
		end
	end
	return {
		kind = syntax.block,
		statements = statements,
		line = line,
		column = column,
	}
end

parse_function_expression = function(state, method)
	local line<const> = state.token_line
	local column<const> = state.token_column
	expect(state, token.left_parenthesis)
	local parameters<const> = {}
	if method then parameters[1] = identifier_expression('self', line, column) end
	local vararg = false
	if state.token_kind ~= token.right_parenthesis then
		while true do
			if match(state, token.dots) then vararg = true; break end
			local name<const>, parameter_line<const>, parameter_column<const>
				= consume_identifier(state)
			parameters[#parameters + 1] = identifier_expression(
				name,
				parameter_line,
				parameter_column
			)
			if not match(state, token.comma) then
				break
			end
		end
	end
	expect(state, token.right_parenthesis)
	local body<const> = parse_block(state, end_terminators)
	expect(state, token.keyword_end)
	return {
		kind = syntax.function_expression,
		parameters = parameters, vararg = vararg,
		body = body,
		line = line,
		column = column,
	}
end

function parser.parse(source, chunk_name)
	local state<const> = lexer.new(source, chunk_name)
	lexer.next(state)
	local line<const> = state.token_line
	local column<const> = state.token_column
	local body<const> = parse_block(state, eof_terminators)
	expect(state, token.eof)
	return {
		kind = syntax.chunk,
		body = body,
		line = line,
		column = column,
	}
end

return parser
