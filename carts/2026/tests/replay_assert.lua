local world<const> = require('cartlib/world/world')
local cabinet<const> = require('tests/cabinet_start')
local deliver<const> = require('game/kick').pass_to
local step<const> = cabinet.step

local rebound<const> = function(t,skip)
	cabinet.start(t,true)
	local match<const> = tournament.current
	t:wait_until('live kickoff',function() return match:has_tag('live_play') end,600)
	t:at_boundary(world.request_mutation_boundary(),30)
	local ball<const>,scorer<const>,score<const> = match.ball,match.owner,match.score
	if not skip then
		scorer.captain=match.cup.pads[0]
		ball.x,ball.y,ball.z=match.referee.x,match.referee.y,0
		deliver(match,scorer,0x1000,0x1000,40)
		step(tournament,0)
		step(tournament,0)
	end
	-- Strike the near post, then put the rebound inside it.
	ball.x,ball.y,ball.z=-0x19e0<<16,0xb08<<16,0
	deliver(match,scorer,-0x1c00,0xb08,35)
	step(tournament,0)
	assert(score.goals[0]==0 and ball.x//65536==-0x19ff)
	ball.y,ball.heading=0xc20<<16,128
	step(tournament,0)
	assert(score.goals[0]==1)
	local seconds<const> = score.seconds
	local deadline<const> = match.tick+1300
	while not match:has_tag('replay_skippable') do
		assert(match.tick<deadline,'no replay after a rebound goal')
		step(tournament,0)
	end
	t:capture('rebound replay')
	t:at_boundary(world.request_mutation_boundary(),30)
	if not skip then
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
	rebound_goal=function(t) rebound(t,true) end,
	replay_contact=function(t) rebound(t,false) end,
}}
