local cabinet<const> = require('game/cabinet')
return {kind='integration',tests={
	cold_title_coin_and_start=function(t)
		t:wait_until('International Cup title',function() return live_game and live_game.phase==cabinet.title end,100)
		t:capture('World title')
		t:down('Digit1');t:wait_ticks(6)
		assert(live_game.phase==cabinet.title and live_game.credits==0)
		t:down('Digit5');t:wait_ticks(12)
		assert(live_game.phase==cabinet.start and live_game.credits==1)
		t:capture('1 and 2 PLAYER PUSH BUTTON')
		t:up('Digit1');t:up('Digit5');t:wait_ticks(4)
		t:press('Digit5',4);assert(live_game.credits==2)
		t:press('Digit1',4)
		t:wait_until('paid member board',function() return live_game.phase==cabinet.choose and live_game.ports[0].paid end,20)
		assert(live_game.credits==1)
	end,
}}
