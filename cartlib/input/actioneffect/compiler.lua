local input<const> = require('cartlib/input/input')
local evaluation_program<const> = require('cartlib/input/actioneffect/evaluation_program')

local compiler<const> = {}
local no_custom_bindings<const> = {}
local no_combo_resets<const> = {}
-- Admission owns the immutable control flow and operands. Instances retain
-- this plan, their player/owner bindings and mutable matcher state. Weak keys
-- and values let an abandoned definition and a selector capturing it retire
-- together; a live instance keeps its admitted plan available for sharing.
local programs<const> = setmetatable({}, { __mode = 'kv' })

local append_effects<const> = function(target, source)
	if source == nil then
		return nil
	end
	local commands<const> = source.commands or source
	if commands[1] == nil then
		target[#target + 1] = commands
		return #target
	end
	for index = 1, #commands do
		target[#target + 1] = commands[index]
	end
	return #target
end

local compile_mode<const> = function(entry)
	return { path = entry.path, tag = entry.tag, negated = not not entry['not'] }
end

local compile_modes<const> = function(binding)
	local when<const> = binding.when
	if when == nil or when.mode == nil then
		return nil
	end
	local source<const> = when.mode
	local modes<const> = {}
	if source[1] == nil then
		modes[1] = compile_mode(source)
		return modes, source.path ~= nil
	end
	local has_paths = false
	for i = 1, #source do
		local entry<const> = source[i]
		modes[i] = compile_mode(entry)
		has_paths = has_paths or entry.path ~= nil
	end
	return modes, has_paths
end

local compile_binding<const> = function(binding, source_index, effects)
	local on<const> = binding.on
	local binding_effects<const> = binding.go
	local priority = binding.priority
	if priority == nil then
		priority = 0
	end
	local custom = no_custom_bindings
	local custom_source<const> = on.custom
	if custom_source ~= nil and #custom_source > 0 then
		custom = {}
		for i = 1, #custom_source do
			local entry<const> = custom_source[i]
			local effect_start<const> = #effects + 1
			custom[i] = {
				pattern = entry.pattern,
				effect_start = effect_start,
				effect_end = append_effects(effects, binding_effects[entry.name]),
				slot = entry.name,
			}
		end
	end
	local press_effect_start<const> = #effects + 1
	local press_effect_end<const> = append_effects(effects, binding_effects.press)
	local hold_effect_start<const> = #effects + 1
	local hold_effect_end<const> = append_effects(effects, binding_effects.hold)
	local release_effect_start<const> = #effects + 1
	local release_effect_end<const> = append_effects(effects, binding_effects.release)
	local combo_effect_start<const> = #effects + 1
	local combo_effect_end<const> = append_effects(effects, binding_effects.combo)
	local modes<const>, has_mode_paths<const> = compile_modes(binding)
	return {
		order = source_index,
		priority = priority,
		modes = modes,
		has_mode_paths = has_mode_paths,
		press = on.press,
		hold = on.hold,
		release = on.release,
		combo = on.combo,
		press_effect_start = press_effect_start,
		press_effect_end = press_effect_end,
		hold_effect_start = hold_effect_start,
		hold_effect_end = hold_effect_end,
		release_effect_start = release_effect_start,
		release_effect_end = release_effect_end,
		combo_effect_start = combo_effect_start,
		combo_effect_end = combo_effect_end,
		custom = custom,
	}
end

local binding_precedes<const> = function(left, right)
	if left.priority ~= right.priority then
		return left.priority > right.priority
	end
	return left.order < right.order
end

local compile_definition<const> = function(program)
	local source<const> = program.bindings
	local bindings<const> = {}
	local effects<const> = {}
	local max_custom_count = 0
	local release_binding_count = 0
	local has_press
	local has_hold
	local has_combo
	for i = 1, #source do
		local binding<const> = compile_binding(source[i], i, effects)
		bindings[i] = binding
		if binding.press ~= nil then
			has_press = true
		end
		if binding.hold ~= nil then
			has_hold = true
		end
		if binding.release ~= nil then
			release_binding_count = release_binding_count + 1
		end
		if binding.combo ~= nil then
			has_combo = true
		end
		local custom_count<const> = #binding.custom
		if custom_count > max_custom_count then
			max_custom_count = custom_count
		end
	end
	table.sort(bindings, binding_precedes)
	local compiled<const> = {
		bindings = bindings,
		stop_after_match = program.eval == nil or program.eval == 'first',
		has_press = has_press,
		has_hold = has_hold,
		has_combo = has_combo,
		release_binding_count = release_binding_count,
		max_custom_count = max_custom_count,
	}
	local evaluate<const>, uses_effect_triggers<const>, queued_event_capacity<const>, queued_command_capacity<const>
		= evaluation_program.compile(compiled, effects)
	compiled.evaluate = evaluate
	compiled.uses_effect_triggers = uses_effect_triggers
	compiled.queued_event_capacity = queued_event_capacity
	compiled.queued_command_capacity = queued_command_capacity
	for i = 1, #bindings do
		local binding<const> = bindings[i]
		binding.order = nil
		binding.priority = nil
		binding.press_effect_start = nil
		binding.press_effect_end = nil
		binding.hold_effect_start = nil
		binding.hold_effect_end = nil
		binding.release_effect_start = nil
		binding.release_effect_end = nil
		binding.combo_effect_start = nil
		binding.combo_effect_end = nil
		local custom<const> = binding.custom
		for custom_index = 1, #custom do
			custom[custom_index].effect_start = nil
			custom[custom_index].effect_end = nil
			custom[custom_index].slot = nil
		end
	end
	return compiled
end

local bind_modes<const> = function(owner, binding)
	local source<const> = binding.modes
	if not binding.has_mode_paths then return source end
	local modes<const> = {}
	for index = 1, #source do
		local mode<const> = source[index]
		local path
		if mode.path ~= nil then
			path = owner.state_machines:bind_state_path(mode.path)
		end
		modes[index] = { path = path, tag = mode.tag }
	end
	return modes
end

function compiler.compile_program(owner, source_program, clock_source, params)
	local definition = programs[source_program]
	if definition == nil then
		definition = compile_definition(source_program)
		programs[source_program] = definition
	end
	local player_index<const> = owner.player_index
	local bindings<const> = {}
	local combo_resets = no_combo_resets
	if definition.has_combo then combo_resets = {} end
	local source<const> = definition.bindings
	for index = 1, #source do
		local binding<const> = source[index]
		local press
		local hold
		local release
		local combo
		local combo_reset
		if binding.press ~= nil then
			press = input.bind(player_index, clock_source, binding.press, owner, params)
		end
		if binding.hold ~= nil then
			hold = input.bind(player_index, clock_source, binding.hold, owner, params)
		end
		if binding.release ~= nil then
			release = input.bind(player_index, clock_source, binding.release, owner, params)
		end
		if binding.combo ~= nil then
			if binding.combo.keyboard ~= nil then
				combo, combo_reset = input.bind_keyboard_sequence(player_index, clock_source, binding.combo, owner, params)
			else
				combo, combo_reset = input.bind_combo(player_index, clock_source, binding.combo, owner, params)
			end
			combo_resets[#combo_resets + 1] = combo_reset
		end
		local custom = no_custom_bindings
		local custom_source<const> = binding.custom
		if #custom_source > 0 then
			custom = {}
			for custom_index = 1, #custom_source do
				custom[custom_index] = {
					input = input.bind(player_index, clock_source, custom_source[custom_index].pattern, owner, params),
				}
			end
		end
		bindings[index] = {
			modes = bind_modes(owner, binding),
			press = press, hold = hold, release = release, combo = combo,
			custom = custom,
		}
	end
	return {
		definition = definition,
		bindings = bindings,
		player_index = player_index,
		clock_source = clock_source,
		combo_resets = combo_resets,
		release_binding_count = definition.release_binding_count,
		max_custom_count = definition.max_custom_count,
		queued_command_capacity = definition.queued_command_capacity,
		queued_event_capacity = definition.queued_event_capacity,
		operands = definition.operands,
		evaluate = definition.evaluate,
	}, definition.uses_effect_triggers
end

return compiler
