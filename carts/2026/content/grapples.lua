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
		airborne = {{hold=12,value={pose=0x30e,shadow=true}}, {hold=12,value={pose=0x30f,shadow=true}}, {value={pose=0x310}}},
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
		airborne = {{hold=12,value={pose=0x314,shadow=true}}, {hold=12,value={pose=0x315,shadow=true}}, {value={pose=0x316}}},
	},
	lunge = {
		reach = {{hold=5, value={holder=0x31b}}, {hold=5, value={holder=0x31c}}, {hold=5, value={holder=0x31d, can_grab=true}}},
		carry = {{hold=5, value={holder=0x31e, opponent=0x323}}, {hold=5, value={holder=0x31e, opponent=0x324}},
			{hold=5, value={holder=0x31e, opponent=0x325}}},
		recovery = 0x31e, shoved = 0x326,
	},
}
-- B7C0/B924/BA9A. A pair is one drawing with two kit palettes. Counts
-- include the first sample (the board uses DBRA for every hold).
local neutral<const> = function(side, wrench, trapped, lift, lifted, pin, pinned)
	side.wrench = {
		paired = {
			{hold=15,value={holder=wrench,opponent=trapped}},
			{hold=9,value={holder=wrench,opponent=trapped+1}},
			{hold=9,value={holder=wrench+1,opponent=trapped+2}},
			{hold=9,value={holder=wrench,opponent=trapped+1}},
			{hold=9,value={holder=wrench+1,opponent=trapped+2}},
			{hold=9,value={holder=wrench,opponent=trapped+1}},
			{hold=9,value={holder=wrench+1,opponent=trapped+2}},
		},
		follow_through = {{hold=8,value=wrench+2},{hold=18,value=wrench+3}},
	}
	side.lift = {
		paired = {
			{hold=6,value={holder=lift+1,opponent=lifted}},
			{hold=6,value={holder=lift,opponent=lifted+1}},
			{hold=6,value={holder=lift+1,opponent=lifted}},
			{hold=6,value={holder=lift,opponent=lifted+1}},
			{hold=6,value={holder=lift+1,opponent=lifted}},
			{hold=6,value={holder=lift+2,opponent=lifted+2}},
			{hold=6,value={holder=lift+2,opponent=lifted+3}},
		},
		follow_through = {{hold=45,value={holder=lift+3,opponent=lift+4}}},
	}
	side.pin = {
		paired = {
			{hold=7,value={holder=pin+2,opponent=pinned+2}},
			{hold=7,value={holder=pin+1,opponent=pinned+1}},
			{hold=17,value={holder=pin,opponent=pinned}},
		},
		follow_through = {
			{hold=1,value={holder=pin,opponent=pinned}},
			{hold=8,value={holder=pin}},{hold=8,value={holder=pin+1}},{hold=8,value={holder=pin+2}},
		},
	}
end
neutral(east,0x32d,0x335,0x33b,0x345,0x385,0x38b)
neutral(west,0x331,0x338,0x340,0x34d,0x388,0x38e)
return {
	east=east, west=west,
	shove_stagger_ticks=41, lunge_recovery_ticks=31,
	lunge_speed=48, lunge_braking=4, grab_reach=256,
}
