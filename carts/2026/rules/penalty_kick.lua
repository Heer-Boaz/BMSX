-- 18560: both the taker and the goalkeeper index the same six cabinet
-- directions. The three sideways choices are repeated with a low/high kick.
rodata cpu_directions: u8[] = {15,11,7,14,10,6}
-- 18d1a/28/36: reaction delay shared by the dive and the camera task.
rodata reaction_ticks: u8[] = {6,6,6,0,2,4,4}
return {reaction_ticks=&reaction_ticks[0],cpu_directions=&cpu_directions[0],weak_power=48,full_power=112,high_centre=4,stand_centre=3}
