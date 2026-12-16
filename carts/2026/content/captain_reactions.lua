local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')

-- One column per captain, one row per drawing. The score card opens
-- mid-reaction, on the second drawing; the HUD opens on the first.
local show<const> = function(pad,row)
	pad.portrait=row+pad.member
end
local cycles<const> = function(first,return_pose,holds)
	local clips<const> = {}
	for member=0,7 do
		local ticks<const> = holds[member+1]
		local poses<const> = {}
		for beat=1,#ticks do
			local pose<const> = beat==4 and return_pose or beat-1
			poses[beat]={value=first+8*pose,hold=ticks[beat]}
		end
		clips[member]={phase='physical',clock_source=clock_source.manual,playback_mode='loop',
			card_frame=ticks[1],frames=timeline.build_frame_sequence(poses),apply=show}
	end
	return clips
end

return {
	knockdown=cycles(8,1,{
		{14,8,12,4},{12,6,16,2},{10,6,14,8},{14,6,10,2},
		{10,6,4,8},{10,8,18,8},{12,8,12},{20,6,14,2},
	}),
	hit=cycles(32,0,{
		{14,8,12,4},{12,4,16,2},{10,6,14,8},{16,4,14,4},
		{10,4,14,10},{18,4,12,4},{12,8,14,10},{14,8,16},
	}),
	win=cycles(56,1,{
		{10,2,16,2},{8,4,8},{8,2,16,2},{8,4,8},
		{14,8,8,8},{10,2,16,2},{10,2,10,2},{14,4,8,2},
	}),
	cheer=cycles(80,1,{
		{10,6,60},{12,4,8},{12,6,12},{12,10,12},
		{14,8,8},{12,6,10},{12,8,12},{14,8,8},
	}),
	loss=cycles(104,1,{
		{12,4,8},{10,6,10,6},{10,6,10},{8,6,16},
		{10,10,12},{12,6,10},{12,8,12},{12,8,12},
	}),
	exhausted=cycles(128,1,{
		{8,8,8},{8,8,8},{10,6,10},{10,6,10},
		{10,10,12},{10,6,14},{14,8,16},{14,8,16},
	}),
	skill=cycles(152,1,{
		{8,6,12,8},{8,6,12,8},{10,8,20,8},{8,4,16},
		{10,10,12,8},{14,6,20,6},{14,6,20,6},{10,8,10},
	}),
}
