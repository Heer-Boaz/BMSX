-- The test tone: a deep boom that sinks in pitch, a rough low chord that comes up behind it, three
-- bells and the echo of a hall. It uses looped samples from ROM, pitch changes, volume ramps, panning
-- and the reverb. The whole tune goes into the APU's command queue at once; the APU plays each part
-- at its time.
local test_tone<const> = {}
local port<const>: *word = 0x08000120

struct tone_note
	hz: word
	gain: word
	volume: word
end

local lead_samples<const> = 128
local setup_samples<const> = 32
local boom_samples<const> = 20000
local boom_steps<const> = 9
local boom_step_samples<const> = 500
local synth_rise<const> = 4500
local synth_fall_start<const> = 15000
local synth_fall<const> = 14000
local bell_count<const> = 3
local bell_first<const> = 6000
local bell_interval<const> = 4000
local bell_samples<const> = 14000
local overtone_samples<const> = 4000
local voices_end<const> = 31000
local tune_end<const> = 39000
-- Loops in 16-bit ROM data, heard both directly and through the reverb.
local source_control<const> = 0x8b000000
local source_enable<const> = 32
local rate_one<const> = 0x10000
local send_boom<const> = 0x10000000
local send_synth<const> = 0x14000000
local send_bell<const> = 0x30000000
local volume_both<const> = 0x40004000
local volume_left<const> = 0x10004000
local volume_right<const> = 0x40001000
local voices_on<const> = 0x8000
local voices_kill<const> = 0x8003
local voices_ramp<const> = 0x8008
local reverb_first<const> = 0x4002
local reverb_run<const> = 2
local reverb_ram<const> = 0xf0000
local reverb_ram_words<const> = 0x4000
local transfer_write<const> = 1
-- The queue ran low and the reverb's memory was written.
local interrupts_raised<const> = 4 | 32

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

-- D1, then D2 and A2 twice, slightly out of tune with each other, then D3 and E4.
rodata synths: tone_note[7] = {
	{ hz = 2349, gain = 0x600, volume = volume_both },
	{ hz = 4684, gain = 0x700, volume = volume_left },
	{ hz = 4713, gain = 0x700, volume = volume_right },
	{ hz = 7055, gain = 0x500, volume = volume_right },
	{ hz = 7025, gain = 0x500, volume = volume_left },
	{ hz = 9397, gain = 0x400, volume = volume_left },
	{ hz = 21096, gain = 0x180, volume = volume_right },
}
-- D5, A5 and E6. Each bell has an overtone, just under two octaves up, that dies away sooner.
rodata bells: tone_note[bell_count] = {
	{ hz = 9397, gain = 0x700, volume = volume_left },
	{ hz = 14080, gain = 0x600, volume = volume_right },
	{ hz = 21096, gain = 0x500, volume = volume_both },
}
-- The boom starts at 160 Hz and ends below 50 Hz.
local boom_hz<const> = 2560
local boom_gain<const> = 0x1000
local synths_mask<const> = 0x7f
local boom_voice<const> = 7
local bell_voice<const> = 8
local voice_count<const> = 14

-- Effect registers 2 to 16: the reverb's level, its all-pass filter, the delays of its four echoes
-- and of the all-pass, the feedback and damping of the echoes, and the input filter. The upper half
-- of a word is the right channel. The chorus stays off.
rodata reverb: word[15] = {
	0x30003000, 0, 0x20000000, 0, 0, 0,
	(1617 << 16) | 1557, (2111 << 16) | 2053, (579 << 16) | 556,
	0x2c002c00, 0x2a002a00, 0x28002800, 0x28002800, 0x20002000,
	reverb_run,
}

local write<const> = function(dest, data)
	port[1] = dest
	port[2] = data
end

-- Set up a looping voice; it stays silent until it is switched on.
local prepare<const> = function(voice, start, wave, frames, hz, gain, volume, send)
	local dest<const> = voice << 5
	port[0] = start + voice
	write(dest, wave | source_control)
	write(dest + 1, frames)
	write(dest + 4, frames)
	write(dest + 6, rate_one)
	write(dest + 9, gain)
	write(dest + 10, volume)
	write(dest + 11, send)
	write(dest + 13, 0x8000)
	write(dest + 19, hz)
	write(dest + 23, source_enable)
end

function test_tone.play()
	local setup<const> = port[56] + lead_samples
	port[0] = setup
	for index = 0, 14 do
		write(reverb_first + index, reverb[index])
	end
	for voice = 0, boom_voice - 1 do
		local note<const>: *tone_note = &synths[voice]
		prepare(voice, setup, synth_wave, 64, note->hz, 0, note->volume, send_synth)
		write((voice << 5) + 18, note->gain)
		write((voice << 5) + 20, synth_rise)
	end
	prepare(boom_voice, setup, sine, 16, boom_hz, boom_gain, volume_both, send_boom)
	write((boom_voice << 5) + 18, 0)
	write((boom_voice << 5) + 20, boom_samples)
	for index = 0, bell_count - 1 do
		local note<const>: *tone_note = &bells[index]
		local voice<const> = bell_voice + index * 2
		prepare(voice, setup, sine, 16, note->hz, note->gain, note->volume, send_bell)
		write((voice << 5) + 18, 0)
		write((voice << 5) + 20, bell_samples)
		prepare(voice + 1, setup, sine, 16, note->hz * 4 - 300, note->gain >> 1, note->volume, send_bell)
		write((voice << 5) + 50, 0)
		write((voice << 5) + 52, overtone_samples)
	end

	local first<const> = setup + setup_samples
	port[0] = first
	write(voices_on, synths_mask | (1 << boom_voice))
	write(voices_ramp, synths_mask | (1 << boom_voice))
	local rate = rate_one
	for step = 1, boom_steps do
		rate = rate - (rate >> 3)
		port[0] = first + step * boom_step_samples
		write((boom_voice << 5) + 6, rate)
	end
	for index = 0, bell_count - 1 do
		local bell<const> = 3 << (bell_voice + index * 2)
		port[0] = first + bell_first + index * bell_interval
		write(voices_on, bell)
		write(voices_ramp, bell)
	end
	port[0] = first + synth_fall_start
	for voice = 0, boom_voice - 1 do
		write((voice << 5) + 18, 0)
		write((voice << 5) + 20, synth_fall)
	end
	write(voices_ramp, synths_mask)
	port[0] = first + voices_end
	write(voices_kill, (1 << voice_count) - 1)
	port[0] = first + tune_end
	for index = 0, 14 do
		write(reverb_first + index, 0)
	end
end

-- Leave the APU to the cartridge as reset left it, without the echo in the reverb's memory.
function test_tone.close()
	port[50] = reverb_ram
	port[27] = reverb_ram_words
	port[52] = transfer_write
	for _ = 1, reverb_ram_words do
		port[51] = 0
	end
	while (port[8] & 4) ~= 0 do end
	port[9] = interrupts_raised
end

function test_tone.idle()
	return (port[6] & 0xffff) == 0 and port[13] == 0
end

-- Where in its wave each voice ended. The tune is timed in samples, so this shows whether pitch,
-- loops and command times are right.
function test_tone.checksum()
	local hash = 0
	for voice = 0, voice_count - 1 do
		port[17] = voice
		hash = hash * 31 + port[18]
		hash = hash * 31 + port[31]
	end
	port[17] = 0
	return hash
end

return test_tone
