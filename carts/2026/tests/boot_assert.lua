local start<const> = require('tests/cabinet_start').start
return {kind='integration',tests={
	opening=function(t)
		start(t)
		t:wait_until('live players',function() return live_game~=nil and live_game.phase==1 end,600)
		assert(live_game.players[1].has_ball,'opening not in possession '..live_game.tick)
		t:down('ArrowRight')
		t:wait_until('moved with ball',function() return live_game.players[1].x < -40 and live_game.ball.speed>0 end,80)
		t:down('KeyX')
		t:wait_until('released shot',function() return live_game.ball.flags&0x8000==0 and live_game.ball.speed==63 end,40)
		t:up('KeyX');t:up('ArrowRight')
	end,
	defender_wins_the_ball=function(t)
		start(t)
		t:wait_until('approaching defender',function() return live_game~=nil and live_game.tick>=277 end,600)
		t:down('ArrowRight')
		t:wait_until('French tackle',function()
			return live_game.players[1].reaction and live_game.owner==live_game.players[12]
		end,70)
		t:wait_until('1P moves to teammate',function() return live_game.cup.pads[0].actor==live_game.players[2] end,20)
		local x<const> = live_game.cup.pads[0].actor.x
		t:wait_until('replacement responds',function() return live_game.cup.pads[0].actor.x<x end,20)
		t:up('ArrowRight')
	end,
}}
