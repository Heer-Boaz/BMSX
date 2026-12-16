local library<const> = require('cartlib/fsm/library')
local clock<const> = require('cartlib/clock')
local opening<const> = require('content/match_opening')
local stands<const> = require('game/stands')
local flags<const> = require('rules/ball_flags')
local score<const> = require('game/score')
local coach<const> = require('game/coach_order')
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

-- The flow owns the transitions. Tags describe the rules in force for
-- the other actors, including rules shared across several stoppages.
local service_tags<const> = {'field_turn', 'regroup', 'keeper_service', 'no_interception'}
local register<const> = function()
	library.register('match_flow', {
		initial = 'field_entry',
		listen = {
			signal_kickoff = function(match)
				match.referee.state_machines:dispatch('opening_signal')
			end,
		},
		-- Goal celebrations advance the gameplay machines themselves.
		clock_source = clock.frame,
		states = {
			field_entry = {
				tags = {'field_turn', 'await_kickoff'},
				timelines = {
					opening = { def = opening.presentation, play_options = {snap_to_start=false}, on_finished = kickoff },
				},
				listen = {
					opening_crowd = stands.opening,
					-- 2DEBC: each paid seat with units gets its own choice.
					opening_orders = function(match)
						if not match.cup.special_menu then return end
						for port=0,1 do
							local pad<const> = match.cup.pads[port]
							if pad.actor and pad.points>0 then
								match.stations[port].state_machines:dispatch('order')
							end
						end
					end,
				},
				update = function(match) match.timelines:advance('opening') end,
			},
			open_play = {
				tags = {'field_turn', 'live_play'},
				on = { coach_order = coach.request },
				update = play_clock,
			},
			send_to_spain = coach.trip,
			keeper_possession = {
				tags = service_tags,
			},
			ball_out = {
				tags = {'field_turn', 'regroup', 'boundary_restart'},
			},
			happening = {
				tags = {'field_turn', 'regroup', 'defer_whistle', 'no_interception', 'lost_boot'},
			},
			foul = {
				tags = {'field_turn', 'regroup', 'hold_defence', 'defer_whistle'},
				entering_state = function(match)
					match.tracking.lens_target = nil
				end,
			},
			regulation_penalty = {
				tags = {'defer_whistle', 'penalty_scene'},
				entering_state = function(match)
					match.tracking.lock, match.tracking.lens_target = nil, nil
					match.score.caption = 0
					penalties.begin(match, match.set_piece.side)
				end,
				update = function(match)
					discipline.penalty(match)
					score.flags(match.score)
				end,
			},
			penalty_service = {
				tags = service_tags,
				-- Full time can interrupt the last part of the reveal.
				exiting_state = function(match) match.whiteout=0 end,
				timelines = {penalty_scene = {
					def = penalty_presentation.keeper_return,
					on_finished = '/keeper_possession',
				}},
				update = function(match)
					match.timelines:advance('penalty_scene')
				end,
			},
			penalty_kickoff = {
				tags = {'defer_whistle', 'penalty_scene'},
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
					-- The longest BC4A turn takes sixteen steps. No pursuit,
					-- ball or match clock update runs before the restart.
					local scene<const> = match.timelines:advance('penalty_scene')
					if scene.head<=16 then
						for slot=1,22 do
							local player<const> = match.players[slot]
							if not player.is_goalkeeper and player.restart_director.active_frame_work then
								player.restart_director:update()
							end
						end
					end
					match.referee.state_machines:update_clock(clock.gameplay)
					score.flags(match.score)
				end,
			},
			super_shot_cutaway = {
				tags = {'defer_whistle', 'shot_cutaway', 'hold_defence', 'no_interception'},
				update = receiver_shot,
			},
			keeper_impact = {
				tags = {'defer_whistle'},
				update = keeper_impact,
			},
			goal_celebration = {
				tags = {'await_kickoff', 'goal_break', 'no_interception'},
				update = restart.advance,
			},
			full_time = {},
		},
	})
end

return {register = register}
