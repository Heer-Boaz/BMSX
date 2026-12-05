return {kind='integration',tests={
	opening=function(t)
		t:wait_until('live players',function() return intcup94~=nil and intcup94.phase==1 end,600)
		assert(intcup94.players[1].has_ball,'opening not in possession '..intcup94.tick)
		t:down('ArrowRight')
		t:wait_until('moved with ball',function() return intcup94.players[1].x < -40 and intcup94.ball.speed>0 end,80)
		t:down('KeyX')
		t:wait_until('released shot',function() return intcup94.ball.flags&0x8000==0 and intcup94.ball.speed==63 end,40)
		t:up('KeyX');t:up('ArrowRight')
	end,
}}
