local rotate<const> = function(t,first,second)
	t:down('ArrowUp');t:wait_ticks(3)
	for i=1,2 do
		t:down(first);t:wait_ticks(3)
		t:up('ArrowUp');t:wait_ticks(3)
		t:down('ArrowDown');t:wait_ticks(3)
		t:up(first);t:wait_ticks(3)
		t:down(second);t:wait_ticks(3)
		t:up('ArrowDown');t:wait_ticks(3)
		t:down('ArrowUp');t:wait_ticks(3)
		if i==1 then t:up(second);t:wait_ticks(3) end
	end
	t:up('ArrowUp');t:up(second);t:wait_ticks(4)
end

return {kind='integration',tests={
	both_directions=function(t)
		t:wait_until('unpaid title',function() return tournament and tournament:has_tag('unpaid_title') end,320)
		rotate(t,'ArrowLeft','ArrowRight')
		assert(tournament:has_tag('secret_picture'))
		t:wait_ticks(22)
		t:capture('World hidden picture rising')
		t:wait_ticks(30)
		t:capture('World hidden picture')
		t:wait_ticks(300)
		assert(tournament:has_tag('secret_picture'))
		t:capture('World hidden picture fading')
		t:wait_ticks(12)
		assert(tournament:has_tag('secret_picture'))
		t:wait_until('return to title',function() return not tournament:has_tag('secret_picture') end,30)
		rotate(t,'ArrowRight','ArrowLeft')
		t:wait_ticks(40)
		assert(tournament:has_tag('title_visitor'))
		t:capture('World visitor')
		t:press('Digit5',4)
		t:wait_until('coin clears the visitor',function()
			return tournament.credits==1 and not tournament:has_tag('title_visitor')
		end,20)
	end,
}}
