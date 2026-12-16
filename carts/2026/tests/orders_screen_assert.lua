local cabinet<const> = require('tests/cabinet_start')
local world<const> = require('cartlib/world/world')
return {kind='integration',tests={
	points_board=function(t)
		cabinet.start(t,true)
		t:at_boundary(world.request_mutation_boundary(),30)
		local match<const> = tournament.current
		match.cup.special_menu=true
		t:press('Digit5',3)
		t:press('Digit1',3)
		t:wait_until('automatic action board',function() return match.stations[0]:has_tag('choosing_order') end,160)
		assert(match.stations[0]:has_tag('choosing_order') and match.cup.pads[0].points==5)
		t:press('ArrowUp',3)
		t:capture('World five-unit order board')
		t:press('KeyZ',3)
		assert(not match.stations[0]:has_tag('choosing_order'))
	end,
}}
