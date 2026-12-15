local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local keeper<const> = require('content/goalkeeper_poses')
local ready<const> = 0x1550

-- 18676 starts the taker at the beginning of the 24-turn half-cycle.
-- 18876 enters the keeper loop with D7=0: its last turn, not its first.
rodata sway: u8[] = {0,1,2,2,1,0}
local contact<const> = 33
local keeper_pose<const> = function(frame)
	return keeper.penalty_ready+sway[((frame+23)%48)>>3]
end
local stance<const> = {
	phase='physical',clock_source=clock.manual,playback_mode='loop',
	frames=timeline.range(48),
	apply=function(match,frame)
		local kick<const> = match.shootout
		kick.shooter_pose=ready+sway[frame>>3]
		kick.goalkeeper.penalty.sprite=keeper_pose(frame)
	end,
}

local run<const> = {
	phase='physical',clock_source=clock.manual,
	frames=timeline.build_frame_sequence({
		{value=0,hold=4},{value=1,hold=4},{value=2,hold=4},{value=3,hold=4},
		{value=4,hold=4},{value=5,hold=4},{value=6,hold=4},{value=7,hold=4},
		{value=8,hold=4},{value=9,hold=4},{value=10,hold=30},{value=11,hold=8},{value=12},
	}),
	tracks={{kind='event',keys={{frame=contact,event='penalty_contact',direction='forward'}}}},
	apply=function(match,pose,_,evaluation)
		local kick<const> = match.shootout
		kick.shooter_pose=ready+pose
		if evaluation.frame<contact then
			kick.goalkeeper.penalty.sprite=keeper_pose(evaluation.frame)
		end
	end,
}
return {stance=stance,run=run,keeper_pose=keeper_pose,contact=contact}
