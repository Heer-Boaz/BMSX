-- Channels admit logical playbacks. The player owns transport and the APU;
-- this module never chooses an oscillator, a bank or a sample format.
local clock<const> = require('cartlib/clock')
local event_emitter<const> = require('cartlib/event_emitter')
local compile<const> = require('cartlib/aem/compiler')
local op<const> = require('cartlib/aem/program')
local player<const> = require('cartlib/audio/player')
local assets<const> = require('bmsx/assets')
local tick_group<const> = require('cartlib/world/tick_group')

local aem<const> = {}
local channels, events
local ordered<const> = {}
local callbacks<const>, senders<const> = {}, {}
local finished = 0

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

local complete<const> = function(event, emitter)
	finished = finished + 1
	callbacks[finished], senders[finished] = event, emitter
end

local discard<const> = function(channel)
	channel.first, channel.last = nil, nil
	channel.stopped, channel.sender = nil, nil
end

local stop<const> = function(channel, duration, event, emitter)
	discard(channel)
	channel.pending, channel.waiting = nil, nil
	local fading = false
	for i = 1, #channel do
		local play<const> = channel[i]
		if play.source then
			play.finished, play.emitter, play.follow = nil, nil, nil
			player.stop(play, duration)
			if play.source then fading = true end
		end
	end
	if event then
		if fading then channel.stopped, channel.sender = event, emitter
		else complete(event, emitter) end
	end
end

local acquire<const> = function(channel, priority, queued)
	local victim
	for i = 1, channel.limit do
		local play<const> = channel[i]
		if not play.source then return play end
		if not victim or play.priority < victim.priority
			or (play.priority == victim.priority and play.origin - victim.origin < 0) then victim = play end
	end
	if queued then
		local request<const> = {mask = 0}
		if channel.last then channel.last.next = request else channel.first = request end
		channel.last = request
		return request
	end
	if priority < victim.priority then return end
	player.stop(victim, 0)
	return victim
end

local submit<const> = function(channel, address, priority, queued, volume, rate, action, event, emitter)
	local play<const> = acquire(channel, priority, queued)
	if not play then return end
	-- A sound can outlive its scene. Only a completion needs its sender.
	play.priority, play.finished, play.emitter, play.follow = priority, event, event and emitter, nil
	play.volume, play.rate = (volume * channel.gain) >> 12, rate
	play.filter = action and action.filter_control or 0
	if play.filter ~= 0 then
		play.b01, play.b2a1, play.a2 = action.filter_b0_b1, action.filter_b2_a1, action.filter_a2
	end
	if channel.last == play then
		play.source = address
	else
		if not queued then discard(channel) end
		channel.pending, channel.waiting = nil, nil
		player.start(play, address, false, 0, channel.watch)
	end
	return play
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

	local rate = action.rate
	local rate_range_span<const> = action.rate_range_span
	if rate_range_span ~= 0 then
		rate = rate + action.rate_range_min + (rate_range_span * math.random())
	end
	local rate_step_q16<const> = rate * (2 ^ (pitch_delta / 12)) * 0x00010000

	submit(entry.channel, action.source, action.priority, entry.queued, math.round(gain_q12),
		math.round(rate_step_q16), action, finished_event, emitter)
end

local segment<const> = function(channel, transition, stinger, rise)
	local play<const> = channel[1]
	play.volume, play.rate, play.filter = channel.gain, 65536, 0
	play.priority = stinger and transition.stinger_priority or transition.target_priority
	play.follow = stinger and transition or nil
	player.start(play, stinger or transition.target_source, not stinger and transition.loop_start, rise, channel.watch)
end

local transition<const> = function(channel, action)
	discard(channel)
	channel.pending, channel.waiting = nil, nil
	local current<const> = channel[1]
	local stinger<const> = action.stinger_source
	if current.source then
		if not stinger and not action.start_fresh and not current.interrupted
			and current.source == action.target_source then
			current.boundary = nil
			return
		end
		current.finished, current.emitter, current.follow = nil, nil, nil
		if action.wait_for_current then
			channel.pending, channel.waiting = action, true
			player.wait_loop(current)
			return
		end
		local duration<const> = action.crossfade_samples
		if duration > 0 and not current.paused then
			local outgoing<const> = #channel
			if channel[outgoing].source then player.stop(channel[outgoing], 0) end
			channel[1], channel[outgoing] = channel[outgoing], current
			player.stop(current, duration, true)
			segment(channel, action, stinger, duration)
			return
		end
		player.stop(current, action.fade_samples)
		if current.source then channel.pending = action; return end
	end
	segment(channel, action, stinger, 0)
end

-- A score may author its own gain curve. Unlike stop.fade_ms, this
-- does not interrupt transport or complete the channel.
local fade<const> = function(channel)
	for i = 1, channel.limit do
		local play<const> = channel[i]
		if play.source and not play.interrupted then player.fade(play) end
	end
end

local dispatch_action
dispatch_action = function(entry, action, emitter, finished_event)
	local kind<const> = action.kind
	if kind == op.play then
		dispatch_audio_play(entry, action, emitter, finished_event)
		return
	end
	if kind == op.stop then
		stop(action.channel, action.fade_samples, finished_event, emitter)
		return
	end
	if kind == op.fade then
		fade(action.channel)
		return
	end
	if kind == op.pause or kind == op.resume then
		local channel<const> = action.channel
		for i = 1, #channel do
			local play<const> = channel[i]
			if play.source then player.pause(play, kind == op.pause) end
		end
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
	transition(entry.channel, action)
end

local handle_event<const> = function(_subscriber, event_type, emitter, payload)
	local entry<const> = events[event_type]
	local action<const> = entry.action or entry.select(payload)
	if not action then return end
	player.begin()
	dispatch_action(entry, action, emitter, entry.on_finished)
	player.finish()
end

-- Direct requests use the same policy and physical writer as emitted events.
function aem.play(name, address, volume)
	local audio<const>: *rom_audio = address
	player.begin()
	local play<const> = submit(channels[name], address, audio.priority, false, volume or 4096, 65536)
	player.finish()
	return play
end

function aem.stop(name, duration)
	player.begin()
	stop(channels[name], duration or 0)
	player.finish()
end

function aem.current(name, address)
	local channel<const> = channels[name]
	for i = 1, channel.limit do
		local play<const> = channel[i]
		if play.source and (not address or play.source == address) then return play end
	end
end

function aem.gain(name, volume)
	local channel<const> = channels[name]
	player.begin()
	for i = 1, channel.limit do
		local play<const> = channel[i]
		if play.source then player.gain(play, (volume * channel.gain) >> 12) end
	end
	player.finish()
end

function aem.fade(name)
	player.begin()
	fade(channels[name])
	player.finish()
end

local advance<const> = function(channel)
	local active = false
	for i = 1, #channel do
		local play<const> = channel[i]
		if play.source then
			if i == 1 and channel.waiting and player.looped(play) then player.stop(play, 0) end
			if play.mask == 0 and not play.due and not play.point then
				local follow<const> = not play.interrupted and play.follow
				if play.finished and not play.interrupted then complete(play.finished, play.emitter) end
				play.finished, play.emitter, play.follow = nil, nil, nil
				player.detach(play)
				if i == 1 and channel.pending then
					local action<const> = channel.pending
					channel.pending, channel.waiting = nil, nil
					segment(channel, action, action.stinger_source, 0)
				elseif follow then
					segment(channel, follow, nil, 0)
				elseif i <= channel.limit and channel.first then
					local request<const> = channel.first
					channel[i], channel.first = request, request.next
					if not channel.first then channel.last = nil end
					request.next = nil
					player.start(request, request.source, false, 0, channel.watch)
				end
			end
			if channel[i].source then active = true end
		end
	end
	if not active and channel.stopped then
		complete(channel.stopped, channel.sender)
		channel.stopped, channel.sender = nil, nil
	end
end

function aem.update()
	player.begin()
	for i = 1, #ordered do advance(ordered[i]) end
	player.finish()
	-- Release old owners before an event handler can start another playback.
	local index = 1
	while index <= finished do
		local event<const>, emitter<const> = callbacks[index], senders[index]
		callbacks[index], senders[index] = nil, nil
		index = index + 1
		event_emitter:emit(event, emitter, nil, emitter.id)
	end
	finished = 0
end

function aem.clear()
	for i = 1, finished do callbacks[i], senders[i] = nil, nil end
	finished = 0
	for i = 1, #ordered do
		local channel<const> = ordered[i]
		discard(channel)
		for j = 1, #channel do
			local play<const> = channel[j]
			play.finished, play.emitter = nil, nil
		end
	end
end

local rebind<const> = function()
	event_emitter:remove_subscriber(aem)
	player.begin()
	for i = #ordered, 1, -1 do
		stop(ordered[i], 0)
		ordered[i] = nil
	end
	player.finish()
	events, channels = compile(assets.groups.aem)
	for _, channel in pairs(channels) do
		ordered[#ordered + 1] = channel
		for i = 1, channel.limit + (channel.overlap and 1 or 0) do channel[i] = {mask = 0} end
	end
	for name in pairs(events) do
		event_emitter:on({event = name, handler = handle_event, subscriber = aem})
	end
end

aem.tick = {group = tick_group.input, clock_source = clock.frame, update = aem.update, clear = aem.clear}
aem.reload_from_rom = rebind
rebind()
return aem
