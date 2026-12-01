-- Admission-only lowering from scalar channel shape to canonical firmware
-- syntax. The generated runner owns the 50 Hz sampling loops.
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

local scalar_parameter_types<const> = function(channels: table, analysis: table): table effects(alloc, callback, mmio, unsafe)
	local types<const> = { contract_table }
	local has_frame<const> = #channels.linear_tracks > 0 or #channels.cubic_tracks > 0
	if has_frame then types[#types + 1] = contract_value end
	if #channels.linear_time_tracks > 0 or #channels.cubic_time_tracks > 0 then
		types[#types + 1] = contract_value
	end
	if has_frame and analysis.callback_functions == nil then types[#types + 1] = contract_i32 end
	if has_frame and analysis.callback_functions ~= nil then types[#types + 1] = contract_bool end
	if analysis.callback_functions ~= nil then types[#types + 1] = contract_table end
	return types
end


local scalar_channel_syntax<const> = {}
local syntax<const> = syntax_factory.syntax
local block<const> = syntax_factory.block
local identifier<const> = syntax_factory.identifier
local generated_symbol<const> = syntax_factory.generated_symbol
local reference<const> = syntax_factory.reference
local numeric_literal<const> = syntax_factory.number_literal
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
local else_clause<const> = syntax_factory.else_clause
local if_statement<const> = syntax_factory.if_statement
local while_statement<const> = syntax_factory.while_statement
local return_statement<const> = syntax_factory.return_statement

local symbols<const> = {
	entry = generated_symbol('entry'),
	frame = generated_symbol('frame'),
	time_ms = generated_symbol('time_ms'),
	flags = generated_symbol('flags'),
	sample = generated_symbol('sample'),
	evaluation = generated_symbol('evaluation'),
	keys = generated_symbol('keys'),
	value = generated_symbol('value'),
	params = generated_symbol('params'),
	primary_binding = generated_symbol('primary_binding'),
	bindings = generated_symbol('bindings'),
	cached_segments = generated_symbol('cached_segments'),
	first_key = generated_symbol('first_key'),
	last_key = generated_symbol('last_key'),
	key = generated_symbol('key'),
	low = generated_symbol('low'),
	high = generated_symbol('high'),
	middle = generated_symbol('middle'),
	u = generated_symbol('u'),
	position = generated_symbol('position'),
	scalar_callbacks = generated_symbol('scalar_callbacks'),
	source_channels = generated_symbol('source_channels'),
}

local new_track_family<const> = function(track_list_member: string, single_track_member: string): table effects(alloc)
	return {
		track_list_member = track_list_member,
		single_track_member = single_track_member,
		track_list_symbol = generated_symbol('scalar_tracks'),
		single_symbols = {
			keys = generated_symbol('scalar_keys'),
			value = generated_symbol('scalar_value'),
			first_key = generated_symbol('scalar_first_key'),
			last_key = generated_symbol('scalar_last_key'),
		},
	}
end

local linear_frame_family<const> = new_track_family('linear_tracks', 'linear_track')
local cubic_frame_family<const> = new_track_family('cubic_tracks', 'cubic_track')
local linear_time_family<const> = new_track_family('linear_time_tracks', 'linear_time_track')
local cubic_time_family<const> = new_track_family('cubic_time_tracks', 'cubic_time_track')
local track_families<const> = {
	linear_frame_family,
	cubic_frame_family,
	linear_time_family,
	cubic_time_family,
}

local evaluator_parameters<const> = function(channels: table, analysis: table): table effects(alloc, callback, mmio, unsafe)
	local parameters<const> = { reference(symbols.entry) }
	if #channels.linear_tracks > 0 or #channels.cubic_tracks > 0 then
		parameters[#parameters + 1] = reference(symbols.frame)
	end
	if #channels.linear_time_tracks > 0 or #channels.cubic_time_tracks > 0 then
		parameters[#parameters + 1] = reference(symbols.time_ms)
	end
	if (#channels.linear_tracks > 0 or #channels.cubic_tracks > 0)
	and analysis.callback_functions == nil then
		parameters[#parameters + 1] = reference(symbols.flags)
	end
	if (#channels.linear_tracks > 0 or #channels.cubic_tracks > 0)
	and analysis.callback_functions ~= nil then
		parameters[#parameters + 1] = reference(symbols.sample)
	end
	if analysis.callback_functions ~= nil then
		parameters[#parameters + 1] = reference(symbols.evaluation)
	end
	return parameters
end

local emit_locals<const> = function(statements: table, analysis: table, has_cubic_tracks: bool): () effects(alloc, callback, mmio, unsafe)
	if analysis.has_key_arrays then
		statements[#statements + 1] = local_statement(reference(symbols.keys), nil, false, nil)
	end
	statements[#statements + 1] = local_statement(reference(symbols.value), nil, false, nil)
	if analysis.callback_functions ~= nil then
		statements[#statements + 1] = local_statement(
			reference(symbols.params),
			member_expression(reference(symbols.entry), 'params'),
			false
		, nil)
	end
	if analysis.has_primary_binding then
		statements[#statements + 1] = local_statement(
			reference(symbols.primary_binding),
			member_expression(reference(symbols.entry), 'primary_binding'),
			false
		, nil)
	end
	if analysis.has_secondary_binding then
		statements[#statements + 1] = local_statement(
			reference(symbols.bindings),
			member_expression(reference(symbols.entry), 'bindings'),
			false
		, nil)
	end
	if analysis.cached_segment_count > 0 then
		statements[#statements + 1] = local_statement(
			reference(symbols.cached_segments),
			member_expression(reference(symbols.entry), analysis.segment_member),
			false
		, nil)
	end
	if analysis.max_key_count > 1 then
		statements[#statements + 1] = local_statement(reference(symbols.first_key), nil, false, nil)
		statements[#statements + 1] = local_statement(reference(symbols.last_key), nil, false, nil)
	end
	if analysis.max_key_count > 2 then
		statements[#statements + 1] = local_statement(reference(symbols.key), nil, false, nil)
		statements[#statements + 1] = local_statement(reference(symbols.low), nil, false, nil)
		statements[#statements + 1] = local_statement(reference(symbols.high), nil, false, nil)
		statements[#statements + 1] = local_statement(reference(symbols.middle), nil, false, nil)
	end
	if has_cubic_tracks then
		statements[#statements + 1] = local_statement(reference(symbols.u), nil, false, nil)
	end
end

local emit_segment_search<const> = function(statements: table, track: table, position_key: string, key_count: i32): () effects(alloc, callback, mmio, unsafe)
	statements[#statements + 1] = assignment_statement(
		reference(symbols.key),
		index_expression(
			reference(symbols.cached_segments),
			numeric_literal(track.cached_segment_index)
		)
	)
	local search_body<const> = {
		assignment_statement(reference(symbols.low), numeric_literal(1)),
		assignment_statement(reference(symbols.high), numeric_literal(key_count + 1)),
		while_statement(
			binary_expression(syntax.binary_less, reference(symbols.low), reference(symbols.high)),
			block({
				assignment_statement(
					reference(symbols.middle),
					binary_expression(
						syntax.binary_floor_divide,
						binary_expression(
							syntax.binary_add,
							reference(symbols.low),
							reference(symbols.high)
						),
						numeric_literal(2)
					)
				),
				if_statement({
					if_clause(
						binary_expression(
							syntax.binary_less_equal,
							member_expression(
								index_expression(reference(symbols.keys), reference(symbols.middle)),
								position_key
							),
							reference(symbols.position)
						),
						block({
							assignment_statement(
								reference(symbols.low),
								binary_expression(
									syntax.binary_add,
									reference(symbols.middle),
									numeric_literal(1)
								)
							),
						})
					),
					else_clause(block({
						assignment_statement(reference(symbols.high), reference(symbols.middle)),
					})),
				}),
			})
		),
		assignment_statement(
			reference(symbols.key),
			index_expression(
				reference(symbols.keys),
				binary_expression(
					syntax.binary_subtract,
					reference(symbols.low),
					numeric_literal(1)
				)
			)
		),
		assignment_statement(
			index_expression(
				reference(symbols.cached_segments),
				numeric_literal(track.cached_segment_index)
			),
			reference(symbols.key)
		),
	}
	statements[#statements + 1] = if_statement({
		if_clause(
			binary_expression(
				syntax.binary_or,
				binary_expression(
					syntax.binary_less,
					reference(symbols.position),
					member_expression(reference(symbols.key), position_key)
				),
				binary_expression(
					syntax.binary_greater_equal,
					reference(symbols.position),
					member_expression(reference(symbols.key), 'segment_end')
				)
			),
			block(search_body)
		),
	})
end

local emit_interpolation<const> = function(statements: table, position_key: string, cubic: bool, key_symbol: table): () effects(alloc, callback, mmio, unsafe)
	local position_delta<const> = binary_expression(
		syntax.binary_subtract,
		reference(symbols.position),
		member_expression(reference(key_symbol), position_key)
	)
	if cubic then
		statements[#statements + 1] = assignment_statement(
			reference(symbols.u),
			binary_expression(
				syntax.binary_multiply,
				position_delta,
				member_expression(reference(key_symbol), 'span_inv')
			)
		)
		statements[#statements + 1] = assignment_statement(
			reference(symbols.value),
			binary_expression(
				syntax.binary_add,
				binary_expression(
					syntax.binary_multiply,
					binary_expression(
						syntax.binary_add,
						binary_expression(
							syntax.binary_multiply,
							binary_expression(
								syntax.binary_add,
								binary_expression(
									syntax.binary_multiply,
									member_expression(reference(key_symbol), 'cubic3'),
									reference(symbols.u)
								),
								member_expression(reference(key_symbol), 'cubic2')
							),
							reference(symbols.u)
						),
						member_expression(reference(key_symbol), 'cubic1')
					),
					reference(symbols.u)
				),
				member_expression(reference(key_symbol), 'value')
			)
		)
		return
	end
	statements[#statements + 1] = assignment_statement(
		reference(symbols.value),
		binary_expression(
			syntax.binary_add,
			member_expression(reference(key_symbol), 'value'),
			binary_expression(
				syntax.binary_multiply,
				member_expression(reference(key_symbol), 'value_delta'),
				binary_expression(
					syntax.binary_multiply,
					position_delta,
					member_expression(reference(key_symbol), 'span_inv')
				)
			)
		)
	)
end

local emit_track_sample<const> = function(statements: table, track: table, position_key: string, cubic: bool, resolved_track_symbols: table?): () effects(alloc, callback, mmio, unsafe)
	local key_count<const> = #track.keys
	if key_count == 1 then
		local value_source
		if resolved_track_symbols == nil then
			value_source = member_expression(
				index_expression(reference(symbols.keys), numeric_literal(1)),
				'value'
			)
		else
			value_source = reference(resolved_track_symbols.value)
		end
		statements[#statements + 1] = assignment_statement(
			reference(symbols.value),
			value_source
		)
		return
	end
	local first_key_source
	if resolved_track_symbols == nil then
		first_key_source = index_expression(reference(symbols.keys), numeric_literal(1))
	else
		first_key_source = reference(resolved_track_symbols.first_key)
	end
	statements[#statements + 1] = assignment_statement(
		reference(symbols.first_key),
		first_key_source
	)
	local final_segment<const> = {}
	local interpolation_key_symbol = symbols.first_key
	if key_count > 2 then
		emit_segment_search(final_segment, track, position_key, key_count)
		interpolation_key_symbol = symbols.key
	end
	if track.interpolation == 'step' then
		final_segment[#final_segment + 1] = assignment_statement(reference(symbols.value),
			member_expression(reference(interpolation_key_symbol), 'value'))
	else
		emit_interpolation(final_segment, position_key, cubic, interpolation_key_symbol)
	end
	local last_key_source
	if resolved_track_symbols == nil then
		last_key_source = index_expression(reference(symbols.keys), numeric_literal(key_count))
	else
		last_key_source = reference(resolved_track_symbols.last_key)
	end
	statements[#statements + 1] = if_statement({
		if_clause(
			binary_expression(
				syntax.binary_less_equal,
				reference(symbols.position),
				member_expression(reference(symbols.first_key), position_key)
			),
			block({
				assignment_statement(
					reference(symbols.value),
					member_expression(reference(symbols.first_key), 'value')
				),
			})
		),
		else_clause(block({
			assignment_statement(
				reference(symbols.last_key),
				last_key_source
			),
			if_statement({
				if_clause(
					binary_expression(
						syntax.binary_greater_equal,
						reference(symbols.position),
						member_expression(reference(symbols.last_key), position_key)
					),
					block({
						assignment_statement(
							reference(symbols.value),
							member_expression(reference(symbols.last_key), 'value')
						),
					})
				),
				else_clause(block(final_segment)),
			}),
		})),
	})
end

local emit_track<const> = function(statements: table, source_keys: table?, resolved_track_symbols: table?, track: table, position_key: string, cubic: bool, callback_symbols: table): () effects(alloc, callback, mmio, unsafe)
	if source_keys ~= nil then
		statements[#statements + 1] = assignment_statement(
			reference(symbols.keys),
			source_keys
		)
	end
	emit_track_sample(statements, track, position_key, cubic, resolved_track_symbols)
	local binding
	if track.binding_index == 1 then
		binding = reference(symbols.primary_binding)
	else
		binding = index_expression(reference(symbols.bindings), numeric_literal(track.binding_index))
	end
	if track.writer_index ~= nil then
		statements[#statements + 1] = call_statement(call_expression(
			index_expression(member_expression(reference(symbols.entry), 'channel_writers'), numeric_literal(track.writer_index)),
			{ binding, reference(symbols.value) }, nil, nil))
	elseif track.apply ~= nil then
		statements[#statements + 1] = call_statement(call_expression(
			reference(callback_symbols[track.callback_index]),
			{
				binding,
				reference(symbols.value),
				reference(symbols.params),
				reference(symbols.evaluation),
			}
		, nil, nil))
	else
		statements[#statements + 1] = assignment_statement(
			index_path(index_expression(member_expression(reference(symbols.entry), 'output_receivers'),
				numeric_literal(track.output_index)), { track.path[#track.path] }),
			reference(symbols.value)
		)
	end
end

local emit_tracks<const> = function(statements: table, family: table, tracks: table, position_key: string, cubic: bool, callback_symbols: table): () effects(alloc, callback, mmio, unsafe)
	local track_count<const> = #tracks
	for track_index = 1, track_count do
		local track<const> = tracks[track_index]
		local source_keys
		local resolved_track_symbols
		if track_count == 1 then
			if #track.keys <= 2 then
				resolved_track_symbols = family.single_symbols
			else
				source_keys = reference(family.single_symbols.keys)
			end
		else
			source_keys = index_expression(
				reference(family.track_list_symbol),
				numeric_literal(track_index)
			)
		end
		emit_track(
			statements,
			source_keys,
			resolved_track_symbols,
			track,
			position_key,
			cubic,
			callback_symbols
		)
	end
end

local emit_frame_lane<const> = function(statements: table, channels: table, analysis: table, sample_flag: i32, callback_symbols: table): () effects(alloc, callback, mmio, unsafe)
	if #channels.linear_tracks == 0 and #channels.cubic_tracks == 0 then
		return
	end
	local body<const> = {}
	if analysis.frame_max_key_count > 1 then
		body[#body + 1] = local_statement(
			reference(symbols.position),
			reference(symbols.frame),
			true
		, nil)
	end
	emit_tracks(body, linear_frame_family, channels.linear_tracks, 'frame', false, callback_symbols)
	emit_tracks(body, cubic_frame_family, channels.cubic_tracks, 'frame', true, callback_symbols)
	local sample_condition
	if analysis.callback_functions ~= nil then
		sample_condition = reference(symbols.sample)
	else
		sample_condition = binary_expression(
			syntax.binary_not_equal,
			binary_expression(
				syntax.binary_bitwise_and,
				reference(symbols.flags),
				numeric_literal(sample_flag)
			),
			numeric_literal(0)
		)
	end
	statements[#statements + 1] = if_statement({
		if_clause(sample_condition, block(body)),
	})
end

local emit_time_lane<const> = function(statements: table, channels: table, analysis: table, callback_symbols: table): () effects(alloc, callback, mmio, unsafe)
	if #channels.linear_time_tracks == 0 and #channels.cubic_time_tracks == 0 then
		return
	end
	if analysis.time_max_key_count > 1 then
		statements[#statements + 1] = local_statement(
			reference(symbols.position),
			reference(symbols.time_ms),
			true
		, nil)
	end
	emit_tracks(
		statements,
		linear_time_family,
		channels.linear_time_tracks,
		'time_ms',
		false,
		callback_symbols
	)
	emit_tracks(
		statements,
		cubic_time_family,
		channels.cubic_time_tracks,
		'time_ms',
		true,
		callback_symbols
	)
end

local emit_single_track_captures<const> = function(statements: table, family: table, track: table): () effects(alloc, callback, mmio, unsafe)
	local single_symbols<const> = family.single_symbols
	statements[#statements + 1] = local_statement(
		reference(single_symbols.keys),
		member_expression(
			reference(symbols.source_channels),
			family.single_track_member
		),
		true
	, nil)
	local key_count<const> = #track.keys
	if key_count == 1 then
		statements[#statements + 1] = local_statement(
			reference(single_symbols.value),
			member_expression(
				index_expression(reference(single_symbols.keys), numeric_literal(1)),
				'value'
			),
			true
		, nil)
	elseif key_count == 2 then
		statements[#statements + 1] = local_statement(
			reference(single_symbols.first_key),
			index_expression(reference(single_symbols.keys), numeric_literal(1)),
			true
		, nil)
		statements[#statements + 1] = local_statement(
			reference(single_symbols.last_key),
			index_expression(reference(single_symbols.keys), numeric_literal(2)),
			true
		, nil)
	end
end

function scalar_channel_syntax.build(channels: table, analysis: table, sample_flag: i32): table effects(alloc, callback, mmio, unsafe)
	local evaluator_contract<const> = function_signature(scalar_parameter_types(channels, analysis), {}, dynamic_effects, false, false)
	local factory_contract<const> = function_signature({ contract_table }, { callable_type(evaluator_contract, false) }, dynamic_effects, false, false)
	local chunk_contract<const> = function_signature({}, { callable_type(factory_contract, false) }, dynamic_effects, false, false)
	local statements<const> = {}
	local callback_functions<const> = analysis.callback_functions
	local callback_symbols<const> = {}
	if callback_functions ~= nil then
		statements[#statements + 1] = local_statement(
			reference(symbols.scalar_callbacks),
			identifier('scalar_callbacks'),
			true
		, nil)
		for index = 1, #callback_functions do
			local callback_symbol<const> = generated_symbol('scalar_callback')
			callback_symbols[index] = callback_symbol
			statements[#statements + 1] = local_statement(
				reference(callback_symbol),
				index_expression(reference(symbols.scalar_callbacks), numeric_literal(index)),
				true
			, nil)
		end
	end
	local evaluator_body<const> = {}
	emit_locals(
		evaluator_body,
		analysis,
		#channels.cubic_tracks > 0 or #channels.cubic_time_tracks > 0
	)
	emit_frame_lane(evaluator_body, channels, analysis, sample_flag, callback_symbols)
	emit_time_lane(evaluator_body, channels, analysis, callback_symbols)
	local factory_body<const> = {}
	for index = 1, #track_families do
		local family<const> = track_families[index]
		local tracks<const> = channels[family.track_list_member]
		local track_count<const> = #tracks
		if track_count == 1 then
			emit_single_track_captures(
				factory_body,
				family,
				tracks[1]
			)
		elseif track_count > 1 then
			factory_body[#factory_body + 1] = local_statement(
				reference(family.track_list_symbol),
				member_expression(
					reference(symbols.source_channels),
					family.track_list_member
				),
				true
			, nil)
		end
	end
	factory_body[#factory_body + 1] = return_statement({
		function_expression(
			evaluator_parameters(channels, analysis),
			block(evaluator_body)
		, evaluator_contract),
	})
	statements[#statements + 1] = return_statement({
		function_expression(
			{ reference(symbols.source_channels) },
			block(factory_body)
		, factory_contract),
	})
	return syntax_factory.chunk(block(statements), chunk_contract)
end

-- One explicit group owns its scalar sampling and one publication. All target
-- and coefficient names below are cooked syntax, never runtime property paths.
function scalar_channel_syntax.build_spatial(group: table, analysis: table): table effects(alloc, callback, mmio, unsafe)
	local parameter_types<const> = { contract_table, contract_value, contract_value }
	if group.mixed_domain then parameter_types[#parameter_types + 1] = contract_bool end
	local evaluator_contract<const> = function_signature(parameter_types, {}, dynamic_effects, false, false)
	local factory_contract<const> = function_signature({ contract_table }, { callable_type(evaluator_contract, false) }, { 'alloc' }, false, false)
	local chunk_contract<const> = function_signature({}, { callable_type(factory_contract, false) }, { 'alloc' }, false, false)
	local source<const> = generated_symbol('group_channels')
	local state<const> = generated_symbol('state')
	local body<const> = {}
	if analysis.max_key_count > 0 then
		emit_locals(body, analysis, analysis.has_cubic_tracks)
		body[#body + 1] = local_statement(reference(symbols.position), nil, false, nil)
	end
	local target
	if group.binding_index == 1 then
		target = member_expression(reference(symbols.entry), 'primary_binding')
	else
		target = index_expression(member_expression(reference(symbols.entry), 'bindings'), numeric_literal(group.binding_index))
	end
	body[#body + 1] = local_statement(reference(state), target, true, nil)
	local arguments<const> = { reference(state) }
	for index = 1, #group.fields do
		local output<const> = generated_symbol('coefficient')
		local channel<const> = group.channels[index]
		if channel == nil then
			body[#body + 1] = local_statement(reference(output),
				member_expression(reference(state), group.members[index]), false, nil)
		elseif channel.keys == nil then
			body[#body + 1] = local_statement(reference(output), numeric_literal(channel.constant), false, nil)
		else
			local samples<const> = {}
			samples[#samples + 1] = assignment_statement(reference(symbols.keys), index_expression(reference(source), numeric_literal(index)))
			local position_key<const> = channel.time_domain and 'time_ms' or 'frame'
			samples[#samples + 1] = assignment_statement(reference(symbols.position),
				reference(channel.time_domain and symbols.time_ms or symbols.frame))
			emit_track_sample(samples, channel, position_key, channel.interpolation == 'cubic', nil)
			if group.mixed_domain and not channel.time_domain then
				body[#body + 1] = local_statement(reference(output),
					member_expression(reference(state), group.members[index]), false, nil)
				samples[#samples + 1] = assignment_statement(reference(output), reference(symbols.value))
				body[#body + 1] = if_statement({ if_clause(reference(symbols.sample), block(samples)) })
			else
				for sample_index = 1, #samples do body[#body + 1] = samples[sample_index] end
				body[#body + 1] = local_statement(reference(output), reference(symbols.value), false, nil)
			end
		end
		arguments[#arguments + 1] = reference(output)
	end
	body[#body + 1] = call_statement(call_expression(
		index_expression(member_expression(reference(symbols.entry), 'channel_writers'), numeric_literal(group.writer_index)), arguments, nil, nil))
	local parameters<const> = { reference(symbols.entry), reference(symbols.frame), reference(symbols.time_ms) }
	if group.mixed_domain then parameters[#parameters + 1] = reference(symbols.sample) end
	return syntax_factory.chunk(block({ return_statement({ function_expression({ reference(source) }, block({
		return_statement({ function_expression(parameters, block(body), evaluator_contract) }),
	}), factory_contract) }) }), chunk_contract)
end

return scalar_channel_syntax
