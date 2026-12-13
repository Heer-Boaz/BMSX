-- C0A4/B3D4/B43C/B488/B6C2/C58A: tackle, leaps and reactions.
-- Ticks include the issue frame. Last untimed airborne poses end on ground contact.
return {
	sweep_skid = {{pose=0x3b1, ticks=7}, {pose=0x3b9, ticks=7}, {pose=0x3c1, ticks=7}, {pose=0x3c9, ticks=7}, {pose=0x3d1, ticks=140}, {pose=0x3d9, ticks=7}},
	sweep_air = {{pose=0x3e1, ticks=7}, {pose=0x3e9, ticks=7}, {pose=0x3f1, ticks=7}, {pose=0x3f9}},
	sweep_landed = {{pose=0x401, ticks=140}},
	leap_west = {{pose=0x433, ticks=7}, {pose=0x434, ticks=7, shadow=true}, {pose=0x435, shadow=true}},
	leap_east = {{pose=0x436, ticks=7}, {pose=0x437, ticks=7, shadow=true}, {pose=0x438, shadow=true}},
	leap_directional = {{pose=0x4c1, ticks=9, shadow=true}, {pose=0x4c9, shadow=true}},
	side_kick_east = {{pose=0x327, ticks=4, shadow=true}, {pose=0x328, ticks=4, shadow=true}, {pose=0x329, ticks=4, shadow=true}, {pose=0x328, ticks=4, shadow=true}, {pose=0x327, shadow=true}},
	side_kick_west = {{pose=0x32a, ticks=4, shadow=true}, {pose=0x32b, ticks=4, shadow=true}, {pose=0x32c, ticks=4, shadow=true}, {pose=0x32b, ticks=4, shadow=true}, {pose=0x32a, shadow=true}},
	knocked_back = {{pose=0x2f1, ticks=6}, {pose=0x2f2, ticks=6}, {pose=0x2f3, ticks=6}, {pose=0x2f4}},
	slide = {{pose=0x391,ticks=4}, {pose=0x399,ticks=4}, {pose=0x3a1,ticks=16}},
	slide_recovery = {{pose=0x3a1,ticks=14}, {pose=0x3a9,ticks=6}},
	knocked_down_east=0x2f4, knocked_down_west=0x2fc,
	prone_ticks=71, rise_frames=4, rise_ticks=6,
}
