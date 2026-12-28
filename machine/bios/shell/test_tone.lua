-- The test tone: a square wave on the left, a sampled wave on the right and a filtered square
-- wave that fades out on both sides. The whole tune goes into the APU's command queue at once;
-- the APU plays each part at its time.
local test_tone<const> = {}
local port<const>: *word = 0x08000120

local lead_samples<const> = 128
local note_interval<const> = 8820
local note_samples<const> = 6615
local source_dry<const> = 0x80000000
local source_filter<const> = 0x40000000
local source_loop<const> = 0x08000000
local source_square<const> = 0x04000000
local source_pcm16<const> = 0x02000000
local source_rom<const> = 0x01000000
local source_enable<const> = 32
local duty_half<const> = 0x08000000
local volume_left<const> = 0x00004000
local volume_right<const> = 0x40000000
local volume_both<const> = 0x40004000
local gain_square<const> = 0x180
local gain_wave<const> = 0x800
local gain_filtered<const> = 0x300
local rate_one<const> = 0x10000
-- y = 0.1 x + 0.9 y
local filter_b0<const> = 0x0666
local filter_a1<const> = 0xc6660000
local voices_on<const> = 0x8000
local voices_kill<const> = 0x8003
local voices_ramp<const> = 0x8008
local interrupt_music_low<const> = 4

-- One period of a sine wave, and its first frame again for the interpolation at the end.
rodata sine: i16[18] = {
	0, 3135, 5793, 7568, 8192, 7568, 5793, 3135,
	0, -3135, -5793, -7568, -8192, -7568, -5793, -3135,
	0, 0,
}

local write<const> = function(dest, data)
	port[1] = dest
	port[2] = data
end

-- Set up a looping voice, start it at its turn and end it note_samples later.
local note<const> = function(voice, start, source, frames, hz, gain, volume)
	local dest<const> = voice << 5
	port[0] = start
	write(dest, source | source_dry | source_loop)
	write(dest + 1, frames)
	write(dest + 4, frames)
	write(dest + 6, rate_one)
	write(dest + 9, gain)
	write(dest + 10, volume)
	write(dest + 13, 0x8000)
	write(dest + 16, duty_half)
	write(dest + 19, hz)
	write(dest + 23, source_enable)
	write(voices_on, 1 << voice)
end

local note_end<const> = function(voice, start)
	port[0] = start + note_samples
	write(voices_kill, 1 << voice)
end

function test_tone.play()
	local first<const> = port[56] + lead_samples
	note(0, first, source_square, 1, 523, gain_square, volume_left)
	note_end(0, first)
	local second<const> = first + note_interval
	note(1, second, sine | source_pcm16 | source_rom, 16, 659 * 16, gain_wave, volume_right)
	note_end(1, second)
	local third<const> = second + note_interval
	port[0] = third
	write(64 + 14, filter_b0)
	write(64 + 15, filter_a1)
	write(64 + 18, 0)
	write(64 + 20, note_samples)
	note(2, third, source_square | source_filter, 1, 1047, gain_filtered, volume_both)
	write(voices_ramp, 4)
	note_end(2, third)
end

-- Leave the APU to the cartridge as reset left it: the tune also raised the queue's interrupt.
function test_tone.close()
	port[9] = interrupt_music_low
end

function test_tone.idle()
	return (port[6] & 0xffff) == 0 and port[13] == 0
end

-- Where in its wave each voice ended. The tune is timed in samples, so this shows whether pitch,
-- loops and command times are right.
function test_tone.checksum()
	local hash = 0
	for voice = 0, 2 do
		port[17] = voice
		hash = hash * 31 + port[18]
		hash = hash * 31 + port[31]
	end
	port[17] = 0
	return hash
end

return test_tone
