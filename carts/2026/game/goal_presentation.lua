local actors<const> = require('game/goal_actors')
local stands<const> = require('game/stands')
local info<const> = require('game/player_info')
local reactions<const> = require('content/coach_reactions')
local clips<const> = require('content/goal_presentation')
local rules<const> = require('rules/celebration')

-- 16e58, 16fd2..17022: the stadium reacts to the team total.
-- The scorer's personal tally matters only when the player card appears.
local announce<const> = function(match)
	local score<const> = match.score
	score.zoom, score.last_zoom, score.large = -1, -1, false
	stands.start(stands.ambience)
	if score.own_goal then return end
	stands.start(stands.applause)
	local total<const> = score.goals[score.side]
	if total % 3 == 0 then stands.start(stands.goal_swell)
	elseif total % 3 == 2 and stands.short_reaction then match:emit('crowd_goal') end
	if score.powered then match:emit('super_goal_call')
	elseif total & 1 == 0 then match:emit('even_goal_call')
	else match:emit('goal_call') end
end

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
		local reaction<const> = rules.coach(score, side)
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

local check_followup_call<const> = function(match)
	local score<const> = match.score
	if not score.powered and score.goals[score.side]&1==0 then
		match:emit('goal_call')
	end
end

local show_scorer<const> = function(match)
	info.publish(match,match.owner)
end

-- 16fb2: the displayed player scored these goals in this fixture.
local personal_goals<const> = { [3] = '/celebrate/hat_trick', [6] = '/celebrate/double_hat_trick' }

-- Advance existing portraits before a cue can open new ones this tick.
local advance_with_coaches<const> = function(match)
	for side = 0, 1 do
		local panel<const> = match.score.panels[side]
		if panel.frame ~= -1 and panel.playback.playing then match.timelines:advance(panel.channel) end
	end
	match.timelines:advance('goal_board')
end

local milestone<const> = function(clip)
	return {
		timelines = { goal_board = { def = clip, on_finished = '/celebrate/scoreboard' } },
		update = function(self) self.timelines:advance('goal_board') end,
		exiting_state = function(self) self.score.banner = nil end,
	}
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
			listen = { check_followup_call = check_followup_call, show_scorer = show_scorer },
			timelines = {
				goal_board = {
					def = clips.goal,
					on_finished = function(self)
						return personal_goals[self.score.info.goals] or '/celebrate/scoreboard'
					end,
				},
			},
			update = advance_with_coaches,
		},
		own_goal = {
			listen = { reset_benches = reset_benches },
			timelines = { goal_board = { def = clips.own_goal, on_finished = '/celebrate/scoreboard' } },
			update = advance_with_coaches,
		},
		hat_trick = milestone(clips.hat_trick),
		double_hat_trick = milestone(clips.double_hat_trick),
		scoreboard = {
			timelines = {
				goal_board = { def = clips.scoreboard, on_finished = '/await_cast' },
			},
			update = function(self) self.timelines:advance('goal_board') end,
			exiting_state = function(self) self.score.large = false end,
		},
	},
}

local kickoff<const> = {
	entering_state = function(self)
		reset_benches(self)
		for side = 0, 1 do self.score.panels[side].action = reactions.kickoff end
	end,
	listen = { show_coaches = show_panels },
	timelines = {
		goal_board = { def = clips.kickoff, on_finished = '/resume' },
	},
	update = advance_with_coaches,
	exiting_state = function(self)
		hide_panels(self)
		self.score.caption = 0
	end,
}

return { announce = announce, bind_coach = bind_coach, celebration = celebration, kickoff = kickoff }
