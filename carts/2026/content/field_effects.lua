local clock_source<const> = require('cartlib/timeline/clock_source')
-- The shake outlives the keeper's rebound. Camera follow resumes on the
-- turn after the second pause, even if the scoreboard is already active.
local frames<const>,bursts<const> = {},{}
local steps<const> = {10,6,4,3,2,1}
for pass=1,2 do
	for i=1,#steps do
		local dx<const> = steps[i]
		bursts[#bursts+1]={frame=#frames,event='net_debris',direction='forward'}
		local n<const> = #frames
		frames[n+1],frames[n+2],frames[n+3],frames[n+4]=dx,dx,0,0
	end
	bursts[#bursts+1]={frame=#frames,event='net_debris',direction='forward'}
	for tick=1,24 do frames[#frames+1]=0 end
end

local shake<const> = {
	phase='physical', clock_source=clock_source.manual, playback_mode='once',
	frames=frames,
	apply=function(match,offset)
		match.scroll_x=match.field_effects.shake_origin+offset
	end,
	tracks={{kind='event',keys=bursts}},
}

-- 8658: eight directions, four drawings per direction.
-- 10d08/10d10: two six-drawing strips tumble in opposite screen
-- directions at the two ends. 10dd8 rises and blinks instead.
local spray<const> = { first = 0x136f, duration = 16 }
local floating<const> = { first = 0x16bb, blink = 30 }
local debris<const> = {
	{ first = 0x16af, duration = 70 },
	{ first = 0x16b5, duration = 70 },
	floating,
}

return { boot = { first = 0x769, blink = 14 }, shake = shake, spray = spray, floating = floating, debris = debris }
