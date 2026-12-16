-- Flight and scissors sequences. A final untimed pose lasts until landing.
-- Named ball contact belongs to the pose; changing its art does not change the kick.
return {
	chip = {{pose=0x68b, ticks=2}, {pose=0x68c, ticks=4, kick=true}, {pose=0x68d, ticks=4}, {pose=0x68e}},
	header = {{pose=0x527, ticks=5}, {pose=0x52f, ticks=5}, {pose=0x537, ticks=5}, {pose=0x53f, ticks=5, kick='header'}, {pose=0x547, shadowless=true}},
	falling = {{pose=0x55f}},
	overhead = {{pose=0x5c7, ticks=7}, {pose=0x5cf, kick='overhead'}},
	turning = {{pose=0x5ff, ticks=5}, {pose=0x607, ticks=5}, {pose=0x60f}},
	twisting = {{pose=0x61f, ticks=6}, {pose=0x623, ticks=6, kick='twisting'}, {pose=0x627}},
	scissors_west_windup = {{pose=0x5a3, ticks=4}, {pose=0x5a4, ticks=4}, {pose=0x5a5, ticks=4}, {pose=0x5a6, ticks=4}, {pose=0x5a7, ticks=7}},
	scissors_west_follow = {{pose=0x5a8, ticks=3}, {pose=0x5a9, ticks=3}, {pose=0x5aa, ticks=3}, {pose=0x5ab, ticks=3}, {pose=0x5ac, ticks=7}},
	scissors_east_windup = {{pose=0x5ad, ticks=4}, {pose=0x5ae, ticks=4}, {pose=0x5af, ticks=4}, {pose=0x5b0, ticks=4}, {pose=0x5b1, ticks=7}},
	scissors_east_follow = {{pose=0x5b2, ticks=3}, {pose=0x5b3, ticks=3}, {pose=0x5b4, ticks=3}, {pose=0x5b5, ticks=3}, {pose=0x5b6, ticks=7}},
	running_feint = {{pose=0x4ef, ticks=3}, {pose=0x4f7, ticks=3}, {pose=0x4ff, ticks=9}, {pose=0x507, ticks=9}, {pose=0x50f, ticks=3}, {pose=0x517, ticks=3}, {pose=0x51f, ticks=3}},
}
