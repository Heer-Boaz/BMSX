module<const>
-- Field coordinates, before camera projection. The frame surrounds the
-- scoring aperture; the net uses the outer faces of both posts and the bar.
return {
	goal_line = 0x1a00, net_rear = 0x1b00,
	near_post = 0xb00, far_post = 0x1100, crossbar = 0x260, frame_width = 0x20,
	touchline = 0x100, playing_width = 0x1800, outer_wall = 0x1c00,
	penalty_front = 0x1200, penalty_near = 0x580, penalty_far = 0x1580,
	corner_x = 0x1a80, near_restart = 0x80, far_restart = 0x1980,
	restart_split = 0xe80,
}
