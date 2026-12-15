-- 18560: both the taker and the goalkeeper index the same six cabinet
-- directions. The three sideways choices are repeated with a low/high kick.
rodata cpu_directions: u8[] = {15,11,7,14,10,6}
return {cpu_directions=&cpu_directions[0],weak_power=48,full_power=112,high_centre=4,stand_centre=3}
