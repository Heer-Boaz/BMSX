local routines<const> = require('rules/celebration')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local info<const> = require('game/player_info')
local reactions<const> = require('content/coach_reactions')
local clips<const> = require('content/goal_presentation')
local cues<const> = require('audio/field_cues')
local s16<const> = require('game/words').signed16

-- The touchline actors react immediately. The close-ups start later,
-- when the scoreboard admits the two panels.
local panels<const> = function(s)
	for side=0,1 do
		local d<const> = s16(s.goals[side]-s.goals[1-side])
		local p<const> = s.panels[side]
		if side==s.side then p.action=d<=1 and reactions.goal or reactions.celebrate
		elseif d>0 or d< -2 then p.action=reactions.concede
		else p.action=d== -2 and reactions.two_down or reactions.disappointed end
		s.bench_command[side]=side==s.side and (d<=1 and 4 or 5) or (p.action==reactions.concede and 2 or 3)
	end
end

local show_panels<const> = function(match)
	for side=0,1 do
		local panel<const> = match.score.panels[side]
		match.timelines:register(panel.channel,reactions.clips[panel.action])
		panel.playback=match.timelines:play(panel.channel,panel.play)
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
	local bench<const> = match.score.bench_command
	bench[0],bench[1]=1,1
end

local goal_call<const> = function(match)
	local score<const> = match.score
	if not score.powered and score.goals[score.side]&1==0 then
		music.announcer.start(music.goal_call,*sample_sequence)
	end
end

local show_scorer<const> = function(match)
	info.publish(match,match.owner)
end

local milestone_voice<const> = function(match)
	sound.play(match.score.milestone.voice)
end

local kickoff_voice<const> = function()
	sound.play(cues.kickoff)
end

local bind<const> = function(match)
	match:on({event='goal_call',handler=goal_call})
	match:on({event='show_coaches',handler=show_panels})
	match:on({event='hide_coaches',handler=hide_panels})
	match:on({event='show_scorer',handler=show_scorer})
	match:on({event='reset_benches',handler=reset_benches})
	match:on({event='milestone_voice',handler=milestone_voice})
	match:on({event='kickoff_voice',handler=kickoff_voice})
end

-- Register only clips used by this fixture. A later goal rewinds the
-- existing transport rather than allocating another set of tracks.
local play<const> = function(match,id)
	local timelines<const> = match.timelines
	if not timelines:get(id) then timelines:register(id,clips[id]) end
	match.score.presentation=timelines:play(id)
end

local kickoff<const> = function(match)
	reset_benches(match)
	for side=0,1 do match.score.panels[side].action=reactions.kickoff end
	play(match,'kickoff')
end

local begin<const> = function(match)
	local s<const> = match.score
	panels(s)
	play(match,s.kind==routines.own_goal and 'own_goal' or (s.milestone and 'record' or 'goal'))
end

local advance<const> = function(match)
	local s<const> = match.score
	local clip<const> = s.presentation
	if clip.ended then return end
	-- Existing close-ups advance before this tick's events can open new ones.
	for side=0,1 do
		local panel<const> = s.panels[side]
		if panel.frame~=-1 and panel.playback.playing then match.timelines:advance(panel.channel) end
	end
	if match.timelines:advance(clip.id).ended then
		if clip.id=='kickoff' then hide_panels(match);s.caption=0
		else s.large=false end
	end
end

return {bind=bind,begin=begin,advance=advance,kickoff=kickoff}
