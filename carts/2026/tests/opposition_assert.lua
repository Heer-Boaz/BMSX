local start<const> = require('tests/cabinet_start').start
return {kind='integration',tests={
	france_wins_the_ball_and_tests_the_us_keeper=function(t)
		start(t,true)
		-- Physical P1 buttons only. No injected seed, poses or ball state;
		-- the CPU has to win possession, create a shot and beat the box.
		t:down('ArrowRight')
		t:down('ArrowDown')
		t:wait_until('kickoff',function() return tournament.current:has_tag('live_play') end,600)
		t:wait_until('French turnover',function()
			local owner<const> = tournament.current.owner
			return owner and owner.side==1
		end,250)
		t:up('ArrowRight')
		t:up('ArrowDown')
		t:wait_until('French delivery',function()
			return tournament.current.ball.kicks~=0 and tournament.current.ball.flags&1~=0
		end,1400)
		-- A legal catch, an out ball or a field goal is not a palm contact.
		-- Keep the physical match running and observe the actual parry edge.
		local touching=false
		t:wait_until('US palm contact on French delivery',function()
			local b<const>,keeper<const> = tournament.current.ball,tournament.current.players[11]
			local fresh<const> = keeper.touched and not touching
			touching=keeper.touched
			return fresh and not keeper.has_ball and not tournament.current.set_piece and b.flags&0x8001==1 and b.speed>0 and b.speed<=31
				and b.heading>=96 and b.heading<160
		end,4000)
	end,
}}
