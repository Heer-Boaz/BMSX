local start<const> = require('tests/cabinet_start').start
return {kind='integration',tests={
	opening=function(t)
		start(t)
		t:wait_until('live players',function() return intcup94~=nil and intcup94.phase==1 end,600)
		assert(intcup94.players[1].has_ball,'opening not in possession '..intcup94.tick)
		t:down('ArrowRight')
		t:wait_until('moved with ball',function() return intcup94.players[1].x < -40 and intcup94.ball.speed>0 end,80)
		t:down('KeyX')
		t:wait_until('released shot',function() return intcup94.ball.flags&0x8000==0 and intcup94.ball.speed==63 end,40)
		t:up('KeyX');t:up('ArrowRight')
	end,
	defender_wins_the_ball=function(t)
		start(t)
		t:wait_until('approaching defender',function() return intcup94~=nil and intcup94.tick>=277 end,600)
		t:down('ArrowRight')
		t:wait_until('French tackle',function()
			return intcup94.players[1].reaction and intcup94.owner==intcup94.players[12]
		end,70)
		t:wait_until('1P moves to teammate',function() return intcup94.cup.pads[0].actor==intcup94.players[2] end,20)
		local x<const> = intcup94.cup.pads[0].actor.x
		t:wait_until('replacement responds',function() return intcup94.cup.pads[0].actor.x<x end,20)
		t:up('ArrowRight')
	end,
}}
