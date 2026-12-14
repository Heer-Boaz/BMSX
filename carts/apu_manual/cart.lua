module<entry>

local apu<const> = require('cartlib/apu')
local dma<const> = require('cartlib/dma')
local irq<const> = require('cartlib/irq')
local assets<const> = require('bmsx/assets')
local state<const> = require('results')
local result<const>: *apu_manual_result = state.result
local port<const>: *word = 0x08000120
local dma_status<const>: *word = 0x0800001c
local irq_flags<const>: *word = 0x08000000
local irq_ack<const>: *word = 0x08000004
local irq_mask<const>: *word = 0x08000008

-- Two authored sine periods. Loop [0,16) at 7040 source frames/s gives 440 Hz.
rodata pcm: i16[32] = {
	0, 3135, 5793, 7568, 8192, 7568, 5793, 3135,
	0, -3135, -5793, -7568, -8192, -7568, -5793, -3135,
	0, 3135, 5793, 7568, 8192, 7568, 5793, 3135,
	0, -3135, -5793, -7568, -8192, -7568, -5793, -3135,
}

irq.register(0x20, function()
	local ended<const> = port[15]
	local index<const> = result.service_sequence
	local slot = 0
	while (ended & (1 << slot)) == 0 do slot = slot + 1 end
	port[17] = slot
	result.events[index].slot = slot
	result.events[index].tag = port[21]
	result.events[index].time = port[22]
	result.events[index].sequence = port[53]
	port[15] = ended
	result.service_sequence = index + 1
end)
*irq_ack = 0x121
port[10] = 1
while (*irq_flags & 4) == 0 do end

local function play(slot, address, pulse)
	local dest<const> = slot << 5
	apu.music(port[56] + 8, 12)
	apu.source(dest, address, pulse and 0x8c000000 or 0x8a000000, 32)
	apu.delta(dest + 1, pulse and 1 or 32)
	apu.delta(dest + 4, pulse and 1 or 16)
	apu.delta(dest + 6, 65536)
	apu.delta(dest + 9, 0x800)
	apu.delta(dest + 10, 0x40004000)
	apu.delta(dest + 13, 0x8000)
	apu.delta(dest + 16, 0x08000000)
	apu.delta(dest + 17, address)
	apu.delta(dest + 19, pulse and 440 or 7040)
	apu.delta(0x8000, 1 << slot)
	while (port[13] & (1 << slot)) == 0 do end
	local start<const> = port[56]
	while port[56] - start < 2205 do end
	return port[13]
end

local function fade(slot)
	local done<const> = result.service_sequence
	apu.music(port[56] + 8, 2)
	apu.delta((slot << 5) + 20, 441)
	apu.delta(0x8007, 1 << slot)
	while result.service_sequence == done do halt_until_irq end
end

result.pcm_address = pcm
result.pcm_active_mask = play(2, pcm, false)
port[17] = 2
apu.live(port[56] + 8, 2)
apu.live_delta(73, -2048)
apu.live_delta(0x8004, 4)
while port[14] == 0 do end
result.pause_mask = port[14]
result.paused_position = port[18]
local start<const> = port[56]
while port[56] - start < 2205 do end
result.held_position = port[18]
result.paused_active_mask = port[13]
apu.live(port[56] + 8, 1)
apu.live_delta(0x8005, 4)
while port[14] ~= 0 do end
fade(2)
result.completed_phase = 1

apu.upload(pcm, 0, 16)
dma.wait0_idle()
result.upload_dma_status = *dma_status
while (port[8] & 4) ~= 0 do end
result.upload_sequence = port[29]
apu.download(&result.transferred[0], 0, 16)
dma.wait0_idle()
result.download_dma_status = *dma_status
result.download_sequence = port[29]
result.ram_active_mask = play(3, apu.sample_ram_base, false)
fade(3)
result.completed_phase = 2

result.square_active_mask = play(4, apu.sample_ram_base, true)
fade(4)
result.completed_phase = 3

local tone<const>: *rom_audio = assets.audio_tone
result.badp_frames = tone.frames
result.badp_bytes = tone.plane_bytes
apu.play_record(tone, 1, 65536, 2048, 0, 0, 0, 0, 0)
while port[13] == 0 do end
result.badp_active_mask = port[13]
while result.service_sequence < 4 do halt_until_irq end
result.final_active_mask = port[13]
result.final_status = port[8]
*irq_mask = 0
result.final_irq_flags = *irq_flags
result.completed_phase = 4
while true do halt_until_irq end
