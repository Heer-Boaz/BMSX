local state<const> = require('results')
local result<const>: *apu_manual_result = state.result
rodata expected_pcm: i16[32] = {
	0, 3135, 5793, 7568, 8192, 7568, 5793, 3135,
	0, -3135, -5793, -7568, -8192, -7568, -5793, -3135,
	0, 3135, 5793, 7568, 8192, 7568, 5793, 3135,
	0, -3135, -5793, -7568, -8192, -7568, -5793, -3135,
}
local expected_words<const>: *word = expected_pcm

return {
	kind = 'integration',
	tests = {
		pcm_transfer_generator_and_badp = function(t)
			t:wait_until('four APU routes completed', function()
				return result.completed_phase == 4
			end, 80)
			assert(result.pcm_address >= 0x10000000)
			assert(result.pcm_address < 0x30000000)
			assert(result.pcm_active_mask == 4)
			assert(result.pause_mask == 4)
			assert(result.paused_active_mask == 4)
			assert(result.paused_position == result.held_position)
			assert(result.upload_dma_status == 2)
			assert(result.upload_sequence == 1)
			assert(result.download_dma_status == 2)
			assert(result.download_sequence == 2)
			for index = 0, 15 do
				assert(result.transferred[index] == expected_words[index])
			end
			assert(result.ram_active_mask == 8)
			assert(result.square_active_mask == 16)
			assert(result.badp_bytes == 2208)
			assert(result.badp_frames == 4410)
			assert(result.badp_active_mask == 256)
			assert(result.service_sequence == 4)
			for index = 0, 3 do
				assert(result.events[index].slot == (index == 3 and 8 or index + 2))
				assert(result.events[index].sequence == index + 1)
				if index ~= 0 then assert(result.events[index].time > result.events[index - 1].time) end
			end
			assert(result.events[0].tag == result.pcm_address)
			assert(result.events[1].tag == 0x40000000)
			assert(result.events[3].tag == 1)
			assert(result.final_active_mask == 0)
			assert(result.final_status == 0x182)
			assert((result.final_irq_flags & 0x125) == 4)
		end,
	},
}
