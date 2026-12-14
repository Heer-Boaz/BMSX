local actors<const> = require('game/goal_actors')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local info<const> = require('game/player_info')
local reactions<const> = require('content/coach_reactions')
local clips<const> = require('content/goal_presentation')
local cues<const> = require('audio/field_cues')
local s16<const> = require('game/words').signed16

local bind_coach<const> = function(timelines, panel, coach)
	panel.coach = coach
	for i = 1, #reactions.clips do
		panel.playback = timelines:register(panel.channel, reactions.clips[i])
	end
end

-- The bench responds immediately. The same reaction drives the later close-up.
local cast<const> = function(match)
	local score<const> = match.score
	for side = 0, 1 do
		local lead<const> = s16(score.goals[side] - score.goals[1 - side])
		local reaction
		if side == score.side then
			reaction = lead <= 1 and reactions.goal or reactions.celebrate
		elseif lead > 0 or lead < -2 then
			reaction = reactions.concede
		else
			reaction = lead == -2 and reactions.two_down or reactions.disappointed
		end
		score.panels[side].action = reaction
		match.bench.coaches[side].reaction = reaction
	end
	actors.cast(match)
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

-- Advance existing portraits before a cue can open new ones this tick.
local advance_coaches<const> = function(match)
	for side = 0, 1 do
		local panel<const> = match.score.panels[side]
		if panel.frame ~= -1 and panel.playback.playing then match.timelines:advance(panel.channel) end
	end
end

local celebration<const> = {
	initial = 'goal',
	entering_state = cast,
	listen = {
		show_coaches = show_panels,
		hide_coaches = hide_panels,
	},
	states = {
		goal = {
			listen = { goal_call = goal_call, show_scorer = show_scorer },
			timelines = {
				goal = {
					def = clips.goal,
					on_finished = function(self)
						if self.score.milestone then return '/celebrate/milestone' end
						return '/celebrate/scoreboard'
					end,
				},
			},
			update = function(self)
				advance_coaches(self)
				self.timelines:advance('goal')
			end,
		},
		own_goal = {
			listen = { reset_benches = reset_benches },
			timelines = {
				own_goal = { def = clips.own_goal, on_finished = '/celebrate/scoreboard' },
			},
			update = function(self)
				advance_coaches(self)
				self.timelines:advance('own_goal')
			end,
		},
		milestone = {
			listen = { milestone_voice = milestone_voice },
			timelines = {
				milestone = { def = clips.milestone, on_finished = '/celebrate/scoreboard' },
			},
			update = function(self) self.timelines:advance('milestone') end,
			exiting_state = function(self) self.score.banner = nil end,
		},
		scoreboard = {
			timelines = {
				goal_score = { def = clips.scoreboard, on_finished = '/await_cast' },
			},
			update = function(self) self.timelines:advance('goal_score') end,
			exiting_state = function(self) self.score.large = false end,
		},
	},
}

local kickoff<const> = {
	entering_state = function(self)
		reset_benches(self)
		for side = 0, 1 do self.score.panels[side].action = reactions.kickoff end
	end,
	listen = { show_coaches = show_panels, kickoff_voice = kickoff_voice },
	timelines = {
		kickoff = { def = clips.kickoff, on_finished = '/resume' },
	},
	update = function(self)
		advance_coaches(self)
		self.timelines:advance('kickoff')
	end,
	exiting_state = function(self)
		hide_panels(self)
		self.score.caption = 0
	end,
}

return { bind_coach = bind_coach, celebration = celebration, kickoff = kickoff }
