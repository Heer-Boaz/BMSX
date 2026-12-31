-- The test tone: a boom that sinks in pitch with a crash, a rough low chord that opens up behind it,
-- three bells on the left, the right and both sides, and the echo of a hall. Between them the voices
-- use what a game uses: looped waves from ROM, compressed sound from sample RAM, a square wave,
-- envelopes, a volume ramp, a pitch slide, filters and panning. The whole tune goes into the APU's
-- command queue at once; the APU plays each part at its time.
local dma_transfer<const> = require('kernel/dma')
local test_tone<const> = {}
local port<const>: *word = 0x08000120
local fault_code<const>: *word = 0x08010218

struct tone_note
	hz: word
	gain: word
	volume: word
end

-- Times in samples after the first note. The reverb runs for a whole number of turns of its memory.
local lead_samples<const> = 128
local setup_samples<const> = 32
local sweep_start<const> = 5000
local sweep_steps<const> = 9
local sweep_interval<const> = 1400
local bell_first<const> = 24000
local bell_interval<const> = 6000
local chord_release<const> = 40000
local voices_end<const> = 68000
local reverb_samples<const> = 10 * 8192

local source_dry<const> = 0x80000000
local source_filter<const> = 0x40000000
local source_loop<const> = 0x08000000
local source_square<const> = 0x04000000
local source_pcm16<const> = 0x02000000
local source_rom<const> = 0x01000000
local source_wave<const> = source_dry | source_loop | source_pcm16 | source_rom
local source_badp<const> = 128
local rate_one<const> = 0x10000
local duty_quarter<const> = 0x04000000
local volume_both<const> = 0x40004000
local volume_left<const> = 0x10004000
local volume_right<const> = 0x40001000
-- The upper half goes to the reverb, the lower half to the recording.
local send_low<const> = 0x14004000
local send_bell<const> = 0x30004000
-- Envelopes: decay and attack, release and sustain, in steps per sample.
local chord_attack<const> = 932
local chord_sustain<const> = (322 << 16) | 0x8000
local crash_decay<const> = 381 << 16
local bell_decay<const> = 300 << 16
local overtone_decay<const> = 1000 << 16
local held<const> = 0x8000
local voices_on<const> = 0x8000
local voices_off<const> = 0x8002
local voices_kill<const> = 0x8003
local voices_ramp<const> = 0x8008
local effects_first<const> = 0x4002
local effects_damping<const> = 0x400d
local effects_run<const> = 0x4010
local run_reverb<const> = 2
local run_recording<const> = 3
local transfer_write<const> = 1
local transfer_read<const> = 3
local interrupts_raised<const> = 4 | 32

-- The chorus stays silent and serves as a recorder: its memory takes in what the voices send. The
-- four parts fill it exactly once, so every tune records to the same place.
local recording_ram<const> = 0xe0000
local recording_right<const> = 0x8000
local recording_samples<const> = 4096
local recording_bytes<const> = recording_samples * 2
local reverb_ram<const> = 0xf0000
local effects_ram_words<const> = 0x8000
local reverb_ram_words<const> = 0x4000
local noise_words<const> = 2048
local hash_seed<const> = 0x811c9dc5
local hash_prime<const> = 0x01000193
local buffer_words<const> = 1024
bss tone_buffer: word[buffer_words]

test_tone.part_names = { 'BOOM', 'CHORD', 'BELLS', 'RELEASE' }

-- One period of each wave, and its first frame again for the interpolation at the end.
rodata sine: i16[18] = {
	0, 3135, 5793, 7568, 8192, 7568, 5793, 3135,
	0, -3135, -5793, -7568, -8192, -7568, -5793, -3135,
	0, 0,
}
rodata synth_wave: i16[66] = {
	4134, 3828, 2958, 6882, 10276, 7767, 6398, 5224,
	4376, 2626, 2675, 8228, 8566, 6963, 6616, 4753,
	4118, -620, -1106, 3638, 3605, 4995, 5085, 5540,
	7526, 1977, -1876, -1678, -3011, -2643, -3766, -4459,
	547, 3893, 2588, 2848, 2522, 2011, 3733, -481,
	-6322, -6851, -8203, -9526, -9978, -13485, -16384, -13507,
	-10403, -10959, -9651, -9559, -10747, -6567, -1737, -973,
	-1679, -620, -703, -778, 4394, 7174, 5449, 4360,
	4134, 0,
}

-- D1, then D2 and A2 twice, slightly out of tune with each other, and E4.
rodata chord: tone_note[6] = {
	{ hz = 2349, gain = 0x600, volume = volume_both },
	{ hz = 4684, gain = 0x800, volume = volume_left },
	{ hz = 4713, gain = 0x800, volume = volume_right },
	{ hz = 7055, gain = 0x500, volume = volume_right },
	{ hz = 7025, gain = 0x500, volume = volume_left },
	{ hz = 21096, gain = 0x180, volume = volume_both },
}
-- D5, A5 and E6. Each bell has an overtone, just under two octaves up, that dies away sooner.
rodata bells: tone_note[3] = {
	{ hz = 9397, gain = 0x700, volume = volume_left },
	{ hz = 14080, gain = 0x600, volume = volume_right },
	{ hz = 21096, gain = 0x500, volume = volume_both },
}
-- The filter of these two opens after the boom.
local sweep_voice_left<const> = 1
local sweep_voice_right<const> = 2
local square_voice<const> = 6
local boom_voice<const> = 7
local crash_voice<const> = 8
local bell_voice<const> = 9
local voice_count<const> = 15
local voice_words<const> = 26
-- The command queue holds the words of nine voices.
local queue_voices<const> = 9
local chord_mask<const> = 0x7f
local opening_mask<const> = 0x1ff

-- Effect registers 2 to 16: the reverb's level, its all-pass filter, the delays of its four echoes
-- and of the all-pass, the feedback and damping of the echoes, and the input filter. The upper half
-- of a word is the right channel. The first sample is undamped, which clears the echoes' filters.
rodata effects: word[15] = {
	0x30003000, 0, 0x20000000, 0, 0, 0,
	(1617 << 16) | 1557, (2111 << 16) | 2053, (579 << 16) | 556,
	0x2e002e00, 0x2c002c00, 0x40004000, 0x40004000, 0x20002000,
	run_reverb,
}
local reverb_damping<const> = 0x28002800

local write<const> = function(dest, data)
	port[1] = dest
	port[2] = data
end

-- Set up a voice; it stays silent until it is switched on.
local prepare<const> = function(voice, setup, source, loop_end, hz, gain, volume, send, attack, sustain)
	local dest<const> = voice << 5
	port[0] = setup + 2 + voice
	write(dest, source)
	write(dest + 1, loop_end + 1)
	write(dest + 4, loop_end)
	write(dest + 6, rate_one)
	write(dest + 9, gain)
	write(dest + 10, volume)
	write(dest + 11, send)
	write(dest + 12, attack)
	write(dest + 13, sustain)
	write(dest + 19, hz)
end

-- y = b x + (1 - b) y, with 0x4000 for 1.
local low_pass<const> = function(voice, b)
	local dest<const> = voice << 5
	write(dest + 14, b)
	write(dest + 15, (b - 0x4000) << 16)
end

local record<const> = function(start)
	port[0] = start
	write(effects_run, run_recording)
end

local record_end<const> = function(start)
	port[0] = start + recording_samples
	write(effects_run, run_reverb)
end

local start_transfer<const> = function(offset, count, mode)
	port[50] = offset
	port[27] = count
	port[52] = mode
end

local finish_transfer<const> = function()
	while (port[8] & 4) ~= 0 do end
end

local finish_commands<const> = function()
	while (port[6] & 0xffff) ~= 0 do end
end

local clear<const> = function(offset, count)
	start_transfer(offset, count, transfer_write)
	for _ = 1, count do
		port[51] = 0
	end
	finish_transfer()
end

function test_tone.play()
	-- Random codes in the compressed format sound as noise.
	local noise = 1
	start_transfer(0, noise_words, transfer_write)
	for _ = 1, noise_words do
		noise = noise ~ (noise << 13)
		noise = noise ~ (noise >> 17)
		noise = noise ~ (noise << 5)
		port[51] = noise
	end
	finish_transfer()

	local setup<const> = port[56] + lead_samples
	port[0] = setup
	for index = 0, 14 do
		write(effects_first + index, effects[index])
	end
	port[0] = setup + 1
	write(effects_damping, reverb_damping)
	write(effects_damping + 1, reverb_damping)

	for voice = 0, square_voice - 1 do
		local note<const>: *tone_note = &chord[voice]
		local filter<const> = (voice == sweep_voice_left or voice == sweep_voice_right) and source_filter or 0
		prepare(voice, setup, synth_wave | source_wave | filter, 64, note->hz, note->gain, note->volume, send_low, chord_attack, chord_sustain)
	end
	-- D3
	prepare(square_voice, setup, source_dry | source_loop | source_square | source_filter, 1, 147, 0x180, volume_both, send_low, chord_attack, chord_sustain)
	low_pass(square_voice, 0x0c00)
	write((square_voice << 5) + 16, duty_quarter)
	-- From 160 Hz down to 48 Hz.
	prepare(boom_voice, setup, sine | source_wave, 16, 2560, 0x1000, volume_both, send_low, 0, held)
	write((boom_voice << 5) + 7, 0x4ccc)
	write((boom_voice << 5) + 8, 5)
	write((boom_voice << 5) + 18, 0)
	write((boom_voice << 5) + 20, 36000)
	prepare(crash_voice, setup, source_dry | source_filter, noise_words * 8 - 1, 22050, 0x300, volume_both, send_low, crash_decay, 0)
	low_pass(crash_voice, 0x1000)
	write((crash_voice << 5) + 23, source_badp)
	for index = 0, #bells - 1 do
		local note<const>: *tone_note = &bells[index]
		local voice<const> = bell_voice + index * 2
		prepare(voice, setup, sine | source_wave, 16, note->hz, note->gain, note->volume, send_bell, bell_decay, 0)
		prepare(voice + 1, setup, sine | source_wave, 16, note->hz * 4 - 300, note->gain >> 1, note->volume, send_bell, overtone_decay, 0)
	end

	local first<const> = setup + setup_samples
	record(first)
	local opening = 0x600
	low_pass(sweep_voice_left, opening)
	low_pass(sweep_voice_right, opening)
	write(voices_on, opening_mask)
	write(voices_ramp, 1 << boom_voice)
	record_end(first)
	for step = 0, sweep_steps - 1 do
		opening = opening + (opening >> 2)
		port[0] = first + sweep_start + step * sweep_interval
		low_pass(sweep_voice_left, opening)
		low_pass(sweep_voice_right, opening)
	end
	record(first + 18000)
	record_end(first + 18000)
	for index = 0, #bells - 1 do
		port[0] = first + bell_first + index * bell_interval
		write(voices_on, 3 << (bell_voice + index * 2))
	end
	record(first + 37000)
	port[0] = first + chord_release
	write(voices_off, chord_mask)
	record_end(first + 37000)
	record(first + 60000)
	record_end(first + 60000)
	port[0] = first + voices_end
	write(voices_kill, (1 << voice_count) - 1)
	port[0] = setup + reverb_samples
	write(effects_run, 0)
end

function test_tone.idle()
	return (port[6] & 0xffff) == 0 and port[13] == 0
end

-- Leave the APU as reset left it: without the tune in its voices, and without the noise and the
-- echoes in its memory. A cart writes only the words its own sound needs.
function test_tone.close()
	port[0] = port[56] + lead_samples
	for index = 0, 14 do
		write(effects_first + index, 0)
	end
	local start = 0
	for voice = 0, voice_count - 1 do
		if voice % queue_voices == 0 then
			finish_commands()
			start = port[56] + lead_samples
		end
		port[0] = start + voice
		for word = 0, voice_words - 1 do
			write((voice << 5) + word, 0)
		end
	end
	finish_commands()
	clear(0, noise_words)
	clear(recording_ram, effects_ram_words)
	port[15] = 0xffffffff
	port[9] = interrupts_raised
end

local mix<const> = function(hash, value)
	hash = (hash ~ value) * hash_prime
	return hash ~ (hash >> 15)
end

local mix_ram<const> = function(hash, offset, count)
	for start = 0, count - 1, buffer_words do
		start_transfer(offset + start * 4, buffer_words, transfer_read)
		dma_transfer.copy_from_apu(tone_buffer, buffer_words)
		for index = 0, buffer_words - 1 do
			hash = mix(hash, tone_buffer[index])
		end
	end
	return hash
end

-- The results after a tune. Each depends on one more stage of the APU than the one before, so the
-- first that is wrong shows where to look.

-- Where in its wave each voice ended and at what speed: command times, pitch, slides and loops.
function test_tone.pitch()
	local hash = hash_seed
	for voice = 0, voice_count - 1 do
		port[17] = voice
		hash = mix(hash, port[18])
		hash = mix(hash, port[20])
		hash = mix(hash, port[31])
	end
	port[17] = 0
	return hash
end

-- What the voices sent during one part: decoding, interpolation, filters, envelopes, volume and
-- panning.
function test_tone.recording(part)
	local offset<const> = recording_ram + (part - 1) * recording_bytes
	return mix_ram(mix_ram(hash_seed, offset, recording_bytes >> 2), offset + recording_right, recording_bytes >> 2)
end

-- The last echoes.
function test_tone.reverb()
	return mix_ram(hash_seed, reverb_ram, reverb_ram_words)
end

-- Commands that came too late, commands that found the queue full, and the fault of a bad source.
function test_tone.errors()
	return port[25], port[26], *fault_code
end

return test_tone
