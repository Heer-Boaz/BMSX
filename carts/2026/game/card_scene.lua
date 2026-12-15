local views<const> = require('content/field_views')
local rng<const> = require('game/random').advance
local controls<const> = require('game/controls')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local stands<const> = require('game/stands')
local library<const> = require('cartlib/fsm/library')
local clock<const> = require('cartlib/timeline/clock_source')
local timeline<const> = require('cartlib/timeline/timeline')
local signs<const> = require('content/restart_presentation')
local reactions<const> = require('content/card_reactions')

-- d0c6: the first two records have fixed kickoff jobs. Dismiss their
-- player, NOT the kickoff job: move a surviving player's record there.
local dismiss<const> = function(match,offender)
	local gone=offender
	if offender.slot<2 then
		for i=offender.side*11+3,offender.side*11+10 do
			local p<const> = match.players[i]
			if not p.sent_off then gone=p;break end
		end
		offender.x,offender.y,offender.kit=gone.x,gone.y,gone.kit;offender.captain=nil
		-- d108 replaces the formation role, not the goal/foul bytes at +18/+19.
		offender.role,offender.lanes,offender.receivers=gone.role,gone.lanes,gone.receivers
	end
	-- The vacated slot may still be playing its last protest. Exit its
	-- assignment before removing it from the field update order.
	gone.state_machines:dispatch('sent_off')
	for i=1,22 do
		local p<const> = match.players[i]
		if p.receiver==gone then p.receiver=nil end
	end
	if gone.control then
		for i=offender.side*11+1,offender.side*11+10 do
			local next<const> = match.players[i]
			if not next.control and not next.sent_off then controls.assign(gone.control,next);break end
		end
	end
end

-- 1ae40/1ae86: choose teammates by Manhattan distance to the referee
-- (ties go to the last record); retain the sign/side of each running actor.
local gather_protesters<const> = function(match)
	local restart<const> = match.set_piece
	stands.start(match,stands.reaction);stands.opening(match) -- 1b050..1b068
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
				local distance<const> = math.abs(teammate.x-official.x//65536)+math.abs(teammate.y-official.y//65536)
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

local release_cautioned_player<const> = function(match)
	match.set_piece.release_actor=true
	music.band.stop()
end

local issue_card<const> = function(match)
	local restart<const>, tracking<const> = match.set_piece, match.tracking
	local offender<const> = restart.offender
	tracking.lock, tracking.locked, tracking.offset_y = offender, true, 48
	tracking.lens_target = views.card
	offender.state_machines:dispatch('receive_card')
	match.referee.state_machines:dispatch('card_decided')
	if restart.red then return '/red' end
	-- 1af9c: FOUL begins on the decision, not on the card pose.
	music.band.start(music.foul, *sample_sequence)
	return '/yellow'
end

local release_offender<const> = function(match)
	local restart<const> = match.set_piece
	stands.stop(match,stands.break_in_play)
	music.band.start(music.exit, *sample_sequence)
	local team<const> = match.teams[restart.offender.side]
	team.dismissals = team.dismissals + 1
	restart.release_actor = true
end

local remove_player<const> = function(match)
	dismiss(match, match.set_piece.offender)
	music.band.stop()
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
local register<const> = function()
	library.register('card_scene', {
		initial = 'idle',
		states = {
			idle = { on = { issue_card = issue_card } },
			yellow = {
				listen = {
					clear_offender = clear_offender,
					release_cautioned_player = release_cautioned_player,
				},
				timelines = { restart_sign = { def = signs.yellow_card, on_finished = '/idle' } },
				update = advance_sign,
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
							if group.protesters == 0 then return '/red/objections' end
							if group.protesters < group.group_size then return '/red/gathering' end
						end,
					},
					gathering = {
						timelines = { card_delay = {
							def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(281) },
							on_finished = '/red/objections',
						} },
						update = function(match)
							if match.set_piece.protesters == 0 then return '/red/objections' end
							match.timelines:advance('card_delay')
						end,
					},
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
						entering_state = function(match)
							clear_offender(match)
							match.set_piece.leave_group = true
						end,
						timelines = { card_delay = {
							def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(reactions.walk_hold + 2) },
							play_options = function(match)
								return exit_holds[match.set_piece.exit_wait]
							end,
							on_finished = '/dismissal',
						} },
						update = advance_delay,
					},
				},
			},
			dismissal = {
				entering_state = remove_player,
				timelines = { card_delay = {
					def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(30) },
					on_finished = '/idle',
				} },
				update = advance_delay,
			},
		},
	})
end

return { register = register }
