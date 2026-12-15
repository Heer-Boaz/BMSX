-- Authored documents and their resource operands are immutable. Only the
-- admitted program, predicates and per-emitter state belong to this cart.
local apu<const> = require('cartlib/apu')
local filter_words<const> = require('cartlib/apu/filter')
local emit_matcher<const> = require('cartlib/event_matcher').emit
local emit<const> = lua_compiler.function_builder
local op<const> = require('cartlib/aem/program')
local emitter_state_metatable<const> = { __mode = 'k' }
local unmodulated<const> = {}

local range<const> = function(bounds, scale)
	if not bounds then return 0, 0 end
	return bounds[1] * scale, (bounds[2] - bounds[1]) * scale
end

local compile_play<const> = function(action)
	local source<const>: *rom_audio = action.audio
	local params<const> = action.modulation_params or unmodulated
	local play<const> = {
		kind = op.play,
		source = source,
		priority = action.priority or source.priority,
		cooldown_ms = action.cooldown_ms,
		pitch_delta = params['pitchDelta'] or 0,
		volume_delta = params['volumeDelta'] or 0,
		rate = params['playbackRate'] or 1,
		filter_control = 0,
		filter_b0_b1 = apu.filter_coefficient_one,
		filter_b2_a1 = 0,
		filter_a2 = 0,
	}
	play.pitch_range_min, play.pitch_range_span = range(params['pitchRange'], 1)
	play.volume_range_min, play.volume_range_span = range(params['volumeRange'], 1)
	play.rate_range_min, play.rate_range_span = range(params['playbackRateRange'], 1)
	if params.filter then
		play.filter_control, play.filter_b0_b1, play.filter_b2_a1, play.filter_a2 = filter_words(params.filter)
	end
	if action.cooldown_ms and action.cooldown_ms > 0 then
		play.cooldown_by_emitter = setmetatable({}, emitter_state_metatable)
	end
	return play
end

local compile_transition<const> = function(spec, channel)
	local sync<const> = spec.sync
	local cue<const> = type(sync) == 'table' and sync
	local target<const>: *rom_audio = cue and cue.return_to or spec.audio
	local compiled<const> = {
		kind = op.music_transition,
		target_source = target,
		target_priority = target.priority,
		loop_start = spec.start_at_loop_start,
		fade_samples = apu.ms_to_samples(spec.fade_ms or 0),
		crossfade_samples = apu.ms_to_samples(spec.crossfade_ms or 0),
		wait_for_current = sync == 'loop',
		start_fresh = spec.start_fresh,
	}
	if compiled.crossfade_samples > 0 then channel.overlap = true end
	if compiled.wait_for_current then channel.watch = true end
	if cue then
		local stinger<const>: *rom_audio = cue.stinger
		compiled.stinger_source = stinger
		compiled.stinger_priority = stinger.priority
	end
	return compiled
end

local compile_action
compile_action = function(action, channel, channels)
	if action.audio then return compile_play(action) end
	if action.music_transition then return compile_transition(action.music_transition, channel) end
	local stop<const> = action.stop
	if stop then
		return { kind = op.stop, fade_samples = apu.ms_to_samples(stop.fade_ms or 0),
			channel = stop.channel and channels[stop.channel] or channel }
	end
	if action.fade then return { kind = op.fade, channel = channels[action.fade.channel] } end
	if action.pause then return { kind = op.pause, channel = channels[action.pause.channel] } end
	if action.resume then return { kind = op.resume, channel = channels[action.resume.channel] } end
	local sequence<const> = action.sequence
	if sequence then
		local actions<const> = table.create(#sequence)
		for i = 1, #sequence do actions[i] = compile_action(sequence[i], channel, channels) end
		return { kind = op.sequence, actions = actions }
	end
	local pool<const> = action.one_of
	local weighted = action.pick == 'weighted'
	if not action.pick then
		for i = 1, #pool do
			if pool[i].weight ~= nil then weighted = true; break end
		end
	end
	local actions<const> = table.create(#pool)
	local weights<const> = weighted and table.create(#pool)
	local total = 0
	local count = 0
	for i = 1, #pool do
		local choice<const> = pool[i]
		local weight<const> = weighted and choice.weight or 1
		if weight > 0 then
			count = count + 1
			actions[count] = compile_action(choice, channel, channels)
			if weighted then
				weights[count] = weight
				total = total + weight
			end
		end
	end
	local compiled<const> = { kind = weighted and op.random_weighted or op.random_uniform, actions = actions }
	if weighted then
		compiled.weights = weights
		compiled.weight_total = total
	end
	if action.avoid_repeat then
		compiled.last_pick_by_emitter = setmetatable({}, emitter_state_metatable)
	end
	return compiled
end

-- A selector is one closed expression: (when and action) or ... or default.
-- Keep the actions as literal captures. A rule without a condition terminates
-- the chain, so a plain play never needs generated code or a predicate call.
local compile_event<const> = function(maps, index, name, spec, channels)
	local entry<const> = { channel = channels[spec.channel], queued = spec.policy == 'queue', on_finished = spec.on_finished }
	local selector
	local matches = 0
	while spec do
		local rules<const> = spec.rules
		for i = 1, #rules do
			local rule<const> = rules[i]
			local action<const> = compile_action(rule.go, entry.channel, channels)
			if not rule.when then
				if not selector then
					entry.action = action
				else
					emit.literal(selector, action)
					emit.join(selector, matches)
					entry.select = emit.finish(selector)
				end
				return entry
			end
			if not selector then selector = emit.new(1, name) end
			emit_matcher(selector, rule.when)
			local miss<const> = emit.branch(selector, false, 0)
			emit.literal(selector, action)
			matches = emit.branch(selector, true, matches)
			emit.join(selector, miss)
		end
		-- Later documents override policy and prepend their rules.
		spec = nil
		while index > 1 and not spec do
			index = index - 1
			spec = maps[index].events[name]
		end
	end
	emit.literal(selector, nil)
	emit.join(selector, matches)
	entry.select = emit.finish(selector)
	return entry
end

return function(maps)
	local events<const>, channels<const> = {}, {}
	if not maps then return events, channels end
	for index = 1, #maps do
		for name, policy in pairs(maps[index].channels) do
			channels[name] = {limit = policy.max_playbacks, gain = policy.gain or 4096}
		end
	end
	for index = #maps, 1, -1 do
		for name, spec in pairs(maps[index].events) do
			if not events[name] then events[name] = compile_event(maps, index, name, spec, channels) end
		end
	end
	return events, channels
end
