-- aem.lua
-- Cart Audio Event Map dispatcher. AEM rules decide what to play; APU writes live in apu.lua.

local apu<const> = require('cartlib/apu')
local apu_event<const> = require('cartlib/apu/event')
local clock<const> = require('cartlib/clock')
local event_emitter<const> = require('cartlib/event_emitter')
local compile<const> = require('cartlib/aem/compiler')
local op<const> = require('cartlib/aem/program')
local irq<const> = require('cartlib/irq')
local irq_source<const> = require('cartlib/irq/source')
local assets<const> = require('bmsx/assets')
local tick_group<const> = require('cartlib/world/tick_group')

local aem<const> = {}
local apu_event_kind<const>: *word = apu_event.kind_address
local apu_event_slot<const>: *word = apu_event.slot_address
local apu_event_source_addr<const>: *word = apu_event.source_address
-- Request, source, slot and per-slot active-priority latches are raw words in
-- cart RAM. Tables retain authored event programs and only those prepared plays
-- that are actually queued behind an active slot; an admitted play that can
-- start now writes the APU command without constructing a transient play record.
-- Optional on_finished state follows that admitted play until the APU publishes
-- its physical completion. Replacement and explicit stop discard the playback
-- callback; a stop action with its own on_finished instead owns the completion
-- of every physical slot retained by that route.
local events
bss music_request_seq: word
bss current_music_source_addr: word
bss current_music_slot: word
bss pending_music_seq: word
local pending_music_transition
bss stop_request_seq: word
bss pending_stop_seq: word[4]
bss pending_stop_remaining: word[4]
bss slot_stop_seq: word[4]
bss slot_stop_route: word[4]
local pending_stop_finished_event<const> = {}
local pending_stop_emitter<const> = {}
bss stinger_seq: word
bss stinger_source_addr: word
bss stinger_slot: word
local stinger_music_transition
bss slot_active_source_addr: word[4]
bss slot_active_priority: word[4]
local slot_play_queue
local slot_queue_head
local slot_queue_tail
local slot_finished_event
local slot_finished_emitter
local finished_event_queue
local finished_emitter_queue
local finished_queue_head
local finished_queue_tail

local pick_uniform_index<const> = function(count, avoid_index)
	if avoid_index ~= nil then
		local idx<const> = math.random(count - 1)
		if idx >= avoid_index then
			return idx + 1
		end
		return idx
	end
	return math.random(count)
end

local pick_weighted_index<const> = function(weights, total, avoid_index)
	-- Admission selects only positive weights and, for avoid-repeat pools,
	-- at least two choices. The final dense interval therefore owns the tail.
	local count<const> = #weights
	if avoid_index ~= nil then
		total = total - weights[avoid_index]
	end
	local r = math.random() * total
	local last_index<const> = avoid_index == count and count - 1 or count
	for i = 1, last_index - 1 do
		if i ~= avoid_index then
			local weight<const> = weights[i]
			if r < weight then
				return i
			end
			r = r - weight
		end
	end
	return last_index
end

local apply_cooldown<const> = function(action, emitter)
	local cooldowns<const> = action.cooldown_by_emitter
	if not cooldowns then
		return true
	end
	local cooldown_ms<const> = action.cooldown_ms
	local now<const> = clock.milliseconds()
	local last<const> = cooldowns[emitter]
	if last ~= nil and clock.elapsed_milliseconds(last, now) < cooldown_ms then
		return false
	end
	cooldowns[emitter] = now
	return true
end

local reset_slot_state<const> = function()
	slot_active_source_addr[op.sfx] = 0
	slot_active_source_addr[op.music_a] = 0
	slot_active_source_addr[op.music_b] = 0
	slot_active_source_addr[op.ui] = 0
	slot_active_priority[op.sfx] = 0
	slot_active_priority[op.music_a] = 0
	slot_active_priority[op.music_b] = 0
	slot_active_priority[op.ui] = 0
	slot_play_queue = {
		[op.sfx] = {},
		[op.music_a] = {},
		[op.music_b] = {},
		[op.ui] = {},
	}
	slot_queue_head = {
		[op.sfx] = 1,
		[op.music_a] = 1,
		[op.music_b] = 1,
		[op.ui] = 1,
	}
	slot_queue_tail = {
		[op.sfx] = 0,
		[op.music_a] = 0,
		[op.music_b] = 0,
		[op.ui] = 0,
	}
	slot_finished_event = {}
	slot_finished_emitter = {}
	finished_event_queue = {}
	finished_emitter_queue = {}
	finished_queue_head = 1
	finished_queue_tail = 0
end

local has_queued_play<const> = function(slot)
	return slot_queue_head[slot] <= slot_queue_tail[slot]
end

local clear_slot_queue<const> = function(slot)
	local queue<const> = slot_play_queue[slot]
	for i = slot_queue_head[slot], slot_queue_tail[slot] do
		queue[i] = nil
	end
	slot_queue_head[slot] = 1
	slot_queue_tail[slot] = 0
end

local slot_is_busy<const> = function(slot)
	return slot_active_source_addr[slot] ~= 0
end

local mark_slot_active<const> = function(slot, source_addr, priority, finished_event, emitter)
	slot_active_source_addr[slot] = source_addr
	slot_active_priority[slot] = priority
	slot_finished_event[slot] = finished_event
	slot_finished_emitter[slot] = emitter
end

local slot_source_matches<const> = function(slot, source_addr)
	return slot_active_source_addr[slot] == source_addr
end

local clear_slot_active<const> = function(slot)
	slot_active_source_addr[slot] = 0
	slot_active_priority[slot] = 0
	slot_finished_event[slot] = nil
	slot_finished_emitter[slot] = nil
end

local discard_slot_completion<const> = function(slot)
	slot_finished_event[slot] = nil
	slot_finished_emitter[slot] = nil
end

local clear_pending_stop<const> = function(route)
	pending_stop_seq[route] = 0
	pending_stop_remaining[route] = 0
	pending_stop_finished_event[route] = nil
	pending_stop_emitter[route] = nil
	if route == op.music_a then
		slot_stop_seq[op.music_a] = 0
		slot_stop_seq[op.music_b] = 0
		return
	end
	slot_stop_seq[route] = 0
end

local clear_all_pending_stops<const> = function()
	clear_pending_stop(op.sfx)
	clear_pending_stop(op.music_a)
	clear_pending_stop(op.ui)
end

local enqueue_finished_event<const> = function(finished_event, emitter)
	local tail<const> = finished_queue_tail + 1
	finished_queue_tail = tail
	finished_event_queue[tail] = finished_event
	finished_emitter_queue[tail] = emitter
end

local enqueue_prepared_play<const> = function(play)
	local slot<const> = play.slot
	local tail<const> = slot_queue_tail[slot] + 1
	slot_queue_tail[slot] = tail
	slot_play_queue[slot][tail] = play
end

local dequeue_prepared_play<const> = function(slot)
	if not has_queued_play(slot) then
		return nil
	end
	local head<const> = slot_queue_head[slot]
	local queue<const> = slot_play_queue[slot]
	local play<const> = queue[head]
	queue[head] = nil
	if head == slot_queue_tail[slot] then
		slot_queue_head[slot] = 1
		slot_queue_tail[slot] = 0
	else
		slot_queue_head[slot] = head + 1
	end
	return play
end

local run_prepared_play<const> = function(play)
	local source<const>: *rom_audio = play.source
	mark_slot_active(
		play.slot,
		source->addr,
		play.priority,
		play.finished_event,
		play.finished_emitter
	)
	apu.play_badp(
		source->addr, source->bytes,
		play.slot,
		play.rate_step_q16,
		play.gain_q12,
		play.start_sample,
		play.filter_control,
		play.filter_b0_b1,
		play.filter_b2_a1,
		play.filter_a2
	)
end

local play_next_queued<const> = function(slot)
	local play<const> = dequeue_prepared_play(slot)
	if play ~= nil then
		run_prepared_play(play)
	end
end

local complete_slot_play<const> = function(slot, source_addr, drain_queue)
	if not slot_source_matches(slot, source_addr) then
		return false
	end
	clear_slot_active(slot)
	if drain_queue then
		play_next_queued(slot)
	end
	return true
end

local submit_play<const> = function(
	stream,
	slot,
	priority,
	queued,
	rate_step_q16,
	gain_q12,
	start_sample,
	filter_control,
	filter_b0_b1,
	filter_b2_a1,
	filter_a2,
	finished_event,
	finished_emitter
)
	local source<const>: *rom_audio = stream
	if queued then
		if slot_is_busy(slot) or has_queued_play(slot) then
			local play<const> = {
				source = source,
				slot = slot,
				priority = priority,
				rate_step_q16 = rate_step_q16,
				gain_q12 = gain_q12,
				start_sample = start_sample,
				filter_control = filter_control,
				filter_b0_b1 = filter_b0_b1,
				filter_b2_a1 = filter_b2_a1,
				filter_a2 = filter_a2,
			}
			if finished_event ~= nil then
				play.finished_event = finished_event
				play.finished_emitter = finished_emitter
			end
			enqueue_prepared_play(play)
			return
		end
	else
		if slot_is_busy(slot) and priority < slot_active_priority[slot] then
			return
		end
		clear_pending_stop(slot)
		clear_slot_queue(slot)
	end
	mark_slot_active(slot, source->addr, priority, finished_event, finished_emitter)
	apu.play_badp(
		source->addr, source->bytes,
		slot,
		rate_step_q16,
		gain_q12,
		start_sample,
		filter_control,
		filter_b0_b1,
		filter_b2_a1,
		filter_a2
	)
end

local dispatch_audio_play<const> = function(entry, action, emitter, finished_event)
	if not apply_cooldown(action, emitter) then
		return
	end
	local pitch_delta = action.pitch_delta
	local pitch_range_span<const> = action.pitch_range_span
	if pitch_range_span ~= 0 then
		pitch_delta = pitch_delta + action.pitch_range_min + (pitch_range_span * math.random())
	end

	local volume_delta = action.volume_delta
	local volume_range_span<const> = action.volume_range_span
	if volume_range_span ~= 0 then
		volume_delta = volume_delta + action.volume_range_min + (volume_range_span * math.random())
	end
	local gain_q12<const> = (10 ^ (volume_delta / 20)) * 0x00001000

	local start_sample = action.start_sample
	local start_range_span<const> = action.start_range_span
	if start_range_span ~= 0 then
		start_sample = start_sample + action.start_range_min + (start_range_span * math.random())
	end

	local rate = action.rate
	local rate_range_span<const> = action.rate_range_span
	if rate_range_span ~= 0 then
		rate = rate + action.rate_range_min + (rate_range_span * math.random())
	end
	local rate_step_q16<const> = rate * (2 ^ (pitch_delta / 12)) * 0x00010000

	submit_play(
		action.source,
		entry.slot,
		action.priority,
		entry.queued,
		rate_step_q16,
		gain_q12,
		start_sample,
		action.filter_control,
		action.filter_b0_b1,
		action.filter_b2_a1,
		action.filter_a2,
		finished_event,
		emitter
	)
end

local alternate_music_slot<const> = function()
	if *current_music_slot == op.music_a then
		return op.music_b
	end
	return op.music_a
end

local clear_pending_music<const> = function()
	*pending_music_seq = 0
	pending_music_transition = nil
end

local clear_stinger<const> = function()
	*stinger_seq = 0
	*stinger_source_addr = 0
	*stinger_slot = 0
	stinger_music_transition = nil
end

local begin_music_request<const> = function()
	*music_request_seq = *music_request_seq + 1
	-- A stinger is the active music segment until its retained transition hands
	-- off to the loop. Superseding that transition must therefore keep the
	-- physical segment as the source of an authored fade instead of cutting it
	-- before the replacement request is evaluated.
	if *stinger_source_addr ~= 0
	and slot_source_matches(*stinger_slot, *stinger_source_addr) then
		*current_music_source_addr = *stinger_source_addr
		*current_music_slot = *stinger_slot
	end
	clear_slot_queue(op.music_a)
	clear_slot_queue(op.music_b)
	clear_stinger()
	clear_pending_music()
	clear_pending_stop(op.music_a)
	return *music_request_seq
end

local play_music_now<const> = function(transition, gain_q12, slot)
	local target_slot = slot or *current_music_slot
	if target_slot == 0 then
		target_slot = op.music_a
	end
	local source<const>: *rom_audio = transition.target_source
	*current_music_source_addr = source->addr
	*current_music_slot = target_slot
	mark_slot_active(target_slot, source->addr, transition.target_priority, nil, nil)
	apu.play_badp(
		source->addr, source->bytes,
		target_slot,
		0x00010000,
		gain_q12 or 0x00001000,
		transition.start_sample,
		0x00000000,
		apu.filter_coefficient_one,
		0x00000000,
		0x00000000
	)
end

local queue_music_after_current<const> = function(request_seq, transition)
	*pending_music_seq = request_seq
	pending_music_transition = transition
end

local play_transition_apu<const> = function(transition)
	if transition.wait_for_current and *current_music_source_addr ~= 0 then
		queue_music_after_current(*music_request_seq, transition)
		return
	end

	local crossfade_samples<const> = transition.crossfade_samples
	if crossfade_samples > 0 and *current_music_source_addr ~= 0 then
		local old_slot<const> = *current_music_slot
		local new_slot<const> = alternate_music_slot()
		discard_slot_completion(old_slot)
		apu.stop_slot(old_slot, crossfade_samples)
		play_music_now(transition, 0x00001000, new_slot)
		return
	end

	local fade_samples<const> = transition.fade_samples
	if fade_samples > 0 and *current_music_source_addr ~= 0 then
		queue_music_after_current(*music_request_seq, transition)
		discard_slot_completion(*current_music_slot)
		apu.stop_slot(*current_music_slot, fade_samples)
		return
	end

	if *current_music_source_addr ~= 0 then
		local slot<const> = *current_music_slot
		apu.stop_slot(slot, 0)
		clear_slot_active(slot)
	end
	play_music_now(transition)
end

local play_stinger_now<const> = function(transition)
	local source<const>: *rom_audio = transition.stinger_source
	local slot<const> = transition.stinger_slot
	*stinger_seq = *music_request_seq
	*stinger_source_addr = source->addr
	*stinger_slot = slot
	stinger_music_transition = transition
	mark_slot_active(slot, source->addr, transition.stinger_priority, nil, nil)
	apu.play_badp(source->addr, source->bytes, slot, 0x10000, 0x1000, 0, 0, apu.filter_coefficient_one, 0, 0)
end

local dispatch_music_transition<const> = function(transition)
	local request_seq<const> = begin_music_request()
	local target_source<const>: *rom_audio = transition.target_source
	local stinger_source<const> = transition.stinger_source
	if stinger_source == nil
		and not transition.start_fresh
		and *current_music_source_addr == target_source->addr then
		return
	end
	if stinger_source ~= nil then
		local fade_samples<const> = transition.fade_samples
		if fade_samples > 0 and *current_music_source_addr ~= 0 then
			queue_music_after_current(request_seq, transition)
			discard_slot_completion(*current_music_slot)
			apu.stop_slot(*current_music_slot, fade_samples)
			return
		end
		if *current_music_source_addr ~= 0 then
			local slot<const> = *current_music_slot
			apu.stop_slot(slot, 0)
			clear_slot_active(slot)
		end
		*current_music_source_addr = 0
		*current_music_slot = 0
		play_stinger_now(transition)
		return
	end
	play_transition_apu(transition)
end

local dispatch_action
dispatch_action = function(entry, action, emitter, finished_event)
	local kind<const> = action.kind
	if kind == op.play then
		dispatch_audio_play(entry, action, emitter, finished_event)
		return
	end
	if kind == op.stop then
		local route<const> = action.route
		*stop_request_seq = *stop_request_seq + 1
		local request_seq<const> = *stop_request_seq
		if route == op.music_a then
			begin_music_request()
			*current_music_source_addr = 0
			*current_music_slot = 0
			discard_slot_completion(op.music_a)
			discard_slot_completion(op.music_b)
		else
			clear_pending_stop(route)
			clear_slot_queue(route)
			discard_slot_completion(route)
		end
		local fade_samples<const> = action.fade_samples
		local stopped_slot_count = 0
		if finished_event ~= nil and fade_samples > 0 then
			if route == op.music_a then
				if slot_is_busy(op.music_a) then
					stopped_slot_count = stopped_slot_count + 1
					slot_stop_seq[op.music_a] = request_seq
					slot_stop_route[op.music_a] = route
				end
				if slot_is_busy(op.music_b) then
					stopped_slot_count = stopped_slot_count + 1
					slot_stop_seq[op.music_b] = request_seq
					slot_stop_route[op.music_b] = route
				end
			elseif slot_is_busy(route) then
				stopped_slot_count = 1
				slot_stop_seq[route] = request_seq
				slot_stop_route[route] = route
			end
			if stopped_slot_count > 0 then
				pending_stop_seq[route] = request_seq
				pending_stop_remaining[route] = stopped_slot_count
				pending_stop_finished_event[route] = finished_event
				pending_stop_emitter[route] = emitter
			end
		end
		if route == op.music_a then
			apu.stop_slot(op.music_a, fade_samples)
			apu.stop_slot(op.music_b, fade_samples)
			if fade_samples == 0 then
				clear_slot_active(op.music_a)
				clear_slot_active(op.music_b)
			end
		else
			apu.stop_slot(route, fade_samples)
			if fade_samples == 0 then
				clear_slot_active(route)
			end
		end
		if finished_event ~= nil and stopped_slot_count == 0 then
			enqueue_finished_event(finished_event, emitter)
		end
		return
	end
	if kind == op.pause_music then
		apu.pause_slot(op.music_a)
		apu.pause_slot(op.music_b)
		return
	end
	if kind == op.resume_music then
		apu.resume_slot(op.music_a)
		apu.resume_slot(op.music_b)
		return
	end
	if kind == op.sequence then
		local actions<const> = action.actions
		local last_index<const> = #actions
		for i = 1, last_index - 1 do
			dispatch_action(entry, actions[i], emitter, nil)
		end
		dispatch_action(entry, actions[last_index], emitter, finished_event)
		return
	end
	if kind == op.random_uniform then
		local actions<const> = action.actions
		local last_picks<const> = action.last_pick_by_emitter
		local avoid<const> = last_picks and last_picks[emitter]
		local index<const> = pick_uniform_index(#actions, avoid)
		if last_picks then
			last_picks[emitter] = index
		end
		dispatch_action(entry, actions[index], emitter, finished_event)
		return
	end
	if kind == op.random_weighted then
		local actions<const> = action.actions
		local last_picks<const> = action.last_pick_by_emitter
		local avoid<const> = last_picks and last_picks[emitter]
		local index<const> = pick_weighted_index(action.weights, action.weight_total, avoid)
		if last_picks then
			last_picks[emitter] = index
		end
		dispatch_action(entry, actions[index], emitter, finished_event)
		return
	end
	dispatch_music_transition(action)
end

local handle_event<const> = function(_subscriber, event_type, emitter, payload)
	local entry<const> = events[event_type]
	if entry == nil then
		return
	end
	local action<const> = entry.action or entry.select(payload)
	if action then dispatch_action(entry, action, emitter, entry.on_finished) end
end

local reset_audio_state<const> = function()
	*music_request_seq = 0
	*stop_request_seq = 0
	*current_music_source_addr = 0
	*current_music_slot = 0
	reset_slot_state()
	clear_pending_music()
	clear_all_pending_stops()
	clear_stinger()
end

reset_audio_state()

local rebind<const> = function()
	event_emitter:remove_subscriber(aem)
	events = compile(assets.groups.aem)
	for event_name in pairs(events) do
		event_emitter:on({
			event = event_name,
			handler = handle_event,
			subscriber = aem,
		})
	end
end

local on_apu_irq<const> = function()
	local kind<const> = *apu_event_kind
	local slot<const> = *apu_event_slot
	local source_addr<const> = *apu_event_source_addr

	if kind ~= apu_event.kind_slot_ended then
		return
	end

	local finished_event<const> = slot_finished_event[slot]
	local finished_emitter<const> = slot_finished_emitter[slot]
	local stop_seq<const> = slot_stop_seq[slot]
	local stop_route<const> = slot_stop_route[slot]
	local completed
	if *stinger_source_addr == source_addr
		and *stinger_slot == slot
		and *stinger_seq == *music_request_seq then
		local transition<const> = stinger_music_transition
		completed = complete_slot_play(slot, source_addr, slot ~= *current_music_slot)
		clear_stinger()
		play_transition_apu(transition)
	elseif slot ~= *current_music_slot or *current_music_source_addr ~= source_addr then
		completed = complete_slot_play(slot, source_addr, true)
	else
		completed = complete_slot_play(slot, source_addr, false)
		*current_music_source_addr = 0
		*current_music_slot = 0
		if *pending_music_seq == *music_request_seq and pending_music_transition ~= nil then
			local transition<const> = pending_music_transition
			clear_pending_music()
			if transition.stinger_source ~= nil then
				play_stinger_now(transition)
			else
				play_music_now(transition)
			end
		else
			play_next_queued(slot)
		end
	end
	if completed and stop_seq ~= 0 then
		slot_stop_seq[slot] = 0
		if stop_seq == pending_stop_seq[stop_route] then
			local remaining<const> = pending_stop_remaining[stop_route] - 1
			pending_stop_remaining[stop_route] = remaining
			if remaining == 0 then
				enqueue_finished_event(
					pending_stop_finished_event[stop_route],
					pending_stop_emitter[stop_route]
				)
				clear_pending_stop(stop_route)
			end
		end
	end
	if completed and finished_event ~= nil then
		enqueue_finished_event(finished_event, finished_emitter)
	end
end

local init_apu_irq<const> = function()
	irq.register(irq_source.apu, on_apu_irq)
end
init_apu_irq()

-- The IRQ path retires physical slot state only. Semantic callbacks cross onto
-- the frame schedule before gameplay work, mirroring UE AudioComponent's
-- audio-thread-to-game-thread completion handoff without allocating per event.
function aem.update()
	local tail<const> = finished_queue_tail
	if finished_queue_head > tail then
		return
	end
	for index = finished_queue_head, tail do
		local emitter<const> = finished_emitter_queue[index]
		event_emitter:emit(finished_event_queue[index], emitter, nil, emitter.id)
		finished_event_queue[index] = nil
		finished_emitter_queue[index] = nil
	end
	finished_queue_head = 1
	finished_queue_tail = 0
end

function aem.clear()
	for index = finished_queue_head, finished_queue_tail do
		finished_event_queue[index] = nil
		finished_emitter_queue[index] = nil
	end
	finished_queue_head = 1
	finished_queue_tail = 0
	for slot = op.sfx, op.ui do
		discard_slot_completion(slot)
		clear_slot_queue(slot)
	end
	clear_all_pending_stops()
end

aem.tick = {
	group = tick_group.input,
	clock_source = clock.frame,
	update = aem.update,
	clear = aem.clear,
}

rebind()

aem.reload_from_rom = rebind

return aem
