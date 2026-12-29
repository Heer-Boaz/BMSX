-- The test tone: a warm chord that swells and fades, four bells that climb over it and the echo of
-- a hall. It uses looped samples from ROM, volume ramps, panning and the reverb. The whole tune goes
-- into the APU's command queue at once; the APU plays each part at its time.
local test_tone<const> = {}
local port<const>: *word = 0x08000120

struct tone_note
	hz: word
	gain: word
	volume: word
end

local lead_samples<const> = 128
local setup_samples<const> = 32
local strings_rise<const> = 12000
local strings_fall<const> = 19000
local bell_first<const> = 4000
local bell_interval<const> = 4200
local bell_samples<const> = 14000
local overtone_samples<const> = 4000
local voices_end<const> = 31000
local tune_end<const> = 39000
-- Loops in 16-bit ROM data, heard both directly and through the reverb.
local source_control<const> = 0x8b000000
local source_enable<const> = 32
local rate_one<const> = 0x10000
local send_strings<const> = 0x18000000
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
rodata strings_wave: i16[66] = {
	6396, 8465, 9049, 8911, 9287, 10579, 11994, 12381,
	11258, 9000, 6266, 3542, 1288, 171, 706, 2528,
	4303, 4753, 3907, 3176, 3990, 6355, 8851, 10048,
	9741, 8689, 7360, 5324, 2089, -1718, -4468, -5102,
	-4448, -4646, -7098, -11081, -14502, -15982, -16000, -15963,
	-16384, -16294, -14515, -11296, -8415, -7587, -8852, -10568,
	-10919, -9352, -6678, -4052, -2007, -326, 1433, 3433,
	5389, 6694, 6712, 5240, 2934, 1200, 1335, 3479,
	6396, 0,
}

-- D2, then D3 and A3 twice, slightly out of tune with each other, then E4 and F#4.
rodata strings: tone_note[7] = {
	{ hz = 4699, gain = 0x300, volume = volume_both },
	{ hz = 9370, gain = 0x200, volume = volume_left },
	{ hz = 9425, gain = 0x200, volume = volume_right },
	{ hz = 14118, gain = 0x180, volume = volume_right },
	{ hz = 14042, gain = 0x180, volume = volume_left },
	{ hz = 21096, gain = 0x140, volume = volume_left },
	{ hz = 23680, gain = 0x140, volume = volume_right },
}
-- F#5, A5, C#6 and E6. Each bell has an overtone, just under two octaves up, that dies away sooner.
rodata bells: tone_note[4] = {
	{ hz = 11840, gain = 0x800, volume = volume_left },
	{ hz = 14080, gain = 0x800, volume = volume_right },
	{ hz = 17740, gain = 0x700, volume = volume_left },
	{ hz = 21096, gain = 0x700, volume = volume_right },
}
local strings_mask<const> = 0x7f
local bell_voice<const> = 7
local voice_count<const> = 15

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
	for voice = 0, bell_voice - 1 do
		local note<const>: *tone_note = &strings[voice]
		prepare(voice, setup, strings_wave, 64, note->hz, 0, note->volume, send_strings)
		write((voice << 5) + 18, note->gain)
		write((voice << 5) + 20, strings_rise)
	end
	for index = 0, 3 do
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
	write(voices_on, strings_mask)
	write(voices_ramp, strings_mask)
	for index = 0, 3 do
		local bell<const> = 3 << (bell_voice + index * 2)
		port[0] = first + bell_first + index * bell_interval
		write(voices_on, bell)
		write(voices_ramp, bell)
	end
	port[0] = first + strings_fall
	for voice = 0, bell_voice - 1 do
		write((voice << 5) + 18, 0)
	end
	write(voices_ramp, strings_mask)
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
