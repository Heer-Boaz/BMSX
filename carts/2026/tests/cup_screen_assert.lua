local step<const> = require('tests/cabinet_start').step
local start<const> = require('tests/cabinet_start').start
local world<const> = require('cartlib/world/world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local playing<const> = require('tests/cabinet_start').playing

return {kind='integration',phase_cycles={single_paid_cup_to_championship=406425600},tests={
	single_paid_cup_to_championship=function(t)
		start(t,true)
		local played={[tournament.current.cup.country]=true}
		for round=1,7 do
			t:wait_until('live kickoff',function() return tournament.current:has_tag('live_play') and tournament.current.tick>248 end,520)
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
			local progress<const> = m.cup.progression
			repeat step(tournament,0) until progress:get('round')~=round or progress:get('champion')
			if round~=7 then
				-- The 15 -> 0 hand-off lasts one gameplay tick, not one
				-- presentation. Observe it at a committed world boundary even
				-- when the GPU presents less often than the cabinet advances.
				local f<const> = m.result
				t:wait_until('opponent roulette',function()
					return f.timer and f.timer<=640
				end,700)
				if round==1 then
					while f.cursor~=0 or f.marker~=15 do
						t:at_boundary(world.request_mutation_boundary(),30)
						assert(f.timer>0)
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
					return progress:get('champion') and f.age>=174
				end,850)
				t:capture('YOU ARE SUPER HERO')
				t:wait_until('champion palette rising',function() return m.result.age>=284 end,140)
				t:capture('hero lettering and team fading together')
				t:wait_until('field returning',function()
					return m.result.ending and m.result.age>=80
				end,180)
				t:capture('ceremony through the white fade')
				t:wait_until('staff roll',function()
					return m.result.director.current_id=='credits_roll' and m.result.age>=300
				end,700)
				t:capture('International Cup 94 staff')
				t:press('KeyC',4)
				t:wait_until('stadium',function() return m.result.director.current_id=='game_over' end,100)
				t:wait_until('back to cabinet',function() return tournament.current==tournament and tournament.credits==0 and not tournament.selection end,500)
			end
		end
	end,
	shared_roulette=function(t)
		t:wait_until('world started',function() return tournament~=nil end,100)
		local season<const> = cup.new(0x13,0,0)
		season.pads[1].side=0
		local m<const> = field(season,6,1,3,0,t)
		playing(m,t)
		m.score.minutes,m.score.seconds,m.score.goals[0]=0,0,1
		repeat step(tournament,0) until season.progression:get('round')==2
		t:down('KeyZ')
		t:wait_until('shared draw',function() return m.result.timer and m.result.timer<=698 end,90)
		t:down('KeyR')
		t:capture('cooperative draw with both C buttons held')
		t:wait_until('same button keeps spinning',function() return m.result.timer<=680 end,40)
		t:press('KeyG',4)
		t:up('KeyR');t:up('KeyZ')
		t:wait_until('new button selects the next team',function() return m.result.next_team~=nil end,170)
		local opponent<const> = m.result.next_team
		assert(opponent~=season.country)
		t:wait_until('roulette zoom',function() return m.result.age>=31 end,40)
		t:capture('opponent board zoom and countdown')
		t:wait_until('roulette cleared',function() return m.result.age>=66 end,42)
		t:capture('result photograph fading without flags')
		t:wait_until('next round',function()
			local next<const> = tournament.current
			return next and next.active and next.round==2
		end,30)
		assert(tournament.current.teams[1].id==opponent)
	end,
}}
