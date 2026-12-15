local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')

-- One column per captain, one row per drawing. The score card opens
-- mid-reaction, on the second drawing; hits open on the first.
local show<const> = function(pad,row)
	pad.portrait=row+pad.member
end
local cycles<const> = function(first,return_pose,card,holds)
	local clips<const> = {}
	for member=0,7 do
		local ticks<const> = holds[member+1]
		local poses<const> = {}
		for i=1,#ticks do
			local beat<const> = card and i%#ticks+1 or i
			local pose<const> = beat==4 and return_pose or beat-1
			poses[i]={value=first+8*pose,hold=ticks[beat]}
		end
		clips[member]={phase='physical',clock_source=clock_source.manual,playback_mode='loop',
			frames=timeline.build_frame_sequence(poses),apply=show}
	end
	return clips
end

return {
	knockdown=cycles(8,1,false,{
		{14,8,12,4},{12,6,16,2},{10,6,14,8},{14,6,10,2},
		{10,6,4,8},{10,8,18,8},{12,8,12},{20,6,14,2},
	}),
	hit=cycles(32,0,false,{
		{14,8,12,4},{12,4,16,2},{10,6,14,8},{16,4,14,4},
		{10,4,14,10},{18,4,12,4},{12,8,14,10},{14,8,16},
	}),
	win=cycles(56,1,true,{
		{10,2,16,2},{8,4,8},{8,2,16,2},{8,4,8},
		{14,8,8,8},{10,2,16,2},{10,2,10,2},{14,4,8,2},
	}),
	loss=cycles(104,1,true,{
		{12,4,8},{10,6,10,6},{10,6,10},{8,6,16},
		{10,10,12},{12,6,10},{12,8,12},{12,8,12},
	}),
}
