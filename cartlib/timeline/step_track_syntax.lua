module<const>

-- Admission-only lowering for step-track traversal. Playback receives the
-- monotone cursor datapath; positioning reconstructs the destination state.
local syntax_factory<const> = lua_compiler.syntax_factory

local step_track_syntax<const> = {}
local syntax<const> = syntax_factory.syntax
local block<const> = syntax_factory.block
local identifier<const> = syntax_factory.identifier
local generated_symbol<const> = syntax_factory.generated_symbol
local numeric_literal<const> = syntax_factory.number_literal
local nil_literal<const> = syntax_factory.nil_literal
local member_expression<const> = syntax_factory.member_expression
local index_expression<const> = syntax_factory.index_expression
local call_expression<const> = syntax_factory.call_expression
local binary_expression<const> = syntax_factory.binary_expression
local assignment_statement<const> = syntax_factory.assignment_statement
local local_statement<const> = syntax_factory.local_statement
local call_statement<const> = syntax_factory.call_statement
local if_clause<const> = syntax_factory.if_clause
local else_clause<const> = syntax_factory.else_clause
local if_statement<const> = syntax_factory.if_statement
local while_statement<const> = syntax_factory.while_statement
local numeric_for_statement<const> = syntax_factory.numeric_for_statement

local symbol_apply_step_bucket<const> = generated_symbol('apply_step_bucket')
local symbol_sample_step_tracks<const> = generated_symbol('sample_step_tracks')
local symbol_sample_time_step_tracks<const> = generated_symbol('sample_time_step_tracks')
local symbol_state<const> = generated_symbol('state')
local symbol_keys<const> = generated_symbol('keys')
local symbol_index<const> = generated_symbol('index')
local symbol_key<const> = generated_symbol('key')
local symbol_previous_key<const> = generated_symbol('previous_key')
local symbol_next_key<const> = generated_symbol('next_key')

function step_track_syntax.emit_dependency_captures(statements, values)
	if values.has_frame_steps then
		statements[#statements + 1] = local_statement(
			symbol_apply_step_bucket,
			identifier('apply_step_bucket'),
			true
		)
		statements[#statements + 1] = local_statement(
			symbol_sample_step_tracks,
			identifier('sample_step_tracks'),
			true
		)
	end
	if values.has_time_steps then
		statements[#statements + 1] = local_statement(
			symbol_sample_time_step_tracks,
			identifier('sample_time_step_tracks'),
			true
		)
	end
end

local flag_set_expression<const> = function(flag, runner_symbols)
	return binary_expression(
		syntax.binary_not_equal,
		binary_expression(
			syntax.binary_bitwise_and,
			runner_symbols.flags,
			numeric_literal(flag)
		),
		numeric_literal(0)
	)
end

-- Property-path steps compile to two-operand appliers. Callback steps alone
-- carry cart parameters and the authored evaluation record across the runner
-- boundary.
local append_callback_arguments<const> = function(arguments, values, runner_symbols)
	if values.step_has_evaluation_callbacks then
		arguments[#arguments + 1] = runner_symbols.params
		arguments[#arguments + 1] = runner_symbols.evaluation
	end
	return arguments
end

local emit_position_frame_steps<const> = function(statements, values, runner_symbols)
	statements[#statements + 1] = if_statement({
		if_clause(
			flag_set_expression(values.sample_flag, runner_symbols),
			block({
				call_statement(call_expression(
					symbol_sample_step_tracks,
					append_callback_arguments({
						runner_symbols.entry,
						runner_symbols.steps,
						runner_symbols.frame,
					}, values, runner_symbols)
				)),
			})
		),
	})
end

local emit_frame_bucket<const> = function(values, runner_symbols, lane, frame)
	local spans<const> = member_expression(runner_symbols.steps, lane)
	local arguments<const> = { runner_symbols.entry }
	if values.packed_frame_steps then
		arguments[2] = runner_symbols.steps
		arguments[3] = spans
		arguments[4] = frame
	else
		arguments[2] = index_expression(spans, frame)
	end
	return call_statement(call_expression(symbol_apply_step_bucket,
		append_callback_arguments(arguments, values, runner_symbols)))
end

local emit_play_frame_steps<const> = function(statements, values, runner_symbols)
	local sample_body<const> = {}
	local discontinuity<const> = binary_expression(
		syntax.binary_or,
		binary_expression(
			syntax.binary_or,
			flag_set_expression(values.reset_step_flags, runner_symbols),
			binary_expression(
				syntax.binary_greater,
				runner_symbols.frame,
				binary_expression(
					syntax.binary_add,
					runner_symbols.previous_frame,
					numeric_literal(1)
				)
			)
		),
		binary_expression(
			syntax.binary_less,
			runner_symbols.frame,
			binary_expression(
				syntax.binary_subtract,
				runner_symbols.previous_frame,
				numeric_literal(1)
			)
		)
	)
	sample_body[#sample_body + 1] = if_statement({
		if_clause(
			discontinuity,
			block({
				call_statement(call_expression(
					symbol_sample_step_tracks,
					append_callback_arguments({
						runner_symbols.entry,
						runner_symbols.steps,
						runner_symbols.frame,
					}, values, runner_symbols)
				)),
			})
		),
		if_clause(
			binary_expression(
				syntax.binary_greater,
				runner_symbols.direction,
				numeric_literal(0)
			),
			block({
				emit_frame_bucket(values, runner_symbols, 'by_frame', runner_symbols.frame),
			})
		),
		if_clause(
			binary_expression(
				syntax.binary_less,
				runner_symbols.direction,
				numeric_literal(0)
			),
			block({
				emit_frame_bucket(values, runner_symbols, 'reverse_by_frame', runner_symbols.previous_frame),
			})
		),
	})
	statements[#statements + 1] = if_statement({
		if_clause(flag_set_expression(values.sample_flag, runner_symbols), block(sample_body)),
	})
end

local apply_time_boundary_state_statements<const> = function(values, runner_symbols)
	return {
		local_statement(
			symbol_state,
			member_expression(runner_symbols.steps, 'end_time_step_state'),
			false
		),
		if_statement({
			if_clause(
				binary_expression(
					syntax.binary_equal,
					runner_symbols.time_ms,
					numeric_literal(0)
				),
				block({
					assignment_statement(
						symbol_state,
						member_expression(runner_symbols.steps, 'start_time_step_state')
					),
				})
			),
		}),
		local_statement(
			symbol_keys,
			member_expression(symbol_state, 'keys'),
			true
		),
		numeric_for_statement(
			symbol_index,
			numeric_literal(1),
			member_expression(symbol_state, 'key_count'),
			nil,
			block({
				local_statement(
					symbol_key,
					index_expression(symbol_keys, symbol_index),
					true
				),
				call_statement(call_expression(
					member_expression(symbol_key, 'apply'),
					append_callback_arguments({
						runner_symbols.entry,
						member_expression(symbol_key, 'value'),
					}, values, runner_symbols)
				)),
			})
		),
		assignment_statement(
			member_expression(runner_symbols.entry, 'previous_time_step_key'),
			member_expression(symbol_state, 'previous_time_key')
		),
		assignment_statement(
			member_expression(runner_symbols.entry, 'next_time_step_key'),
			member_expression(symbol_state, 'next_time_key')
		),
	}
end

local advance_time_step_statements<const> = function(values, runner_symbols)
	return {
		local_statement(
			symbol_key,
			member_expression(runner_symbols.entry, 'next_time_step_key'),
			false
		),
		if_statement({
			if_clause(
				binary_expression(
					syntax.binary_and,
					binary_expression(
						syntax.binary_not_equal,
						symbol_key,
						nil_literal()
					),
					binary_expression(
						syntax.binary_less_equal,
						member_expression(symbol_key, 'time_ms'),
						runner_symbols.time_ms
					)
				),
				block({
					local_statement(symbol_previous_key, nil, false),
					while_statement(
						binary_expression(
							syntax.binary_and,
							binary_expression(
								syntax.binary_not_equal,
								symbol_key,
								nil_literal()
							),
							binary_expression(
								syntax.binary_less_equal,
								member_expression(symbol_key, 'time_ms'),
								runner_symbols.time_ms
							)
						),
						block({
							call_statement(call_expression(
								member_expression(symbol_key, 'apply'),
								append_callback_arguments({
									runner_symbols.entry,
									member_expression(symbol_key, 'value'),
								}, values, runner_symbols)
							)),
							assignment_statement(symbol_previous_key, symbol_key),
							assignment_statement(
								symbol_key,
								member_expression(symbol_key, 'next_time_key')
							),
						})
					),
					assignment_statement(
						member_expression(runner_symbols.entry, 'previous_time_step_key'),
						symbol_previous_key
					),
					assignment_statement(
						member_expression(runner_symbols.entry, 'next_time_step_key'),
						symbol_key
					),
				})
			),
		}),
	}
end

local retreat_time_step_statements<const> = function(values, runner_symbols)
	return {
		local_statement(
			symbol_key,
			member_expression(runner_symbols.entry, 'previous_time_step_key'),
			false
		),
		if_statement({
			if_clause(
				binary_expression(
					syntax.binary_and,
					binary_expression(
						syntax.binary_not_equal,
						symbol_key,
						nil_literal()
					),
					binary_expression(
						syntax.binary_greater,
						member_expression(symbol_key, 'time_ms'),
						runner_symbols.time_ms
					)
				),
				block({
					local_statement(symbol_next_key, nil, false),
					while_statement(
						binary_expression(
							syntax.binary_and,
							binary_expression(
								syntax.binary_not_equal,
								symbol_key,
								nil_literal()
							),
							binary_expression(
								syntax.binary_greater,
								member_expression(symbol_key, 'time_ms'),
								runner_symbols.time_ms
							)
						),
						block({
							local_statement(
								symbol_previous_key,
								member_expression(symbol_key, 'previous_key'),
								true
							),
							if_statement({
								if_clause(
									binary_expression(
										syntax.binary_not_equal,
										symbol_previous_key,
										nil_literal()
									),
									block({
										call_statement(call_expression(
											member_expression(symbol_previous_key, 'apply'),
											append_callback_arguments({
												runner_symbols.entry,
												member_expression(symbol_previous_key, 'value'),
											}, values, runner_symbols)
										)),
									})
								),
							}),
							assignment_statement(symbol_next_key, symbol_key),
							assignment_statement(
								symbol_key,
								member_expression(symbol_key, 'previous_time_key')
							),
						})
					),
					assignment_statement(
						member_expression(runner_symbols.entry, 'previous_time_step_key'),
						symbol_key
					),
					assignment_statement(
						member_expression(runner_symbols.entry, 'next_time_step_key'),
						symbol_next_key
					),
				})
			),
		}),
	}
end

local emit_play_time_steps<const> = function(statements, values, runner_symbols)
	local reset_body<const> = {}
	reset_body[#reset_body + 1] = if_statement({
		if_clause(
			flag_set_expression(values.wrapped_flag, runner_symbols),
			block(apply_time_boundary_state_statements(values, runner_symbols))
		),
		else_clause(block({
			call_statement(call_expression(
				symbol_sample_time_step_tracks,
				append_callback_arguments({
					runner_symbols.entry,
					runner_symbols.steps,
					runner_symbols.time_ms,
				}, values, runner_symbols)
			)),
		})),
	})
	statements[#statements + 1] = if_statement({
		if_clause(flag_set_expression(values.reset_step_flags, runner_symbols), block(reset_body)),
		if_clause(
			binary_expression(
				syntax.binary_greater,
				runner_symbols.time_ms,
				runner_symbols.previous_time_ms
			),
			block(advance_time_step_statements(values, runner_symbols))
		),
		if_clause(
			binary_expression(
				syntax.binary_less,
				runner_symbols.time_ms,
				runner_symbols.previous_time_ms
			),
			block(retreat_time_step_statements(values, runner_symbols))
		),
	})
end

local emit_position_time_steps<const> = function(statements, values, runner_symbols)
	statements[#statements + 1] = call_statement(call_expression(
		symbol_sample_time_step_tracks,
		append_callback_arguments({
			runner_symbols.entry,
			runner_symbols.steps,
			runner_symbols.time_ms,
		}, values, runner_symbols)
	))
end

function step_track_syntax.emit_play(statements, values, runner_symbols)
	if values.has_frame_steps then
		emit_play_frame_steps(statements, values, runner_symbols)
	end
	if values.has_time_steps then
		emit_play_time_steps(statements, values, runner_symbols)
	end
end

function step_track_syntax.emit_position(statements, values, runner_symbols)
	if values.has_frame_steps then
		emit_position_frame_steps(statements, values, runner_symbols)
	end
	if values.has_time_steps then
		emit_position_time_steps(statements, values, runner_symbols)
	end
end

return step_track_syntax
