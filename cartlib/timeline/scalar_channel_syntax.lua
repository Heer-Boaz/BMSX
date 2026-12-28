module<const>

-- Admission-only lowering from scalar channel shape to canonical firmware
-- syntax. The generated runner owns the 50 Hz sampling loops.
local syntax_factory<const> = lua_compiler.syntax_factory

local scalar_channel_syntax<const> = {}
local syntax<const> = syntax_factory.syntax
local block<const> = syntax_factory.block
local identifier<const> = syntax_factory.identifier
local generated_symbol<const> = syntax_factory.generated_symbol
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

local symbol_entry<const> = generated_symbol('entry')
local symbol_frame<const> = generated_symbol('frame')
local symbol_time_ms<const> = generated_symbol('time_ms')
local symbol_flags<const> = generated_symbol('flags')
local symbol_sample<const> = generated_symbol('sample')
local symbol_evaluation<const> = generated_symbol('evaluation')
local symbol_keys<const> = generated_symbol('keys')
local symbol_value<const> = generated_symbol('value')
local symbol_params<const> = generated_symbol('params')
local symbol_primary_binding<const> = generated_symbol('primary_binding')
local symbol_bindings<const> = generated_symbol('bindings')
local symbol_cached_segments<const> = generated_symbol('cached_segments')
local symbol_first_key<const> = generated_symbol('first_key')
local symbol_last_key<const> = generated_symbol('last_key')
local symbol_key<const> = generated_symbol('key')
local symbol_low<const> = generated_symbol('low')
local symbol_high<const> = generated_symbol('high')
local symbol_middle<const> = generated_symbol('middle')
local symbol_u<const> = generated_symbol('u')
local symbol_position<const> = generated_symbol('position')
local symbol_starts<const> = generated_symbol('starts')
local symbol_start<const> = generated_symbol('start')
local symbol_scalar_callbacks<const> = generated_symbol('scalar_callbacks')
local symbol_source_channels<const> = generated_symbol('source_channels')
local symbol_group_channels<const> = generated_symbol('group_channels')
local symbol_group_state<const> = generated_symbol('state')

local new_track_family<const> = function(track_list_member, single_track_member)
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

local evaluator_parameters<const> = function(channels, analysis)
	local parameters<const> = { symbol_entry }
	if #channels.linear_tracks > 0 or #channels.cubic_tracks > 0 then
		parameters[#parameters + 1] = symbol_frame
	end
	if #channels.linear_time_tracks > 0 or #channels.cubic_time_tracks > 0 then
		parameters[#parameters + 1] = symbol_time_ms
	end
	if (#channels.linear_tracks > 0 or #channels.cubic_tracks > 0)
	and analysis.callback_functions == nil then
		parameters[#parameters + 1] = symbol_flags
	end
	if (#channels.linear_tracks > 0 or #channels.cubic_tracks > 0)
	and analysis.callback_functions ~= nil then
		parameters[#parameters + 1] = symbol_sample
	end
	if analysis.callback_functions ~= nil then
		parameters[#parameters + 1] = symbol_evaluation
	end
	return parameters
end

local emit_locals<const> = function(statements, analysis, has_cubic_tracks)
	if analysis.has_key_arrays then
		statements[#statements + 1] = local_statement(symbol_keys, nil, false)
	end
	statements[#statements + 1] = local_statement(symbol_value, nil, false)
	if analysis.callback_functions ~= nil then
		statements[#statements + 1] = local_statement(
			symbol_params,
			member_expression(symbol_entry, 'params'),
			false
		)
	end
	if analysis.has_primary_binding then
		statements[#statements + 1] = local_statement(
			symbol_primary_binding,
			member_expression(symbol_entry, 'primary_binding'),
			false
		)
	end
	if analysis.has_secondary_binding then
		statements[#statements + 1] = local_statement(
			symbol_bindings,
			member_expression(symbol_entry, 'bindings'),
			false
		)
	end
	if analysis.cached_segment_count > 0 then
		statements[#statements + 1] = local_statement(
			symbol_cached_segments,
			member_expression(symbol_entry, analysis.segment_member),
			false
		)
	end
	if analysis.has_starts then
		statements[#statements + 1] = local_statement(
			symbol_starts,
			member_expression(symbol_entry, 'channel_starts'),
			false
		)
		statements[#statements + 1] = local_statement(symbol_start, nil, false)
	end
	if analysis.max_key_count > 1 or analysis.has_starts then
		statements[#statements + 1] = local_statement(symbol_first_key, nil, false)
		statements[#statements + 1] = local_statement(symbol_last_key, nil, false)
	end
	if analysis.max_key_count > 2 then
		statements[#statements + 1] = local_statement(symbol_key, nil, false)
		statements[#statements + 1] = local_statement(symbol_low, nil, false)
		statements[#statements + 1] = local_statement(symbol_high, nil, false)
		statements[#statements + 1] = local_statement(symbol_middle, nil, false)
	end
	if has_cubic_tracks then
		statements[#statements + 1] = local_statement(symbol_u, nil, false)
	end
end

local emit_segment_search<const> = function(statements, track, key_count)
	statements[#statements + 1] = assignment_statement(
		symbol_key,
		index_expression(
			symbol_cached_segments,
			numeric_literal(track.cached_segment_index)
		)
	)
	local search_body<const> = {
		assignment_statement(symbol_low, numeric_literal(1)),
		assignment_statement(symbol_high, numeric_literal(key_count + 1)),
		while_statement(
			binary_expression(syntax.binary_less, symbol_low, symbol_high),
			block({
				assignment_statement(
					symbol_middle,
					binary_expression(
						syntax.binary_floor_divide,
						binary_expression(
							syntax.binary_add,
							symbol_low,
							symbol_high
						),
						numeric_literal(2)
					)
				),
				if_statement({
					if_clause(
						binary_expression(
							syntax.binary_less_equal,
							member_expression(
								index_expression(symbol_keys, symbol_middle),
								'position'
							),
							symbol_position
						),
						block({
							assignment_statement(
								symbol_low,
								binary_expression(
									syntax.binary_add,
									symbol_middle,
									numeric_literal(1)
								)
							),
						})
					),
					else_clause(block({
						assignment_statement(symbol_high, symbol_middle),
					})),
				}),
			})
		),
		assignment_statement(
			symbol_key,
			index_expression(
				symbol_keys,
				binary_expression(
					syntax.binary_subtract,
					symbol_low,
					numeric_literal(1)
				)
			)
		),
		assignment_statement(
			index_expression(
				symbol_cached_segments,
				numeric_literal(track.cached_segment_index)
			),
			symbol_key
		),
	}
	statements[#statements + 1] = if_statement({
		if_clause(
			binary_expression(
				syntax.binary_or,
				binary_expression(
					syntax.binary_less,
					symbol_position,
					member_expression(symbol_key, 'position')
				),
				binary_expression(
					syntax.binary_greater_equal,
					symbol_position,
					member_expression(symbol_key, 'segment_end')
				)
			),
			block(search_body)
		),
	})
end

local emit_interpolation<const> = function(statements, cubic, eased, key_symbol)
	local position_delta<const> = binary_expression(
		syntax.binary_subtract,
		symbol_position,
		member_expression(key_symbol, 'position')
	)
	if cubic then
		statements[#statements + 1] = assignment_statement(
			symbol_u,
			binary_expression(
				syntax.binary_multiply,
				position_delta,
				member_expression(key_symbol, 'span_inv')
			)
		)
		statements[#statements + 1] = assignment_statement(
			symbol_value,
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
									member_expression(key_symbol, 'cubic3'),
									symbol_u
								),
								member_expression(key_symbol, 'cubic2')
							),
							symbol_u
						),
						member_expression(key_symbol, 'cubic1')
					),
					symbol_u
				),
				member_expression(key_symbol, 'value')
			)
		)
		return
	end
	local part = binary_expression(
		syntax.binary_multiply,
		position_delta,
		member_expression(key_symbol, 'span_inv')
	)
	if eased then
		part = call_expression(member_expression(key_symbol, 'ease'), { part })
	end
	statements[#statements + 1] = assignment_statement(
		symbol_value,
		binary_expression(
			syntax.binary_add,
			member_expression(key_symbol, 'value'),
			binary_expression(
				syntax.binary_multiply,
				member_expression(key_symbol, 'value_delta'),
				part
			)
		)
	)
end

-- The way from the value a playback found to the first key. That value is the
-- one of the frame before the first, so frame zero already moves; time starts
-- at zero. A step stays at that value until its first key.
local build_lead_in<const> = function(track)
	local start<const> = index_expression(symbol_starts, numeric_literal(track.start_index))
	if track.interpolation == 'step' then
		return { assignment_statement(symbol_value, start) }
	end
	local part = symbol_position
	if not track.time_domain then
		part = binary_expression(syntax.binary_add, symbol_position, numeric_literal(1))
	end
	part = binary_expression(
		syntax.binary_multiply,
		part,
		member_expression(symbol_first_key, 'lead_inv')
	)
	if track.eased then
		part = call_expression(member_expression(symbol_first_key, 'lead_ease'), { part })
	end
	return {
		assignment_statement(symbol_start, start),
		assignment_statement(
			symbol_value,
			binary_expression(
				syntax.binary_add,
				symbol_start,
				binary_expression(
					syntax.binary_multiply,
					binary_expression(
						syntax.binary_subtract,
						member_expression(symbol_first_key, 'value'),
						symbol_start
					),
					part
				)
			)
		),
	}
end

local emit_track_sample<const> = function(statements, track, cubic, resolved_track_symbols)
	local key_count<const> = #track.keys
	local has_start<const> = track.start_index ~= nil
	if key_count == 1 and not has_start then
		local value_source
		if resolved_track_symbols == nil then
			value_source = member_expression(
				index_expression(symbol_keys, numeric_literal(1)),
				'value'
			)
		else
			value_source = resolved_track_symbols.value
		end
		statements[#statements + 1] = assignment_statement(
			symbol_value,
			value_source
		)
		return
	end
	local first_key_source
	if resolved_track_symbols == nil then
		first_key_source = index_expression(symbol_keys, numeric_literal(1))
	else
		first_key_source = resolved_track_symbols.first_key
	end
	statements[#statements + 1] = assignment_statement(
		symbol_first_key,
		first_key_source
	)
	local hold_first_key<const> = {
		assignment_statement(
			symbol_value,
			member_expression(symbol_first_key, 'value')
		),
	}
	local after_first_key
	if key_count == 1 then
		after_first_key = hold_first_key
	else
		local final_segment<const> = {}
		local interpolation_key_symbol = symbol_first_key
		if key_count > 2 then
			emit_segment_search(final_segment, track, key_count)
			interpolation_key_symbol = symbol_key
		end
		if track.interpolation == 'step' then
			final_segment[#final_segment + 1] = assignment_statement(symbol_value,
				member_expression(interpolation_key_symbol, 'value'))
		else
			emit_interpolation(final_segment, cubic, track.eased, interpolation_key_symbol)
		end
		local last_key_source
		if resolved_track_symbols == nil then
			last_key_source = index_expression(symbol_keys, numeric_literal(key_count))
		else
			last_key_source = resolved_track_symbols.last_key
		end
		after_first_key = {
			assignment_statement(
				symbol_last_key,
				last_key_source
			),
			if_statement({
				if_clause(
					binary_expression(
						syntax.binary_greater_equal,
						symbol_position,
						member_expression(symbol_last_key, 'position')
					),
					block({
						assignment_statement(
							symbol_value,
							member_expression(symbol_last_key, 'value')
						),
					})
				),
				else_clause(block(final_segment)),
			}),
		}
	end
	statements[#statements + 1] = if_statement({
		if_clause(
			binary_expression(
				has_start and syntax.binary_less or syntax.binary_less_equal,
				symbol_position,
				member_expression(symbol_first_key, 'position')
			),
			block(has_start and build_lead_in(track) or hold_first_key)
		),
		else_clause(block(after_first_key)),
	})
end

local emit_track<const> = function(
	statements,
	source_keys,
	resolved_track_symbols,
	track,
	cubic,
	callback_symbols
)
	if source_keys ~= nil then
		statements[#statements + 1] = assignment_statement(
			symbol_keys,
			source_keys
		)
	end
	emit_track_sample(statements, track, cubic, resolved_track_symbols)
	local binding
	if track.binding_index == 1 then
		binding = symbol_primary_binding
	else
		binding = index_expression(symbol_bindings, numeric_literal(track.binding_index))
	end
	if track.writer_index ~= nil then
		statements[#statements + 1] = call_statement(call_expression(
			index_expression(member_expression(symbol_entry, 'channel_writers'), numeric_literal(track.writer_index)),
			{ binding, symbol_value }))
	elseif track.apply ~= nil then
		statements[#statements + 1] = call_statement(call_expression(
			callback_symbols[track.callback_index],
			{
				binding,
				symbol_value,
				symbol_params,
				symbol_evaluation,
			}
		))
	else
		statements[#statements + 1] = assignment_statement(
			index_path(index_expression(member_expression(symbol_entry, 'output_receivers'),
				numeric_literal(track.output_index)), { track.path[#track.path] }),
			symbol_value
		)
	end
end

local emit_tracks<const> = function(
	statements,
	family,
	tracks,
	cubic,
	callback_symbols
)
	local track_count<const> = #tracks
	for track_index = 1, track_count do
		local track<const> = tracks[track_index]
		local source_keys
		local resolved_track_symbols
		if track_count == 1 then
			if #track.keys <= 2 then
				resolved_track_symbols = family.single_symbols
			else
				source_keys = family.single_symbols.keys
			end
		else
			source_keys = index_expression(
				family.track_list_symbol,
				numeric_literal(track_index)
			)
		end
		emit_track(
			statements,
			source_keys,
			resolved_track_symbols,
			track,
			cubic,
			callback_symbols
		)
	end
end

local emit_frame_lane<const> = function(
	statements,
	channels,
	analysis,
	sample_flag,
	callback_symbols
)
	if #channels.linear_tracks == 0 and #channels.cubic_tracks == 0 then
		return
	end
	local body<const> = {}
	if analysis.frame_reads_position then
		body[#body + 1] = local_statement(
			symbol_position,
			symbol_frame,
			true
		)
	end
	emit_tracks(body, linear_frame_family, channels.linear_tracks, false, callback_symbols)
	emit_tracks(body, cubic_frame_family, channels.cubic_tracks, true, callback_symbols)
	local sample_condition
	if analysis.callback_functions ~= nil then
		sample_condition = symbol_sample
	else
		sample_condition = binary_expression(
			syntax.binary_not_equal,
			binary_expression(
				syntax.binary_bitwise_and,
				symbol_flags,
				numeric_literal(sample_flag)
			),
			numeric_literal(0)
		)
	end
	statements[#statements + 1] = if_statement({
		if_clause(sample_condition, block(body)),
	})
end

local emit_time_lane<const> = function(statements, channels, analysis, callback_symbols)
	if #channels.linear_time_tracks == 0 and #channels.cubic_time_tracks == 0 then
		return
	end
	if analysis.time_reads_position then
		statements[#statements + 1] = local_statement(
			symbol_position,
			symbol_time_ms,
			true
		)
	end
	emit_tracks(
		statements,
		linear_time_family,
		channels.linear_time_tracks,
		false,
		callback_symbols
	)
	emit_tracks(
		statements,
		cubic_time_family,
		channels.cubic_time_tracks,
		true,
		callback_symbols
	)
end

local emit_single_track_captures<const> = function(statements, family, track)
	local single_symbols<const> = family.single_symbols
	statements[#statements + 1] = local_statement(
		single_symbols.keys,
		member_expression(
			symbol_source_channels,
			family.single_track_member
		),
		true
	)
	local key_count<const> = #track.keys
	if key_count == 1 and track.start_index == nil then
		statements[#statements + 1] = local_statement(
			single_symbols.value,
			member_expression(
				index_expression(single_symbols.keys, numeric_literal(1)),
				'value'
			),
			true
		)
	elseif key_count <= 2 then
		statements[#statements + 1] = local_statement(
			single_symbols.first_key,
			index_expression(single_symbols.keys, numeric_literal(1)),
			true
		)
		if key_count == 2 then
			statements[#statements + 1] = local_statement(
				single_symbols.last_key,
				index_expression(single_symbols.keys, numeric_literal(2)),
				true
			)
		end
	end
end

function scalar_channel_syntax.build(channels, analysis, sample_flag)
	local statements<const> = {}
	local callback_functions<const> = analysis.callback_functions
	local callback_symbols<const> = {}
	if callback_functions ~= nil then
		statements[#statements + 1] = local_statement(
			symbol_scalar_callbacks,
			identifier('scalar_callbacks'),
			true
		)
		for index = 1, #callback_functions do
			local callback_symbol<const> = generated_symbol('scalar_callback')
			callback_symbols[index] = callback_symbol
			statements[#statements + 1] = local_statement(
				callback_symbol,
				index_expression(symbol_scalar_callbacks, numeric_literal(index)),
				true
			)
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
				family.track_list_symbol,
				member_expression(
					symbol_source_channels,
					family.track_list_member
				),
				true
			)
		end
	end
	factory_body[#factory_body + 1] = return_statement({
		function_expression(
			evaluator_parameters(channels, analysis),
			block(evaluator_body)
		),
	})
	statements[#statements + 1] = return_statement({
		function_expression(
			{ symbol_source_channels },
			block(factory_body)
		),
	})
	return syntax_factory.chunk(block(statements))
end

-- One explicit group owns its scalar sampling and one publication. All target
-- and coefficient names below are cooked syntax, never runtime property paths.
function scalar_channel_syntax.build_spatial(group, analysis)
	local body<const> = {}
	if analysis.max_key_count > 0 then
		emit_locals(body, analysis, analysis.has_cubic_tracks)
		body[#body + 1] = local_statement(symbol_position, nil, false)
	end
	local target
	if group.binding_index == 1 then
		target = member_expression(symbol_entry, 'primary_binding')
	else
		target = index_expression(member_expression(symbol_entry, 'bindings'), numeric_literal(group.binding_index))
	end
	body[#body + 1] = local_statement(symbol_group_state, target, true)
	local arguments<const> = { symbol_group_state }
	for index = 1, #group.fields do
		local output<const> = generated_symbol('coefficient')
		local channel<const> = group.channels[index]
		if channel == nil then
			body[#body + 1] = local_statement(output,
				member_expression(symbol_group_state, group.members[index]), false)
		elseif channel.keys == nil then
			body[#body + 1] = local_statement(output, numeric_literal(channel.constant), false)
		else
			local samples<const> = {}
			samples[#samples + 1] = assignment_statement(symbol_keys, index_expression(symbol_group_channels, numeric_literal(index)))
			samples[#samples + 1] = assignment_statement(symbol_position,
				channel.time_domain and symbol_time_ms or symbol_frame)
			emit_track_sample(samples, channel, channel.interpolation == 'cubic', nil)
			if group.mixed_domain and not channel.time_domain then
				body[#body + 1] = local_statement(output,
					member_expression(symbol_group_state, group.members[index]), false)
				samples[#samples + 1] = assignment_statement(output, symbol_value)
				body[#body + 1] = if_statement({ if_clause(symbol_sample, block(samples)) })
			else
				for sample_index = 1, #samples do body[#body + 1] = samples[sample_index] end
				body[#body + 1] = local_statement(output, symbol_value, false)
			end
		end
		arguments[#arguments + 1] = output
	end
	body[#body + 1] = call_statement(call_expression(
		index_expression(member_expression(symbol_entry, 'channel_writers'), numeric_literal(group.writer_index)), arguments))
	local parameters<const> = { symbol_entry, symbol_frame, symbol_time_ms }
	if group.mixed_domain then parameters[#parameters + 1] = symbol_sample end
	return syntax_factory.chunk(block({ return_statement({ function_expression({ symbol_group_channels }, block({
		return_statement({ function_expression(parameters, block(body)) }),
	})) }) }))
end

return scalar_channel_syntax
