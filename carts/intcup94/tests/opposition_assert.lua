local start<const> = require('tests/cabinet_start').start
return {kind='integration',tests={
	france_wins_the_ball_and_tests_the_us_keeper=function(t)
		start(t)
		-- Physical P1 buttons only. No injected seed, poses or ball state;
		-- the CPU has to win possession, create a shot and beat the box.
		t:wait_until('field',function() return intcup94 and intcup94.tick>=265 end,650)
		t:down('ArrowRight')
		t:wait_until('release stick',function() return intcup94.tick>=331 end,250)
		t:up('ArrowRight')
		t:wait_until('French delivery',function()
			return intcup94.ball.kicks~=0 and intcup94.ball.flags&1~=0
		end,1400)
		-- A legal catch, an out ball or a field goal is not a palm contact.
		-- Keep the physical match running and observe the actual parry edge.
		local touching=false
		t:wait_until('US palm contact on French delivery',function()
			local b<const>,keeper<const> = intcup94.ball,intcup94.players[11]
			local fresh<const> = keeper.touched and not touching
			touching=keeper.touched
			return fresh and intcup94.phase==1 and b.flags&0x8001==1 and b.speed>0 and b.speed<=31
				and b.heading>=96 and b.heading<160
		end,4000)
	end,
}}
