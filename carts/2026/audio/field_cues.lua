module<const>
-- IDs on the World sound board. Names describe what issues the cue, not a
-- guessed transcription of a voice. A kick and a referee decision are distinct.
return {
	penalty = 0x0b,
	super_tech = 0x30, fine_play = 0x07,
	slide = 0x18, pass = 0x19, kick = 0x1a, sweep = 0x1b, first_touch = 0x1c, strike_connects = 0x1d,
	body_hit = 0x1e, keeper_catch = 0x1f, keeper_parry = 0x20, whistle = 0x22, tumbling_gear = 0x23,
	body_lands = 0x25, net_impact = 0x26, grapple_impact = 0x2b,
	captain_hit = 0x35, bounce = 0x36, pin = 0x3b, lift_landing = 0x57,
	keeper_crushed = 0x60, powered_net_impact = 0x96,
	shot_focus = 0x61, shot_freeze = 0x2a, super_call = 0x91, hyper_call = 0x92,
	super_release = 0x5e, hyper_release = 0x5d,
}
