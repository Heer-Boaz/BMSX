local cabinet<const> = require('game/cabinet')
return {kind='integration',tests={
	cold_title_coin_and_start=function(t)
		t:wait_until('International Cup title',function() return intcup94 and intcup94.phase==cabinet.title end,100)
		t:capture('World title')
		t:down('Digit1');t:wait_ticks(6)
		assert(intcup94.phase==cabinet.title and intcup94.credits==0)
		t:down('Digit5');t:wait_ticks(12)
		assert(intcup94.phase==cabinet.start and intcup94.credits==1)
		t:capture('1 and 2 PLAYER PUSH BUTTON')
		t:up('Digit1');t:up('Digit5');t:wait_ticks(4)
		t:press('Digit5',4);assert(intcup94.credits==2)
		t:press('Digit1',4)
		t:wait_until('paid member board',function() return intcup94.phase==cabinet.choose and intcup94.ports[0].paid end,20)
		assert(intcup94.credits==1)
	end,
}}
