local cabinet<const> = require('game/cabinet')
local select<const> = require('game/selection')
-- The one-credit USA/France reference input (World 1f868 exit RNG 908e).
-- Press both confirmations on the same arcade countdowns, not host deadlines.
local start<const> = function(t,step_idle)
	t:wait_until('attract title',function() return tournament and tournament.current.phase==cabinet.title end,100)
	t:press('Digit5',4)
	t:wait_until('credit accepted',function() return tournament.current.phase==cabinet.start and tournament.current.tick>=3 end,40)
	t:press('Digit1',4)
	-- These scenarios test the field. Step idle cabinet ticks without
	-- requiring an intermediate display publication for each; both boards
	-- are exercised at display speed by selection_screen and native replays.
	if step_idle then
		while tournament.current.stage~=select.members or tournament.current.timer>270 do cabinet.advance(tournament.current,0) end
	else
		t:wait_until('member confirmation',function() return tournament.current.stage==select.members and tournament.current.timer<=270 end,570)
	end
	t:press('KeyX',4)
	if step_idle then
		while tournament.current.stage~=select.countries or tournament.current.timer>484 do cabinet.advance(tournament.current,0) end
	else
		t:wait_until('team confirmation',function() return tournament.current.stage==select.countries and tournament.current.timer<=484 end,780)
	end
	t:press('KeyC',4)
	t:wait_until('first field actors',function() return tournament.current.phase==0 and tournament.current.tick>=0 end,260)
	assert(tournament.current.cup.country==19 and tournament.current.teams[1].id==6)
end
return {start=start}
