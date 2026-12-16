require('tests/football_world')
local playing<const> = require('tests/cabinet_start').playing
local step<const> = require('tests/cabinet_start').step
local field_entry<const> = require('tests/field_entry').players
local formats<const> = require('rules/tournament')
local cup<const> = require('game/cup')
local match<const> = require('game/match')

-- MAME 2.2O at 20092. Clock/score and RNG are input observations,
-- not prescribed teams, cursors, results, formations or next scenes.
rodata entry: u16[] = {0x409,0xac63,0xc7d9,0x02c9,0x940b,0xa51e}
rodata commits: u16[] = {0x101,0xe3,0xf7,0x109,0xfd,0xdf}
rodata opponents: u8[] = {0x1e,0,0x23,0x0c,0x16,0x0b}
rodata shades: u8[] = {1,0,1,2,1,2}

local full_time<const> = function(m,home,away)
	m.score.minutes=0;m.score.seconds=0;m.score.goals[0],m.score.goals[1]=home,away
	match.advance(m,0)
end

-- Seven real field entries in one fixture; reserve six post-win midfield windows.
return {kind='unit',phase_cycles={six_arcade_routers_build_seven_different_fields=406425600,credits_end_without_input_and_return_unspent_coins=406425600},tests={
	winner_stays_on_either_side=function()
		for winner=0,1 do
			local season<const> = cup.new(0x13,0,0)
			season.winner_stays=true
			season.pads[1].side,season.pads[1].member=1,7
			local m<const> = field_entry(season,0x0b,1,3,0)
			local country<const> = m.teams[winner].id
			local session<const> = playing(m)
			full_time(m,1-winner,winner)
			for i=1,131 do step(session,0) end
			local panels<const> = m.result.panels
			assert(#panels==2 and panels[winner+1].expression=='win' and panels[2-winner].expression=='loss')
			for i=1,1500 do
				step(session,0)
				if session.current~=m then break end
			end
			local next<const> = session.current
			assert(next~=m and next.round==2 and next.credits==0)
			assert(next.teams[winner].id==country and next.teams[winner].count==1)
			assert(next.teams[1-winner].count==0 and next.score.minutes==1 and next.score.seconds==30)
			assert(season.pads[winner].actor.side==winner and not season.pads[1-winner].actor)
			next.scene:dispose()
		end
	end,
	winner_stays_draw_still_requires_payment=function()
		local season<const> = cup.new(0x13,0,0)
		season.winner_stays=true
		season.pads[1].side=1
		local m<const> = field_entry(season,0x0b,1,3,0)
		full_time(m,1,1)
		for i=1,167 do match.advance(m,0) end
		assert(m.result.watch_on and m.result.sign and m.credits==0)
		assert(season.pads[0].actor and season.pads[1].actor)
		m.scene:dispose()
	end,
	round_handoff_keeps_coin_edge_and_wrapped_clock=function()
		local first<const> = field_entry(cup.new(0x13,0,0),6,1,29,0)
		first.rng, first.field_clock = entry[0], 0xff00
		local session<const> = playing(first)
		full_time(first,11,0)
		for tick=1,480 do step(session,0) end
		for tick=1,commits[0]+80 do step(session,tick==103 and 16 or 0) end
		assert(session.current==first)
		-- Coin closes on the final reveal turn and stays held into the intro.
		step(session,64)
		local second<const> = session.current
		assert(second~=first and second.difficulty==32 and second.turf==1)
		assert(second.tick==-69 and second.field_clock==0x278 and second.credits==0)
		step(session,64)
		assert(second.credits==0)
		step(session,0)
		assert(second.credits==1)
		step(session,64);step(session,0)
		assert(second.credits==2)
	end,
	short_cup_draws_once_then_awards_the_title=function()
		local season<const> = cup.new(0x13,0,0,formats.format(2))
		local first<const> = field_entry(season,6,1,3,0)
		assert(not first.is_final)
		first.rng=entry[0]
		full_time(first,1,0)
		for i=1,480 do match.advance(first,0) end
		assert(season.progression:get('round')==2 and not season.progression:get('champion'))
		local session<const> = playing(first)
		for i=1,commits[0]+81 do step(session,i==103 and 16 or 0) end
		local final<const> = session.current
		assert(final.is_final and final.round==2 and final.teams[1].id==opponents[0])
		for i=1,400 do match.advance(final,0) end
		full_time(final,1,0)
		for i=1,480 do match.advance(final,0) end
		assert(season.progression:get('champion') and not final.result.deck)
	end,
	single_match_cup_skips_the_draw=function()
		local season<const> = cup.new(0x13,0,0,formats.format(1))
		local final<const> = field_entry(season,6,1,3,0)
		assert(final.is_final)
		full_time(final,1,0)
		for i=1,480 do match.advance(final,0) end
		assert(season.progression:get('champion') and not final.result.deck)
	end,
	one_or_two_paid_members_publish_their_own_card=function()
		for n=1,2 do
			local c<const> = cup.new(0x0b,7,1)
			if n==2 then c.pads[0].side=1;c.pads[0].member=0 end -- co-op on the away side
			local m<const> = field_entry(c,0x13,2,6,0)
			c.pads[1].total=13;c.pads[1].goals=1
			full_time(m,0,1)
			for i=1,131 do match.advance(m,0) end
			local f<const> = m.result
			assert(f.director.current_id=='qualified' and #f.panels==n)
			local last<const> = f.panels[n].pad
			assert(last==c.pads[1] and last.total==13 and last.goals==1)
			for i=1,348+10*(n-1) do match.advance(m,0) end
			assert(f.director.current_id=='qualified')
			match.advance(m,0)
			assert(f.director.current_id=='opponent_select' and last.side==1 and last.total==13)
			m.scene:dispose()
		end
	end,
	six_arcade_routers_build_seven_different_fields=function()
		local m=field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.credits=2;m.cup.pads[0].total=4
		local session<const> = playing(m)
		for i=0,5 do
			-- Finish any foul or special move before injecting the observed whistle.
			while m:has_tag('defer_whistle') do match.advance(m,0) end
			m.rng=entry[i];full_time(m,1,0)
			for t=1,480 do match.advance(m,0) end
			local f<const> = m.result
			assert(f.director.current_id=='opponent_select' and not f.deck)
			for t=1,commits[i]+81 do
				step(session,t==103+3*i and 16 or 0)
				if t==36 then
					assert(f.timer==704 and f.cursor==0)
					local seen={}
					for j=0,15 do assert(not seen[f.deck[j]] and not m.cup.excluded[f.deck[j]]);seen[f.deck[j]]=true end
				end
				if i==0 then
					if t==103 or t==104 then assert(f.timer==637 and f.cursor==1) end
					if t==105 then assert(f.cursor==2 and f.marker==1) end
					if t==106 then assert(f.cursor==2 and f.marker==2) end
					-- The longest coast passes three flags before landing.
					if t==133 then assert(f.cursor==5 and f.marker==4) end
					if t==149 then assert(f.cursor==6 and f.marker==5) end
					if t==165 then assert(f.cursor==7 and f.marker==6) end
					if t==181 then assert(f.cursor==8 and f.marker==7 and not f.next_team) end
					if t==182 then assert(f.cursor==8 and f.marker==8) end
				end
				if t==commits[i] then assert(f.next_team==opponents[i],'20356 round '..m.round) end
				if session.current ~= m then
					local next<const> = session.current
					assert(t==commits[i]+81 and next.round==m.round+1 and next.cup==m.cup)
					assert(next.credits==2 and next.cup.pads[0].total==4 and next.score.goals[0]==0)
					m=next
				end
			end
			assert(m.teams[1].id==opponents[i] and m.turf==shades[i] and m.difficulty==6+i*3)
			-- No setup snapshot: the original formation runs in, takes the
			-- kickoff and plays on the new opponent's own role/lane records.
			for t=1,400 do match.advance(m,0) end
			assert(m.owner and m.score.seconds<30)
		end
		full_time(m,1,0)
		for t=1,480 do match.advance(m,0) end
		assert(m.cup.progression:get('round')==7 and m.cup.progression:get('champion') and not m.result.deck)
		for t=1,338 do match.advance(m,0) end
		assert(m.result.director.current_id=='credits_roll')
	end,
	p2_champion_owns_the_staff_skip=function()
		local m<const> = field_entry(cup.new(0x0b,7,1),0x13,7,21,2)
		full_time(m,0,1)
		for i=1,480+338 do match.advance(m,0) end
		assert(m.result.director.current_id=='credits_roll')
		for i=1,270 do
			local keys=0
			if i==212 then keys=16<<8 elseif i==230 then keys=16 elseif i==250 then keys=1<<17 end
			match.advance(m,keys)
		end
		-- 27220 ignores P2 before the task launches, and P1 is no
		-- participating member. Only P2's second edge starts this exit.
		for i=271,314 do match.advance(m,0) end
		assert(m.result.director.current_id=='credits_roll')
		match.advance(m,0)
		assert(m.result.director.current_id=='game_over')
	end,
	credits_end_without_input_and_return_unspent_coins=function()
		local m=field_entry(cup.new(0x13,0,0),0xb,7,21,2)
		local director<const> = playing(m)
		m.credits=2;m.rng=0x2a2f
		full_time(m,1,0)
		for t=1,480+338 do step(director,0) end
		assert(m.result.ending==3 and m.result.director.current_id=='credits_roll')
		local presented=false
		for t=1,5809 do
			step(director,0)
			if m.result.publisher then presented=true end
			if t==5808 then assert(m.result.director.current_id=='credits_roll') end
		end
		assert(presented and m.result.director.current_id=='game_over')
		for t=1,368 do step(director,0);assert(director.current==m) end
		step(director,0);m=director.current
		assert(m==director and not m.selection and m.credits==2)
	end,
	teammates_share_the_stop_buttons=function()
		local season<const> = cup.new(0x13,0,0)
		season.pads[1].side=0
		local m<const> = field_entry(season,6,1,3,0)
		full_time(m,1,0)
		-- World 3982–3998: P1 holds A before the wheel opens. P2
		-- adds A at 697, then presses B at 691 to brake on flag 6.
		for i=1,490+36+5 do match.advance(m,16) end
		local draw<const> = m.result
		assert(draw.timer==699 and draw.cursor==2)
		for tick=1,8 do
			match.advance(m,tick==1 and 16 or (tick<8 and 0x1010 or 0x3010))
		end
		assert(draw.timer==691 and draw.cursor==6)
		for tick=1,8 do match.advance(m,0x3010) end
		assert(draw.timer==691 and draw.cursor==8)
	end,
	only_the_participating_second_seat_can_stop_the_draw=function()
		local m<const> = field_entry(cup.new(0x0b,7,1),0x13,1,3,0)
		full_time(m,0,1)
		for tick=1,480+36 do match.advance(m,0) end
		local draw<const> = m.result
		assert(draw.timer==704 and draw.cursor==0)
		match.advance(m,16)
		match.advance(m,0)
		assert(draw.timer==702 and draw.cursor==1 and draw.marker==0)
		match.advance(m,0)
		match.advance(m,1<<17)
		assert(draw.timer==700 and draw.cursor==1 and draw.marker==1)
		-- The stop landed midway through a two-turn step. Finish that
		-- step before holding the following flags for four and eight turns.
		for tick=1,13 do
			match.advance(m,0)
			local flag<const> = tick<5 and 2 or (tick<13 and 3 or 4)
			assert(draw.timer==700 and draw.cursor==flag)
		end
	end,
	roulette_times_out_without_player_and_continue_keeps_country=function()
		local m=field_entry(cup.new(0x13,0,0),0x1e,2,8,1)
		full_time(m,2,0)
		for t=1,480+36+703 do match.advance(m,0) end
		assert(m.result.director.current_id=='opponent_select' and m.result.timer==1)
		match.advance(m,0);assert(m.result.timer==0)
		local session<const> = playing(m)
		for t=1,280 do
			step(session,0)
			if session.current ~= m then break end
		end
		m=nil -- the completed field is no longer part of the retry
		local replacement<const> = session.current
		assert(replacement.round==3 and replacement.difficulty==12 and replacement.teams[1].id~=0x1e)
		local original<const> = replacement.teams[1].id
		full_time(replacement,0,3)
		for t=1,165 do match.advance(replacement,0) end
		match.advance(replacement,64);match.advance(replacement,128)
		local retry_rng<const> = replacement.rng
		for t=1,200 do
			step(session,0)
			if session.current ~= replacement then
				local next<const> = session.current
				assert(next.cup==replacement.cup and next.round==3 and next.teams[1].id==original)
				assert(next.difficulty==8 and next.turf==replacement.turf and next.credits==0 and next.rng==retry_rng)
				return
			end
		end
		error('paid continue never resumed')
	end,
}}
