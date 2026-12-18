local replay<const> = require('game/replay')
local aem<const> = require('cartlib/aem')
local library<const> = require('cartlib/fsm/library')
local routines<const> = require('rules/celebration')
local clips<const> = require('content/goal_presentation')
local flags<const> = require('rules/ball_flags')
local stands<const> = require('game/stands')
local presentation<const> = require('game/goal_presentation')
local actors<const> = require('game/goal_actors')
local relations<const> = require('game/relations')
local set<const> = require('game/set_piece_actor')
local camera<const> = require('video/goal_camera')
local field_camera<const> = require('video/camera')

-- 16e4e starts task 35. The score is already credited when the field
-- changes hands; the keepers must see the stoppage before their next slot.
local begin<const> = function(match, _, tick)
	local routine<const> = routines.choose(match.score, tick)
	presentation.announce(match)
	match.net:enter_goal()
	match.flow:transition_to('/goal_celebration')
	match.crowd:set_celebrating(true)
	match.restart={
		goal_tick=match.tick,routine=routine,straight_return=routine.straight_return,active=false,pending=0,raised=false,row=0,
		x=0,y=0,spotted=false,partner_ready=false,encore=routine.encore,
	}
	match.referee.state_machines:dispatch('goal')
	for side=0,1 do match.teams[side].goalkeeper.state_machines:dispatch('goal') end
	return '/pending'
end

-- 17080..170BE waits for a committed contact or restart, not for
-- the follow-through of a shot. The scorer acts on the next field turn.
local await_scorer<const> = function(match)
	local scorer<const> = match.owner
	if scorer.is_goalkeeper then
		if scorer:has_tag('taking_goal_kick') then return end
	elseif scorer.assignment or scorer.place==1 or scorer.place==2 or relations.committed(scorer) then
		return
	else
		scorer.state_machines:dispatch('interrupted')
	end
	return '/pending/launch'
end

-- 170CC starts the outfield celebration before 170DA waits for the
-- goalkeeper. A keeper own goal first waits for task 08, then for landing.
local await_keeper<const> = function(match)
	local own<const> = match.score.own_goal
	local keeper<const> = match.teams[1-match.score.side].goalkeeper
	if own and keeper==match.owner then
		for i=1,22 do
			local player<const> = match.players[i]
			if not player.sent_off and not player.is_goalkeeper and (player.place==1 or player.place==2) then return end
		end
	end
	if not own or keeper==match.owner then
		if keeper.z>0 then return end
		match.restart.keeper=keeper
		keeper.state_machines:dispatch('conceded')
	end
	if own then
		actors.cast(match)
		return '/celebrate/own_goal'
	end
	return '/celebrate/goal'
end

local await_cast<const> = function(match)
	if match.restart.active then return end
	-- 16FA6 jumps straight to 171FA, leaving the replay alternation untouched.
	if match.score.own_goal then
		match.score.info.name=nil
		return '/formation'
	end
	return '/return_to_pitch'
end

-- 17176..171da: start the music before the scorer crosses the line.
local await_touchline<const> = function(match)
	if (match.owner.y&65535)<=0x1a00 then
		match.score.info.name=nil
		return '/hold'
	end
end

local return_to_pitch<const> = function(match)
	aem.stop('cheer');aem.stop('play');stands.start(stands.field_play)
	match:emit(match.restart.encore and 'goal_encore' or 'goal_fanfare')
	return await_touchline(match)
end

local await_formation<const> = function(match)
	local group<const> = match.restart
	if group.pending~=0 then return end
	if group.encore then return '/encore' end
	return '/kickoff'
end

-- 181c6/17210: place the ball without changing the last touch or clock.
-- A dribbled goal must not carry held possession to the centre.
local spot_ball<const> = function(match)
	local ball<const> = match.ball
	match.crowd:set_celebrating(false)
	ball:spot(0,0xe80,0)
	ball:drop(match.owner,match.owner)
	ball.flags=ball.flags&0x641b
	match.restart.spotted=true
	camera.frame_kickoff(match)
	return await_formation(match)
end

-- 1729a..172da: the kickoff acknowledgement releases the conductors,
-- not the last score note. Contact resumes on the next field turn.
local resume<const> = function(match)
	local tracking<const>,ball<const>,score<const> = match.tracking,match.ball,match.score
	tracking.lock,tracking.locked,tracking.offset_x,tracking.offset_y=nil,false,0,0
	if not score.own_goal then
		if not score.powered then aem.stop('pa') end
		aem.stop('music')
	end
	score.powered=false
	match.replay.first,match.replay.last,match.replay.cursor=0,-1,0
	stands.resume();match.stand_zone=-1
	ball.flags=ball.flags&0xf7fd
	-- 2e252: the new run starts from the actual stance, not the full
	-- bearing to the ball or the last stride before the celebration.
	for i=1,22 do
		local player<const> = match.players[i]
		if not player.is_goalkeeper then
			player.state_machines:dispatch('leave_position')
			player:reset_turn()
		end
	end
	for side=0,1 do match.teams[side].goalkeeper.state_machines:dispatch('kickoff') end
	if match.teams[1-score.side].outfield_count == 0 then
		set.restart_in_hand(match,1-score.side)
		field_camera.cut(match,match.owner.x >>> 4,160)
		match.flow:transition_to('/keeper_possession')
	else
		match.flow:transition_to('/open_play')
	end
	return '/idle'
end

-- These delays never overlap. The camera and individual actors have
-- their own clocks and continue while the match waits at each barrier.
local delay<const> = function(match)
	match.timelines:advance('goal_board')
end

local register<const> = function()
	library.register('goal_sequence', {
		initial = 'idle',
		on = { goal_scored = begin },
		states = {
			idle = {},
			pending = {
				tags = { 'goal_pending' },
				initial = 'net',
				states = {
					net = {
						timelines = {
							goal_board = {
								def = clips.net,
								on_finished = function(self)
									if self.score.own_goal then return '/pending/landing' end
									self.ball.flags = self.ball.flags & ~flags.power_mask
									return '/pending/await_scorer'
								end,
							},
						},
						update = delay,
					},
					await_scorer = {
						entering_state = await_scorer,
						update = await_scorer,
					},
					launch = {
						tags = { 'scorer_released' },
						update = function(self)
							actors.cast(self)
							return '/pending/landing'
						end,
					},
					landing = { entering_state = await_keeper, update = await_keeper },
				},
			},
			celebrate = presentation.celebration,
			replay = replay.state,
			await_cast = {
				entering_state = await_cast,
				update = await_cast,
			},
			return_to_pitch = {
				entering_state = return_to_pitch,
				update = await_touchline,
			},
			hold = {
				timelines = {
					goal_board = { def = clips.hold, on_finished = '/formation' },
				},
				update = delay,
			},
			formation = {
				entering_state = spot_ball,
				update = await_formation,
			},
			encore = {
				timelines = {
					goal_board = { def = clips.encore, on_finished = '/kickoff' },
				},
				update = delay,
			},
			kickoff = presentation.kickoff,
			resume = { entering_state = resume },
		},
	})
end

return { register = register }
