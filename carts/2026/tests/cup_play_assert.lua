require('tests/football_world')
local world<const> = require('cartlib/world/world')
local step<const> = require('tests/cabinet_start').step
local finish<const> = require('game/full_time')

local play<const> = require('tests/field_driver').play

return {kind='unit',phase_cycles={natural_single_credit=2032128000},tests={
	natural_single_credit=function(tst)
		local director<const> = world.spawn('session')
		local m=director.current
		for t=1,17000 do
			local keys=t==2 and 64 or (t==7 and 128 or 0)
			if m.phase>=0 then keys=play(m) end
			if m.phase==5 and m.result.scene==finish.qualified and m.result.age==0 then
				assert(m.score.minutes==0 and m.score.seconds==0 and m.score.goals[0]>m.score.goals[1])
				tst:log('full time: '..m.score.goals[0]..' - '..m.score.goals[1])
			end
			step(director,keys)
			m=director.current
			if m.round==2 then assert(m.credits==0);return end
			if m.result and m.result.scene==finish.offer then error('full time: '..m.score.goals[0]..' - '..m.score.goals[1]) end
		end
		error('no second kickoff')
	end,
}}
