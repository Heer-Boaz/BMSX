local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local slide<const> = require('content/announcements').slide
local cues<const> = require('audio/field_cues')

-- Task 31: the voice starts as the sign comes to rest. The two decisions
-- have different gaps after FOUL; EXIT starts on the actual send-off.
local sign<const> = function(match,caption,frame)
	if frame>120 then match.score.caption=0;return end
	match.score.caption=caption
	match.score.slide=-slide(frame)
end

local voice<const> = function(start,cue)
	return {frame=start+40,event='card_voice',payload=cue,direction='forward'}
end

local yellow_at<const>,red_at<const> = 126,124
return {
	yellow_card={
		phase='physical',clock_source=clock.manual,frames=timeline.range(339),
		tracks={{kind='event',keys={
			voice(0,cues.foul),voice(yellow_at,cues.yellow_card),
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
			voice(0,cues.foul),
			{frame=red_at,event='protest_card',direction='forward'},
			voice(red_at,cues.red_card),
		}}},
		apply=function(match,frame)
			if frame<red_at then sign(match,10,frame)
			else sign(match,12,frame-red_at) end
		end,
	},
	send_off={
		phase='physical',clock_source=clock.manual,frames=timeline.range(122),
		tracks={{kind='event',keys={voice(0,cues.send_off)}}},
		apply=function(match,frame) sign(match,13,frame) end,
	},
}
