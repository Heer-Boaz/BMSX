local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')

-- One programme for both seats. The second row joins ten ticks later;
-- solo play ends as soon as the first row has left.
local stagger<const>,duration<const> = 10,349
local reveal<const> = {{frame=0,value=0}}
for band=1,14 do reveal[band+1]={frame=39+2*(band-1),value=16*band} end

-- Sample discrete constant acceleration at the playhead, not the previous
-- rendering. Positions use the foreground and score layer's native units.
local compose<const> = function(match,frame)
	local card<const> = match.result
	card.age=frame
	local step<const> = math.min(31,math.max(0,frame-83))
	card.player_x=0x1410000-0x100000*step+0x3000*step*(step-1)
	for i=1,#card.panels do
		local row<const> = card.panels[i]
		local t<const> = frame-stagger*(i-1)
		row.visible=t>=83 and t<duration
		if t>=82 and t<duration then
			local enter<const> = math.min(31,t-82)
			local leave<const> = math.min(31,math.max(0,t-315))
			local start<const> = -64-1024*(i-1)
			local exit<const> = leave*(280+12*(leave-1))
			row.x=start+enter*(1024-12*(enter-1))+exit
			row.speed=1024-24*(enter-leave)
			-- The statistics trail the seat marker by one sample. The face
			-- disappears when the next column has crossed the left edge.
			row.scroll=row.x
			if t>82 and t<=113 then row.scroll=row.x-row.speed-24
			elseif t>315 and t<=346 then row.scroll=row.x-row.speed+24 end
			row.face_on=start+exit+row.speed<64*64
		else
			row.face_on=false
		end
	end
end

return {
	solo={frame_count=duration},
	pair={frame_count=duration+stagger},
	results={
		phase='physical',clock_source=clock_source.manual,frames=timeline.range(duration+stagger),
		apply=compose,
		tracks={
			{kind='value',interpolation='step',path={'result','reveal'},keys=reveal},
			{kind='event',keys={{frame=76,event='round_clear',direction='forward'}}},
		},
	},
	champion={
		phase='physical',clock_source=clock_source.manual,frames=timeline.range(338),
		apply=function(match,frame)
			local card<const> = match.result
			card.age=frame
			-- 200A6 starts task 31; its last eight-pixel step lands at +173.
			card.caption_x=32+8*math.min(40,math.max(0,173-frame))
		end,
		tracks={{kind='event',keys={
			{frame=128,event='champion_voice',direction='forward'},
			{frame=248,event='champion_fade',direction='forward'},
		}}},
	},
}
