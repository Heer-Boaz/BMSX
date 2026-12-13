local clock_source<const> = require('cartlib/timeline/clock_source')
local random<const> = require('game/random')
local effects<const> = require('game/field_effects')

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

local definition<const> = {
	phase='physical', clock_source=clock_source.manual, playback_mode='once',
	frames=frames,
	apply=function(match,offset)
		match.scroll_x=match.shake_origin+offset
	end,
	tracks={{kind='event',keys=bursts}},
}

local debris<const> = function(match)
	local y<const> = match.debris_y+(random.longword(match)&1023)
	local kind<const> = 2+(((random.longword(match)&65535)*3)>>16)
	effects.emit(match.ball,kind,match.debris_x,y,match.debris_z)
end

local start<const> = function(match,keeper)
	match.shake_origin=match.scroll_x
	match.debris_x=keeper.x<0 and -0x1f00 or 0x1f00
	match.debris_y,match.debris_z=keeper.y,keeper.z
	match.timelines:play('net_shake')
end

return {definition=definition,debris=debris,start=start}
