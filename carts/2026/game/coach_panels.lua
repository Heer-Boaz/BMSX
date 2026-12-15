local reactions<const> = require('content/coach_reactions')

local bind_coach<const> = function(timelines, panel, coach)
	panel.coach = coach
	for i = 1, #reactions.clips do
		panel.playback = timelines:register(panel.channel, reactions.clips[i])
	end
end

-- The sideline and the two HUD windows are separate performers.
local cue<const> = function(match, side, reaction)
	match.score.panels[side].action = reaction
	match.bench.coaches[side].reaction = reaction
end

local show_panels<const> = function(match)
	for side=0,1 do
		local panel<const> = match.score.panels[side]
		panel.play.def = reactions.clips[panel.action]
		match.timelines:play(panel.channel, panel.play)
	end
end

local hide_panels<const> = function(match)
	for side=0,1 do
		local p<const> = match.score.panels[side]
		match.timelines:stop(p.channel)
		p.frame=-1
	end
end

local reset_benches<const> = function(match)
	for side = 0, 1 do match.bench.coaches[side].reaction = reactions.kickoff end
end

-- Advance existing portraits before a cue can open new ones this tick.
local advance<const> = function(match)
	for side = 0, 1 do
		local panel<const> = match.score.panels[side]
		if panel.frame ~= -1 and panel.playback.playing then match.timelines:advance(panel.channel) end
	end
end

return { bind = bind_coach, cue = cue, show = show_panels, hide = hide_panels,
	reset_benches = reset_benches, advance = advance }
