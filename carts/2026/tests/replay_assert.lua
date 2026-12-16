local world<const> = require('cartlib/world/world')
local cabinet<const> = require('tests/cabinet_start')
local deliver<const> = require('game/kick').pass_to
local possession<const> = require('services/possession')
local award<const> = require('game/score').award
local step<const> = cabinet.step

local rebound<const> = function(t,mode)
	cabinet.start(t,true)
	local match<const> = tournament.current
	t:wait_until('live kickoff',function() return match:has_tag('live_play') end,600)
	t:at_boundary(world.request_mutation_boundary(),30)
	local ball<const>,scorer<const>,score<const> = match.ball,match.owner,match.score
	if mode=='impact' then
		scorer.captain=match.cup.pads[0]
		ball.x,ball.y,ball.z=match.referee.x,match.referee.y,0
		deliver(match,scorer,0x1000,0x1000,40)
		step(tournament,0)
		step(tournament,0)
	end
	-- Strike the near post, then put the rebound inside it.
	local own<const> = mode=='own'
	local direction<const> = own and 1 or -1
	ball.x,ball.y,ball.z=(direction*0x19e0)<<16,0xb08<<16,0
	deliver(match,scorer,direction*0x1c00,0xb08,35)
	step(tournament,0)
	assert(score.goals[0]==0 and ball.x//65536==direction*0x19ff)
	ball.y,ball.heading=0xc20<<16,own and 0 or 128
	if mode=='dribble' then
		-- Recover the rebound and carry it across instead of shooting again.
		possession.claim(match,scorer)
		ball.x=-0x1a02<<16
		award(match,match.tick+match.field_clock)
		assert(match.cup.pads[0].goals==1)
	else
		step(tournament,0)
	end
	assert(score.goals[own and 1 or 0]==1)
	local seconds<const> = score.seconds
	local deadline<const> = match.tick+1300
	if own then
		repeat
			step(tournament,0)
			assert(not match:has_tag('replay'),'own goal replayed')
			assert(match.tick<deadline,'no kickoff after own goal')
		until match:has_tag('live_play')
		assert(score.goals[0]==0 and score.goals[1]==1)
		return
	end
	while not match:has_tag('replay_skippable') do
		assert(match.tick<deadline,'no replay after a rebound goal')
		step(tournament,0)
	end
	t:capture('rebound replay')
	t:at_boundary(world.request_mutation_boundary(),30)
	if mode=='dribble' then
		step(tournament,16)
		for i=1,50 do step(tournament,0) end
		assert(match:has_tag('replay'),'carried goal incorrectly allowed shot skip')
		return
	end
	if mode=='impact' then
		local start<const> = match.tick
		while match:has_tag('replay') do
			step(tournament,0)
			assert(match.tick-start<1200,'automatic replay did not end')
		end
		assert(match.tick-start>350,'missing second view of contact')
		assert(score.seconds==seconds and score.goals[0]==1 and score.goals[1]==0)
		return
	end
	step(tournament,16<<8)
	for i=1,60 do step(tournament,0) end
	assert(match:has_tag('replay'),'opponent skipped replay')
	step(tournament,16)
	for i=1,50 do step(tournament,0) end
	assert(not match:has_tag('replay'),'scorer could not skip replay')
	assert(score.seconds==seconds and score.goals[0]==1 and score.goals[1]==0)
end

return {kind='integration',tests={
	rebound_goal=function(t) rebound(t,'shot') end,
	own_goal_off_post=function(t) rebound(t,'own') end,
	dribbled_rebound=function(t) rebound(t,'dribble') end,
	replay_contact=function(t) rebound(t,'impact') end,
}}
