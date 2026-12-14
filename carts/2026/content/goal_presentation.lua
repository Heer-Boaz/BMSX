local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')

local slide<const> = require('content/announcements').slide

-- 170e8..17144. Time starts when the scorer is free, not when the ball
-- crossed the line. The two bounces use integer steps, not elapsed seconds.
local zoom<const> = function(frame)
	if frame<3 then return -1 end
	if frame<35 then return 254-(frame-3)*8 end
	if frame<55 then return 6 end
	if frame<99 then
		local bounce<const> = (frame-55)%22
		return 6*math.min(bounce,22-bounce)
	end
	if frame<131 then return (frame-99)*8 end
	return -1
end

local coaches_at<const> = 34
local scorer_at<const> = 132
local sign_lead<const>,sign_duration<const> = 3,125
local milestone_end<const> = scorer_at+sign_duration

-- Compose the cue sheet once. The longer own-goal reaction has neither
-- GOAL lettering nor a scorer. A personal record precedes the team score.
local celebration<const> = function(own,milestone)
	local score_at<const> = own and 180 or (milestone and milestone_end or scorer_at+2)
	local events<const> = {}
	if not own then events[1]={frame=30,direction='forward',event='goal_call'} end
	events[#events+1]={frame=coaches_at,direction='forward',event='show_coaches'}
	if own then
		events[#events+1]={frame=score_at-2,direction='forward',event='reset_benches'}
	else
		events[#events+1]={frame=scorer_at,direction='forward',event='show_scorer'}
	end
	events[#events+1]={frame=own and score_at-1 or scorer_at+1,direction='forward',event='hide_coaches'}
	if milestone then events[#events+1]={frame=scorer_at+43,direction='forward',event='milestone_voice'} end
	return {
		phase='physical',clock_source=clock_source.manual,frames=timeline.range(score_at+sign_duration),
		tracks={{kind='event',keys=events}},
		apply=function(match,frame)
			local s<const> = match.score
			if not own and frame<=scorer_at then s.last_zoom,s.zoom=s.zoom,zoom(frame) end
			if milestone and frame>=scorer_at+sign_lead and frame<milestone_end then
				s.banner=s.milestone
				s.slide=(s.side==0 and -1 or 1)*slide(frame-scorer_at-sign_lead)
			elseif frame==score_at then
				s.banner=nil
			elseif frame>=score_at+sign_lead then
				s.large=true
				s.slide=(s.side==0 and -1 or 1)*slide(frame-score_at-sign_lead)
			end
		end,
	}
end

-- 1725e/17282. This clip starts only when the field is ready again.
local kickoff<const> = {
	phase='physical',clock_source=clock_source.manual,frames=timeline.range(124),
	tracks={{kind='event',keys={
		{frame=coaches_at,direction='forward',event='show_coaches'},
		{frame=43,direction='forward',event='kickoff_voice'},
	}}},
	apply=function(match,frame)
		if frame<sign_lead then return end
		local s<const> = match.score
		s.caption=2
		s.slide=(s.side==0 and 1 or -1)*slide(frame-sign_lead)
	end,
}

return {
	coaches_at=coaches_at,
	goal=celebration(false,false),record=celebration(false,true),
	own_goal=celebration(true,false),kickoff=kickoff,
}
