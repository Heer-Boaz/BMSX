local start<const> = require('tests/cabinet_start').start
return {kind='integration',tests={
	us_keeper_returns_a_french_shot=function(t)
		start(t)
		t:wait_until('field',function() return intcup94 and intcup94.tick>=275 end,650)
		t:down('ArrowRight')
		t:wait_until('let the defender tackle',function() return intcup94.tick>=338 end,250)
		t:up('ArrowRight')
		t:wait_until('keeper receives 1P',function()
			return intcup94.phase==4 and intcup94.selected==intcup94.players[11] and intcup94.selected.has_ball
		end,1900)
		t:down('ArrowUp');t:down('KeyC')
		t:wait_until('directional throw',function()
			local b<const> = intcup94.ball
			return b.flags&0x8000==0 and b.speed==36 and b.z>0
		end,450)
		local x<const> = intcup94.ball.x
		assert(intcup94.ball.heading>64 and intcup94.ball.heading<128,'not upfield towards P1’s chosen side')
		t:up('KeyC');t:up('ArrowUp')
		t:wait_until('field receives control',function() return intcup94.phase==1 and intcup94.selected.slot~=10 end,250)
		assert(intcup94.ball.x<x,'the throw did not travel')
	end,
	french_keeper_distributes_unassisted=function(t)
		start(t)
		t:wait_until('field',function() return intcup94 and intcup94.tick>160 end,600)
		t:down('ArrowRight');t:down('ArrowDown')
		t:wait_until('cut',function() return intcup94.tick>=250 end,300)
		t:up('ArrowDown')
		t:wait_until('bend',function() return intcup94.tick>=322 end,250)
		t:down('ArrowUp')
		t:wait_until('straight',function() return intcup94.tick>=337 end,180)
		t:up('ArrowUp')
		t:wait_until('shooting range',function() return intcup94.selected.has_ball and intcup94.selected.x< -0x1420 end,700)
		-- Shoot along the run, into the keeper's lane rather than outside the near post.
		t:down('KeyX')
		t:wait_until('American shot',function() return not intcup94.selected.has_ball end,50)
		t:up('KeyX');t:up('ArrowRight')
		t:wait_until('French catch',function() return intcup94.phase==4 and intcup94.players[22].has_ball end,300)
		assert(intcup94.selected.side==0,'CPU keeper took the human pad')
		t:wait_until('French distribution',function()
			local b<const> = intcup94.ball
			return b.flags&0x8001==1 and (b.speed==36 or b.speed==40) and b.z>0
		end,750)
		t:wait_until('next open play',function() return intcup94.phase==1 end,300)
		assert(not intcup94.players[22].has_ball,'keeper still owns the delivery')
	end,
}}
