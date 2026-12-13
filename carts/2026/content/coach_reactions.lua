local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')

-- Each coach has the same sixteen poses. Both sides share the six
-- programs; only the panel's cast member and playhead are independent.
local kickoff<const>,goal<const>,two_down<const> = 1,2,3
local celebrate<const>,concede<const>,disappointed<const> = 4,5,6
local show<const> = function(panel,pose)
	panel.frame=16*panel.coach+pose
end
local reaction<const> = function(mode,poses)
	return {phase='physical',clock_source=clock_source.manual,playback_mode=mode,
		frames=timeline.build_frame_sequence(poses),apply=show}
end
local clips<const> = {
	[kickoff]=reaction('once',{{value=0}}),
	[goal]=reaction('loop',{
		{value=1,hold=22},{value=2,hold=2},{value=3,hold=16},{value=2,hold=8},
	}),
	[two_down]=reaction('loop',{
		{value=4,hold=18},{value=5,hold=8},{value=6,hold=18},{value=5,hold=8},
	}),
	[celebrate]=reaction('loop',{
		{value=7,hold=14},{value=8,hold=2},{value=9,hold=18},{value=8,hold=6},
	}),
	[concede]=reaction('loop',{
		{value=10,hold=22},{value=11,hold=8},{value=12,hold=20},{value=11,hold=6},
	}),
	[disappointed]=reaction('once',{
		{value=13,hold=24},{value=14,hold=8},{value=15},
	}),
}

return {clips=clips,kickoff=kickoff,goal=goal,two_down=two_down,
	celebrate=celebrate,concede=concede,disappointed=disappointed}
