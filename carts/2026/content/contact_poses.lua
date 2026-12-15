-- C0A4/B3D4/B43C/B488/B6C2/C58A: tackle, leaps and reactions.
-- Ticks include the issue frame. Last untimed airborne poses end on ground contact.
local kit<const> = require('content/footballer_poses')

-- A zero-height sample still belongs to the flight. Store one path per
-- launch speed, shared by every pose strip that follows that trajectory.
local arc<const> = function(velocity)
	local heights<const> = {}
	local height=0
	while height+velocity>=0 do
		height=height+velocity
		velocity=velocity-3
		heights[#heights+1]=height
	end
	return heights
end

return {
	knockdown = {{hold=4,value=kit.knockdown}, {hold=4,value=kit.knockdown+8}, {hold=4,value=kit.knockdown+16}},
	get_up = {{hold=76,value=kit.get_up}, {hold=8,value=kit.get_up+8}, {hold=8,value=kit.get_up+16},
		{hold=8,value=kit.get_up+24}, {hold=8,value=kit.get_up+32}},
	skid_recovery = {{hold=8,value=kit.skid_recovery}, {hold=8,value=kit.skid_recovery+8}},
	leap_arc=arc(32), knock_arc=arc(24), throw_arc=arc(40),
	sweep_skid = {{hold=7, value=0x3b1}, {hold=7, value=0x3b9}, {hold=7, value=0x3c1}, {hold=7, value=0x3c9}, {hold=140, value=0x3d1}, {hold=7, value=0x3d9}},
	sweep_air = {{hold=7, value=0x3e1}, {hold=7, value=0x3e9}, {hold=7, value=0x3f1}, {value=0x3f9}},
	sweep_landed = {{hold=140, value=0x401}},
	leap_west = {{hold=7, value={pose=0x433}}, {hold=7, value={pose=0x434, shadow=true}}, {value={pose=0x435, shadow=true}}},
	leap_east = {{hold=7, value={pose=0x436}}, {hold=7, value={pose=0x437, shadow=true}}, {value={pose=0x438, shadow=true}}},
	leap_directional = {{hold=9, value={pose=0x4c1, shadow=true}}, {value={pose=0x4c9, shadow=true}}},
	side_kick_east = {{hold=4, value={pose=0x327, shadow=true}}, {hold=4, value={pose=0x328, shadow=true}}, {hold=4, value={pose=0x329, shadow=true}}, {hold=4, value={pose=0x328, shadow=true}}, {value={pose=0x327, shadow=true}}},
	side_kick_west = {{hold=4, value={pose=0x32a, shadow=true}}, {hold=4, value={pose=0x32b, shadow=true}}, {hold=4, value={pose=0x32c, shadow=true}}, {hold=4, value={pose=0x32b, shadow=true}}, {value={pose=0x32a, shadow=true}}},
	knocked_back = {{hold=6, value=0x2f1}, {hold=6, value=0x2f2}, {hold=6, value=0x2f3}, {value=0x2f4}},
	standing_strike = {{hold=3,value=0}, {hold=10,value=1}, {hold=3,value=2}, {hold=3,value=3}},
	slide = {{hold=4,value=0x391}, {hold=4,value=0x399}, {hold=16,value=0x3a1}},
	slide_miss = {{hold=14,value=0x3a1}},
	slide_rise = {{hold=6,value=0x3a9}},
	knocked_down_east=0x2f4, knocked_down_west=0x2fc,
	prone_ticks=71, rise_frames=4, rise_ticks=6,
}
