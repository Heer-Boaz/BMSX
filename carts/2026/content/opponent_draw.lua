local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

-- The board enters from the right. Sample the constant deceleration
-- directly so that rendering never integrates motion or advances the draw.
local entrance<const> = {
	phase='physical',clock_source=clock.manual,frames=timeline.range(36),
	tracks={{kind='event',keys={{frame=2,event='draw_countries',direction='forward'}}}},
	apply=function(match,frame)
		if frame<3 then return end
		local step<const> = math.min(frame-3,31)
		match.result.board_offset=(0x1420000-0x100000*step+0x3000*step*(step-1))//65536
	end,
}

-- Preserve the unfinished two-tick step when the player presses stop.
-- The last three flags stay highlighted for four, eight and eight ticks.
local brake<const> = {
	phase='physical',clock_source=clock.manual,frames=timeline.range(21),
	tracks={{kind='event',keys={
		{frame=1,event='advance_flag',direction='forward'},
		{frame=5,event='advance_flag',direction='forward'},
		{frame=13,event='advance_flag',direction='forward'},
	}}},
}

-- 2031a / 2036c / 203b8: hold the winner for 76 ticks, then keep
-- the board up for another 81 while the music ends.
local reveal<const> = {
	phase='physical',clock_source=clock.manual,frames=timeline.range(157),
	tracks={{kind='event',keys={
		{frame=16,event='opponent_chime',direction='forward'},
		{frame=76,event='opponent_chosen',direction='forward'},
		{frame=139,event='end_draw_music',direction='forward'},
	}}},
}

return {entrance=entrance,brake=brake,reveal=reveal,full_step={snap_to_start=false}}
