local aem<const> = require('cartlib/aem')
local assets<const> = require('bmsx/assets')
local start<const> = require('tests/cabinet_start').start

-- Controlled comparison, as on MAME at 3c7c: set just the end-of-game
-- clock/score. The cartridge itself must select, animate and draw the result.
local whistle<const> = function(t,us,fr)
	start(t)
	t:wait_until('opening kickoff',function() return tournament~=nil and tournament.current:has_tag('live_play') end,600)
	local s<const> = tournament.current.score
	s.minutes=0;s.seconds=0;s.goals[0],s.goals[1]=us,fr
end
return {kind='integration',tests={
	winner_card=function(t)
		whistle(t,1,0)
		t:wait_until('settled score card',function()
			local f<const> = tournament.current.result
			return f and f.director.current_id=='qualified' and f.age>=170 and tournament.current.cup.pads[0].portrait==0x38
		end,500)
		t:capture('round one: SCORE, FOUL and TOTAL')
		assert(tournament.current.cup.pads[0].goals==0 and tournament.current.cup.pads[0].total==0)
	end,
	tied_match_menu=function(t)
		whistle(t,1,1)
		t:wait_until('continue approach',function()
			local f<const> = tournament.current.result
			return f and f.director.current_id=='offer' and f.age==18
		end,190)
		t:capture('four outlines before the referee')
		t:wait_until('coin offer',function() return tournament.current.result and tournament.current.result.sign end,350)
		t:press('Digit5',3);t:press('Digit1',3)
		t:wait_until('penalty choice',function()
			local menu<const> = tournament.current.result
			return menu.choice == 0 and not menu.open_scale
		end,90)
		assert(aem.current('music',assets.audio_continue_offer))
		t:capture('default PK')
		t:press('ArrowDown',3)
		assert(tournament.current.result.choice==1)
		t:capture('NORMAL GAME')
		t:press('KeyX',3)
		t:wait_until('paid normal kickoff',function() return tournament.current and tournament.current:has_tag('live_play') end,600)
		assert(not aem.current('music',assets.audio_continue_offer))
		assert(tournament.current.score.goals[0]==0 and tournament.current.score.goals[1]==0 and tournament.current.credits==0)
	end,
}}
