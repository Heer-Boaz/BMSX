module<const>

-- Firmware operands to the ordinary System vector. They are not ISA fields.
return {
	leave_monitor = 0x1000d,
	start_program = 0x1000c,
	prepare_cartridge_entry = 0x10006,
	bind_live_image = 0x1000b,
}
