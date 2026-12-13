local cabinet<const> = require('game/cabinet')
local select<const> = require('game/selection')
-- The one-credit USA/France reference input (World 1f868 exit RNG 908e).
-- Press both confirmations on the same arcade countdowns, not host deadlines.
local start<const> = function(t,step_idle)
	t:wait_until('attract title',function() return live_game and live_game.phase==cabinet.title end,100)
	t:press('Digit5',4)
	t:wait_until('credit accepted',function() return live_game.phase==cabinet.start and live_game.tick>=3 end,40)
	t:press('Digit1',4)
	-- These scenarios test the field. Step idle cabinet ticks without
	-- requiring an intermediate display publication for each; both boards
	-- are exercised at display speed by selection_screen and native replays.
	if step_idle then
		while live_game.stage~=select.members or live_game.timer>270 do cabinet.advance(live_game,0) end
	else
		t:wait_until('member confirmation',function() return live_game.stage==select.members and live_game.timer<=270 end,570)
	end
	t:press('KeyX',4)
	if step_idle then
		while live_game.stage~=select.countries or live_game.timer>484 do cabinet.advance(live_game,0) end
	else
		t:wait_until('team confirmation',function() return live_game.stage==select.countries and live_game.timer<=484 end,780)
	end
	t:press('KeyC',4)
	t:wait_until('first field actors',function() return live_game.phase==0 and live_game.tick>=0 end,260)
	assert(live_game.cup.country==19 and live_game.teams[1].id==6)
end
return {start=start}
