-- The only MUSIC writer for playback. Bank writes precede a common ON edge.
-- An accepted DATA still counts against FREE until its result is published.
local apu<const> = require('cartlib/apu')
local port<const>: *word = 0x08000120

-- The sound records the audio converter links into the cart: assets.audio_<id>
-- is a rom_audio, which names either a recorded sample or a score.
struct rom_audio
	priority: word
	sample: word
	score: word
end

struct rom_sample
	addr: word
	bytes: word
	frames: word
	hz: word
	channels: word
	plane_bytes: word
	badp: word
	loop_start: word
	loop_end: word
	loop_left: word
	loop_right: word
end

struct rom_score
	notes: word
	count: word
	fade_count: word
	waves: word
	instruments: word
	hz: word
	release: word
	period: word
	numerator: word
	denominator: word
end

local voices<const> = {}
local slots<const> = {}
local issued, tail, cursor = 0, port[56], 0
local bank0, bank1, ramp, fading = 0, 0, 0, 0
local occupied = 0
for index = 0, 31 do
	slots[index] = {bit = 1 << index, dest = (index << 5) | 1024}
end

-- One reservation covers the complete hardware group. No other producer
-- inserts a TIME or DEST while the group is open. Each group fits in one FIFO.
local reserve<const> = function(count, earliest)
	local status = port[6]
	while status >> 16 < count do status = port[6] end
	local at = port[56] + 8
	if earliest and earliest - at > 0 then at = earliest end
	if status & 65535 ~= 0 and tail - at > 0 then at = tail end
	tail = at + 1
	issued = issued + count
	port[0] = at
end

local fence<const> = function(mask)
	for i = 0, 31 do
		local slot<const> = slots[i]
		if mask & slot.bit ~= 0 then
			slot.fence = issued
			mask = mask ~ slot.bit
			if mask == 0 then break end
		end
	end
end

function voices.refresh()
	if occupied == 0 then return end
	local retired<const> = issued - (port[6] & 65535)
	local active<const> = port[13]
	local pending = occupied
	for i = 0, 31 do
		local slot<const> = slots[i]
		local bit<const> = slot.bit
		if pending & bit ~= 0 then
			if not slot.fence or retired - slot.fence >= 0 then
				slot.fence = nil
				if active & bit == 0 then
					local owner<const> = slot.owner
					if owner then owner.mask = owner.mask & ~bit end
					slot.owner, slot.gate = nil, nil
					occupied = occupied & ~bit
				end
			end
			pending = pending ~ bit
			if pending == 0 then break end
		end
	end
end

local choose<const> = function(priority, except)
	local candidate
	local best = priority + 1
	for n = 0, 31 do
		local index<const> = (cursor + n) & 31
		local slot<const> = slots[index]
		if slot ~= except then
			if occupied & slot.bit == 0 then
				cursor = (index + 1) & 31
				return slot
			end
			if not slot.fence and (bank0 | bank1 | fading) & slot.bit == 0 then
				local rank<const> = slot.releasing and 0 or slot.owner.voice_priority
				if rank < best or (candidate and rank == best and slot.started - candidate.started < 0) then
					candidate, best = slot, rank
				end
			end
		end
	end
	return candidate
end

-- A cancelled voice remains occupied, but no longer belongs to a playback.
-- KILL does not generate END. Only refresh may return it to the free set.
function voices.kill(mask)
	if mask == 0 then return end
	reserve(1)
	port[1] = 0x8003
	port[2] = mask
	for i = 0, 31 do
		local slot<const> = slots[i]
		if mask & slot.bit ~= 0 then
			local owner<const> = slot.owner
			owner.mask = owner.mask & ~slot.bit
			slot.owner, slot.gate, slot.fence = nil, nil, issued
			mask = mask ~ slot.bit
			if mask == 0 then break end
		end
	end
end

local take<const> = function(play, stereo)
	local first<const> = choose(play.voice_priority)
	if not first then return end
	local second
	if stereo then
		second = choose(play.voice_priority, first)
		if not second then return end
	end
	-- A sample is indivisible. A score can lose one note and keep playing.
	local selected<const> = first.bit | (second and second.bit or 0)
	local kill = 0
	for side = 1, stereo and 2 or 1 do
		local slot<const> = side == 1 and first or second
		local old<const> = slot.owner
		if old then
			old.mask = old.mask & ~slot.bit
			if not old.score then
				old.interrupted = true
				kill = kill | (old.mask & ~selected)
			end
		end
		slot.owner = play
		slot.dest = slot.dest ~ 1024
		slot.releasing = false
		slot.gate = nil
		if slot.dest & 1024 == 0 then bank0 = bank0 | slot.bit else bank1 = bank1 | slot.bit end
	end
	if kill ~= 0 then voices.kill(kill) end
	occupied = occupied | selected
	play.mask = play.mask | selected
	return first, second
end

-- The two source formats use the same physical patch. Always program start
-- fractions, even for integral samples following a fractional instrument.
local stage<const> = function(slot, play, at, addr, control, flags, frames, start, low, high,
		step, hz, fractions, end_fraction, start_state, loop_state, level, pan)
	local dest<const> = slot.dest
	slot.level = level
	local gain = (level * play.gain) >> 12
	local target, duration = gain, 0
	if play.rise > 0 then
		duration = play.origin + play.rise - at
		if duration > 0 then
			gain = math.round(gain * ((play.rise - duration) / play.rise))
			ramp = ramp | slot.bit
		end
	end
	-- The inactive bank may contain any previous patch. Only skip words
	-- that this format or command cannot read.
	local badp<const> = flags & 128 ~= 0
	reserve(13 + (play.filter ~= 0 and 3 or 0) + (badp and 2 or 0)
		+ (duration > 0 and 2 or 0) + (play.watch and 1 or 0))
	if play.watch then
		flags = flags | 64
		port[1] = dest + 5; port[2] = low
	end
	apu.source(dest, addr, control | (play.filter << 30), flags)
	port[1] = dest + 1; port[2] = frames
	port[1] = dest + 2; port[2] = start
	port[1] = dest + 3; port[2] = low
	port[1] = dest + 4; port[2] = high
	port[1] = dest + 6; port[2] = step
	port[1] = dest + 9; port[2] = gain
	port[1] = dest + 10; port[2] = pan
	port[1] = dest + 13; port[2] = 0x8000
	if play.filter ~= 0 then
		port[1] = dest + 14; port[2] = play.b01
		port[1] = dest + 15; port[2] = play.b2a1
		port[1] = dest + 16; port[2] = play.a2
	end
	if duration > 0 then
		port[1] = dest + 18; port[2] = target
		port[1] = dest + 20; port[2] = duration
	end
	port[1] = dest + 19; port[2] = hz
	port[1] = dest + 21; port[2] = fractions
	port[1] = dest + 22; port[2] = end_fraction
	if badp then
		port[1] = dest + 24; port[2] = start_state
		port[1] = dest + 25; port[2] = loop_state
	end
end

function voices.sample(play, address, at, loop_start)
	local source<const>: *rom_sample = address
	local stereo<const> = source.channels == 2
	local left<const>, right<const> = take(play, stereo)
	if not left then play.interrupted = true; return end
	local control = 0x80000000
	local flags = 32
	if source.loop_end ~= 0 then control = control | 0x08000000 end
	if source.badp ~= 0 then flags = 128 else control = control | 0x02000000 end
	local start<const> = loop_start and source.loop_start or 0
	for side = 0, source.channels - 1 do
		local anchor<const> = side == 0 and source.loop_left or source.loop_right
		local pan<const> = stereo and (side == 0 and 0x4000 or 0x40000000) or 0x40004000
		stage(side == 0 and left or right, play, at, source.addr + side * source.plane_bytes,
			control, flags, source.frames, start, source.loop_start, source.loop_end,
			play.rate, source.hz, 0, 0, start == 0 and 0 or anchor, anchor, 4096, pan)
	end
end

struct audio_instrument
	offset: word
	control: word
	frames: word
	start: word
	low: word
	high: word
	step: word
	fractions: word
	end_fraction: word
end

function voices.note(play, at, index, gate, gain, levels)
	local slot<const> = take(play, false)
	if not slot then return end
	local score<const>: *rom_score = play.score
	local bank<const>: *audio_instrument = score.instruments
	local patch<const>: *audio_instrument = &bank[index]
	local step = patch.step
	if play.rate ~= 65536 then step = math.round(step * (play.rate / 65536)) end
	stage(slot, play, at, score.waves + patch.offset, patch.control, 32, patch.frames,
		patch.start, patch.low, patch.high, step, score.hz, patch.fractions, patch.end_fraction, 0, 0, gain, levels)
	if gate > 0 then slot.gate = at + gate end
end

local release_note<const> = function(slot, duration)
	reserve(1)
	port[1] = slot.dest + 20; port[2] = duration
	slot.releasing, slot.gate = true, nil
	fading = fading | slot.bit
end

function voices.release(mask, duration)
	if mask == 0 then return end
	local pending = mask
	for i = 0, 31 do
		local slot<const> = slots[i]
		if pending & slot.bit ~= 0 then
			release_note(slot, duration)
			pending = pending ~ slot.bit
			if pending == 0 then break end
		end
	end
end

function voices.commit(at)
	local mask<const> = bank0 | bank1 | fading
	if mask == 0 then return end
	reserve((bank0 ~= 0 and 1 or 0) + (bank1 ~= 0 and 1 or 0)
		+ (ramp ~= 0 and 1 or 0) + (fading ~= 0 and 1 or 0), at)
	if bank0 ~= 0 then port[1] = 0x8000; port[2] = bank0 end
	if bank1 ~= 0 then port[1] = 0x8001; port[2] = bank1 end
	if ramp ~= 0 then port[1] = 0x8008; port[2] = ramp end
	if fading ~= 0 then port[1] = 0x8007; port[2] = fading end
	for i = 0, 31 do
		local slot<const> = slots[i]
		if mask & slot.bit ~= 0 then
			slot.fence = issued
			if not slot.releasing then slot.started = tail - 1 end
		end
	end
	bank0, bank1, ramp, fading = 0, 0, 0, 0
end

function voices.pause(mask, paused, shift)
	if mask == 0 then return end
	reserve(1)
	port[1] = paused and 0x8004 or 0x8005
	port[2] = mask
	fence(mask)
	if not paused then
		for i = 0, 31 do
			local slot<const> = slots[i]
			if mask & slot.bit ~= 0 and slot.gate then slot.gate = slot.gate + shift end
		end
	end
end

function voices.gain(play, at)
	local mask = play.mask
	if mask == 0 then return end
	-- Apply a playback volume change to the whole chord on one edge.
	local bits, count = mask, 0
	repeat
		bits = bits & (bits - 1)
		count = count + 1
	until bits == 0
	reserve(count, at)
	for i = 0, 31 do
		local slot<const> = slots[i]
		if mask & slot.bit ~= 0 then
			local rising<const> = not slot.releasing and play.rise > 0 and play.origin + play.rise - (tail - 1) > 0
			port[1] = slot.dest + (rising and 18 or 9)
			port[2] = (slot.level * play.gain) >> 12
			slot.fence = issued
			mask = mask ~ slot.bit
			if mask == 0 then break end
		end
	end
end

-- A gate belongs to a physical note, not the score cursor. Stealing
-- the note also removes its deadline.
function voices.next_gate(due)
	for i = 0, 31 do
		local slot<const> = slots[i]
		local gate<const> = slot.gate
		if gate and not slot.owner.paused and (not due or gate - due < 0) then due = gate end
	end
	return due
end

function voices.end_notes(at)
	for i = 0, 31 do
		local slot<const> = slots[i]
		if slot.gate == at and not slot.owner.paused then
			release_note(slot, slot.owner.release)
		end
	end
end

return voices
