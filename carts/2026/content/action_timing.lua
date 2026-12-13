-- C7FA: number of whole game ticks in each successive pose. Zero ends a strip.
-- Each strip has its own address: editing a pass never requires adjusting the start offset of a volley.
rodata straight_kick: u16[] = {3, 3, 3, 16, 0}
rodata pass: u16[] = {3, 3, 31, 0}
rodata short_volley_windup: u16[] = {4, 4, 0}
rodata short_volley_follow: u16[] = {4, 15, 5, 0}
rodata backheel_windup: u16[] = {4, 4, 4, 0}
rodata backheel_follow: u16[] = {16, 0}
rodata long_volley_windup: u16[] = {4, 4, 4, 0}
rodata long_volley_follow: u16[] = {4, 15, 5, 5, 0}
rodata falling_windup: u16[] = {5, 0}
rodata falling_follow: u16[] = {5, 0}
rodata falling_get_up: u16[] = {36, 8, 8, 8, 8, 0}
rodata heel_volley_windup: u16[] = {4, 4, 4, 0}
rodata heel_volley_follow: u16[] = {8, 5, 5, 0}
rodata heel_volley_get_up: u16[] = {6, 6, 36, 8, 8, 8, 8, 0}
rodata overhead_windup: u16[] = {5, 5, 0}
rodata overhead_get_up: u16[] = {16, 61, 8, 0}
rodata turning_windup: u16[] = {5, 5, 0}
rodata twisting_windup: u16[] = {6, 6, 0}
rodata restart_kick: u16[] = {5, 5, 21, 0}
return {
	straight_kick=&straight_kick[0],
	pass=&pass[0],
	short_volley_windup=&short_volley_windup[0],
	short_volley_follow=&short_volley_follow[0],
	backheel_windup=&backheel_windup[0],
	backheel_follow=&backheel_follow[0],
	long_volley_windup=&long_volley_windup[0],
	long_volley_follow=&long_volley_follow[0],
	falling_windup=&falling_windup[0],
	falling_follow=&falling_follow[0],
	falling_get_up=&falling_get_up[0],
	heel_volley_windup=&heel_volley_windup[0],
	heel_volley_follow=&heel_volley_follow[0],
	heel_volley_get_up=&heel_volley_get_up[0],
	overhead_windup=&overhead_windup[0],
	overhead_get_up=&overhead_get_up[0],
	turning_windup=&turning_windup[0],
	twisting_windup=&twisting_windup[0],
	restart_kick=&restart_kick[0],
}
