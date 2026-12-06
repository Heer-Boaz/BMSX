local start<const> = require('tests/cabinet_start').start
return {kind='integration',tests={
	france_wins_the_ball_and_tests_the_us_keeper=function(t)
		start(t)
		-- Physical P1 buttons only. No injected seed, poses or ball state;
		-- the CPU has to win possession, create a shot and beat the box.
		t:wait_until('field',function() return intcup94 and intcup94.tick>=265 end,650)
		t:down('ArrowRight')
		t:wait_until('release stick',function() return intcup94.tick>=327 end,250)
		t:up('ArrowRight')
		t:wait_until('French delivery',function()
			return intcup94.ball.kicks~=0 and intcup94.ball.flags&1~=0
		end,1400)
		t:wait_until('US palm contact',function() return intcup94.players[11].touched or intcup94.phase>=2 end,1600)
		local b<const> = intcup94.ball
		assert(intcup94.players[11].touched and intcup94.phase==1 and b.flags&0x8000==0 and b.speed>0 and b.speed<=31
			and b.heading>=96 and b.heading<160,'keeper outcome: '..intcup94.phase..' '..intcup94.tick)
	end,
}}
