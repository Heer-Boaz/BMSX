require('tests/football_world')
local world<const> = require('cartlib/world/world')
local step<const> = require('tests/cabinet_start').step
local cabinet<const> = require('game/cabinet')

-- Same relative switch edges as capture_selection.lua, starting the clock
-- on the first paid Start. Nothing writes the RNG, timer, teams or score.
local run<const> = function(t,route)
	local m=world.spawn('session')
	step(m,64);step(m,0)
	if route==2 or route==3 or route==4 or route==5 or route==7 then step(m,0x4000);step(m,0) end
	for i=1,3 do step(m,0) end
	local keys=128
	if route==2 or route==3 then keys=0x8080 elseif route==5 then keys=0x8000 end
	step(m,keys)
	assert(m.phase==cabinet.choose)
	for tick=1,2600 do
		keys=0
		if (route==4 and tick==210) or (route==7 and tick==5) then keys=0x8000 end
		if route==4 and (tick==240 or tick==260) then keys=8 end
		if route==3 and tick==240 then keys=0x0800 end
		if route~=6 and tick==500 then keys=0x1010 end
		if route==3 and tick>=740 and tick<=796 and (tick-740)%14==0 then keys=0x0400 end
		if route==4 then
			if tick==740 or tick==760 then keys=2 elseif tick==780 or tick==800 then keys=8 end
		end
		if route==2 or route==3 or route==4 or route==5 or route==7 then
			if tick==880 then keys=0x1010 end
		elseif route~=6 then
			if tick==800 or tick==1100 then keys=0x1010 end
		end
		if route==1 then
			if tick>=920 and tick<=968 and (tick-920)%12==0 then keys=8
			elseif tick==1000 or tick==1015 then keys=2 end
		end
		step(m,keys)
		local next<const> = m.current
		if next~=m then
			t:log('field at '..tick..' rng '..next.rng..' teams '..next.teams[0].id..'/'..next.teams[1].id)
			return next
		end
	end
	error('no field')
end

return {kind='unit',tests={
	default_one_credit=function(t)
		local m<const> = run(t,0)
		assert(m.teams[0].id==19 and m.teams[1].id==6 and m.rng==0x908e and m.teams[0].count==1 and m.credits==0)
	end,
	netherlands_real_formation=function(t)
		local m<const> = run(t,1)
		assert(m.cup.country==4 and m.teams[0].id==4 and m.teams[1].id==6 and m.rng==0x908e)
		assert(m.players[1].kit==0x1c and m.cup.pads[0].captain==m.players[1])
	end,
	simultaneous_opponents=function(t)
		local m<const> = run(t,2)
		assert(m.teams[0].id==19 and m.teams[1].id==11 and m.rng==0x6ef9 and m.cup.pads[1].member==7)
		assert(m.teams[0].count==1 and m.teams[1].count==1 and m.score.minutes==3)
	end,
	same_member_same_flag=function(t)
		local m<const> = run(t,3)
		assert(m.cup.pads[0].member==0 and m.cup.pads[1].member==0 and m.cup.pads[1].dye==1)
		assert(m.cup.pads[1].actor~=m.cup.pads[0].actor and m.teams[0].count==2 and m.teams[1].id==21 and m.rng==0xda5d)
	end,
	second_credit_on_member_screen=function(t)
		local m<const> = run(t,4)
		assert(m.teams[0].id==16 and m.teams[1].id==11 and m.cup.pads[0].member==2 and m.rng==0x6ef9 and m.credits==0)
	end,
	second_start_during_zoom=function(t)
		local m<const> = run(t,7)
		assert(m.teams[0].id==19 and m.teams[1].id==11 and m.cup.pads[1].member==7 and m.rng==0x6ef9 and m.credits==0)
	end,
	right_starts_alone=function(t)
		local m<const> = run(t,5)
		assert(m.cup.side==1 and m.cup.country==11 and m.cup.pads[1].member==7 and m.credits==1 and m.teams[0].id==4 and m.rng==0xde84)
	end,
	both_countdowns_without_input=function(t)
		local m<const> = run(t,6)
		assert(m.teams[0].id==19 and m.teams[1].id==4 and m.rng==0xde84 and m.teams[0].count==1 and m.credits==0)
	end,
}}
