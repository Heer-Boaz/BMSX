return {kind='integration',tests={
	cold_title_coin_and_start=function(t)
		t:wait_until('publisher',function() return tournament and tournament:has_tag('publisher_intro') end,100)
		t:wait_ticks(90)
		t:capture('World publisher')
		t:wait_until('International Cup title',function() return tournament:has_tag('unpaid_title') end,180)
		for _,tick in ipairs({61,171,231,244,291,346,430}) do
			t:wait_until('title sequence',function() return tournament.tick>=tick end,110)
			assert(tournament.current==tournament and tournament.credits==0 and not tournament.selection)
			t:capture('World title '..tick)
		end
		t:down('Digit1');t:wait_ticks(6)
		assert(tournament.current==tournament and not tournament.selection and tournament.credits==0)
		t:down('Digit5');t:wait_ticks(12)
		assert(tournament.credits==0,'coin still in chute')
		t:up('Digit5')
		t:wait_until('credit on release',function() return tournament.credits==1 end,10)
		t:wait_ticks(18)
		assert(tournament.current==tournament and not tournament.selection)
		t:capture('1 and 2 PLAYER PUSH BUTTON')
		t:up('Digit1');t:wait_ticks(4)
		t:press('Digit5',4)
		t:wait_until('second credit',function() return tournament.credits==2 end,10)
		t:press('Digit1',4)
		t:wait_until('paid member board',function() return tournament.ports and tournament.ports[0].paid end,20)
		assert(tournament.current.credits==1)
	end,
}}
