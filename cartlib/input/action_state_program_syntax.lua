module<const>

-- Admission-only lowering from action-field requirements to one aggregation
-- runner. The emitted runner contains no per-field capability branches.
local action_syntax<const> = require('cartlib/input/action_syntax')
local syntax_factory<const> = lua_compiler.syntax_factory

local action_state_program_syntax<const> = {}
local requirement<const> = action_syntax.evaluation_requirement
local syntax<const> = syntax_factory.syntax
local block<const> = syntax_factory.block
local identifier<const> = syntax_factory.identifier
local generated_symbol<const> = syntax_factory.generated_symbol
local numeric_literal<const> = syntax_factory.number_literal
local boolean_literal<const> = syntax_factory.boolean_literal
local member_expression<const> = syntax_factory.member_expression
local index_expression<const> = syntax_factory.index_expression
local call_expression<const> = syntax_factory.call_expression
local binary_expression<const> = syntax_factory.binary_expression
local unary_expression<const> = syntax_factory.unary_expression
local function_expression<const> = syntax_factory.function_expression
local assignment_statement<const> = syntax_factory.assignment_statement
local local_statement<const> = syntax_factory.local_statement
local call_statement<const> = syntax_factory.call_statement
local if_clause<const> = syntax_factory.if_clause
local if_statement<const> = syntax_factory.if_statement
local numeric_for_statement<const> = syntax_factory.numeric_for_statement
local return_statement<const> = syntax_factory.return_statement
local no_edge_delta<const> = action_syntax.no_edge_delta

local symbol_state<const> = generated_symbol('state')
local symbol_frame<const> = generated_symbol('frame')
local symbol_previous_edge_id<const> = generated_symbol('previous_edge_id')
local symbol_evaluation_serial<const> = generated_symbol('evaluation_serial')
local symbol_pressed<const> = generated_symbol('pressed')
local symbol_just_pressed<const> = generated_symbol('just_pressed')
local symbol_just_released<const> = generated_symbol('just_released')
local symbol_all_just_pressed<const> = generated_symbol('all_just_pressed')
local symbol_all_just_released<const> = generated_symbol('all_just_released')
local symbol_consumed<const> = generated_symbol('consumed')
local symbol_has_press_time<const> = generated_symbol('has_press_time')
local symbol_press_time<const> = generated_symbol('press_time')
local symbol_press_id<const> = generated_symbol('press_id')
local symbol_value_q16<const> = generated_symbol('value_q16')
local symbol_value_x_q16<const> = generated_symbol('value_x_q16')
local symbol_value_y_q16<const> = generated_symbol('value_y_q16')
local symbol_min_press_delta<const> = generated_symbol('min_press_delta')
local symbol_min_release_delta<const> = generated_symbol('min_release_delta')
local symbol_sources<const> = generated_symbol('sources')
local symbol_source_index<const> = generated_symbol('source_index')
local symbol_list<const> = generated_symbol('list')
local symbol_source_all_just_pressed<const> = generated_symbol('source_all_just_pressed')
local symbol_source_all_just_released<const> = generated_symbol('source_all_just_released')
local symbol_source_value_q16<const> = generated_symbol('source_value_q16')
local symbol_source_value_x_q16<const> = generated_symbol('source_value_x_q16')
local symbol_source_value_y_q16<const> = generated_symbol('source_value_y_q16')
local symbol_button_index<const> = generated_symbol('button_index')
local symbol_button<const> = generated_symbol('button')
local symbol_button_pressed<const> = generated_symbol('button_pressed')
local symbol_button_press_edge_id<const> = generated_symbol('button_press_edge_id')
local symbol_button_release_edge_id<const> = generated_symbol('button_release_edge_id')
local symbol_button_just_pressed<const> = generated_symbol('button_just_pressed')
local symbol_button_just_released<const> = generated_symbol('button_just_released')
local symbol_button_consumed<const> = generated_symbol('button_consumed')
local symbol_press_delta<const> = generated_symbol('press_delta')
local symbol_release_delta<const> = generated_symbol('release_delta')
local symbol_button_press_time<const> = generated_symbol('button_press_time')
local symbol_button_value_q16<const> = generated_symbol('button_value_q16')
local symbol_button_value_x_q16<const> = generated_symbol('button_value_x_q16')
local symbol_button_value_y_q16<const> = generated_symbol('button_value_y_q16')

-- Runtime fields keep their table keys; accumulator references retain their
-- independently owned lexical symbols.
local direct_state_fields<const> = {
	{ key = 'pressed', symbol = symbol_pressed },
	{ key = 'just_pressed', symbol = symbol_just_pressed },
	{ key = 'just_released', symbol = symbol_just_released },
	{ key = 'all_just_pressed', symbol = symbol_all_just_pressed },
	{ key = 'all_just_released', symbol = symbol_all_just_released },
	{ key = 'consumed', symbol = symbol_consumed },
	{ key = 'press_time', symbol = symbol_press_time },
	{ key = 'press_id', symbol = symbol_press_id },
	{ key = 'value_q16', symbol = symbol_value_q16 },
}

local requirement_enabled<const> = function(mask, flag)
	return mask & flag ~= 0
end

local build_shape<const> = function(mask)
	local guarded_just_pressed<const> = requirement_enabled(mask, requirement.guarded_just_pressed)
	local repeat_state<const> = requirement_enabled(mask, requirement.repeat_state)
	local shape<const> = {
		pressed = requirement_enabled(mask, requirement.pressed) or repeat_state,
		just_pressed = requirement_enabled(mask, requirement.just_pressed)
			or guarded_just_pressed
			or repeat_state,
		just_released = requirement_enabled(mask, requirement.just_released),
		all_just_pressed = requirement_enabled(mask, requirement.all_just_pressed),
		all_just_released = requirement_enabled(mask, requirement.all_just_released),
		consumed = requirement_enabled(mask, requirement.consumed),
		press_time = requirement_enabled(mask, requirement.press_time),
		press_id = guarded_just_pressed,
		value_q16 = requirement_enabled(mask, requirement.value_q16),
		vector_q16 = requirement_enabled(mask, requirement.vector_q16),
		press_delta = requirement_enabled(mask, requirement.press_delta),
		release_delta = requirement_enabled(mask, requirement.release_delta),
		guarded_just_pressed = guarded_just_pressed,
		repeat_state = repeat_state,
	}
	shape.button_pressed = shape.pressed
		or shape.press_time
		or shape.press_delta
		or shape.consumed
	shape.button_just_pressed = shape.just_pressed
		or shape.all_just_pressed
		or shape.press_id
		or shape.consumed
	shape.button_just_released = shape.just_released
		or shape.all_just_released
		or shape.release_delta
		or shape.consumed
	return shape
end

local emit_accumulator_locals<const> = function(statements, shape)
	if shape.pressed then
		statements[#statements + 1] = local_statement(
			symbol_pressed,
			boolean_literal(false),
			false
		)
	end
	if shape.just_pressed then
		statements[#statements + 1] = local_statement(
			symbol_just_pressed,
			boolean_literal(false),
			false
		)
	end
	if shape.just_released then
		statements[#statements + 1] = local_statement(
			symbol_just_released,
			boolean_literal(false),
			false
		)
	end
	if shape.all_just_pressed then
		statements[#statements + 1] = local_statement(
			symbol_all_just_pressed,
			boolean_literal(false),
			false
		)
	end
	if shape.all_just_released then
		statements[#statements + 1] = local_statement(
			symbol_all_just_released,
			boolean_literal(false),
			false
		)
	end
	if shape.consumed then
		statements[#statements + 1] = local_statement(
			symbol_consumed,
			boolean_literal(false),
			false
		)
	end
	if shape.press_time then
		statements[#statements + 1] = local_statement(
			symbol_has_press_time,
			boolean_literal(false),
			false
		)
		statements[#statements + 1] = local_statement(
			symbol_press_time,
			numeric_literal(0),
			false
		)
	end
	if shape.press_id then
		statements[#statements + 1] = local_statement(
			symbol_press_id,
			numeric_literal(0),
			false
		)
	end
	if shape.value_q16 then
		statements[#statements + 1] = local_statement(
			symbol_value_q16,
			numeric_literal(0),
			false
		)
	end
	if shape.vector_q16 then
		statements[#statements + 1] = local_statement(
			symbol_value_x_q16,
			numeric_literal(0),
			false
		)
		statements[#statements + 1] = local_statement(
			symbol_value_y_q16,
			numeric_literal(0),
			false
		)
	end
	if shape.press_delta then
		statements[#statements + 1] = local_statement(
			symbol_min_press_delta,
			numeric_literal(no_edge_delta),
			false
		)
	end
	if shape.release_delta then
		statements[#statements + 1] = local_statement(
			symbol_min_release_delta,
			numeric_literal(no_edge_delta),
			false
		)
	end
end

local emit_button_captures<const> = function(statements, shape)
	statements[#statements + 1] = local_statement(
		symbol_button,
		index_expression(symbol_list, symbol_button_index),
		true
	)
	if shape.button_pressed then
		statements[#statements + 1] = local_statement(
			symbol_button_pressed,
			member_expression(symbol_button, 'pressed'),
			true
		)
	end
	if shape.button_just_pressed then
		statements[#statements + 1] = local_statement(
			symbol_button_press_edge_id,
			member_expression(symbol_button, 'press_edge_id'),
			true
		)
		statements[#statements + 1] = local_statement(
			symbol_button_just_pressed,
			binary_expression(
				syntax.binary_greater,
				symbol_button_press_edge_id,
				symbol_previous_edge_id
			),
			true
		)
	end
	if shape.button_just_released then
		statements[#statements + 1] = local_statement(
			symbol_button_release_edge_id,
			member_expression(symbol_button, 'release_edge_id'),
			true
		)
		statements[#statements + 1] = local_statement(
			symbol_button_just_released,
			binary_expression(
				syntax.binary_greater,
				symbol_button_release_edge_id,
				symbol_previous_edge_id
			),
			true
		)
	end
	if shape.consumed then
		statements[#statements + 1] = local_statement(
			symbol_button_consumed,
			binary_expression(
				syntax.binary_and,
				binary_expression(
					syntax.binary_equal,
					member_expression(symbol_button, 'consumed_press_id'),
					symbol_button_press_edge_id
				),
				binary_expression(
					syntax.binary_or,
					symbol_button_pressed,
					binary_expression(
						syntax.binary_or,
						symbol_button_just_pressed,
						symbol_button_just_released
					)
				)
			),
			true
		)
	end
end

local emit_boolean_aggregation<const> = function(statements, shape)
	if shape.pressed then
		statements[#statements + 1] = assignment_statement(
			symbol_pressed,
			binary_expression(
				syntax.binary_or,
				symbol_pressed,
				symbol_button_pressed
			)
		)
	end
	if shape.just_pressed then
		statements[#statements + 1] = assignment_statement(
			symbol_just_pressed,
			binary_expression(
				syntax.binary_or,
				symbol_just_pressed,
				symbol_button_just_pressed
			)
		)
	end
	if shape.just_released then
		statements[#statements + 1] = assignment_statement(
			symbol_just_released,
			binary_expression(
				syntax.binary_or,
				symbol_just_released,
				symbol_button_just_released
			)
		)
	end
	if shape.all_just_pressed then
		statements[#statements + 1] = assignment_statement(
			symbol_source_all_just_pressed,
			binary_expression(
				syntax.binary_and,
				symbol_source_all_just_pressed,
				symbol_button_just_pressed
			)
		)
	end
	if shape.all_just_released then
		statements[#statements + 1] = assignment_statement(
			symbol_source_all_just_released,
			binary_expression(
				syntax.binary_and,
				symbol_source_all_just_released,
				symbol_button_just_released
			)
		)
	end
	if shape.consumed then
		statements[#statements + 1] = assignment_statement(
			symbol_consumed,
			binary_expression(
				syntax.binary_or,
				symbol_consumed,
				symbol_button_consumed
			)
		)
	end
end

local emit_delta_aggregation<const> = function(statements, shape)
	if shape.press_delta then
		statements[#statements + 1] = local_statement(
			symbol_press_delta,
			binary_expression(
				syntax.binary_subtract,
				symbol_frame,
				member_expression(symbol_button, 'last_press_frame')
			),
			false
		)
		statements[#statements + 1] = if_statement({
			if_clause(symbol_button_pressed, block({
				assignment_statement(symbol_press_delta, numeric_literal(-1)),
			})),
		})
		statements[#statements + 1] = if_statement({
			if_clause(
				binary_expression(
					syntax.binary_less,
					symbol_press_delta,
					symbol_min_press_delta
				),
				block({
					assignment_statement(
						symbol_min_press_delta,
						symbol_press_delta
					),
				})
			),
		})
	end
	if shape.release_delta then
		statements[#statements + 1] = local_statement(
			symbol_release_delta,
			binary_expression(
				syntax.binary_subtract,
				symbol_frame,
				member_expression(symbol_button, 'last_release_frame')
			),
			false
		)
		statements[#statements + 1] = if_statement({
			if_clause(symbol_button_just_released, block({
				assignment_statement(symbol_release_delta, numeric_literal(-1)),
			})),
		})
		statements[#statements + 1] = if_statement({
			if_clause(
				binary_expression(
					syntax.binary_less,
					symbol_release_delta,
					symbol_min_release_delta
				),
				block({
					assignment_statement(
						symbol_min_release_delta,
						symbol_release_delta
					),
				})
			),
		})
	end
end

local emit_pressed_aggregation<const> = function(statements, shape)
	if not shape.press_time and not shape.press_id then
		return
	end
	if shape.press_time then
		local body<const> = {}
		body[#body + 1] = local_statement(
			symbol_button_press_time,
			binary_expression(
				syntax.binary_subtract,
				symbol_frame,
				member_expression(symbol_button, 'press_start_frame')
			),
			true
		)
		body[#body + 1] = if_statement({
			if_clause(
				binary_expression(
					syntax.binary_or,
					unary_expression(syntax.unary_not, symbol_has_press_time),
					binary_expression(
						syntax.binary_less,
						symbol_button_press_time,
						symbol_press_time
					)
				),
				block({
					assignment_statement(symbol_has_press_time, boolean_literal(true)),
					assignment_statement(symbol_press_time, symbol_button_press_time),
				})
			),
		})
		statements[#statements + 1] = if_statement({
			if_clause(symbol_button_pressed, block(body)),
		})
	end
	if shape.press_id then
		statements[#statements + 1] = if_statement({
			if_clause(
				binary_expression(
					syntax.binary_and,
					symbol_button_just_pressed,
					binary_expression(
						syntax.binary_greater,
						symbol_button_press_edge_id,
						symbol_press_id
					)
				),
				block({
					assignment_statement(
						symbol_press_id,
						symbol_button_press_edge_id
					),
				})
			),
		})
	end
end

local emit_value_aggregation<const> = function(statements, shape)
	if shape.value_q16 then
		statements[#statements + 1] = local_statement(
			symbol_button_value_q16,
			member_expression(symbol_button, 'value_q16'),
			true
		)
		statements[#statements + 1] = if_statement({
			if_clause(
				binary_expression(
					syntax.binary_not_equal,
					symbol_button_value_q16,
					numeric_literal(0)
				),
				block({
					assignment_statement(
						symbol_source_value_q16,
						symbol_button_value_q16
					),
				})
			),
		})
	end
	if shape.vector_q16 then
		statements[#statements + 1] = local_statement(
			symbol_button_value_x_q16,
			member_expression(symbol_button, 'value_x_q16'),
			true
		)
		statements[#statements + 1] = local_statement(
			symbol_button_value_y_q16,
			member_expression(symbol_button, 'value_y_q16'),
			true
		)
		statements[#statements + 1] = if_statement({
			if_clause(
				binary_expression(
					syntax.binary_or,
					binary_expression(
						syntax.binary_not_equal,
						symbol_button_value_x_q16,
						numeric_literal(0)
					),
					binary_expression(
						syntax.binary_not_equal,
						symbol_button_value_y_q16,
						numeric_literal(0)
					)
				),
				block({
					assignment_statement(
						symbol_source_value_x_q16,
						symbol_button_value_x_q16
					),
					assignment_statement(
						symbol_source_value_y_q16,
						symbol_button_value_y_q16
					),
				})
			),
		})
	end
end

local emit_source_locals<const> = function(statements, shape)
	if shape.all_just_pressed then
		statements[#statements + 1] = local_statement(
			symbol_source_all_just_pressed,
			boolean_literal(true),
			false
		)
	end
	if shape.all_just_released then
		statements[#statements + 1] = local_statement(
			symbol_source_all_just_released,
			boolean_literal(true),
			false
		)
	end
	if shape.value_q16 then
		statements[#statements + 1] = local_statement(
			symbol_source_value_q16,
			numeric_literal(0),
			false
		)
	end
	if shape.vector_q16 then
		statements[#statements + 1] = local_statement(
			symbol_source_value_x_q16,
			numeric_literal(0),
			false
		)
		statements[#statements + 1] = local_statement(
			symbol_source_value_y_q16,
			numeric_literal(0),
			false
		)
	end
end

local emit_source_fold<const> = function(statements, shape)
	if shape.all_just_pressed then
		statements[#statements + 1] = assignment_statement(
			symbol_all_just_pressed,
			binary_expression(
				syntax.binary_or,
				symbol_all_just_pressed,
				symbol_source_all_just_pressed
			)
		)
	end
	if shape.all_just_released then
		statements[#statements + 1] = assignment_statement(
			symbol_all_just_released,
			binary_expression(
				syntax.binary_or,
				symbol_all_just_released,
				symbol_source_all_just_released
			)
		)
	end
	if shape.value_q16 then
		statements[#statements + 1] = if_statement({
			if_clause(
				binary_expression(
					syntax.binary_equal,
					symbol_value_q16,
					numeric_literal(0)
				),
				block({
					assignment_statement(symbol_value_q16, symbol_source_value_q16),
				})
			),
		})
	end
	if shape.vector_q16 then
		statements[#statements + 1] = if_statement({
			if_clause(
				binary_expression(
					syntax.binary_and,
					binary_expression(
						syntax.binary_equal,
						symbol_value_x_q16,
						numeric_literal(0)
					),
					binary_expression(
						syntax.binary_equal,
						symbol_value_y_q16,
						numeric_literal(0)
					)
				),
				block({
					assignment_statement(
						symbol_value_x_q16,
						symbol_source_value_x_q16
					),
					assignment_statement(
						symbol_value_y_q16,
						symbol_source_value_y_q16
					),
				})
			),
		})
	end
end

local emit_source_loop<const> = function(statements, shape)
	statements[#statements + 1] = local_statement(
		symbol_sources,
		member_expression(symbol_state, 'resolved_sources'),
		true
	)
	local source_body<const> = {
		local_statement(
			symbol_list,
			index_expression(symbol_sources, symbol_source_index),
			true
		),
	}
	emit_source_locals(source_body, shape)
	local button_body<const> = {}
	emit_button_captures(button_body, shape)
	emit_boolean_aggregation(button_body, shape)
	emit_delta_aggregation(button_body, shape)
	emit_pressed_aggregation(button_body, shape)
	emit_value_aggregation(button_body, shape)
	source_body[#source_body + 1] = numeric_for_statement(
		symbol_button_index,
		numeric_literal(1),
		unary_expression(syntax.unary_length, symbol_list),
		nil,
		block(button_body)
	)
	emit_source_fold(source_body, shape)
	statements[#statements + 1] = numeric_for_statement(
		symbol_source_index,
		numeric_literal(1),
		member_expression(symbol_state, 'resolved_source_count'),
		nil,
		block(source_body)
	)
end

local emit_state_writes<const> = function(statements, shape)
	for index = 1, #direct_state_fields do
		local field<const> = direct_state_fields[index]
		if shape[field.key] then
			statements[#statements + 1] = assignment_statement(
				member_expression(symbol_state, field.key),
				field.symbol
			)
		end
	end
	if shape.press_delta then
		statements[#statements + 1] = assignment_statement(
			member_expression(symbol_state, 'min_press_delta'),
			symbol_min_press_delta
		)
	end
	if shape.release_delta then
		statements[#statements + 1] = assignment_statement(
			member_expression(symbol_state, 'min_release_delta'),
			symbol_min_release_delta
		)
	end
	if shape.vector_q16 then
		statements[#statements + 1] = assignment_statement(
			member_expression(symbol_state, 'value_x_q16'),
			symbol_value_x_q16
		)
		statements[#statements + 1] = assignment_statement(
			member_expression(symbol_state, 'value_y_q16'),
			symbol_value_y_q16
		)
	end
	if shape.guarded_just_pressed then
		statements[#statements + 1] = call_statement(call_expression(
			identifier('evaluate_guard'),
			{ symbol_state, symbol_frame }
		))
	end
	if shape.repeat_state then
		statements[#statements + 1] = call_statement(call_expression(
			identifier('evaluate_repeat'),
			{ symbol_state, symbol_frame }
		))
	end
	statements[#statements + 1] = assignment_statement(
		member_expression(symbol_state, 'evaluation_serial'),
		symbol_evaluation_serial
	)
end

function action_state_program_syntax.build(requirement_mask)
	local shape<const> = build_shape(requirement_mask)
	local body<const> = {}
	emit_accumulator_locals(body, shape)
	emit_source_loop(body, shape)
	emit_state_writes(body, shape)
	return syntax_factory.chunk(block({
		return_statement({
			function_expression(
				{
					symbol_state,
					symbol_frame,
					symbol_previous_edge_id,
					symbol_evaluation_serial,
				},
				block(body)
			),
		}),
	}))
end

return action_state_program_syntax
