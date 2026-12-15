local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local camera<const> = require('video/camera')
local slide<const> = require('content/announcements').slide

-- Frame zero is the handoff from the previous state. The first field
-- turn advances to frame one, including when both cameras share a channel.
local opening<const> = {
	phase='physical', clock_source=clock.manual, frames=timeline.range(173),
	tracks={{kind='event', keys={
		{frame=1, event='penalty_music', direction='forward'},
		{frame=69, event='penalty_voice', direction='forward'},
	}}},
	apply=function(match, frame)
		local kick<const> = match.shootout
		if frame>=2 and frame<78 then
			local view<const> = match.tracking
			view.angle,view.focal = 2*(frame-1),128+4*(frame-1)
			camera.latch(view)
		elseif frame>=78 and frame<126 then
			match.scroll_y = 125-frame
		elseif frame>=126 then
			match.scroll_y = frame-125
		end
		if frame>=31 and frame<152 then
			kick.penalty_slide = (kick.single_side==0 and 1 or -1)*slide(frame-31)
		else
			kick.penalty_slide = nil
		end
		kick.show_board = not kick.single_side and frame>=77
	end,
}

local next_pair<const> = {
	phase='physical', clock_source=clock.manual, frames=timeline.range(49),
	apply=function(match, frame) match.scroll_y=frame end,
}

-- The regulation fade overlaps the second half of the GOAL sign.
-- In a series the same presentation ends before the change of ends.
local goal<const> = {
	phase='physical', clock_source=clock.manual, frames=timeline.range(61+211),
	tracks={{kind='event', keys={
		{frame=60, event='release_penalty_net', direction='forward'},
		{frame=61, event='penalty_fade', direction='forward'},
	}}},
	apply=function(match, frame)
		local kick<const> = match.shootout
		if frame>=1 and frame<=121 then
			kick.goal_slide = (kick.side==0 and 1 or -1)*slide(frame-1)
		else
			kick.goal_slide = nil
		end
	end,
}

return {
	opening=opening, next_pair=next_pair, goal=goal,
	-- 2cee4: only the paid series skips the first 45 turns.
	change_ends={
		phase='physical', clock_source=clock.manual, frames=timeline.range(47),
		tracks={{kind='event', keys={
			{frame=1, event='penalty_cut', direction='forward'},
			{frame=46, event='silence_cheer', direction='forward'},
		}}},
	},
	paid_entry={frame_count=2},
	prompts={
		phase='physical', clock_source=clock.manual, playback_mode='loop',
		frames=timeline.range(60),
		apply=function(match,frame) match.shootout.show_prompts=frame>=15 end,
	},
	series_goal={frame_count=241},
	series_miss={frame_count=121},
	miss={
		phase='physical', clock_source=clock.manual, frames=timeline.range(1+211),
		tracks={{kind='event', keys={{frame=1, event='penalty_fade', direction='forward'}}}},
	},
	verdict={
		phase='physical', clock_source=clock.manual, frames=timeline.range(112),
		tracks={{kind='event', keys={{frame=60, event='penalty_whistle', direction='forward'}}}},
	},
	kickoff={
		phase='physical', clock_source=clock.manual, frames=timeline.range(185),
		apply=function(match,frame)
			if frame>=64 then
				match.score.caption=2
				match.score.slide=(match.set_piece.side==0 and 1 or -1)*slide(frame-64)
			end
		end,
	},
}
