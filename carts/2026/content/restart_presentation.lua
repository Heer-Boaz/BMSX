local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local slide<const> = require('content/announcements').slide
local kind<const> = require('rules/restart_kind')
local cues<const> = require('audio/field_cues')

-- Task 31: the card voice starts as the sign comes to rest. The two decisions
-- have different gaps after FOUL; EXIT starts on the actual send-off.
local sign<const> = function(match,caption,frame)
	if frame>120 then match.score.caption=0;return end
	match.score.caption=caption
	match.score.slide=-slide(frame)
end

local voice<const> = function(frame,cue)
	return {frame=frame,event='restart_voice',payload=cue,direction='forward'}
end

-- 17578/23d7e: the boundary voice precedes the centred sign by two
-- turns. Appoint the taker after this turn's player slots, not on entry.
local boundary<const> = function(caption,cue)
	return {
		phase='physical',clock_source=clock.manual,frames=timeline.range(124),
		tracks={{kind='event',keys={
			{frame=30,event='appoint_taker',direction='forward'},
			voice(41,cue),
		}}},
		apply=function(match,frame)
			if frame>=3 then sign(match,caption,frame-3) end
		end,
	}
end

local yellow_at<const>,red_at<const> = 126,124
return {
	restarts = {
		[kind.goal_kick] = { def = boundary(3, cues.goal_kick) },
		[kind.corner] = { def = boundary(4, cues.corner) },
		[kind.throw_in] = { def = boundary(5, cues.throw_in) },
		[kind.foul] = { def = {
			phase='physical',clock_source=clock.manual,frames=timeline.range(121),
			tracks={{kind='event',keys={voice(40,cues.free_kick)}}},
			apply=function(match,frame)
				match.score.caption=14
				match.score.slide=(match.set_piece.side==0 and 1 or -1)*slide(frame)
			end,
		} },
	},
	yellow_card={
		phase='physical',clock_source=clock.manual,frames=timeline.range(339),
		tracks={{kind='event',keys={
			voice(40,cues.foul),voice(yellow_at+40,cues.yellow_card),
			{frame=249,event='clear_offender',direction='forward'},
			{frame=309,event='release_cautioned_player',direction='forward'},
		}}},
		apply=function(match,frame)
			if frame<yellow_at then sign(match,10,frame)
			else sign(match,11,frame-yellow_at) end
		end,
	},
	red_card={
		phase='physical',clock_source=clock.manual,frames=timeline.range(red_at+122),
		tracks={{kind='event',keys={
			voice(40,cues.foul),
			{frame=red_at,event='protest_card',direction='forward'},
			voice(red_at+40,cues.red_card),
		}}},
		apply=function(match,frame)
			if frame<red_at then sign(match,10,frame)
			else sign(match,12,frame-red_at) end
		end,
	},
	send_off={
		phase='physical',clock_source=clock.manual,frames=timeline.range(122),
		tracks={{kind='event',keys={voice(40,cues.send_off)}}},
		apply=function(match,frame) sign(match,13,frame) end,
	},
}
