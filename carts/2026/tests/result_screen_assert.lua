local start<const> = require('tests/cabinet_start').start
local finish<const> = require('game/full_time')

-- Controlled comparison, as on MAME at 3c7c: set just the end-of-game
-- clock/score. The cartridge itself must select, animate and draw the result.
local whistle<const> = function(t,us,fr)
	start(t)
	t:wait_until('opening kickoff',function() return live_game~=nil and live_game.phase==1 end,600)
	local s<const> = live_game.score
	s.minutes=0;s.seconds=0;s.goals[0],s.goals[1]=us,fr
end
return {kind='integration',tests={
	winner_card=function(t)
		whistle(t,1,0)
		t:wait_until('settled score card',function()
			local f<const> = live_game.result
			return f and f.scene==finish.qualified and f.age>=170 and live_game.cup.pads[0].portrait==0x38
		end,500)
		t:capture('round one: SCORE, FOUL and TOTAL')
		assert(live_game.cup.pads[0].goals==0 and live_game.cup.pads[0].total==0)
	end,
	tied_match_menu=function(t)
		whistle(t,1,1)
		t:wait_until('coin offer',function() return live_game.result and live_game.result.sign end,350)
		t:press('Digit5',3);t:press('Digit1',3)
		t:wait_until('penalty choice',function()
			return live_game.result.scene==finish.choice and live_game.result.age>=18
		end,90)
		t:capture('default PK')
		t:press('ArrowDown',3)
		assert(live_game.result.choice==1)
		t:capture('NORMAL GAME')
		t:press('KeyX',3)
		t:wait_until('paid normal kickoff',function() return live_game.phase==1 end,600)
		assert(live_game.score.goals[0]==0 and live_game.score.goals[1]==0 and live_game.credits==0)
	end,
}}
