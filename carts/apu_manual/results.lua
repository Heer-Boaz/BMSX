module<const>

struct apu_manual_event
	slot: word
	tag: word
	time: word
	sequence: word
end

struct apu_manual_result
	completed_phase: word
	service_sequence: word
	events: apu_manual_event[4]
	pcm_address: word
	pcm_active_mask: word
	pause_mask: word
	paused_position: word
	held_position: word
	paused_active_mask: word
	upload_dma_status: word
	upload_sequence: word
	download_dma_status: word
	download_sequence: word
	transferred: word[16]
	ram_active_mask: word
	square_active_mask: word
	badp_frames: word
	badp_bytes: word
	badp_active_mask: word
	final_active_mask: word
	final_status: word
	final_irq_flags: word
end

bss result: apu_manual_result

return { result = result }
