-- 'east' means increasing pitch X, independent of the camera. Each number is
-- an existing kit-coloured composite in ic_players. Frames are arcade ticks.
-- Standing throw (B490/C8C0): both kits are drawn at the holder's position
-- until the last paired pose ends. The released player then owns his flight.
local east<const> = {
	throw = {
		paired = {
			{hold=5, value={holder=0x301, opponent=0x30b}},
			{hold=5, value={holder=0x302, opponent=0x30c}},
			{hold=5, value={holder=0x303, opponent=0x30d}},
		},
		follow_through = {{hold=20, value={holder=0x304}}, {hold=6, value={holder=0x305}}},
		airborne = {0x30e, 0x30f, 0x310},
	},
	-- B61E..B660: only the last reaching pose can acquire an opponent.
	lunge = {
		reach = {{pose=0x317, ticks=5}, {pose=0x318, ticks=5}, {pose=0x319, ticks=5, can_grab=true}},
		carry = {{holder=0x31a, opponent=0x31f, ticks=5}, {holder=0x31a, opponent=0x320, ticks=5},
			{holder=0x31a, opponent=0x321, ticks=5}},
		recovery = 0x31a, shoved = 0x322,
	},
}
local west<const> = {
	throw = {
		paired = {
			{hold=5, value={holder=0x306, opponent=0x311}},
			{hold=5, value={holder=0x307, opponent=0x312}},
			{hold=5, value={holder=0x308, opponent=0x313}},
		},
		follow_through = {{hold=20, value={holder=0x309}}, {hold=6, value={holder=0x30a}}},
		airborne = {0x314, 0x315, 0x316},
	},
	lunge = {
		reach = {{pose=0x31b, ticks=5}, {pose=0x31c, ticks=5}, {pose=0x31d, ticks=5, can_grab=true}},
		carry = {{holder=0x31e, opponent=0x323, ticks=5}, {holder=0x31e, opponent=0x324, ticks=5},
			{holder=0x31e, opponent=0x325, ticks=5}},
		recovery = 0x31e, shoved = 0x326,
	},
}
return {
	east=east, west=west,
	throw_pose_ticks=12, shove_stagger_ticks=41, lunge_recovery_ticks=31,
	lunge_speed=48, lunge_braking=4, grab_reach=256,
}
