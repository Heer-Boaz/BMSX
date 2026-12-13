local start<const> = require('tests/cabinet_start').start
local score<const> = require('game/score')

-- Change the input score byte, not the awarded goal, caption, tile data or APU.
local show<const> = function(t,prior)
	start(t,true)
	t:wait_until('live game',function() return tournament.current.phase==1 end,460)
	local m<const> = tournament.current
	local s<const>,a<const> = m.score,m.players[16]
	a.goals=prior;m.owner=a;m.ball.x=0x1a10<<16;score.award(m,0x13b8)
	local kind<const> = prior==2 and 0x13 or 0x14
	t:wait_until('milestone at rest',function() return s.command==kind and s.age>=54 end,480)
	assert(s.slide==0 and not s.large and s.info.goals==prior+1 and s.goals[1]==1 and s.info.shirt==7)
	t:capture(prior==2 and 'HAT-TRICK' or 'DOUBLE HAT-TRICK')
	t:wait_until('normal score follows',function() return s.large and s.slide==0 end,260)
	assert(s.info.name and s.command==3 and s.goals[1]==1)
end

return {kind='integration',tests={
	hat_trick=function(t) show(t,2) end,
	double_hat_trick=function(t) show(t,5) end,
}}
