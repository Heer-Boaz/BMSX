-- 2157A, 215CE, 21100, 21110. A move owns its poses and timings.
-- The whistle sounds on the named beat, not on a particular composite id.
return {
	whistle = {{pose=0x1298,ticks=7}, {pose=0x12a0,ticks=4}, {pose=0x12a0,ticks=20,blow=true}},
	gesture = {{pose=0x12a9,ticks=16}, {pose=0x12aa,ticks=40}},
	evade = {{pose=0x1251,ticks=5}, {pose=0x1252,ticks=5}, {pose=0x1253,ticks=6}},
	regain_balance = {{pose=0x1254,ticks=56}, {pose=0x1255,ticks=11,step=0x90},
		{pose=0x1256,ticks=11}, {pose=0x1257,ticks=11}, {pose=0x1258,ticks=11}},
	-- 214DA: same arm movement for both cards; the painter selects its ink.
	card = {{pose=0x1289,ticks=6}, {pose=0x128a,ticks=6}, {pose=0x128b,ticks=64},
		{pose=0x128a,ticks=6}, {pose=0x1289,ticks=6}},
	stand_back=0x11f9, stand_middle=0x1201, stand_front=0x1209, run=0x1211,
	card_body=0x1288, gesture_body=0x12ae, pointing_body=0x12a8,
	point = {{pose=0x12af,ticks=16}, {pose=0x12b0,ticks=40}}, restart_poll_ticks=8,
}
