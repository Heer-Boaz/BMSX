-- Word deltas and quarter-speed diagonals at bcf4. Indexed by the F3's
-- active-low UDLR nibble; incompatible opposite pairs dispatch to bd64.
rodata directions: u16[] = {65535,65535,65535,65535,65535,160,96,128,65535,224,32,0,65535,192,64,65534}
-- be50: the CPU writes the simulated joystick before it yields.
rodata cpu_keys: u8[] = {59,58,62,54,55,53,61,57}
-- d4ca: the marker's joystick-to-angle table also accepts a straight
-- axis in some opposing-direction nibbles (unlike bcf4's movement table).
rodata selection_heading: u16[] = {65535,192,64,65535,128,160,96,128,0,224,32,0,65535,192,64,65535}
return {selection_heading=&selection_heading[0],directions=&directions[0],cpu_keys=&cpu_keys[0]}
