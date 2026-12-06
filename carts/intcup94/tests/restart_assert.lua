local start<const> = require('tests/cabinet_start').start
return {kind='integration',tests={
	french_kickoff_after_an_american_goal=function(t)
		start(t)
		t:wait_until('players entering',function() return intcup94~=nil and intcup94.tick>160 end,500)
		t:down('ArrowRight');t:down('ArrowUp')
		t:wait_until('cut past the midfielders',function() return intcup94.tick>=249 end,240)
		t:up('ArrowUp')
		t:wait_until('bend towards the box',function() return intcup94.tick>=320 end,240)
		t:down('ArrowDown')
		t:wait_until('straight approach',function() return intcup94.tick>=335 end,160)
		t:up('ArrowDown')
		t:wait_until('P1 in shooting range',function() return intcup94.selected.has_ball and intcup94.selected.x< -0x1420 end,460)
		t:down('ArrowUp');t:down('KeyX')
		t:wait_until('shot leaves boot',function() return intcup94.ball.flags&0x8000==0 end,20)
		t:up('KeyX');t:up('ArrowUp')
		t:wait_until('P1 scores',function() return intcup94.phase==2 end,260)
		assert(intcup94.ball.flags&0x80~=0 and intcup94.ball.x<0,'goal flag outside P1 attack')
		t:up('ArrowRight')
		t:wait_until('American and French coach reactions',function()
			return intcup94.score.panels[0].frame~=-1 and intcup94.score.panels[1].frame~=-1
		end,260)
		assert(intcup94.score.goals[0]==1 and intcup94.score.goals[1]==0)
		t:wait_until('one-nil on the sliding scoreboard',function()
			return intcup94.score.large and intcup94.score.slide==0
		end,300)
		local game<const>,seconds<const>,minutes<const> = intcup94,intcup94.score.seconds,intcup94.score.minutes
		t:wait_until('players ready for the conceding kickoff',function()
			return game.score.command==5 and game.score.caption==2
		end,2600)
		assert(game.ball.x//65536==0 and game.ball.y//65536==0xe80 and game.score.seconds==seconds and game.score.minutes==minutes)
		t:wait_until('France plays the first ball',function() return game.phase==1 and game.ball.flags&0x8000~=0 end,430)
		assert(intcup94==game and game.owner.side==1 and game.owner.slot==0 and game.score.goals[0]==1 and game.score.goals[1]==0,
			'wrong first touch after 1-0')
		local tick<const> = game.tick
		t:wait_until('live match and clock',function() return game.tick>=tick+56 end,220)
		assert(game.score.seconds~=seconds,'clock did not resume')
	end,
	from_kickoff_to_touchline=function(t)
		start(t)
		t:wait_until('kickoff',function() return intcup94~=nil and intcup94.phase==1 end,600)
		t:down('ArrowDown')
		t:wait_until('touchline',function() return intcup94.phase==3 end,700)
		assert(intcup94.ball.flags&0x40~=0 and intcup94.ball.y//65536<0x100,'not over the near line')
		t:up('ArrowDown')
		local game<const>,seconds<const>,fraction<const> = intcup94,intcup94.score.seconds,intcup94.score.fraction
		t:wait_until('France holds the ball overhead',function() return game.ball.parked and game.owner.throw_pose end,500)
		assert(game.owner.side==1 and game.score.seconds==seconds and game.score.fraction==fraction,'throw-in changed time or team')
		t:wait_until('whistle before the throw',function() return game.phase==1 end,450)
		assert(game.ball.parked and game.owner.has_ball,'ball already free at the whistle')
		t:wait_until('throw back into play',function() return game.ball.flags&0x8000==0 and game.ball.speed==32 end,55)
		t:wait_until('first legal receipt',function() return game.ball.flags&0x80e0==0x8000 end,320)
		assert(intcup94==game and game.score.goals[0]==0 and game.score.goals[1]==0 and game.score.fraction~=fraction)
	end,
	controlled_pass=function(t)
		start(t)
		t:wait_until('kickoff',function() return intcup94~=nil and intcup94.phase==1 end,600)
		t:down('ArrowRight')
		t:wait_until('right with ball',function() return intcup94.ball.heading==128 and intcup94.ball.speed==26 end,50)
		t:down('KeyC')
		t:wait_until('airborne pass',function() return intcup94.ball.flags&0x3000==0x3000 and intcup94.ball.z>0 end,50)
		assert(intcup94.ball.speed==35 and not intcup94.selected.has_ball,'pass did not release')
		t:up('KeyC');t:up('ArrowRight')
	end,
}}
