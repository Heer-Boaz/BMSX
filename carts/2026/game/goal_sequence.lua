local library<const> = require('cartlib/fsm/library')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local routines<const> = require('rules/celebration')
local flags<const> = require('rules/ball_flags')
local music<const> = require('game/music')
local sample_sequence<const>: *word = require('cartlib/apu').sample_sequence
local stands<const> = require('game/stands')
local presentation<const> = require('game/goal_presentation')
local relations<const> = require('game/relations')
local claim<const> = require('game/controls').claim
local camera<const> = require('video/goal_camera')

-- 16e4e starts task 35. The score is already credited when the field
-- changes hands; the keepers must see the stoppage before their next slot.
local begin<const> = function(match)
	match.net:enter_goal(match.ball)
	match.flow:transition_to('/goal_celebration')
	match.crowd:set_celebrating(true)
	match.restart={
		active=false,pending=0,raised=false,barrier=0,row=0,
		x=0,y=0,spotted=false,partner_ready=false,encore=false,
	}
	for side=0,1 do match.teams[side].goalkeeper.state_machines:dispatch('goal') end
end

-- The scorer gets the next field turn after completing the kick. Own
-- goals start on the last net turn and have no scoring action to finish.
local await_scorer<const> = function(match)
	if not match.restart.scorer_busy then return '/pending/launch' end
end

local await_cast<const> = function(match)
	if not match.restart.active then return '/return_to_pitch' end
end

-- 17176..171da: start the music before the scorer crosses the line.
-- Own goals skip both the cue and the subsequent 60-turn hold.
local await_touchline<const> = function(match)
	if match.owner.y<=0x1a00 then
		match.score.info.name=nil
		return '/hold'
	end
end

local return_to_pitch<const> = function(match)
	if match.score.kind==routines.own_goal then
		match.score.info.name=nil
		return '/formation'
	end
	stands.stop(match,stands.cheer);stands.stop(match,stands.play);stands.start(match,stands.field_play)
	music.band.start(match.restart.encore and music.goal_encore or music.goal_fanfare,*sample_sequence)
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
	ball.x,ball.y,ball.z=ball.x&65535,(0xe80<<16)|(ball.y&65535),0
	ball.speed,ball.vz,ball.vx,ball.vy,ball.old_speed=0,0,0,0,0
	ball:drop(match.owner,match.owner)
	ball.flags=ball.flags&0x641b
	match.restart.spotted=true
	camera.frame_kickoff(match)
	relations.rank(match,match.ranks,0,0xe80,true)
	claim(match,match.ranks[1-match.score.side][1])
	return await_formation(match)
end

-- 1729a..172da: the kickoff acknowledgement releases the conductors,
-- not the last score note. Contact resumes on the next field turn.
local resume<const> = function(match)
	local tracking<const>,ball<const>,score<const> = match.tracking,match.ball,match.score
	tracking.lock,tracking.locked,tracking.offset_x,tracking.offset_y=nil,false,0,0
	if score.kind~=routines.own_goal then
		if not score.powered then music.announcer.stop() end
		music.band.stop()
	end
	score.powered=false
	stands.resume(match);match.stand_zone=-1
	ball.flags=ball.flags&0xf7fd
	relations.rank(match,match.ranks,ball.x//65536,ball.y//65536,true)
	for side=0,1 do match.teams[side].goalkeeper.state_machines:dispatch('kickoff') end
	match.flow:transition_to('/open_play')
	return '/idle'
end

-- These delays never overlap. The camera and individual actors have
-- their own clocks and continue while the match waits at each barrier.
local delay<const> = function(match)
	match.timelines:advance('goal_delay')
end

local register<const> = function()
	library.register('goal_sequence', {
		initial = 'idle',
		on = { goal_scored = '/pending' },
		timelines = {
			goal_delay = {
				autoplay = false,
				def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(90) },
			},
		},
		states = {
			idle = {},
			pending = {
				tags = { 'goal_pending' },
				entering_state = begin,
				initial = 'net',
				states = {
					net = {
						timelines = {
							goal_delay = {
								play_options = { frame_count = 30 },
								on_finished = function(self)
									if self.score.kind == routines.own_goal then return '/celebrate/own_goal' end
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
						update = function() return '/celebrate' end,
					},
				},
			},
			celebrate = presentation.celebration,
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
					goal_delay = { play_options = { frame_count = 60 }, on_finished = '/formation' },
				},
				update = delay,
			},
			formation = {
				entering_state = spot_ball,
				update = await_formation,
			},
			encore = {
				timelines = {
					goal_delay = { on_finished = '/kickoff' },
				},
				update = delay,
			},
			kickoff = presentation.kickoff,
			resume = { entering_state = resume },
		},
	})
end

return { register = register }
