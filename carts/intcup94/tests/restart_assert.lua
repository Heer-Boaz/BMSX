return {kind='integration',tests={
	from_kickoff_to_goal_and_back=function(t)
		t:wait_until('kickoff',function() return intcup94~=nil and intcup94.phase==1 end,600)
		t:down('ArrowRight')
		t:wait_until('goal under player control',function() return intcup94.phase==2 end,900)
		assert(intcup94.ball.flags&0x80~=0 and intcup94.ball.x<0,'goal flag outside P1 attack')
		t:up('ArrowRight');t:down('AltRight')
		t:wait_until('new formation',function() return intcup94.phase==0 and intcup94.ball.flags==0 end,80)
		t:up('AltRight')
	end,
	from_kickoff_to_touchline=function(t)
		t:wait_until('kickoff',function() return intcup94~=nil and intcup94.phase==1 end,600)
		t:down('ArrowDown')
		t:wait_until('touchline',function() return intcup94.phase==3 end,700)
		assert(intcup94.ball.flags&0x40~=0 and intcup94.ball.y//65536<0x100,'not over the near line')
		t:up('ArrowDown')
	end,
	controlled_pass=function(t)
		t:wait_until('kickoff',function() return intcup94~=nil and intcup94.phase==1 end,600)
		t:down('ArrowRight')
		t:wait_until('right with ball',function() return intcup94.ball.heading==128 and intcup94.ball.speed==26 end,50)
		t:down('KeyC')
		t:wait_until('airborne pass',function() return intcup94.ball.flags&0x3000==0x3000 and intcup94.ball.z>0 end,50)
		assert(intcup94.ball.speed==35 and not intcup94.selected.has_ball,'pass did not release')
		t:up('KeyC');t:up('ArrowRight')
	end,
}}
