module<const>

bss bios_dma_completion_sequence: word
bss bios_vblank_count: word
bss monitor_pending: word

return {
	monitor_pending = monitor_pending,
	callback_pending = 0x08040000,
	monitor_request = 0x10025,
	dma_completion_sequence = bios_dma_completion_sequence,
	vblank_count = bios_vblank_count,
	dma_done = 0x0001,
	vblank = 0x0004,
}
