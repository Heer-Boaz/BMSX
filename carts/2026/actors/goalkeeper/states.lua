module<const>
-- Independent aspects of one goalkeeper. A catch can enter distribution
-- while the save still has landing frames to publish.
return {
	save = { tracking=0, approach=1, set=2, airborne=3, landing=4, wait_on_line=5 },
	style = { upright_catch=1, reaching_catch=2, high_diving_catch=3, low_diving_catch=4, high_parry=5, low_parry=6 },
	movement = { action_pose=0, running=1, shuffling=2, guarding=3, ready=4 },
	distribution = { none=0, collect=1, high_catch=2, low_catch=3, turn_upfield=4,
		wait_for_input=5, bounce_ball=6, punt=7, throw=8, retreat=9 },
}
