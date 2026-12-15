-- Only scores with a live transport need a cursor. PCM and BADP samples
-- finish in hardware; neither requires a per-frame duration estimate.
local voices<const> = require('cartlib/audio/voices')
local irq<const> = require('cartlib/irq')
local source<const> = require('cartlib/irq/source')
local port<const>: *word = 0x08000120
local alarm<const> = 16
local lead<const> = 64
local scores<const> = {}
local player<const> = {}
local deadline

local next_bar<const> = function(play)
	local score<const>: *rom_score = play.score
	local carry = play.carry + score.numerator
	local base = play.base + score.period
	if carry >= score.denominator then
		base = base + 1
		carry = carry - score.denominator
	end
	return base, carry
end

local strike<const> = function(play, at)
	local score<const>: *rom_score = play.score
	local notes<const>: *word = score.notes
	local pos = play.pos
	repeat
		voices.note(play, at, notes[pos + 1], notes[pos + 2], notes[pos + 3], notes[pos + 4])
		pos = pos + 5
		if pos == score.count * 5 then
			if score.period == 0 then
				play.due = nil
				return
			end
			pos = 0
			play.base, play.carry = next_bar(play)
		end
		play.due = play.base + notes[pos]
	until play.due ~= at
	play.pos = pos
end

-- One hardware wakeup for the earliest pending score event. No mirror of
-- the MUSIC FIFO. An entire chord gets one common set of bank strobes.
local schedule<const> = function()
	local next_at
	for i = 1, #scores do
		local play<const> = scores[i]
		if not play.paused then
			if play.due and (not play.boundary or play.due - play.boundary < 0)
				and (not next_at or play.due - next_at < 0) then next_at = play.due end
			if play.point and (not next_at or play.point - next_at < 0) then next_at = play.point end
		end
	end
	if #scores > 0 then next_at = voices.next_gate(next_at) end
	deadline = next_at
	if next_at then
		-- An abandoned alarm can mature while masked, even with no scores.
		port[9] = alarm
		port[12] = next_at - lead
		port[10] = alarm
	end
end

local service<const> = function()
	port[10] = 0
	port[9] = alarm
	local at<const> = deadline
	voices.refresh()
	for i = 1, #scores do
		local play<const> = scores[i]
		if not play.paused then
			if play.point == at then
				local score<const>: *rom_score = play.score
				local data<const>: *word = score.notes
				play.gain = (play.volume * data[play.curve + 1]) >> 12
				voices.gain(play, at)
				play.curve = play.curve + 2
				play.point = play.curve < score.count * 5 + score.fade_count * 2 and play.fade_at + data[play.curve] or nil
			end
			if play.due == at and (not play.boundary or at - play.boundary < 0) then strike(play, at) end
		end
	end
	voices.end_notes(at)
	voices.commit(at)
	schedule()
end

irq.register(source.apu, service)

-- The frame thread owns channel policy. Mask only the APU producer while
-- changing playback ownership; no user events run inside this boundary.
function player.begin()
	if deadline then port[10] = 0 end
	voices.refresh()
end

function player.finish()
	if deadline or #scores > 0 then schedule() end
end

function player.start(play, address, loop_start, rise, watch)
	local audio<const>: *rom_audio = address
	local at<const> = port[56] + lead
	play.source, play.origin, play.rise = address, at, rise
	play.gain, play.voice_priority = play.volume, audio.priority
	play.paused, play.interrupted = nil, false
	if audio.score ~= 0 then
		local score<const>: *rom_score = audio.score
		local notes<const>: *word = score.notes
		play.score, play.release = audio.score, score.release
		play.base, play.pos, play.carry = at, 0, 0
		play.due = at + notes[0]
		play.index = #scores + 1
		scores[play.index] = play
		if play.due == at then strike(play, at) end
	else
		play.watch = watch
		voices.sample(play, audio.sample, at, loop_start)
	end
	voices.commit(at)
end

function player.detach(play)
	if play.score then
		local last<const> = #scores
		local moved<const> = scores[last]
		scores[play.index] = moved
		moved.index = play.index
		scores[last] = nil
		play.score, play.due, play.point, play.boundary = nil, nil, nil, nil
	end
	play.source, play.watch = nil, nil
end

function player.stop(play, duration, overlap)
	play.interrupted = true
	play.due, play.point = nil, nil
	if duration > 0 and not play.paused and play.mask ~= 0 then
		voices.release(play.mask, duration)
		if not overlap then voices.commit(port[56]) end
	else
		voices.kill(play.mask)
		player.detach(play)
	end
end

function player.pause(play, paused)
	local now<const> = port[56]
	if paused then
		if play.paused then return end
		play.paused = now
		voices.pause(play.mask, true)
	elseif play.paused then
		local shift<const> = now - play.paused
		play.paused = nil
		play.origin = play.origin + shift
		if play.due then play.due, play.base = play.due + shift, play.base + shift end
		if play.boundary then play.boundary = play.boundary + shift end
		if play.point then play.point, play.fade_at = play.point + shift, play.fade_at + shift end
		voices.pause(play.mask, false, shift)
	end
end

function player.fade(play)
	if not play.score then return end
	local score<const>: *rom_score = play.score
	if score.fade_count == 0 then return end
	local data<const>: *word = score.notes
	play.curve = score.count * 5
	play.fade_at = (play.paused or port[56]) + lead
	play.point = play.fade_at + data[play.curve]
end

function player.gain(play, gain)
	play.volume, play.gain = gain, gain
	voices.gain(play)
end

function player.wait_loop(play)
	if not play.score then port[16] = play.mask; return end
	local score<const>: *rom_score = play.score
	if score.period == 0 then return end
	-- After the last chord, base already names the upcoming bar. Its
	-- first note must not be submitted while waiting for the frame tick.
	if play.pos == 0 and play.base ~= play.origin and play.base - (play.paused or port[56]) > 0 then
		play.boundary = play.base
	else
		play.boundary = next_bar(play)
	end
end

function player.looped(play)
	if play.score then return play.boundary and (play.paused or port[56]) - play.boundary >= 0 end
	return port[16] & play.mask ~= 0
end

return player
