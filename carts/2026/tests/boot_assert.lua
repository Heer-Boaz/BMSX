local start<const> = require('tests/cabinet_start').start
return {kind='integration',tests={
	opening=function(t)
		start(t)
		t:wait_until('live players',function() return tournament~=nil and tournament.current:has_tag('live_play') end,600)
		assert(tournament.current.players[1].has_ball,'opening not in possession '..tournament.current.tick)
		t:down('ArrowRight')
		t:wait_until('moved with ball',function() return tournament.current.players[1].x < -40 and tournament.current.ball.speed>0 end,80)
		t:down('KeyX')
		t:wait_until('released shot',function() return tournament.current.ball.flags&0x8000==0 and tournament.current.ball.speed==63 end,40)
		t:up('KeyX');t:up('ArrowRight')
	end,
	defender_wins_the_ball=function(t)
		start(t)
		t:wait_until('approaching defender',function() return tournament~=nil and tournament.current.tick>=277 end,600)
		t:down('ArrowRight')
		t:wait_until('French tackle',function()
			return tournament.current.players[1].attacker==tournament.current.players[12] and tournament.current.owner==tournament.current.players[12]
		end,70)
		t:wait_until('1P moves to teammate',function() return tournament.current.cup.pads[0].actor==tournament.current.players[2] end,20)
		local x<const> = tournament.current.cup.pads[0].actor.x
		t:wait_until('replacement responds',function() return tournament.current.cup.pads[0].actor.x<x end,20)
		t:up('ArrowRight')
	end,
}}
