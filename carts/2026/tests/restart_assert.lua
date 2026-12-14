local goal_clips<const> = require('content/goal_presentation')
local world<const> = require('cartlib/world/world')
local start<const> = require('tests/cabinet_start').start
local play<const> = require('tests/field_driver').play
local controls<const> = {'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyX'}
return {kind='integration',tests={
	french_kickoff_after_an_american_goal=function(t)
		start(t,true)
		-- Score in live play. A keeper is allowed to stop the first attempt;
		-- it is the ensuing goal and French restart that this scenario tests.
		-- Hold the attacking direction across kickoff, before the first
		-- controllable turn rather than one keyboard sample afterwards.
		t:down('ArrowRight')
		t:wait_until('live kickoff',function() return tournament.current.phase==1 end,600)
		local keys=8
		while tournament.current.phase~=2 do
			assert(tournament.current.phase~=5,'regulation ended before P1 scored')
			-- Cut towards the near post before the shot. Straight shots
			-- from midfield exercise the catch rather than the restart.
			local game<const> = tournament.current
			local striker<const> = game.cup.pads[0].actor
			local next=play(game)
			if game.phase==1 and striker.has_ball and striker.x< -0x700 and striker.x>= -0xd00 then
				next=striker.y>0xc80 and 10 or 8
			end
			for i=1,5 do
				local bit<const> = 1<<(i-1)
				if (keys~next)&bit~=0 then
					if next&bit==0 then t:up(controls[i]) else t:down(controls[i]) end
				end
			end
			keys=next
			-- Never read the score, ownership or ball half-way through
			-- a field turn. Keep using the actual keyboard input path.
			t:at_boundary(world.request_mutation_boundary(),30)
		end
		assert(tournament.current.ball.flags&0x80~=0 and tournament.current.ball.x<0,'goal flag outside P1 attack')
		for i=1,5 do if keys&(1<<(i-1))~=0 then t:up(controls[i]) end end
		t:wait_until('American and French coach reactions',function()
			return tournament.current.score.panels[0].frame~=-1 and tournament.current.score.panels[1].frame~=-1
		end,260)
		assert(tournament.current.score.goals[0]==1 and tournament.current.score.goals[1]==0)
		t:wait_until('coach portraits past the fade',function()
			return tournament.current.score.presentation.head>=goal_clips.coaches_at+48
		end,120)
		t:capture('goal celebration with both coaches')
		t:wait_until('one-nil on the sliding scoreboard',function()
			return tournament.current.score.large and tournament.current.score.slide==0
		end,300)
		t:capture('scorer and teammates at one-nil')
		local game<const>,seconds<const>,minutes<const> = tournament.current,tournament.current.score.seconds,tournament.current.score.minutes
		t:wait_until('players ready for the conceding kickoff',function()
			return game.score.presentation.id=='kickoff' and game.score.caption==2
		end,2600)
		assert(game.ball.x//65536==0 and game.ball.y//65536==0xe80 and game.score.seconds==seconds and game.score.minutes==minutes)
		t:wait_until('France plays the first ball',function() return game.phase==1 and game.ball.flags&0x8000~=0 end,430)
		assert(tournament.current==game and game.owner.side==1 and game.owner.slot==0 and game.score.goals[0]==1 and game.score.goals[1]==0,
			'wrong first touch after 1-0')
		local tick<const> = game.tick
		t:wait_until('live match and clock',function() return game.tick>=tick+56 end,220)
		assert(game.score.seconds~=seconds,'clock did not resume')
	end,
	from_kickoff_to_touchline=function(t)
		start(t,true)
		t:wait_until('kickoff',function() return tournament~=nil and tournament.current.phase==1 end,600)
		t:down('ArrowDown')
		t:wait_until('touchline',function() return tournament.current.phase==3 end,700)
		assert(tournament.current.ball.flags&0x40~=0 and tournament.current.ball.y//65536<0x100,'not over the near line')
		t:up('ArrowDown')
		local game<const>,seconds<const>,fraction<const> = tournament.current,tournament.current.score.seconds,tournament.current.score.fraction
		t:wait_until('France holds the ball overhead',function() return game.ball.parked and game.owner.throw_strip end,500)
		assert(game.owner.side==1 and game.score.seconds==seconds and game.score.fraction==fraction,'throw-in changed time or team')
		t:wait_until('whistle before the throw',function() return game.phase==1 end,450)
		assert(game.ball.parked and game.owner.has_ball,'ball already free at the whistle')
		t:wait_until('throw back into play',function() return game.ball.flags&0x8000==0 and game.ball.speed==32 end,55)
		t:wait_until('first legal receipt',function() return game.ball.flags&0x80e0==0x8000 end,320)
		assert(tournament.current==game and game.score.goals[0]==0 and game.score.goals[1]==0 and game.score.fraction~=fraction)
	end,
	controlled_pass=function(t)
		start(t,true)
		t:wait_until('kickoff',function() return tournament~=nil and tournament.current.phase==1 end,600)
		t:down('ArrowRight')
		t:wait_until('right with ball',function() return tournament.current.ball.heading==128 and tournament.current.ball.speed==26 end,50)
		t:down('KeyC')
		t:wait_until('airborne pass',function() return tournament.current.ball.flags&0x3000==0x3000 and tournament.current.ball.z>0 end,50)
		assert(tournament.current.ball.speed==35 and not tournament.current.cup.pads[0].actor.has_ball,'pass did not release')
		t:up('KeyC');t:up('ArrowRight')
	end,
}}
