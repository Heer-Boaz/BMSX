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
local apu<const> = {
	sample_sequence = &port[56],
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
	return math.round(ms * (44100 / 1000))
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

return apu
