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
		airborne = {{hold=12,value=0x30e}, {hold=12,value=0x30f}, {value=0x310}},
	},
	-- B61E..B660: only the last reaching pose can acquire an opponent.
	lunge = {
		reach = {{hold=5, value={holder=0x317}}, {hold=5, value={holder=0x318}}, {hold=5, value={holder=0x319, can_grab=true}}},
		carry = {{hold=5, value={holder=0x31a, opponent=0x31f}}, {hold=5, value={holder=0x31a, opponent=0x320}},
			{hold=5, value={holder=0x31a, opponent=0x321}}},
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
		airborne = {{hold=12,value=0x314}, {hold=12,value=0x315}, {value=0x316}},
	},
	lunge = {
		reach = {{hold=5, value={holder=0x31b}}, {hold=5, value={holder=0x31c}}, {hold=5, value={holder=0x31d, can_grab=true}}},
		carry = {{hold=5, value={holder=0x31e, opponent=0x323}}, {hold=5, value={holder=0x31e, opponent=0x324}},
			{hold=5, value={holder=0x31e, opponent=0x325}}},
		recovery = 0x31e, shoved = 0x326,
	},
}
return {
	east=east, west=west,
	shove_stagger_ticks=41, lunge_recovery_ticks=31,
	lunge_speed=48, lunge_braking=4, grab_reach=256,
}
