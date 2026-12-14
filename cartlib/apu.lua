-- Timed APU register port. One writer owns each row, including its TIME latch.
local dma<const> = require('cartlib/dma')
struct apu_command_port
	time: word
	dest: word
	data: word
end

-- DATA pushes the record with the current TIME and DEST.
local music<const>: *apu_command_port = 0x08000120
local live<const>: *apu_command_port = 0x0800012c
local port<const>: *word = 0x08000120
bss route_sources: word[4]
bss route_tags: word[4]
local apu<const> = {
	route_sources = route_sources,
	route_tags = route_tags,
	sample_sequence = &port[56],
	trace_commands = false,
	sample_ram_base = 0x40000000,
	sample_ram_bytes = 0xe0000,
	output_sample_rate_hz = 44100,
	filter_control_enable = 1,
	filter_coefficient_one = 0x4000,
}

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
	music->time = time
	return music
end

function apu.live(time, count)
	while (port[7] >> 16) < count do end
	live->time = time
	return live
end

-- ROM bases are ordinary guest addresses; local samples use byte offsets.
local write_source<const> = function(dest, address, control, flags)
	local base = address
	if address >= 0x40000000 then
		base = address - 0x40000000
	else
		control = control | 0x01000000
	end
	music->dest = dest
	music->data = (base & 0x00ffffff) | control
	music->dest = dest + 23
	music->data = flags | ((base >> 24) & 31) | ((base >> 21) & 256)
end

apu.source = write_source

-- Each AEM route owns an adjacent stereo pair. The first voice owns END.
bss route_bank: word[4]
bss next_time: word

local reserve<const> = function(count)
	while (port[6] >> 16) < count do end
	local time = port[56] + 8
	if (time - *next_time) < 0 then time = *next_time end
	music->time = time
	*next_time = time + 1
end

function apu.play_record(record, route, rate, gain, start, filter, b01, b2a1, a2)
	local source<const>: *rom_audio = record
	local first<const> = route * 2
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
		local dest<const> = ((first + side) << 5) | (bank << 10)
		local anchor<const> = side == 0 and source.loop_left or source.loop_right
		local levels = 0x40004000
		if source.channels == 2 then levels = side == 0 and 0x4000 or 0x40000000 end
		write_source(dest, source.addr + side * source.plane_bytes, ctrl, flags)
		music->dest = dest + 1
		music->data = source.frames
		music->dest = dest + 2
		music->data = start
		music->dest = dest + 3
		music->data = low
		music->dest = dest + 4
		music->data = high
		music->dest = dest + 6
		music->data = rate
		music->dest = dest + 9
		music->data = gain
		music->dest = dest + 10
		music->data = levels
		music->dest = dest + 13
		music->data = 0x8000
		music->dest = dest + 14
		music->data = b01
		music->dest = dest + 15
		music->data = b2a1
		music->dest = dest + 16
		music->data = a2
		music->dest = dest + 17
		music->data = tag
		music->dest = dest + 19
		music->data = source.hz
		music->dest = dest + 24
		music->data = start == 0 and 0 or anchor
		music->dest = dest + 25
		music->data = anchor
	end
	if source.channels == 2 then mask = mask | (2 << first)
	else
		music->dest = 0x8003
		music->data = 2 << first
	end
	music->dest = 0x8000 + bank
	music->data = mask
	if apu.trace_commands then print('apu.play_record', music->time, route, source.addr, mask) end
end

function apu.stop_route(route, fade)
	local first<const> = route * 2
	local dest<const> = (first << 5) | (route_bank[route] << 10)
	if fade == 0 then
		reserve(1)
		music->dest = 0x8003
		music->data = 3 << first
	else
		reserve(3)
		music->dest = dest + 20
		music->data = fade
		music->dest = dest + 32 + 20
		music->data = fade
		music->dest = 0x8007
		music->data = 3 << first
	end
end

function apu.pause_route(route)
	reserve(1)
	music->dest = 0x8004
	music->data = 3 << (route * 2)
end

function apu.resume_route(route)
	reserve(1)
	music->dest = 0x8005
	music->data = 3 << (route * 2)
end

return apu
