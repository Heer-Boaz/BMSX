-- C0A4/B3D4/B43C/B488/B6C2/C58A: tackle, leaps and reactions.
-- Ticks include the issue frame. Last untimed airborne poses end on ground contact.
local kit<const> = require('content/footballer_poses')

-- A zero-height sample still belongs to the flight. Store one path per
-- launch speed, shared by every pose strip that follows that trajectory.
local arc<const> = function(velocity,gravity)
	local heights<const> = {}
	local height=0
	while height+velocity>=0 do
		height=height+velocity
		velocity=velocity-gravity
		heights[#heights+1]=height
	end
	return heights
end

return {
	-- BFE4: stagger, hop, landing and recovery after a flying boot.
	boot_stagger = {
		{hold=20,value=0x6d5},{hold=10,value=0x6d4},{hold=15,value=0x6d3},
		{hold=10,value=0x6d4},{hold=10,value=0x6d5},{hold=10,value=0x6d6},
		{hold=15,value=0x6d7},{hold=10,value=0x6d6},{hold=10,value=0x6d5},
	},
	boot_hop = {{hold=5,value=0x6d8},{value=0x6d9}},
	boot_arc = arc(20,3),
	boot_landing = {{hold=61,value=0x6da},{hold=8,value=0x5e5},{hold=8,value=0x5ed},
		{hold=8,value=0x2e7},{hold=8,value=0x2ef}},
	header = {{hold=13,value=0x423},{value=0x42b}},
	header_contact = 0x42b,
	header_landing = {{hold=10,value=0x41b}},
	assist = {{hold=10,value=0x743},{hold=10,value=0x744}},
	assist_wait = {{hold=201,value=0x745}},
	trip = {{hold=2,value=0x36d},{hold=2,value=0x375}},
	trip_follow = {{hold=21,value=0x37d}},
	trip_arc = arc(40,5),
	trip_air = {{hold=8,value=kit.knee_recovery},{value=kit.knee_recovery+8}},
	trip_landing = {{hold=4,value=kit.knee_recovery+8}},
	captain_strike_base = 0x409,
	captain_strike = {{hold=4,value=0},{hold=16,value=1}},
	bounce_start = {{hold=5,value=0x40d},{hold=5,value=0x40e}},
	bounce_air = {{hold=5,value=0x40f},{value=0x410}},
	bounce_arc = arc(28,3),
	bounce_end = {{hold=12,value=0x411},{hold=12,value=0x412},{hold=156,value=0x413}},
	pinned = {{hold=201,value=0x38b},{hold=8,value=0x38c}},
	wrenched = {{hold=4,value=0x2f1},{hold=4,value=0x2f2},{hold=4,value=0x2f3},{hold=40,value=0x2f4},
		{hold=4,value=0x2f5},{hold=4,value=0x2f6},{hold=4,value=0x2f7},{hold=4,value=0x2f8}},
	lifted = {{hold=7,value=0x34a},{hold=7,value=0x34b},{hold=25,value=0x34c}},
	lift_recovery = {{hold=241,value=0x34c},
		{hold=8,value=0x2f4},{hold=6,value=0x2f5},{hold=6,value=0x2f6},{hold=6,value=0x2f7},{hold=6,value=0x2f8}},
	knockdown = {{hold=4,value=kit.knockdown}, {hold=4,value=kit.knockdown+8}, {hold=4,value=kit.knockdown+16}},
	get_up = {{hold=76,value=kit.get_up}, {hold=8,value=kit.get_up+8}, {hold=8,value=kit.get_up+16},
		{hold=8,value=kit.get_up+24}, {hold=8,value=kit.get_up+32}},
	skid_recovery = {{hold=8,value=kit.skid_recovery}, {hold=8,value=kit.skid_recovery+8}},
	leap_arc=arc(32,3), knock_arc=arc(24,3), throw_arc=arc(40,3),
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
	-- AB86 / AC56: the last pose lasts until the feet touch down.
	jump_slide = {{hold=4,value=0x4a1},{hold=4,value=0x4a9},{hold=4,value=0x4b1},{hold=4,value=0x4b9},{value=0x4b1}},
	lift_over_slide = {{hold=5,value=0x489},{hold=5,value=0x491},{hold=5,value=0x499},{value=0x491}},
	slide = {{hold=4,value=0x391}, {hold=4,value=0x399}, {hold=16,value=0x3a1}},
	slide_miss = {{hold=14,value=0x3a1}},
	slide_rise = {{hold=6,value=0x3a9}},
	knocked_down_east=0x2f4, knocked_down_west=0x2fc,
	prone_ticks=71, rise_frames=4, rise_ticks=6,
}
