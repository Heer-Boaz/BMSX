module<const>
-- IDs on the World sound board. Names describe what issues the cue, not a
-- guessed transcription of a voice. A kick and a referee decision are distinct.
return {
	free_kick = 0x04, throw_in = 0x09, corner = 0x0a, penalty = 0x0b, goal_kick = 0x0c,
	foul = 0x03, yellow_card = 0x05, red_card = 0x06, send_off = 0x4d, foul_contact = 0x38,
	time_up = 0x0d, continue_accepted = 0x08, champion = 0x49, game_over = 0x88,
	weak_penalty = 0x3b, penalty_setback = 0x39,
	first_round = 0x89, final_round = 0x90,
	hat_trick = 0x0e, double_hat_trick = 0x4a, kickoff = 0x95,
	boot_lock = 0x3a, super_tech = 0x30, fine_play = 0x07,
	slide = 0x18, pass = 0x19, kick = 0x1a, sweep = 0x1b, first_touch = 0x1c, strike_connects = 0x1d,
	body_hit = 0x1e, keeper_catch = 0x1f, power_parry = 0x20, whistle = 0x22, tumbling_gear = 0x23,
	body_lands = 0x25, net_impact = 0x26, grapple_impact = 0x2b,
	keeper_crushed = 0x60, powered_net_impact = 0x96,
	shot_focus = 0x61, shot_freeze = 0x2a, super_call = 0x91, hyper_call = 0x92,
	super_release = 0x5e, hyper_release = 0x5d,
}
