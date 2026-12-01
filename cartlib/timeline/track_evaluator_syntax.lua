-- Admission-only lowering from cooked track capabilities to canonical firmware
-- syntax. Runtime evaluation contains only the selected traversal phases.
-- Authored wave scalars become literal operands; equal callback and easing
-- identities share one captured function.
local syntax_factory<const> = require('compiler/syntax_factory')
local function_signature<const> = syntax_factory.function_signature
local type_reference<const> = syntax_factory.type_reference
local callable_type<const> = syntax_factory.callable_type
local contract_table<const> = type_reference('table', false)
local contract_value<const> = type_reference('value', false)
local contract_bool<const> = type_reference('bool', false)
local contract_i32<const> = type_reference('i32', false)
-- These generated functions deliberately operate on open Tables/callbacks.
-- Metamethod or user callback dispatch may perform every registered effect.
local dynamic_effects<const> = { 'read_heap', 'write_heap', 'alloc', 'gc', 'suspend', 'trap', 'callback', 'mmio', 'unsafe' }

local scalar_parameter_types<const> = function(values: table): table effects(alloc, callback, mmio, unsafe)
	local types<const> = { contract_table }
	if values.has_scalar_frame_channels then types[#types + 1] = contract_value end
	if values.has_scalar_time_channels then types[#types + 1] = contract_value end
	if values.has_scalar_frame_channels and not values.value_has_evaluation_context then types[#types + 1] = contract_i32 end
	if values.has_scalar_frame_channels and values.value_has_evaluation_context then types[#types + 1] = contract_bool end
	if values.value_has_evaluation_context then types[#types + 1] = contract_table end
	return types
end

local step_track_syntax<const> = require('cartlib/timeline/step_track_syntax')
local value_runner_signature<const> = require('cartlib/timeline/value_runner_signature')

local track_evaluator_syntax<const> = {}
local syntax<const> = syntax_factory.syntax
local block<const> = syntax_factory.block
local identifier<const> = syntax_factory.identifier
local generated_symbol<const> = syntax_factory.generated_symbol
local reference<const> = syntax_factory.reference
local numeric_literal<const> = syntax_factory.number_literal
local string_literal<const> = syntax_factory.string_literal
local member_expression<const> = syntax_factory.member_expression
local index_expression<const> = syntax_factory.index_expression
local index_path<const> = syntax_factory.index_path
local call_expression<const> = syntax_factory.call_expression
local binary_expression<const> = syntax_factory.binary_expression
local function_expression<const> = syntax_factory.function_expression
local assignment_statement<const> = syntax_factory.assignment_statement
local local_statement<const> = syntax_factory.local_statement
local call_statement<const> = syntax_factory.call_statement
local if_clause<const> = syntax_factory.if_clause
local if_statement<const> = syntax_factory.if_statement
local return_statement<const> = syntax_factory.return_statement

local runner_symbols<const> = {
	entry = generated_symbol('entry'),
	previous_frame = generated_symbol('previous_frame'),
	frame = generated_symbol('frame'),
	previous_time_ms = generated_symbol('previous_time_ms'),
	time_ms = generated_symbol('time_ms'),
	direction = generated_symbol('direction'),
	flags = generated_symbol('flags'),
	sample = generated_symbol('sample'),
	evaluation = generated_symbol('evaluation'),
	params = generated_symbol('params'),
	primary_binding = generated_symbol('primary_binding'),
	bindings = generated_symbol('bindings'),
	time_seconds = generated_symbol('time_seconds'),
	wave_value = generated_symbol('wave_value'),
	sample_functions = generated_symbol('sample_functions'),
	pingpong01 = generated_symbol('pingpong01'),
	sin = generated_symbol('sin'),
	scalar_runner = generated_symbol('scalar_runner'),
	steps = generated_symbol('steps'),
	tracks = generated_symbol('tracks'),
	play_runner = generated_symbol('play_runner'),
	position_runner = generated_symbol('position_runner'),
}

local operand<const> = value_runner_signature.operand

local operand_parameter_types<const> = function(operands: table): table effects(alloc, callback, mmio, unsafe)
	local types<const> = {}
	for index = 1, #operands do
		local kind<const>: i32 = operands[index]
		local contract
		if kind == operand.entry or kind == operand.evaluation then
			contract = contract_table
		elseif kind == operand.previous_frame or kind == operand.frame or kind == operand.previous_time_ms or kind == operand.time_ms then
			contract = contract_value
		elseif kind == operand.direction or kind == operand.flags then
			contract = contract_i32
		elseif kind == operand.sample then
			contract = contract_bool
		else
			error('Unknown admitted timeline operand.')
		end
		types[index] = contract
	end
	return types
end

local runner_symbol_by_operand<const> = {
	[operand.entry] = runner_symbols.entry,
	[operand.previous_frame] = runner_symbols.previous_frame,
	[operand.frame] = runner_symbols.frame,
	[operand.previous_time_ms] = runner_symbols.previous_time_ms,
	[operand.time_ms] = runner_symbols.time_ms,
	[operand.direction] = runner_symbols.direction,
	[operand.flags] = runner_symbols.flags,
	[operand.sample] = runner_symbols.sample,
	[operand.evaluation] = runner_symbols.evaluation,
}

local operand_references<const> = function(operands: table): table effects(alloc, callback, mmio, unsafe)
	local parameters<const> = {}
	for index = 1, #operands do
		parameters[index] = reference(runner_symbol_by_operand[operands[index]])
	end
	return parameters
end

local scalar_runner_arguments<const> = function(values: table): table effects(alloc, callback, mmio, unsafe)
	local arguments<const> = { reference(runner_symbols.entry) }
	if values.has_scalar_frame_channels then
		arguments[#arguments + 1] = reference(runner_symbols.frame)
	end
	if values.has_scalar_time_channels then
		arguments[#arguments + 1] = reference(runner_symbols.time_ms)
	end
	if values.has_scalar_frame_channels and not values.value_has_evaluation_context then
		arguments[#arguments + 1] = reference(runner_symbols.flags)
	end
	if values.has_scalar_frame_channels and values.value_has_evaluation_context then
		arguments[#arguments + 1] = reference(runner_symbols.sample)
	end
	if values.value_has_evaluation_context then
		arguments[#arguments + 1] = reference(runner_symbols.evaluation)
	end
	return arguments
end

local emit_dependency_captures<const> = function(statements: table, values: table): () effects(alloc, callback, mmio, unsafe)
	step_track_syntax.emit_dependency_captures(statements, values)
	if values.sample_functions ~= nil then
		statements[#statements + 1] = local_statement(
			reference(runner_symbols.sample_functions),
			identifier('sample_functions'),
			true
		, nil)
	end
	if values.has_pingpong_tracks then
		statements[#statements + 1] = local_statement(
			reference(runner_symbols.pingpong01),
			identifier('pingpong01'),
			true
		, nil)
	end
	if values.has_sin_tracks then
		statements[#statements + 1] = local_statement(
			reference(runner_symbols.sin),
			identifier('sin'),
			true
		, nil)
	end
end

local sample_target<const> = function(track: table): table effects(alloc, callback, mmio, unsafe)
	if track.binding_index == 1 then
		return reference(runner_symbols.primary_binding)
	end
	return index_expression(reference(runner_symbols.bindings), numeric_literal(track.binding_index))
end

local emit_sample_track<const> = function(statements: table, track: table, tau: f32, sample_function_symbols: table, sample_condition: table?): () effects(alloc, callback, mmio, unsafe)
	if track.kind == 'spatial' then
		local arguments<const> = { reference(runner_symbols.entry),
			track.has_frame and reference(runner_symbols.frame) or numeric_literal(0),
			track.has_time and reference(runner_symbols.time_ms) or numeric_literal(0) }
		if track.mixed_domain then arguments[#arguments + 1] = sample_condition end
		statements[#statements + 1] = call_statement(call_expression(
			index_expression(member_expression(reference(runner_symbols.tracks), 'spatial_runners'), numeric_literal(track.group_index)), arguments, nil, nil))
		return
	end
	local target<const> = sample_target(track)
	if track.kind == 'sample' then
		statements[#statements + 1] = call_statement(call_expression(
			reference(sample_function_symbols[track.function_index]),
			{
				target,
				reference(runner_symbols.params),
				reference(runner_symbols.evaluation),
				reference(runner_symbols.time_seconds),
			}
		, nil, nil))
		return
	end
	local wave_position<const> = binary_expression(
		syntax.binary_add,
		binary_expression(
			syntax.binary_multiply,
			reference(runner_symbols.time_seconds),
			numeric_literal(track.period_inv)
		),
		numeric_literal(track.phase)
	)
	if track.wave == 'pingpong' then
		statements[#statements + 1] = assignment_statement(
			reference(runner_symbols.wave_value),
			call_expression(reference(runner_symbols.pingpong01), { wave_position }, nil, nil)
		)
	else
		statements[#statements + 1] = assignment_statement(
			reference(runner_symbols.wave_value),
			binary_expression(
				syntax.binary_multiply,
				binary_expression(
					syntax.binary_add,
					call_expression(reference(runner_symbols.sin), {
						binary_expression(
							syntax.binary_multiply,
							wave_position,
							numeric_literal(tau)
						),
					}, nil, nil),
					numeric_literal(1)
				),
				numeric_literal(0.5)
			)
		)
	end
	if track.ease ~= nil then
		statements[#statements + 1] = assignment_statement(
			reference(runner_symbols.wave_value),
			call_expression(
				reference(sample_function_symbols[track.function_index]),
				{ reference(runner_symbols.wave_value) }
			, nil, nil)
		)
	end
	local base
	if track.base_param == nil then
		base = numeric_literal(track.base)
	else
		base = index_expression(reference(runner_symbols.params), string_literal(track.base_param))
	end
	local value<const> = binary_expression(
			syntax.binary_add,
			base,
			binary_expression(
				syntax.binary_multiply,
				binary_expression(
					syntax.binary_multiply,
					binary_expression(
						syntax.binary_subtract,
						reference(runner_symbols.wave_value),
						numeric_literal(0.5)
					),
					numeric_literal(2)
				),
				numeric_literal(track.amp)
			)
		)
	if track.writer_index ~= nil then
		statements[#statements + 1] = call_statement(call_expression(index_expression(
			member_expression(reference(runner_symbols.entry), 'channel_writers'), numeric_literal(track.writer_index)), { target, value }, nil, nil))
	else
		statements[#statements + 1] = assignment_statement(index_path(index_expression(
			member_expression(reference(runner_symbols.entry), 'output_receivers'), numeric_literal(track.output_index)),
			{ track.path[#track.path] }), value)
	end
end

local emit_sample<const> = function(statements: table, values: table, sample_function_symbols: table): () effects(alloc, callback, mmio, unsafe)
	if not values.has_sample_tracks then
		return
	end
	local body<const> = {}
	if values.has_sample_params and not values.has_frame_steps and not values.has_time_steps then
		body[#body + 1] = local_statement(
			reference(runner_symbols.params),
			member_expression(reference(runner_symbols.entry), 'params'),
			true
		, nil)
	end
	if values.has_primary_sample_binding then
		body[#body + 1] = local_statement(
			reference(runner_symbols.primary_binding),
			member_expression(reference(runner_symbols.entry), 'primary_binding'),
			true
		, nil)
	end
	if values.has_secondary_sample_binding then
		body[#body + 1] = local_statement(
			reference(runner_symbols.bindings),
			member_expression(reference(runner_symbols.entry), 'bindings'),
			true
		, nil)
	end
	if values.has_time_sample_tracks then
		body[#body + 1] = local_statement(
		reference(runner_symbols.time_seconds),
		binary_expression(
			syntax.binary_multiply,
			reference(runner_symbols.time_ms),
			numeric_literal(0.001)
		),
		true
	, nil)
	end
	if values.has_wave_tracks then
		body[#body + 1] = local_statement(reference(runner_symbols.wave_value), nil, false, nil)
	end
	local sample_condition
	if values.value_has_evaluation_context then
		sample_condition = reference(runner_symbols.sample)
	else
		sample_condition = binary_expression(syntax.binary_not_equal,
			binary_expression(syntax.binary_bitwise_and, reference(runner_symbols.flags), numeric_literal(values.sample_flag)), numeric_literal(0))
	end
	if values.has_time_spatial_tracks then
		for index = 1, #body do statements[#statements + 1] = body[index] end
		local pending = {}
		for index = 1, #values.sample_tracks do
			local track<const> = values.sample_tracks[index]
			if track.kind == 'spatial' and track.has_time then
				if #pending > 0 then
					statements[#statements + 1] = if_statement({ if_clause(sample_condition, block(pending)) })
					pending = {}
				end
				emit_sample_track(statements, track, values.tau, sample_function_symbols, sample_condition)
			else
				emit_sample_track(pending, track, values.tau, sample_function_symbols, sample_condition)
			end
		end
		if #pending > 0 then statements[#statements + 1] = if_statement({ if_clause(sample_condition, block(pending)) }) end
	else
		for index = 1, #values.sample_tracks do
			emit_sample_track(body, values.sample_tracks[index], values.tau, sample_function_symbols, sample_condition)
		end
		statements[#statements + 1] = if_statement({ if_clause(sample_condition, block(body)) })
	end
end

local emit_value_runner<const> = function(statements: table, values: table, position: bool, sample_function_symbols: table): () effects(alloc, callback, mmio, unsafe)
	if values.step_has_evaluation_callbacks
	or (
		values.has_sample_params
		and (values.has_frame_steps or values.has_time_steps)
	) then
		statements[#statements + 1] = local_statement(
			reference(runner_symbols.params),
			member_expression(reference(runner_symbols.entry), 'params'),
			true
		, nil)
	end
	if position then
		step_track_syntax.emit_position(statements, values, runner_symbols)
	else
		step_track_syntax.emit_play(statements, values, runner_symbols)
	end
	if values.has_scalar_channels then
		statements[#statements + 1] = call_statement(call_expression(
			reference(runner_symbols.scalar_runner),
			scalar_runner_arguments(values)
		, nil, nil))
	end
	emit_sample(statements, values, sample_function_symbols)
end

function track_evaluator_syntax.build(values: table): table effects(alloc, callback, mmio, unsafe)
	local play_contract<const> = function_signature(operand_parameter_types(values.play_value_operands), {}, dynamic_effects, false, false)
	local result_types<const> = { callable_type(play_contract, false) }
	local position_contract
	if values.has_frame_steps or values.has_time_steps then
		position_contract = function_signature(operand_parameter_types(values.position_value_operands), {}, dynamic_effects, false, false)
		result_types[2] = callable_type(position_contract, false)
	end
	local scalar_contract<const> = function_signature(scalar_parameter_types(values), {}, dynamic_effects, false, false)
	local factory_contract<const> = function_signature({ contract_table, callable_type(scalar_contract, true) }, result_types, dynamic_effects, false, false)
	local chunk_contract<const> = function_signature({}, { callable_type(factory_contract, false) }, dynamic_effects, false, false)
	local statements<const> = {}
	emit_dependency_captures(statements, values)
	local sample_functions<const> = values.sample_functions
	local sample_function_symbols<const> = {}
	if sample_functions ~= nil then
		for index = 1, #sample_functions do
			local sample_function_symbol<const> = generated_symbol('sample_function')
			sample_function_symbols[index] = sample_function_symbol
			statements[#statements + 1] = local_statement(
				reference(sample_function_symbol),
				index_expression(reference(runner_symbols.sample_functions), numeric_literal(index)),
				true
			, nil)
		end
	end
	local factory_body<const> = {}
	if values.has_frame_steps or values.has_time_steps then
		factory_body[#factory_body + 1] = local_statement(
			reference(runner_symbols.steps),
			member_expression(reference(runner_symbols.tracks), 'steps'),
			true
		, nil)
	end
	local play_body<const> = {}
	emit_value_runner(play_body, values, false, sample_function_symbols)
	factory_body[#factory_body + 1] = local_statement(
		reference(runner_symbols.play_runner),
		function_expression(
			operand_references(values.play_value_operands),
			block(play_body)
		, play_contract),
		true
	, nil)
	if values.has_frame_steps or values.has_time_steps then
		local position_body<const> = {}
		emit_value_runner(position_body, values, true, sample_function_symbols)
		factory_body[#factory_body + 1] = local_statement(
			reference(runner_symbols.position_runner),
			function_expression(
				operand_references(values.position_value_operands),
				block(position_body)
			, position_contract),
			true
		, nil)
		factory_body[#factory_body + 1] = return_statement({
			reference(runner_symbols.play_runner),
			reference(runner_symbols.position_runner),
		})
	else
		factory_body[#factory_body + 1] = return_statement({ reference(runner_symbols.play_runner) })
	end
	statements[#statements + 1] = return_statement({
		function_expression(
			{
				reference(runner_symbols.tracks),
				reference(runner_symbols.scalar_runner),
			},
			block(factory_body)
		, factory_contract),
	})
	return syntax_factory.chunk(block(statements), chunk_contract)
end

return track_evaluator_syntax
