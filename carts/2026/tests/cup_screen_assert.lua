local step<const> = require('tests/cabinet_start').step
local start<const> = require('tests/cabinet_start').start
local cabinet<const> = require('game/cabinet')
local world<const> = require('cartlib/world/world')

return {kind='integration',phase_cycles={single_paid_cup_to_championship=406425600},tests={
	single_paid_cup_to_championship=function(t)
		start(t,true)
		local played={[tournament.current.cup.country]=true}
		for round=1,7 do
			t:wait_until('live kickoff',function() return tournament.current.phase==1 and tournament.current.tick>248 end,520)
			local m<const> = tournament.current
			local opponent<const> = m.teams[1].id
			assert(m.round==round and not played[opponent] and m.credits==0)
			played[opponent]=true
			t:press('ArrowRight',8)
			if round==2 then t:capture('round two: live teams, flags and field') end
			t:at_boundary(world.request_mutation_boundary(),30)
			-- Same accelerated matches as the original test. No injection
			-- into the roulette or construction of subsequent match objects.
			m.score.minutes=0;m.score.seconds=0;m.score.goals[0]=1
			if round==1 then m.rng=0x409 end
			-- Run the same whistle and result card in all seven rounds.
			local next_scene<const> = round==7 and 'champion' or 'opponent_select'
			repeat step(tournament,0) until m.result and m.result.director.current_id==next_scene
			if round~=7 then
				-- The 15 -> 0 hand-off lasts one gameplay tick, not one
				-- presentation. Observe it at a committed world boundary even
				-- when the GPU presents less often than the cabinet advances.
				local f<const> = m.result
				t:wait_until('opponent roulette',function()
					return f.director.current_id=='opponent_select' and f.stage==1 and f.timer<=640
				end,700)
				if round==1 then
					while f.cursor~=0 or f.marker~=15 do
						t:at_boundary(world.request_mutation_boundary(),30)
						assert(f.director.current_id=='opponent_select' and f.stage==1 and f.timer>0)
					end
					-- The host captures the next presentation, not the picture
					-- at request time. Record both sides of that boundary.
					t:capture('World opponent roulette requested at timer '..m.result.timer)
					t:log('Roulette timer after presentation: '..m.result.timer)
				end
				t:press('KeyX',3)
				-- An input sample can interrupt a World group. Outside that
				-- group, each accelerated scene change commits its own spawns.
				t:at_boundary(world.request_mutation_boundary(),30)
				for tick=1,300 do
					step(tournament,0)
					if tournament.current~=m then break end
				end
				assert(tournament.current~=m)
				for tick=1,300 do step(tournament,0) end
			else
				t:wait_until('World championship picture',function()
					local f<const> = m.result
					return f and f.director.current_id=='champion' and f.age>=174
				end,850)
				t:capture('YOU ARE SUPER HERO')
				t:wait_until('staff roll',function()
					return m.result.director.current_id=='credits_roll' and m.result.age>=300
				end,700)
				t:capture('International Cup 94 staff')
				t:press('KeyC',4)
				t:wait_until('stadium',function() return m.result.director.current_id=='game_over' end,100)
				t:wait_until('back to cabinet',function() return tournament.current.phase==cabinet.title end,500)
			end
		end
	end,
}}
