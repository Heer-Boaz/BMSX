local tasks<const> = require('actors/goalkeeper/positioning')

-- The first viable task wins. Once the keeper commits to a challenge,
-- stay with the carrier in the larger zone. Losing the chase gives the
-- next task a chance immediately, without spending another field turn.
local challenge<const> = {start=0x1700,stop=0x1a00,top=0x980,bottom=0x1280}
local pursuit<const> = {start=0x1200,stop=0x1a00,top=0x580,bottom=0x1580}
local spacing<const>,pace<const> = 128,2

return {
	root={type='selector',children={
		{type='task',task={
			execute=tasks.close_down(challenge,spacing,pace),
			tick=tasks.close_down(pursuit,spacing,pace),
		}},
		{type='task',task={execute=tasks.cover_delivery(challenge,3)}},
		{type='task',task={execute=tasks.cover_pass(0x1900,0xb80,0x1080,16)}},
		{type='task',task={
			execute=tasks.sweep(pursuit,pace,true),
			tick=tasks.sweep(pursuit,pace,false),
		}},
		{type='task',task={execute=tasks.guard_arc}},
	}},
}
