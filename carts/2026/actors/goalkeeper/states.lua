module<const>
-- Save technique and sprite projection are independent of handling phase.
return {
	effects = { pickup='keeper.pickup', power_contact='keeper.power_contact' },
	tags = { save_committed='keeper.save_committed' },
	style = { upright_catch=1, reaching_catch=2, high_diving_catch=3, low_diving_catch=4, high_parry=5, low_parry=6 },
	movement = { action_pose=0, running=1, shuffling=2, guarding=3, ready=4 },
}
