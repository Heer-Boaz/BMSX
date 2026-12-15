local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local detach<const> = require('game/controls').detach
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local music<const> = require('game/music')
local stands<const> = require('game/stands')
local library<const> = require('cartlib/fsm/library')
local series<const> = require('rules/shootout')
local missed<const>,scored<const> = 2,3
local shooter<const> = require('actors/footballer/penalty_kick')
local camera<const> = require('video/camera')
local setup<const> = function(match,shootout)
	local ball<const> = match.ball
	ball.x,ball.y,ball.z=0x200<<16,0x1080<<16,0
	ball.speed,ball.vz,ball.flags,ball.old_speed,ball.vx,ball.vy,ball.spin=0,0,0,-1,0,0,0
	shootout.side=shootout.single_side or (shootout.first_side~(shootout.kicks&1))
	shootout.target,shootout.flight_age=-1,-1
	shootout.resolved=0;shootout.after=0;shootout.net=3;shootout.age=0
	-- 2d3b2 walks each side's paid-port mask on EVERY attempt,
	-- then exchanges shooter and keeper for the opposite end.
	local team<const>,opposition<const> = match.teams[shootout.side],match.teams[1-shootout.side]
	shootout.taker=team.count==2 and match.cup.pads[shootout.kicks&1] or team.first
	shootout.goalkeeper=opposition.goalkeeper
	local controller<const> = opposition.count==2 and match.cup.pads[shootout.kicks&1] or opposition.first
	shootout.goalkeeper:prepare_penalty(controller)
	shooter.prepare(match,shootout)
	match.scroll_x=32;match.scroll_y=shootout.kicks==0 and 48 or 0
	match.tracking.height=128
	if shootout.kicks==0 then match.tracking.angle=0;match.tracking.focal=128 end
	camera.latch(match.tracking)
end
local begin<const> = function(match,side)
	-- 2d368: the lowest participating cabinet port owns the first row.
	local first<const> = match.cup.pads[0].actor and match.cup.pads[0] or match.cup.pads[1]
	local top<const>,bottom<const> = match.teams[first.side],match.teams[1-first.side]
	local shootout<const> = {kicks=0,first_goals=0,second_goals=0,marks={},single_side=side,first_side=first.side,
		first_port=first.port,paired=top.count==2,versus=bottom.first~=nil}
	shootout.director=match.state_machines:get_machine('penalty_sequence')
	match.shootout=shootout;setup(match,shootout)
	-- 2cee4: only a first regulation kick waits 45 ticks for the field
	-- transition. A paid series enters with bit 6 set and skips that wait.
	shootout.age=side and -47 or -2
	match.state_machines:dispatch('penalty_awarded')
end

-- 2cf20: the first camera cut and every change of ends stop the
-- previous crowd loop one turn before the next pair is shown.
local change_ends<const> = function(match)
	local kick<const> = match.shootout
	if kick.kicks==0 and kick.age==(kick.single_side and -46 or -1) then
		sound.stop_reactions()
		stands.silence(match)
		stands.start(match,stands.ambience) -- 2c96c / 2ca94
	end
	if kick.age==-1 then stands.stop(match,stands.cheer) end
	if kick.age==0 then
		if kick.kicks>0 then setup(match,kick) end
		return '/attempt'
	end
end

local attempt<const> = function(match)
	local shootout<const>,ball<const> = match.shootout,match.ball
	local kick_age<const> = shootout.age
	if shootout.kicks==0 and kick_age==1 then
		music.band.start(music.penalty,*sample_sequence) -- 2c9b2 / 2cade
	end
	if shootout.kicks==0 and kick_age==69 then sound.play(0x0b) end -- 23ce4 on opening PK banner
	if shootout.kicks==0 and kick_age>=2 and kick_age<78 then
		match.tracking.angle=2*(kick_age-1);match.tracking.focal=128+4*(kick_age-1);camera.latch(match.tracking)
	end
	if shootout.kicks==0 then
		if kick_age>=78 and kick_age<126 then match.scroll_y=125-kick_age
		elseif kick_age>=126 and kick_age<174 then match.scroll_y=kick_age-125 end
	elseif kick_age>0 and kick_age<=48 then match.scroll_y=kick_age end

	shooter.advance(match,shootout)
	if shootout.flight_age<0 then return end
	local tick<const> = (match.field_clock+match.tick)&65535
	shootout.goalkeeper:defend_penalty(match,shootout,tick)
	if ball.y//65536<=0x300 then
		shootout.resolved=scored
		shootout.net=shootout.target
		sound.play(cues.net_impact) -- 18ec6
	else
		ball:advance(tick)
		if ball.z//65536==0 then ball.speed=ball.speed>>1 end
		if shootout.goalkeeper:try_save_penalty(shootout,ball) or (ball.speed==0 and ball.z//65536==0) then
			shootout.resolved=missed
		end
	end
	shootout.flight_age=shootout.flight_age+1
	if shootout.resolved~=0 then return '/result' end
end

-- 19552: credit the result once, before the reaction hold. A regulation
-- penalty counts on the match clock's scoreboard, never on the series board.
local credit<const> = function(match)
	local kick<const> = match.shootout
	local goal<const> = kick.resolved==scored
	local keeper_pad<const> = kick.goalkeeper.penalty.controller
	if kick.power<=48 then sound.play(0x3b)
	elseif (kick.taker and not keeper_pad and not goal) or (keeper_pad and not kick.taker and goal) then sound.play(0x39)
	else stands.start(match,stands.applause) end

	if not kick.single_side then
		series.record(kick,goal)
	elseif goal then
		local score<const>,side<const> = match.score,kick.single_side
		score.side=side
		score.goals[side]=(score.goals[side]+1)&65535
		if kick.taker then
			kick.taker.goals=kick.taker.goals+1
			kick.taker.total=kick.taker.total+1
		end
	end
end

local follow_through<const> = function(match,kick)
	-- Finish the follow-through and keeper landing even after a save.
	shooter.advance(match,kick)
	kick.goalkeeper:defend_penalty(match,kick,(match.field_clock+match.tick)&65535)
	kick.flight_age=kick.flight_age+1
	kick.after=kick.after+1
end

local result<const> = function(match)
	local kick<const> = match.shootout
	follow_through(match,kick)
	local goal<const> = kick.resolved==scored
	if goal and kick.after==60 then kick.net=3 end
	if kick.single_side then
		if kick.after==(goal and 61 or 1) then return '/return_to_field' end
	elseif kick.after==(goal and 241 or 121) then
		if series.complete(kick) then return '/verdict' end
		kick.age=-47
		return '/change_ends'
	end
end

-- 2ca30 / 19168: no further attempts during regulation.
local fade_field<const> = function(match)
	local kick<const> = match.shootout
	kick.return_at=kick.after+211
	stands.stop(match,stands.cheer)
	music.band.fade(*sample_sequence)
end

local return_to_field<const> = function(match)
	local kick<const> = match.shootout
	follow_through(match,kick)
	if kick.after==kick.return_at then
		music.band.stop()
		stands.resume(match)
		kick.finished=true
		return '/idle'
	end
end

local announce<const> = function(match)
	local kick<const> = match.shootout
	kick.verdict_age=0
	if not kick.winning_side then return end
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.actor and pad.side~=kick.winning_side then detach(match,pad) end -- 194b4
	end
	music.band.fade(*sample_sequence)
end

local verdict<const> = function(match)
	local kick<const> = match.shootout
	kick.verdict_age=kick.verdict_age+1
	if kick.verdict_age==60 then
		sound.play(cues.whistle)
		stands.stop(match,stands.field);stands.stop(match,stands.cheer)
		if not kick.winning_side then -- 19538: both lose their field records
			music.band.stop()
			for port=0,1 do detach(match,match.cup.pads[port]) end
			return '/leave_series'
		end
	elseif kick.verdict_age==112 then
		music.band.stop()
		return '/leave_series'
	end
end

local register<const> = function()
	library.register('penalty_sequence',{
		initial='idle',
		on={penalty_awarded='/change_ends'},
		states={
			idle={},
			change_ends={update=change_ends},
			attempt={update=attempt},
			result={entering_state=credit,update=result},
			return_to_field={entering_state=fade_field,update=return_to_field},
			verdict={entering_state=announce,update=verdict},
			leave_series={update=function(match)
				match.shootout.finished=true
				return '/idle'
			end},
		},
	})
end

local advance<const> = function(match)
	local kick<const> = match.shootout
	kick.age=kick.age+1
	kick.director:update()
	return kick.finished
end

return {register=register,begin=begin,advance=advance,scored=scored}
