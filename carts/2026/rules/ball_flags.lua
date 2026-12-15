module<const>
-- Published by the World ball task. A Hyper shot carries both power bits.
return {
	in_net = 2, reflected = 4, held = 0x8000, stopped = 0x800, reentering = 0x400,
	powered = 0x100, hyper = 0x200, power_mask = 0x300, clear_power = 0xfcff,
	past_goal_line = 0x20, past_touchline = 0x40, keeper_impact = 0x80,
	-- Impact blocks another line decision but does not award a restart.
	restart_mask = 0x60, boundary_mask = 0xe0,
	clear_end_plane = 0xff5f, clear_touchline = 0xffbf,
}
