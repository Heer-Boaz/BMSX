local rom<const> = require('bmsx/assets')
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

-- The line zoom and horizontal scroll trail the vertical scroll by one turn.
local publish_zoom<const> = function(score, frame)
	score.last_zoom, score.zoom = score.zoom, zoom(frame)
end

local coaches_at<const> = 34
local sign_lead<const> = 3

-- The close-ups share a fade, independent of each coach's looping poses.
local coach_fade<const> = function(match, frame)
	match.score.coach_fade = (frame - coaches_at) // 3
end

local goal<const> = {
	phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(134),
	tracks = {{ kind = 'event', keys = {
		{ frame = 30, event = 'check_followup_call', direction = 'forward' },
		{ frame = coaches_at, event = 'show_coaches', direction = 'forward' },
		{ frame = 132, event = 'show_scorer', direction = 'forward' },
		{ frame = 133, event = 'hide_coaches', direction = 'forward' },
	} }},
	apply = function(match, frame)
		coach_fade(match, frame)
		if frame <= 132 then publish_zoom(match.score, frame) end
	end,
}

local own_goal<const> = {
	phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(180),
	tracks = {{ kind = 'event', keys = {
		{ frame = coaches_at, event = 'show_coaches', direction = 'forward' },
		{ frame = 178, event = 'reset_benches', direction = 'forward' },
		{ frame = 179, event = 'hide_coaches', direction = 'forward' },
	} }},
	apply = coach_fade,
}

-- Two ticks of the sign lead already elapsed while the scorer appeared.
local milestone<const> = function(sign, call)
	return {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(123),
		tracks = {{ kind = 'event', keys = {
			{ frame = 41, event = call, direction = 'forward' },
		} }},
		apply = function(match, frame)
			if frame < 1 then return end
			local score<const> = match.score
			score.banner = sign
			score.slide = (score.side == 0 and -1 or 1) * slide(frame - 1)
		end,
	}
end

local scoreboard<const> = {
	phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(125),
	apply = function(match, frame)
		if frame < sign_lead then return end
		local score<const> = match.score
		score.large = true
		score.slide = (score.side == 0 and -1 or 1) * slide(frame - sign_lead)
	end,
}

local kickoff<const> = {
	phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(124),
	tracks = {{ kind = 'event', keys = {
		{ frame = coaches_at, event = 'show_coaches', direction = 'forward' },
		{ frame = 43, event = 'kickoff_voice', direction = 'forward' },
		{ frame = 79, event = 'signal_kickoff', direction = 'forward' },
	} }},
	apply = function(match, frame)
		coach_fade(match, frame)
		if frame < sign_lead then return end
		local score<const> = match.score
		score.caption = 2
		score.slide = (score.side == 0 and 1 or -1) * slide(frame - sign_lead)
	end,
}

return {
	net = { phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(30) },
	hold = { phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(60) },
	encore = { phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(90) },
	publish_zoom = publish_zoom,
	goal = goal, own_goal = own_goal, scoreboard = scoreboard, kickoff = kickoff,
	hat_trick = milestone({
		image=rom.image_announce_hat_trick_addr, x=32, y=96, w=272, h=48,
	}, 'hat_trick_call'),
	double_hat_trick = milestone({
		image=rom.image_announce_double_hat_trick_addr, x=32, y=48, w=256, h=144,
	}, 'double_hat_trick_call'),
}
