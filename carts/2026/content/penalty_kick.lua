local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local keeper<const> = require('content/goalkeeper_poses')
local ready<const> = 0x1550

-- Both participants sway together. The run starts on the downbeat,
-- leaving the keeper in the first pose until the ball is in flight.
local stance<const> = {
	phase='physical',clock_source=clock.manual,playback_mode='loop',
	frames=timeline.build_frame_sequence({
		{value=0,hold=8},{value=1,hold=8},{value=2,hold=16},{value=1,hold=8},{value=0,hold=8},
	}),
	apply=function(match,pose)
		local kick<const> = match.shootout
		kick.shooter_pose=ready+pose
		kick.goalkeeper.penalty.sprite=keeper.penalty_ready+pose
	end,
}

local run<const> = {
	phase='physical',clock_source=clock.manual,
	frames=timeline.build_frame_sequence({
		{value=0,hold=4},{value=1,hold=4},{value=2,hold=4},{value=3,hold=4},
		{value=4,hold=4},{value=5,hold=4},{value=6,hold=4},{value=7,hold=4},
		{value=8,hold=4},{value=9,hold=4},{value=10,hold=30},{value=11,hold=8},{value=12},
	}),
	tracks={{kind='event',keys={{frame=33,event='penalty_contact',direction='forward'}}}},
	apply=function(match,pose)
		match.shootout.shooter_pose=ready+pose
	end,
}
return {stance=stance,run=run}
