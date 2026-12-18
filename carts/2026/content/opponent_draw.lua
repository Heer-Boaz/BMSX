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
		match.result.board_offset=(0x1420000-0x100000*step+0x3000*step*(step-1)) >>> 16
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

-- After braking, coast to one of four landing points. The last step
-- always falls on the first frame of the reveal, not a tick before it.
local landings<const> = {
	[0] = { frame_count = 8 }, { frame_count = 24 },
	{ frame_count = 40 }, { frame_count = 56 },
}
local steps<const> = {}
for index = 0, 2 do
	steps[index + 1] = { frame = landings[index].frame_count, event = 'advance_flag', direction = 'forward' }
end
local coast<const> = {
	phase = 'physical', clock_source = clock.manual, frames = timeline.range(landings[3].frame_count),
	tracks = {{ kind = 'event', keys = steps }},
}

-- 2031a / 2036c / 203b8: hold the winner, then zoom the flag
-- layer out of view as the palette rises to white.
local departure<const> = 76
local reveal<const> = {
	phase='physical',clock_source=clock.manual,frames=timeline.range(157),
	apply=function(match,frame) match.result.age=frame-departure end,
	tracks={{kind='event',keys={
		{frame=0,event='advance_flag',direction='forward'},
		{frame=16,event='opponent_chime',direction='forward'},
		{frame=departure,event='opponent_chosen',direction='forward'},
		{frame=139,event='end_draw_music',direction='forward'},
	}}},
}

return {
	entrance = entrance, brake = brake, coast = coast, reveal = reveal,
	full_step = { snap_to_start = false }, landings = landings,
}
