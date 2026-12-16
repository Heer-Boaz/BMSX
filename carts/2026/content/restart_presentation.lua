local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local slide<const> = require('content/announcements').slide

-- Task 31: the card voice starts as the sign comes to rest. The two decisions
-- have different gaps after FOUL; EXIT starts on the actual send-off.
local sign<const> = function(match,caption,frame)
	if frame>120 then match.score.caption=0;return end
	match.score.caption=caption
	match.score.slide=-slide(frame)
end

-- 17578/23d7e: the boundary voice precedes the centred sign by two
-- turns. Appoint the taker after this turn's player slots, not on entry.
local boundary<const> = function(caption,event)
	return {
		phase='physical',clock_source=clock.manual,frames=timeline.range(124),
		tracks={{kind='event',keys={
			{frame=30,event='appoint_taker',direction='forward'},
			{frame=41,event=event,direction='forward'},
		}}},
		apply=function(match,frame)
			if frame>=3 then sign(match,caption,frame-3) end
		end,
	}
end

local yellow_at<const>,red_at<const> = 126,124
return {
	goal_kick = boundary(3, 'goal_kick_call'),
	corner = boundary(4, 'corner_call'),
	throw_in = boundary(5, 'throw_in_call'),
	free_kick = {
		phase='physical',clock_source=clock.manual,frames=timeline.range(123),
		tracks={{kind='event',keys={{frame=40,event='free_kick_call',direction='forward'}}}},
		apply=function(match,frame)
			-- 17fa0..23e74: the taker waits for task 31 to clear.
			if frame>120 then match.score.caption=0;return end
			match.score.caption=14
			match.score.slide=(match.set_piece.side==0 and 1 or -1)*slide(frame)
		end,
	},
	invasion={
		phase='physical',clock_source=clock.manual,frames=timeline.range(124),
		apply=function(match,frame)
			if frame>=3 then sign(match,21,frame-3) end
		end,
	},
	happening={
		phase='physical',clock_source=clock.manual,frames=timeline.range(151),
		apply=function(match,frame) sign(match,21,frame) end,
	},
	yellow_card={
		phase='physical',clock_source=clock.manual,frames=timeline.range(249),
		tracks={{kind='event',keys={
			{frame=40,event='foul_call',direction='forward'},
			{frame=yellow_at-2,event='regroup_defence',direction='forward'},
			{frame=yellow_at+40,event='yellow_card_call',direction='forward'},
		}}},
		apply=function(match,frame)
			if frame<yellow_at then sign(match,10,frame)
			else sign(match,11,frame-yellow_at) end
		end,
	},
	caution_wait={
		phase='physical',clock_source=clock.manual,frames=timeline.range(90),
		tracks={{kind='event',keys={{frame=60,event='release_cautioned_player',direction='forward'}}}},
	},
	red_card={
		phase='physical',clock_source=clock.manual,frames=timeline.range(red_at+122),
		tracks={{kind='event',keys={
			{frame=40,event='foul_call',direction='forward'},
			{frame=red_at,event='protest_card',direction='forward'},
			{frame=red_at+40,event='red_card_call',direction='forward'},
		}}},
		apply=function(match,frame)
			if frame<red_at then sign(match,10,frame)
			else sign(match,12,frame-red_at) end
		end,
	},
	send_off={
		phase='physical',clock_source=clock.manual,frames=timeline.range(122),
		tracks={{kind='event',keys={{frame=40,event='send_off_call',direction='forward'}}}},
		apply=function(match,frame) sign(match,13,frame) end,
	},
}
