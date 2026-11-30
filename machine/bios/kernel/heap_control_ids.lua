module<const>

-- Firmware operands to the ordinary System vector. They are not ISA fields.
return {
	leave_monitor = 0x1000d,
	start_program = 0x1000c,
	bind_live_image = 0x1000b,
	collect_vblank = 0x1000e,
	collect_vblank_idle = 0x1000f,
	collect_allocation_epoch = 0x10010,
	finish_allocation_mark = 0x10011,
	intern_string_arguments = 0x10012,
	collect_explicit_step = 0x10013,
	collect_full_quantum = 0x10014,
	admit_cartridge = 0x10015,
	close_capture_scope = 0x10016,
	read_open_capture = 0x10017,
	write_open_capture = 0x10018,
}
