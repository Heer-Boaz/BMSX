-- Timed APU register port. One writer owns each row, including its TIME latch.
local dma<const> = require('cartlib/dma')
local port<const>: *word = 0x08000120
bss route_sources: word[4]
bss route_tags: word[4]
local apu<const> = {
	route_sources = route_sources,
	route_tags = route_tags,
	trace_commands = false,
	sample_ram_base = 0x40000000,
	sample_ram_bytes = 0xe0000,
	output_sample_rate_hz = 44100,
	filter_control_enable = 1,
	filter_coefficient_one = 0x4000,
}

function apu.sample_sequence()
	return port[56]
end

function apu.elapsed_milliseconds(start_sample, current_sample)
	return (current_sample - start_sample) * (1000 / 44100)
end

function apu.ms_to_samples(ms)
	return ms * (44100 / 1000)
end

local transfer<const> = function(offset, count, mode)
	while (port[8] & 4) ~= 0 do end
	port[50] = offset
	port[27] = count
	port[52] = mode
end

function apu.upload(source, offset, count)
	transfer(offset, count, 2)
	dma.copy_to_apu(source, count)
end

function apu.expand(source, offset, count, state)
	port[32] = state
	transfer(offset, count, 4)
	dma.copy_to_apu(source, count)
end

function apu.download(target, offset, count)
	transfer(offset, count, 3)
	dma.copy_from_apu(target, count)
end

function apu.music(time, count)
	while (port[6] >> 16) < count do end
	port[0] = time
end

function apu.live(time, count)
	while (port[7] >> 16) < count do end
	port[3] = time
end

function apu.delta(dest, word)
	port[1] = dest
	port[2] = word
end

function apu.live_delta(dest, word)
	port[4] = dest
	port[5] = word
end

-- ROM bases are ordinary guest addresses; local samples use byte offsets.
function apu.source(dest, address, control, flags)
	local base = address
	if address >= 0x40000000 then
		base = address - 0x40000000
	else
		control = control | 0x01000000
	end
	apu.delta(dest, (base & 0x00ffffff) | control)
	apu.delta(dest + 23, flags | ((base >> 24) & 31) | ((base >> 21) & 256))
end

-- AEM owns four routes. Each has two BADP-capable oscillators, eight
-- positions apart from the next route. The leading oscillator owns END.
bss route_bank: word[4]
bss next_time: word

local reserve<const> = function(count)
	while (port[6] >> 16) < count do end
	local time = port[56] + 8
	if (time - *next_time) < 0 then time = *next_time end
	port[0] = time
	*next_time = time + 1
end

function apu.play_record(record, route, rate, gain, start, filter, b01, b2a1, a2)
	local source<const>: *rom_audio = record
	local first<const> = route * 8
	local bank<const> = route_bank[route] ~ 1
	route_bank[route] = bank
	local tag<const> = route_tags[route] + 1
	route_tags[route] = tag
	local ctrl = 0x80000000 | ((filter & 1) << 30)
	local flags = 32
	local low<const>, high<const> = source.loop_start, source.loop_end
	if high ~= 0 then ctrl = ctrl | 0x08000000 end
	if source.badp ~= 0 then
		flags = 128
	else
		ctrl = ctrl | 0x02000000
	end
	reserve(2 + source.channels * 17)
	local mask = 1 << first
	for side = 0, source.channels - 1 do
		local dest<const> = ((first + side * 4) << 5) | (bank << 10)
		local anchor<const> = side == 0 and source.loop_left or source.loop_right
		local levels = 0x40004000
		if source.channels == 2 then levels = side == 0 and 0x4000 or 0x40000000 end
		apu.source(dest, source.addr + side * source.plane_bytes, ctrl, flags)
		apu.delta(dest + 1, source.frames)
		apu.delta(dest + 2, start)
		apu.delta(dest + 3, low)
		apu.delta(dest + 4, high)
		apu.delta(dest + 6, rate)
		apu.delta(dest + 9, gain)
		apu.delta(dest + 10, levels)
		apu.delta(dest + 13, 0x8000)
		apu.delta(dest + 14, b01)
		apu.delta(dest + 15, b2a1)
		apu.delta(dest + 16, a2)
		apu.delta(dest + 17, tag)
		apu.delta(dest + 19, source.hz)
		apu.delta(dest + 24, start == 0 and 0 or anchor)
		apu.delta(dest + 25, anchor)
	end
	if source.channels == 2 then mask = mask | (16 << first)
	else apu.delta(0x8003, 16 << first) end
	apu.delta(0x8000 + bank, mask)
	if apu.trace_commands then print('apu.play_record', port[0], route, source.addr, mask) end
end

function apu.stop_route(route, fade)
	local first<const> = route * 8
	local dest<const> = (first << 5) | (route_bank[route] << 10)
	if fade == 0 then
		reserve(1)
		apu.delta(0x8003, 17 << first)
	else
		reserve(3)
		apu.delta(dest + 20, fade)
		apu.delta(dest + 148, fade)
		apu.delta(0x8007, 17 << first)
	end
end

function apu.pause_route(route)
	reserve(1)
	apu.delta(0x8004, 17 << (route * 8))
end

function apu.resume_route(route)
	reserve(1)
	apu.delta(0x8005, 17 << (route * 8))
end

return apu
