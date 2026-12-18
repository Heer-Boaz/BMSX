local world<const> = require('cartlib/world/world')
local cabinet<const> = require('tests/cabinet_start')
local start<const>, step<const> = cabinet.start, cabinet.step
return {kind='integration',tests={
	french_kickoff_after_an_american_goal=function(t)
		-- World flank-shot: wait at PUSH START so the field opens at $094E.
		-- Use the same switch edges as capture_match.lua, not a seeded free kick.
		start(t,true,1062)
		local game<const> = tournament.current
		local function at(frame)
			-- The keyboard is sampled on the next field turn.
			t:wait_until('flank run',function() return game.tick+game.field_clock>=frame-1 end,1000)
		end
		at(2606);t:down('ArrowRight');t:down('ArrowDown')
		at(2646);t:up('ArrowDown')
		at(2710);t:down('ArrowUp')
		at(2734);t:up('ArrowUp')
		t:wait_until('French foul on the wing',function() return game.teams[1].fouls>0 end,400)
		at(3585);t:down('ArrowUp')
		at(3586);t:down('KeyX')
		at(3590);t:up('KeyX');t:up('ArrowRight');t:up('ArrowUp')
		t:wait_until('goal',function() return game.score.goals[0]==1 end,120)
		assert(game.ball.flags&0x80~=0 and game.ball.x<0,'goal flag outside P1 attack')
		t:wait_until('American and French coach reactions',function()
			return game.score.panels[0].frame~=-1 and game.score.panels[1].frame~=-1
		end,260)
		assert(game.score.goals[0]==1 and game.score.goals[1]==0)
		t:wait_until('coach portraits past the fade',function()
			return game.score.coach_fade>=16
		end,120)
		t:capture('goal celebration with both coaches')
		t:wait_until('one-nil on the sliding scoreboard',function()
			return game.score.large and game.score.slide==0
		end,300)
		t:capture('scorer and teammates at one-nil')
		local seconds<const>,minutes<const> = game.score.seconds,game.score.minutes
		-- The celebration can outlast the integration display budget.
		-- Run all idle field turns, just as in cabinet_start, then resume
		-- display-paced input for the conceding team's first touch.
		t:at_boundary(world.request_mutation_boundary(),30)
		local deadline<const> = game.tick + 2600
		while game.score.caption~=2 do
			assert(game.tick<deadline,'players did not return for kickoff')
			step(tournament,0)
		end
		assert(game.ball.x >>> 16==0 and game.ball.y >>> 16==0xe80 and game.score.seconds==seconds and game.score.minutes==minutes)
		t:wait_until('France plays the first ball',function() return game.ball.flags&0x8000~=0 end,430)
		assert(tournament.current==game and game.owner.side==1 and game.owner.slot==0 and game.score.goals[0]==1 and game.score.goals[1]==0,
			'wrong first touch after 1-0')
		local tick<const> = game.tick
		t:wait_until('live match and clock',function() return game.tick>=tick+56 end,220)
		assert(game.score.seconds~=seconds,'clock did not resume')
	end,
	from_kickoff_to_touchline=function(t)
		start(t,true)
		t:wait_until('kickoff',function() return tournament~=nil and tournament.current:has_tag('live_play') end,600)
		t:down('ArrowDown')
		t:wait_until('touchline',function() return tournament.current:has_tag('boundary_restart') end,700)
		assert(tournament.current.ball.flags&0x40~=0 and tournament.current.ball.y >>> 16<0x100,'not over the near line')
		t:up('ArrowDown')
		local game<const>,seconds<const>,fraction<const> = tournament.current,tournament.current.score.seconds,tournament.current.score.fraction
		t:wait_until('France holds the ball overhead',function() return game.ball.parked and game.owner.throw_strip end,500)
		assert(game.owner.side==1 and game.score.seconds==seconds and game.score.fraction==fraction,'throw-in changed time or team')
		t:wait_until('whistle before the throw',function() return not game.set_piece end,450)
		assert(game.ball.parked and game.owner.has_ball,'ball already free at the whistle')
		t:wait_until('throw back into play',function() return game.ball.flags&0x8000==0 and game.ball.speed==32 end,55)
		t:wait_until('first legal receipt',function() return game.ball.flags&0x80e0==0x8000 end,320)
		assert(tournament.current==game and game.score.goals[0]==0 and game.score.goals[1]==0 and game.score.fraction~=fraction)
	end,
	controlled_pass=function(t)
		start(t,true)
		t:wait_until('kickoff',function() return tournament~=nil and tournament.current:has_tag('live_play') end,600)
		t:down('ArrowRight')
		t:wait_until('right with ball',function() return tournament.current.ball.heading==128 and tournament.current.ball.speed==26 end,50)
		t:down('KeyC')
		t:wait_until('airborne pass',function() return tournament.current.ball.flags&0x3000==0x3000 and tournament.current.ball.z>0 end,50)
		assert(tournament.current.ball.speed==35 and not tournament.current.cup.pads[0].actor.has_ball,'pass did not release')
		t:up('KeyC');t:up('ArrowRight')
	end,
}}
