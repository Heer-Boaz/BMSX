local library<const> = require('cartlib/fsm/library')
local clock<const> = require('cartlib/clock')
local opening<const> = require('content/match_opening')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local cues<const> = require('audio/field_cues')
local phase<const> = require('rules/match_phase')
local flags<const> = require('rules/ball_flags')
local score<const> = require('game/score')
local discipline<const> = require('game/discipline')
local penalty_presentation<const> = require('content/penalty_presentation')
local set_piece<const> = require('game/set_piece_actor')
local penalties<const> = require('game/penalties')
local restart<const> = require('game/goal_restart')
local special<const> = require('game/special_shot')
local camera<const> = require('video/camera')
local touchline<const> = require('game/touchline')
local goal_line<const> = require('game/goal_line')

local play_clock<const> = function(match)
	if match.ball.flags & flags.powered == 0 then score.clock(match.score) end
end

-- 3be6..3c34: the first live turn already spends one clock tick.
local kickoff<const> = function(match)
	for i = 1, 22 do
		local player<const> = match.players[i]
		if not player.is_goalkeeper then
			player.target, player.last_face = player.facing, player.facing
		end
	end
	play_clock(match)
	return '/open_play'
end

local project_cutaway<const> = function(match)
	touchline.advance(match)
	goal_line.advance(match)
	for i = 1, 22 do camera.publish_actor(match, match.players[i]) end
end

-- 11360/113a0: existing keeper actions can finish, but no new intercept
-- is planned during the receiver's cutaway.
local receiver_shot<const> = function(match)
	camera.follow(match)
	camera.latch(match.tracking)
	for side = 0, 1 do
		local keeper<const> = match.teams[side].goalkeeper
		keeper:update()
		keeper:publish_pose()
	end
	special.publish(match)
	if match.special.light ~= 0 then project_cutaway(match) end
end

local keeper_impact<const> = function(match)
	camera.follow(match)
	camera.latch(match.tracking)
	match.impact.state_machines:update_clock(clock.gameplay)
	project_cutaway(match)
end

-- The signed phase is the cabinet's published screen code. Only state
-- entry writes it, including when a paid extension resumes a stopped field.
local register<const> = function()
	library.register('match_flow', {
		initial = 'field_entry',
		-- Goal celebrations advance the gameplay machines themselves.
		clock_source = clock.frame,
		states = {
			field_entry = {
				tags = {'field_turn'},
				entering_state = function(match) match.phase = phase.field_entry end,
				timelines = {
					opening = { def = opening.presentation, play_options = {snap_to_start=false}, on_finished = kickoff },
				},
				listen = {
					opening_crowd = stands.opening,
					round_voice = function(match)
						sound.play(match.is_final and cues.final_round or cues.first_round + match.round - 1)
					end,
					signal_kickoff = function(match)
						match.referee.state_machines:dispatch('opening_signal')
					end,
				},
				update = function(match) match.timelines:advance('opening') end,
			},
			open_play = {
				tags = {'field_turn'},
				entering_state = function(match) match.phase = phase.open_play end,
				update = play_clock,
			},
			keeper_possession = {
				tags = {'field_turn'},
				entering_state = function(match) match.phase = phase.keeper_possession end,
			},
			ball_out = {
				tags = {'field_turn'},
				entering_state = function(match) match.phase = phase.ball_out end,
			},
			foul = {
				tags = {'field_turn', 'defer_whistle'},
				entering_state = function(match)
					match.phase = phase.foul
					match.tracking.lens_target = nil
				end,
			},
			regulation_penalty = {
				tags = {'defer_whistle'},
				entering_state = function(match)
					match.phase = phase.regulation_penalty
					match.tracking.lock, match.tracking.lens_target = nil, nil
					match.score.caption = 0
					penalties.begin(match, match.set_piece.side)
				end,
				update = function(match)
					discipline.penalty(match)
					score.flags(match.score)
				end,
			},
			penalty_kickoff = {
				tags = {'defer_whistle'},
				timelines = {
					penalty_scene = {
						def = penalty_presentation.kickoff,
						on_finished = function(match)
							set_piece.whistle(match)
							match.referee.busy = false
						end,
					},
				},
				update = function(match)
					match.timelines:advance('penalty_scene')
					score.flags(match.score)
				end,
			},
			super_shot_cutaway = {
				tags = {'defer_whistle'},
				entering_state = function(match) match.phase = phase.super_shot_cutaway end,
				update = receiver_shot,
			},
			keeper_impact = {
				tags = {'defer_whistle'},
				entering_state = function(match) match.phase = phase.keeper_impact end,
				update = keeper_impact,
			},
			goal_celebration = {
				entering_state = function(match) match.phase = phase.goal_celebration end,
				update = restart.advance,
			},
			full_time = {
				entering_state = function(match) match.phase = phase.full_time end,
			},
		},
	})
end

return {register = register}
