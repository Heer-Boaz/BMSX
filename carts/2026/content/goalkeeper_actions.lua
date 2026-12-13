module<const>
-- Keeper poses count field turns, including the turn that issues the pose.
-- Catch values select both the body and the held-ball layer order.
return {
	stretch = {{hold=9,value=0},{hold=5,value=1},{hold=13,value=2},{hold=5,value=1},{hold=5,value=0}},
	fold_arms = {{hold=4,value=0},{hold=4,value=3},{hold=4,value=4}},
	disappointment = {{hold=8,value=1},{hold=8,value=0}},
	compression = {turns=90,rate=1},
	upright = {{hold=6,value=1},{hold=6,value=2}},
	reaching = {{hold=8,value=2},{hold=4,value=3},{hold=4,value=4},{hold=4,value=5},{hold=4,value=6}},
	high_dive = {{hold=8,value=1},{hold=8,value=2}},
	low_dive = {{hold=8,value=1},{hold=4,value=2},{hold=4,value=3},{hold=4,value=4},{hold=4,value=5}},
	high_parry = {{hold=12,value=2}},
	low_parry = {{hold=8,value=1},{hold=8,value=2},{hold=8,value=3}},
	power_parry = {{hold=8,value=0},{hold=8,value=1},{hold=24,value=2},
		{hold=8,value=3},{hold=8,value=4},{hold=8,value=5},{hold=8,value=6}},
	high_hold = {{hold=31,value=0}},
	low_slide = {{hold=4,value=0},{hold=4,value=1},{hold=4,value=2}},
	low_hold = {{hold=18,value=3},{hold=4,value=4},{hold=4,value=5},{hold=4,value=6},{hold=4,value=7}},
	turn = {{hold=30,value=0}},
	bounce_start = {{hold=8,value=0},{hold=8,value=1},{hold=8,value=2}},
	bounce_repeat = {{hold=4,value=2},{hold=4,value=1},{hold=8,value=1},{hold=8,value=2}},
	throw_windup = {{hold=8,value=0},{hold=6,value=1},{hold=6,value=2}},
	throw_follow = {{hold=9,value=3},{hold=9,value=4}},
	-- Finishing the run-up releases the ball and sounds the whistle.
	-- A pose with stride=false adds anticipation without moving the boot.
	goal_kick = {
		aim_from=124, human_wait=239, cpu_wait=59, speed=48,
		run_up = {
			{hold=4,value={pose=0,stride=true}},
			{hold=4,value={pose=1,stride=true}},
			{hold=3,value={pose=2,stride=true}},
		},
		follow = {
			{hold=1,value={pose=2,stride=true}},
			{hold=4,value={pose=3,stride=true}},
			{hold=4,value={pose=4,stride=true}},
			{hold=4,value={pose=5,stride=true}},
			{hold=4,value={pose=6,stride=true}},
		},
	},
	throw = {range=0xe00,speed=36,height=384},
	punt = {range=0x1200,speed=40,height=320},
	punt_hold = {{hold=4,value=0}},
	punt_drop = {{hold=8,value=1},{hold=8,value=2},{hold=8,value=3}},
	punt_follow = {{hold=8,value=4},{hold=8,value=5},{hold=8,value=6},{hold=8,value=7}},
}
