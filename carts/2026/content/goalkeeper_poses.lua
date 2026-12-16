module<const>
-- First composites of the World keeper strips. Direction, kit, layer order
-- and animation frame are selected by the actor, not encoded into the name.
return {
	ready=0xe75, guarding=0xe85,
	ready_layers=0xe6d, ready_outer_layer=0xe7d, held_ball_layer=0xefd,
	turning_with_ball=0xf05, run=0xf0d, shuffle=0xf5d,
	high_catch=0xfad, high_parry=0xfdd, upright_catch=0xff5, low_parry=0x1035,
	low_diving_catch=0x104d, high_diving_catch=0x1065, reaching_catch=0x1085,
	power_parry_recovery=0x1086, dive_recovery=0x1089, conceded=0x108b,
	challenge_east=0x1105, challenge_west=0x110b,
	wait_west=0x1127, wait_east=0x111d, bounce_west=0x1138, bounce_east=0x1131,
	throw=0x113f, punt=0x1191, goal_kick=0x1192,
	carried_by_hyper_shot=0x117f, flattened_west_goal=0x11d9, flattened_east_goal=0x11df,
	penalty_ready=0x1563, penalty_jump_start=0x1566, penalty_jump=0x1568,
	penalty_catch=0x156a, penalty_catch_hold=0x156b,
	penalty_high_left=0x156d, penalty_high_right=0x1575, penalty_low_left=0x157d, penalty_low_right=0x1586,
	penalty_conceded=0x158f,
}
