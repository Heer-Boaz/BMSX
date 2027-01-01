local timeline_evaluation_context<const> = require('cartlib/timeline/evaluation_context')
local event_lane_shape<const> = require('cartlib/timeline/event_lane_shape')
local timeline_playback<const> = require('cartlib/timeline/playback')
local timeline_sequence_evaluator<const> = require('cartlib/timeline/sequence_evaluator')
local timeline_track_evaluator<const> = require('cartlib/timeline/track_evaluator')
local evaluation_program_syntax<const> = require('cartlib/timeline/evaluation_program_syntax')
local value_runner_signature<const> = require('cartlib/timeline/value_runner_signature')

local evaluation_program<const> = {}
local compile_syntax<const> = lua_compiler.compile_syntax
local update_method<const> = timeline_playback.update_method
local play_method<const> = update_method.play
local jump_method<const> = update_method.jump
local scrub_method<const> = update_method.scrub
local sample_flag<const> = timeline_playback.evaluation_flag.sample
local shape_values<const> = 0x001
local shape_position_values<const> = 0x002
local shape_tags<const> = 0x004
local play_event_shape_shift<const> = 3
local seek_event_shape_shift<const> = play_event_shape_shift + event_lane_shape.bit_count
local scrub_event_shape_shift<const> = seek_event_shape_shift + event_lane_shape.bit_count
local shape_apply_function<const> = 1 << (scrub_event_shape_shift + event_lane_shape.bit_count)
local shape_frame_appliers<const> = shape_apply_function << 1
local shape_subsequences<const> = shape_frame_appliers << 1
local shape_evaluation_context<const> = shape_subsequences << 1
local shape_starts<const> = shape_evaluation_context << 1
local evaluation_environment<const> = {
	capture_starts = timeline_track_evaluator.capture_starts,
	bind_play_tags = timeline_track_evaluator.bind_play_tags,
	bind_position_tags = timeline_track_evaluator.bind_position_tags,
	bind_play_sequences = timeline_sequence_evaluator.bind_play,
	bind_position_sequences = timeline_sequence_evaluator.bind_position,
	emit_event_range = timeline_track_evaluator.emit_event_range,
	emit_time_event_range = timeline_track_evaluator.emit_time_event_range,
	frame_value = timeline_evaluation_context.value,
	write_evaluation_context = timeline_evaluation_context.write,
}
local evaluation_factory_by_shape<const> = {}

-- Most programs only hand the value of a frame to their callback, or only count
-- frames for who reads them. They all share these evaluators.
local write_evaluation_context<const> = timeline_evaluation_context.write
local apply_evaluator<const> = function(method)
	return function(entry, _owner, previous_frame, frame, previous_time_ms, time_ms, direction, flags)
		local program<const> = entry.program
		local sample<const> = flags & sample_flag ~= 0
		local evaluation<const> = write_evaluation_context(
			entry.evaluation_context,
			program,
			method,
			previous_frame,
			frame,
			previous_time_ms,
			time_ms,
			direction,
			sample,
			flags
		)
		if sample then
			program.apply(entry.primary_binding, evaluation.value, entry.params, evaluation)
		end
	end
end
local apply_evaluation<const> = {
	play = apply_evaluator(play_method),
	jump = apply_evaluator(jump_method),
	scrub = apply_evaluator(scrub_method),
	has_callbacks = true,
}
local evaluate_nothing<const> = function() end
local idle_evaluation<const> = { play = evaluate_nothing, jump = evaluate_nothing, scrub = evaluate_nothing }

-- Program admission cooks track shape and traversal policy into method-specific
-- evaluators. Engine-internal ranges stay in registers; only authored callback
-- programs materialize the named evaluation table they expose to cart code.
-- The second result tells whether there is anything to evaluate.
function evaluation_program.compile(program, prepared_tracks, frame_appliers)
	local has_values<const> = prepared_tracks.value_track_count > 0
	local has_position_values<const> = prepared_tracks.has_frame_steps or prepared_tracks.has_time_steps
	local scalar_program<const> = prepared_tracks.scalar_program
	local has_scalar_frame_channels<const> = #scalar_program.linear_tracks > 0
		or #scalar_program.cubic_tracks > 0
	local has_scalar_time_channels<const> = #scalar_program.linear_time_tracks > 0
		or #scalar_program.cubic_time_tracks > 0
	local has_sample_tracks<const> = prepared_tracks.sample_track_count > 0
	local value_has_evaluation_context<const> = prepared_tracks.has_evaluation_callbacks
	local has_starts<const> = #prepared_tracks.starts > 0
	local has_tags<const> = #prepared_tracks.tag_defs > 0
	local play_event_shape<const> = prepared_tracks.play_event_shape
	local seek_event_shape<const> = prepared_tracks.seek_event_shape
	local scrub_event_shape<const> = prepared_tracks.scrub_event_shape
	local has_play_events<const> = play_event_shape ~= 0
	local has_seek_events<const> = seek_event_shape ~= 0
	local has_scrub_events<const> = scrub_event_shape ~= 0
	local has_apply_function<const> = program.apply ~= nil
	local has_frame_appliers<const> = frame_appliers ~= nil
	local has_subsequences<const> = program.subsequences ~= nil
	local has_evaluation_context<const> = has_apply_function or value_has_evaluation_context
	local shape = 0
	if has_values then
		shape = shape | shape_values
	end
	if has_position_values then
		shape = shape | shape_position_values
	end
	if has_tags then
		shape = shape | shape_tags
	end
	shape = shape
		| play_event_shape << play_event_shape_shift
		| seek_event_shape << seek_event_shape_shift
		| scrub_event_shape << scrub_event_shape_shift
	if has_apply_function then
		shape = shape | shape_apply_function
	end
	if has_frame_appliers then
		shape = shape | shape_frame_appliers
	end
	if has_subsequences then
		shape = shape | shape_subsequences
	end
	if has_evaluation_context then
		shape = shape | shape_evaluation_context
	end
	if has_starts then
		shape = shape | shape_starts
	end
	if shape == 0 then return idle_evaluation, false end
	if shape == shape_apply_function | shape_evaluation_context then return apply_evaluation, true end
	local syntax_values<const> = {
		has_frame_steps = prepared_tracks.has_frame_steps,
		has_time_steps = prepared_tracks.has_time_steps,
		has_scalar_frame_channels = has_scalar_frame_channels,
		has_scalar_time_channels = has_scalar_time_channels,
		has_sample_tracks = has_sample_tracks,
		has_time_sample_tracks = prepared_tracks.sample_time_track_count > 0,
		has_spatial_frame_channels = prepared_tracks.has_spatial_frame_channels,
		has_spatial_time_channels = prepared_tracks.has_spatial_time_channels,
		value_has_evaluation_context = value_has_evaluation_context,
	}
	local play_operands<const>, play_signature<const>
		= value_runner_signature.compile(syntax_values, false)
	syntax_values.play_value_operands = play_operands
	local position_signature = 0
	if has_position_values then
		local position_operands<const>, compiled_position_signature<const>
			= value_runner_signature.compile(syntax_values, true)
		syntax_values.position_value_operands = position_operands
		position_signature = compiled_position_signature
	end
	local operand_signature<const> = play_signature | position_signature << 8
	local factories_by_operands = evaluation_factory_by_shape[shape]
	if factories_by_operands == nil then
		factories_by_operands = {}
		evaluation_factory_by_shape[shape] = factories_by_operands
	end
	local evaluation<const> = { has_callbacks = has_evaluation_context }
	local factory<const> = factories_by_operands[operand_signature]
	if factory ~= nil then
		evaluation.play, evaluation.jump, evaluation.scrub = factory(program, frame_appliers)
		return evaluation, true
	end
	local has_position_difference<const> = has_tags
		or has_position_values
		or has_play_events
		or has_subsequences
	local jump_evaluator = 'play'
	local scrub_evaluator = 'play'
	if has_position_difference then
		jump_evaluator = 'position'
		scrub_evaluator = 'position'
	end
	if has_seek_events then
		jump_evaluator = 'jump'
	end
	if has_scrub_events then
		scrub_evaluator = 'scrub'
	end
	syntax_values.has_starts = has_starts
	syntax_values.has_values = has_values
	syntax_values.has_position_values = has_position_values
	syntax_values.has_tags = has_tags
	syntax_values.play_event_shape = play_event_shape
	syntax_values.seek_event_shape = seek_event_shape
	syntax_values.scrub_event_shape = scrub_event_shape
	syntax_values.has_apply_function = has_apply_function
	syntax_values.has_frame_appliers = has_frame_appliers
	syntax_values.has_subsequences = has_subsequences
	syntax_values.has_evaluation_context = has_evaluation_context
	syntax_values.jump_evaluator = jump_evaluator
	syntax_values.scrub_evaluator = scrub_evaluator
	syntax_values.play_method = play_method
	syntax_values.jump_method = jump_method
	syntax_values.scrub_method = scrub_method
	syntax_values.sample_flag = sample_flag
	syntax_values.wrapped_flag = timeline_playback.evaluation_flag.wrapped
	syntax_values.initial_flag = timeline_playback.evaluation_flag.initial
	local syntax_tree<const> = evaluation_program_syntax.build(syntax_values)
	local compiled_factory<const> = compile_syntax(
		syntax_tree,
		'[timeline.evaluation_program]',
		evaluation_environment
	)()
	factories_by_operands[operand_signature] = compiled_factory
	evaluation.play, evaluation.jump, evaluation.scrub = compiled_factory(program, frame_appliers)
	return evaluation, true
end

return evaluation_program
