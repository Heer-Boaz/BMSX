require('tests/football_world')
local world<const> = require('cartlib/world/world')
local step<const> = require('tests/cabinet_start').step

-- Same relative switch edges as capture_selection.lua, starting the clock
-- on the first paid Start. Nothing writes the RNG, timer, teams or score.
local run<const> = function(t,route,buttons)
	local m=world.spawn('session')
	step(m,64);step(m,0)
	if route==2 or route==3 or route==4 or route==5 or route==7 then step(m,0x4000);step(m,0) end
	for i=1,14 do step(m,0) end
	local keys=128
	if route==2 or route==3 then keys=0x8080 elseif route==5 then keys=0x8000 end
	step(m,keys)
	assert(m.ports[0].paid or m.ports[1].paid)
	for tick=1,2600 do
		keys=0
		if (route==4 and tick==210) or (route==7 and tick==5) then keys=0x8000 end
		if route==4 and (tick==240 or tick==260) then keys=8 end
		if route==3 and tick==240 then keys=0x0800 end
		if route~=6 and tick==500 then keys=buttons or 0x1010 end
		if route==3 and tick>=740 and tick<=796 and (tick-740)%14==0 then keys=0x0400 end
		if route==4 then
			if tick==740 or tick==760 then keys=2 elseif tick==780 or tick==800 then keys=8 end
		end
		if route==2 or route==3 or route==4 or route==5 or route==7 then
			if tick==880 then keys=buttons or 0x1010 end
		elseif route~=6 then
			if tick==800 or tick==1100 then keys=buttons or 0x1010 end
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
	paid_start_edge=function()
		for _,first in ipairs({12,15}) do
			for delay=first-1,first do
				local c<const> = world.spawn('session')
				for turn=1,(first==12 and 90 or 300) do step(c,0) end
				step(c,64);step(c,0)
				for turn=1,delay-1 do step(c,0) end
				step(c,128)
				if delay<first then
					step(c,128)
					assert(c.credits==1 and not c.selection)
					step(c,0);step(c,128)
				end
				assert(c.credits==0 and c.ports[0].paid)
			end
		end
	end,
	zoom_reader_handoff=function()
		-- World: Start 1 on 1302. Task 8 accepts through 1365;
		-- the vacant station takes its first Start on 1370.
		for delay=63,68 do
			local c<const> = world.spawn('session',{credits=2})
			for turn=1,14 do step(c,0) end
			step(c,128)
			for turn=1,delay-1 do step(c,0) end
			step(c,0x8000)
			for turn=1,6 do step(c,0x8000) end
			if delay>63 and delay<68 then
				assert(c.credits==1 and not c.ports[1].paid)
				step(c,0);step(c,0x8000)
			end
			assert(c.credits==0 and c.ports[0].paid and c.ports[1].paid)
		end
	end,
	coin_during_member_selection=function()
		for delay=0,1 do
			local c<const> = world.spawn('session',{credits=1})
			for turn=1,14 do step(c,0) end
			step(c,128)
			for turn=1,209 do step(c,0) end
			for turn=1,4 do step(c,0x4000) end
			if delay==1 then step(c,0) end
			step(c,0x8000)
			if delay==0 then
				step(c,0x8000)
				assert(c.credits==2 and not c.ports[1].paid)
				step(c,0);step(c,0x8000)
			end
			assert(c.credits==1 and c.ports[1].paid and c.timer==702)
		end
	end,
	member_entry_deadline=function()
		-- No confirmation: the last Start is accepted on 2071, not
		-- during the automatic captain animation that follows it.
		for delay=769,770 do
			local c<const> = world.spawn('session',{credits=2})
			for turn=1,14 do step(c,0) end
			step(c,128)
			for turn=1,delay-1 do step(c,0) end
			step(c,0x8000)
			if delay==769 then
				assert(c.ports[1].paid and c.credits==0)
			else
				assert(not c.ports[1].paid and c.credits==1)
			end
		end
	end,
	independent_cursor_and_confirmation_turns=function()
		local session<const> = world.spawn('session',{credits=2})
		for turn=1,14 do step(session,0) end
		step(session,0x8080)
		for turn=1,66 do step(session,0) end
		assert(session.director.current_id=='members')
		local left<const>,right<const> = session.ports[0],session.ports[1]
		for turn=1,14 do step(session,0) end
		-- P1 wraps left as P2 confirms the last member (three flares).
		step(session,(1<<17)|4)
		assert(left.cursor==7 and left.cursor_x==36 and right.member==7)
		assert(right.bursts[0].until_tick==0)
		step(session,16)
		local first<const> = right.bursts[0]
		assert(first.x==296 and first.y==173 and first.until_tick==session.tick+39)
		assert(left.member==-1 and left.cursor_x==28)
		for turn=2,6 do step(session,0) end
		assert(left.cursor_x==272)
		step(session,16)
		assert(left.member==7 and left.dye==1 and right.dye==0)
		for turn=8,33 do step(session,0) end
		local second<const> = right.bursts[1]
		assert(first.until_tick>session.tick and second.x==278 and second.y==173)
		for turn=34,65 do step(session,0) end
		assert(first.x==286 and first.y==188 and second.until_tick>session.tick)
		for turn=66,114 do step(session,0) end
		assert(session.director.current_id=='change_board')
		for turn=1,112 do step(session,0) end
		assert(session.director.current_id=='countries')
		for turn=1,16 do step(session,0) end
		step(session,(1<<17)|8)
		assert(left.cursor_x==92 and left.moving and right.country==11 and right.flash==21)
		for turn=1,6 do step(session,0) end
		assert(left.cursor_x==112 and not left.moving)
		step(session,16)
		assert(left.country==-1)
		step(session,0);step(session,0);step(session,16)
		assert(left.country==35 and left.flash==21 and right.flash==11)
		for turn=1,21 do step(session,0) end
		assert(session.director.current_id=='countries' and left.flash==0)
		step(session,0)
		assert(session.director.current_id=='hold_teams')
	end,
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
	third_button_versus=function(t)
		local m<const> = run(t,2,3<<16)
		assert(m.teams[0].id==19 and m.teams[1].id==11 and m.cup.pads[1].member==7)
		assert(m.teams[0].count==1 and m.teams[1].count==1 and m.score.minutes==3)
	end,
	same_member_same_flag=function(t)
		local m<const> = run(t,3)
		assert(m.cup.pads[0].member==0 and m.cup.pads[1].member==0 and m.cup.pads[1].dye==1)
		assert(m.cup.pads[1].actor~=m.cup.pads[0].actor and m.teams[0].count==2 and m.teams[1].id==21 and m.rng==0xda5d)
	end,
	second_credit_on_member_screen=function(t)
		local m<const> = run(t,4)
		assert(m.teams[0].id==16 and m.teams[1].id==11 and m.cup.pads[0].member==2 and m.rng==0x6ef9 and m.credits==1)
	end,
	second_start_during_zoom=function(t)
		local m<const> = run(t,7)
		assert(m.teams[0].id==19 and m.teams[1].id==11 and m.cup.pads[1].member==7 and m.rng==0x6ef9 and m.credits==1)
	end,
	right_starts_alone=function(t)
		local m<const> = run(t,5)
		assert(m.cup.side==1 and m.cup.country==11 and m.cup.pads[1].member==7 and m.credits==2 and m.teams[0].id==4 and m.rng==0xde84)
	end,
	both_countdowns_without_input=function(t)
		local m<const> = run(t,6)
		assert(m.teams[0].id==19 and m.teams[1].id==4 and m.rng==0xde84 and m.teams[0].count==1 and m.credits==0)
	end,
}}
