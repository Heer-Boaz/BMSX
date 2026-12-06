local cabinet<const> = require('game/cabinet')
local select<const> = require('game/selection')
-- The one-credit USA/France reference input (World 1f868 exit RNG 908e).
-- Press both confirmations on the same arcade countdowns, not host deadlines.
local start<const> = function(t,step_idle)
	t:wait_until('attract title',function() return intcup94 and intcup94.phase==cabinet.title end,100)
	t:press('Digit5',4)
	t:wait_until('credit accepted',function() return intcup94.phase==cabinet.start and intcup94.tick>=3 end,40)
	t:press('Digit1',4)
	-- These scenarios test the field. Step idle cabinet ticks without
	-- requiring an intermediate display publication for each; both boards
	-- are exercised at display speed by selection_screen and native replays.
	if step_idle then
		while intcup94.stage~=select.members or intcup94.timer>270 do cabinet.advance(intcup94,0) end
	else
		t:wait_until('member confirmation',function() return intcup94.stage==select.members and intcup94.timer<=270 end,570)
	end
	t:press('KeyX',4)
	if step_idle then
		while intcup94.stage~=select.countries or intcup94.timer>484 do cabinet.advance(intcup94,0) end
	else
		t:wait_until('team confirmation',function() return intcup94.stage==select.countries and intcup94.timer<=484 end,780)
	end
	t:press('KeyC',4)
	t:wait_until('first field actors',function() return intcup94.phase==0 and intcup94.tick>=0 end,260)
	assert(intcup94.cup.country==19 and intcup94.teams[1].id==6)
end
return {start=start}
