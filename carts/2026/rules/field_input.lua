-- Word deltas and quarter-speed diagonals at bcf4. Indexed by the F3's
-- active-low UDLR nibble; incompatible opposite pairs dispatch to bd64.
rodata directions: u16[] = {65535,65535,65535,65535,65535,160,96,128,65535,224,32,0,65535,192,64,65534}
-- be50: the CPU writes the simulated joystick before it yields.
rodata cpu_keys: u8[] = {59,58,62,54,55,53,61,57}
return {directions=&directions[0],cpu_keys=&cpu_keys[0]}
