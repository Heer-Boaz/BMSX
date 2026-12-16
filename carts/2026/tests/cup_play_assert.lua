require('tests/football_world')
local world<const> = require('cartlib/world/world')
local step<const> = require('tests/cabinet_start').step

local driver<const> = require('tests/field_driver')
-- Carry down the far side and shoot diagonally across goal.
local attack<const> = {cut_in=0,shoot_from=5000,target_y=4200,finish=26}

return {kind='unit',phase_cycles={natural_single_credit=2032128000},tests={
	natural_single_credit=function(tst)
		local director<const> = world.spawn('session')
		local m=director.current
		for t=1,17000 do
			-- Confirm the same member and country as the keyboard scenario.
			local keys=t==2 and 64 or (t==23 and 128 or 0)
			if m~=director then
				if m.tick>=244 then keys=driver.play(m,attack) end
			elseif director.director.current_id=='members' and m.timer==270 then keys=16
			elseif director.director.current_id=='countries' and m.timer==484 then keys=32 end
			step(director,keys)
			if m~=director and director.current~=m then
				local goals<const> = m.score.goals
				tst:log('full time: '..goals[0]..' - '..goals[1])
				assert(m.score.minutes==0 and m.score.seconds==0 and goals[0]>goals[1])
				assert(m.cup.progression:get('round')==2)
				assert(director.current.round==2 and director.current.credits==0)
				return
			end
			m=director.current
		end
		error('no second kickoff')
	end,
}}
