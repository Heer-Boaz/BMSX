local recall<const> = require('game/formation').recall
local roster<const> = require('services/roster')
local aem<const> = require('cartlib/aem')
local views<const> = require('content/field_views')
local rng<const> = require('game/random').advance
local discipline<const> = require('game/discipline')
local relations<const> = require('game/relations')
local set_piece<const> = require('game/set_piece')
local kind<const> = require('rules/restart_kind')
local stands<const> = require('game/stands')
local library<const> = require('cartlib/fsm/library')
local clock<const> = require('cartlib/timeline/clock_source')
local timeline<const> = require('cartlib/timeline/timeline')
local invader<const> = require('game/pitch_invader')
local treatment<const> = require('game/treatment')
local signs<const> = require('content/restart_presentation')
local reactions<const> = require('content/card_reactions')

-- 1ae40/1ae86: choose teammates by Manhattan distance to the referee
-- (ties go to the last record); retain the sign/side of each running actor.
local gather_protesters<const> = function(match)
	local restart<const> = match.set_piece
	stands.start(stands.reaction);stands.opening() -- 1b050..1b068
	local footballer<const>,official<const> = restart.offender,match.referee
	local count=rng(match)&3
	if count==3 then count=1 end
	restart.protesters=count+1
	restart.group_size=restart.protesters
	for n=0,count do
		local best,closest_distance=nil,65535
		for i=footballer.side*11+1,footballer.side*11+10 do
			local teammate<const> = match.players[i]
			if teammate~=footballer and not teammate.sent_off and not teammate.assignment then
				local distance<const> = math.abs(teammate.x-(official.x >>> 16))+math.abs(teammate.y-(official.y >>> 16))
				if distance<=closest_distance then closest_distance,best=distance,teammate end
			end
		end
		best.state_machines:dispatch('join_protest', n)
	end
	return '/red/arrival'
end

local clear_offender<const> = function(match)
	match.score.info.name=nil
end

local after_card<const> = function(match)
	if not match.set_piece.red then return match.set_piece.patient and '/treatment' or '/caution_wait' end
	if match.set_piece.patient then return '/red/treatment' end
	return '/red/objections'
end

-- 1afac / 17554: only the offender's outfield slots, excluding players
-- already on a task (in particular the player receiving the card).
local regroup_defence<const> = function(match)
	recall(match,match.set_piece.offender.side)
end

local issue_card<const> = function(match)
	local restart<const>, tracking<const> = match.set_piece, match.tracking
	local offender<const> = restart.offender
	if not relations.available(offender) then return end
	discipline.decide(match, restart)
	tracking.lock, tracking.locked, tracking.offset_y = offender, false, 48
	tracking.lens_target = views.close_up
	offender.state_machines:dispatch('receive_card')
	match.referee.state_machines:dispatch('card_decided')
	if restart.red then return '/red' end
	-- 1af9c: FOUL begins on the decision, not on the card pose.
	match:emit('player_booked')
	return '/yellow'
end

local release_offender<const> = function(match)
	local restart<const> = match.set_piece
	aem.stop('break')
	match:emit('player_sent_off')
	restart.release_actor = true
end

-- 1AFFC and 1B18E join at 1B190 before the invasion check.
local finish_card<const> = function(match)
	local restart<const> = match.set_piece
	if restart.red then
		restart.offender.restart_director:transition_to('/available')
		roster.remove(match, restart.offender)
	else
		restart.release_actor=true
	end
	aem.stop('music')
	return invader.due(match) and '/invasion' or '/card_pause'
end

-- The sign can finish while the group is still gathering or the player
-- is walking. Only the yellow card releases the scene on sign completion.
local advance_sign<const> = function(match)
	if match.restart_sign.playing then match.timelines:advance('restart_sign') end
end

local advance_delay<const> = function(match)
	match.timelines:advance('card_delay')
end

-- 1b186 waits two controller turns in addition to the player's exit hold.
local exit_holds<const> = {
	[reactions.walk_hold] = { frame_count = reactions.walk_hold + 2 },
	[reactions.stumble_hold] = { frame_count = reactions.stumble_hold + 2 },
}
local boundary_call<const> = {
	[kind.throw_in] = '/boundary/throw_in',
	[kind.corner] = '/boundary/corner',
	[kind.goal_kick] = '/boundary/goal_kick',
}

local resume_boundary<const> = function(match)
	-- 175CC: the near-miss reaction follows any pitch invasion.
	if match.set_piece.near_miss and stands.setback then match:emit('crowd_setback') end
	stands.interruption()
	local reason<const> = match.set_piece.kind
	if reason~=kind.goal_kick then match.referee.state_machines:dispatch('ball_out') end
	return boundary_call[reason]
end

-- 17D0A returns to 17578, including the operator counter at 1759E.
local award_boundary<const> = function(match)
	if invader.due(match) then return '/invasion' end
	return resume_boundary(match)
end

-- 17648 → 17562: the field players are already regrouping and the
-- announcement continues independently of the keeper's dive.
local await_landing<const> = function(match)
	local keeper<const> = match.set_piece.taker
	if keeper.z>0 then return end
	keeper.state_machines:dispatch('goal_kick')
	return '/boundary/goal_kick/sign'
end

local clear_caption<const> = function(match)
	match.score.caption = 0
end

-- Boundary calls begin after the last field slot. For a free kick the
-- taker signals readiness in his slot, so sample frame zero after the slots.
local register<const> = function()
	library.register('restart_sequence', {
		initial = 'idle',
		states = {
			idle = {
				on = {
					boundary_awarded = award_boundary,
					boot_lost = '/flight',
					review_foul = '/review',
					free_kick_ready = '/free_kick',
				},
			},
			-- 17c9a: a hit or the last blink wakes the controller early.
			flight = {
				on = { boot_settled = '/happening' },
				timelines = { card_delay = {
					def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(300) },
					on_finished = '/happening',
				} },
				update = advance_delay,
			},
			happening = {
				timelines = { restart_sign = { def = signs.happening,
					on_finished = function(match)
						match.tracking.lock,match.tracking.locked=nil,false
						if match.set_piece.kind==kind.corner then
							match.flow:transition_to('/ball_out')
							return award_boundary(match)
						end
						match.flow:transition_to('/foul')
						return '/resume'
					end,
				} },
				update = advance_sign,
				exiting_state = clear_caption,
			},
			boundary = {
				initial = 'throw_in',
				tags = { 'await_restart_call' },
				listen = { appoint_taker = set_piece.appoint },
				update = advance_sign,
				exiting_state = clear_caption,
				states = {
					throw_in = { timelines = { restart_sign = { def = signs.throw_in, on_finished = '/idle' } } },
					corner = { timelines = { restart_sign = { def = signs.corner, on_finished = '/idle' } } },
					goal_kick = {
						timelines = { restart_sign = { def = signs.goal_kick, on_finished = '/idle' } },
						initial = 'sign',
						states = {
							sign = {},
							landing = { entering_state = await_landing, update = await_landing },
						},
					},
				},
			},
			free_kick = {
				timelines = { restart_sign = {
					def = signs.free_kick, play_options = {snap_to_start=false},
					on_finished = function(match)
						match.set_piece.taker.state_machines:dispatch('aim_free_kick')
						return '/idle'
					end,
				} },
				update = advance_sign,
				exiting_state = clear_caption,
			},
			review = { update = issue_card },
			resume = {
				entering_state = discipline.restart_play,
			},
			-- 17E80 starts task 3A after the next field turn.
			penalty_handoff = {
				tags = {'release_formation'},
				update = function(match)
					match.flow:transition_to('/regulation_penalty')
					return '/idle'
				end,
			},
			yellow = {
				listen = { regroup_defence = regroup_defence },
				exiting_state = clear_offender,
				timelines = { restart_sign = { def = signs.yellow_card, on_finished = after_card } },
				update = advance_sign,
			},
			treatment = treatment,
			caution_wait = {
				timelines = { card_delay = {
					def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(60) },
					on_finished = finish_card,
				} },
				update = advance_delay,
			},
			red = {
				initial = 'announcement',
				timelines = { restart_sign = { def = signs.red_card } },
				update = advance_sign,
				states = {
					announcement = { listen = { protest_card = gather_protesters } },
					-- 1b0ac..1b0e2: only the first arrival starts the deadline.
					arrival = {
						update = function(match)
							local group<const> = match.set_piece
							if group.protesters == group.group_size then return end
							match.referee.state_machines:dispatch('protest_started')
							-- 1B0D4 yields once even when everyone arrived together.
							return '/red/gathering'
						end,
					},
					gathering = {
						timelines = { card_delay = {
							def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(281) },
							on_finished = after_card,
						} },
						update = function(match)
							if match.set_piece.protesters == 0 then return after_card(match) end
							match.timelines:advance('card_delay')
						end,
					},
					treatment = treatment,
					objections = {
						timelines = { card_delay = {
							def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(120) },
							on_finished = '/departure',
						} },
						update = advance_delay,
					},
				},
			},
			departure = {
				initial = 'walking',
				entering_state = release_offender,
				timelines = { restart_sign = { def = signs.send_off } },
				update = advance_sign,
				states = {
					walking = {
						update = function(match)
							if match.set_piece.exited then return '/departure/disperse' end
						end,
					},
					disperse = {
						listen = { regroup_defence = regroup_defence },
						entering_state = function(match)
							clear_offender(match)
							match.set_piece.leave_group = true
						end,
						timelines = { card_delay = {
							def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(reactions.walk_hold + 2),
								tracks = {{kind='event', keys={{frame=2, event='regroup_defence', direction='forward'}}}},
							},
							play_options = function(match)
								return exit_holds[match.set_piece.exit_wait]
							end,
							on_finished = finish_card,
						} },
						update = advance_delay,
					},
				},
			},
			invasion = invader.sequence,
			restart_after_invasion = {
				entering_state = function(match)
					if match.set_piece.kind==kind.foul then return '/card_pause' end
					return resume_boundary(match)
				end,
			},
			card_pause = {
				timelines = { card_delay = {
					def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(30) },
					on_finished = '/resume',
				} },
				update = advance_delay,
			},
		},
	})
end

return { register = register }
