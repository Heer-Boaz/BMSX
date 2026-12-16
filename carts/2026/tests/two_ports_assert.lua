require('tests/football_world')
local world<const> = require('cartlib/world/world')
local step<const> = require('tests/cabinet_start').step
local match<const> = require('game/match')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local controls<const> = require('game/controls')
local pk<const> = require('game/penalties')
local score<const> = require('game/score')
local kick<const> = require('game/kick')

local start<const> = function(credits,keys)
	local c<const> = world.spawn('session',{credits=credits})
	for i=1,14 do step(c,0) end
	step(c,keys)
	for t=1,2300 do
		step(c,t%60==20 and 0x1010 or 0)
		if c.current~=c then
			while c.current.tick<2 do match.advance(c.current,0) end
			return c.current
		end
	end
	error('no paid field')
end
local confirm_team<const> = function(m,side)
	-- P2's live two-flag chooser defaults to the right-hand field team.
	match.advance(m,0x1000);match.advance(m,0)
	if side==0 then match.advance(m,0x0400);match.advance(m,0) end
	match.advance(m,0x2000)
	for tick=1,29 do match.advance(m,0) end
	assert(not m.cup.pads[1].actor)
end

return {kind='unit',phase_cycles={separate_card_tallies=203212800,join_deadlines=190000000,two_members_one_team_never_share_an_actor=190000000},tests={
	switch_routes_edges_to_new_player=function()
		local field<const> = start(1,128)
		local controller<const> = field.cup.pads[0]
		local captain<const>, receiver<const> = controller.actor, field.players[3]
		field.owner = receiver
		receiver.has_ball, receiver.command = true, 55
		captain.has_ball = false
		controls.steer(field, 16, false)
		assert(controller.actor == captain and captain.command == 47 and receiver.command == 55)
		controls.steer(field, 32, true)
		assert(controller.actor == receiver and receiver.control == controller)
		assert(controller.captain == captain and not captain.control and captain.command == 63)
		assert(receiver.command == 31)
	end,
	two_coin_releases_not_held_starts=function()
		local c<const> = world.spawn('session')
		step(c,0x4040);step(c,0x4040)
		assert(c.credits==0)
		step(c,0x4000)
		assert(c.credits==1)
		for i=1,15 do step(c,0) end
		assert(c.credits==3)
		step(c,0x8080)
		assert(c.credits==1 and c.ports[0].paid and c.ports[1].paid)
		for i=1,5 do step(c,0x8080) end
		assert(c.credits==1 and c.ports[0].paid and c.ports[1].paid)
	end,
	right_coin_pays_for_both_players=function()
		local c<const> = world.spawn('session')
		step(c,0x4000)
		for i=1,15 do step(c,0) end
		step(c,0x8080)
		assert(c.ports[0].paid and c.ports[1].paid and c.credits==0)
	end,
	right_coin_at_eight_credits=function()
		local c<const> = world.spawn('session')
		for i=1,4 do step(c,0x4000);step(c,0) end
		assert(c.credits==8)
		step(c,0x4000);step(c,0)
		assert(c.credits==9)
	end,
	one_credit_simultaneous_start=function()
		local one<const> = start(1,0x8080)
		assert(one.cup.pads[0].actor and not one.cup.pads[1].actor and one.stations[1].director.current_id=='idle')
	end,
	right_hand_start=function()
		local right<const> = start(1,0x8000)
		assert(right.cup.pads[1].actor==right.players[12] and not right.cup.pads[0].actor and right.cup.side==1)
	end,
	opening_join_window=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.credits=1
		match.advance(m,0)
		match.advance(m,0x8000)
		match.advance(m,0x8000)
		assert(m.credits==1,'held Start carried into the vacant station')
		match.advance(m,0)
		match.advance(m,0x8000)
		assert(m.credits==0 and m.score.minutes==1 and m.score.seconds==30)
		match.advance(m,0)
		assert(m.score.minutes==3 and m.score.seconds==0)
	end,
	start_on_first_coin_release=function()
		local m<const> = start(1,128)
		while not m:has_tag('live_play') do match.advance(m,0) end
		match.advance(m,64)
		match.advance(m,0x8000)
		match.advance(m,0x8000)
		assert(m.credits==1 and m.score.minutes==1,'held Start spent a new credit')
		match.advance(m,0)
		match.advance(m,0x8000)
		match.advance(m,0)
		assert(m.credits==0 and m.score.minutes>=2)
	end,
	start_after_first_coin_release=function()
		local m<const> = start(1,128)
		while not m:has_tag('live_play') do match.advance(m,0) end
		match.advance(m,64)
		match.advance(m,0)
		match.advance(m,0x8000)
		match.advance(m,0)
		assert(m.credits==0 and m.score.minutes>=2)
	end,
	-- 1F514 / 1F5A2: short and long cabinets. On the World capture
	-- P2 pays after four seconds have already been spent.
	operator_match_time=function()
		for minutes=1,2 do
			local season<const> = cup.new(0x13,0,0)
			season.seconds_per_credit=minutes*60
			local m<const> = field_entry(season,6,1,3,0)
			local timer<const> = m.score
			assert(timer.minutes==minutes and timer.seconds==0)
			m.credits=1
			while not m:has_tag('live_play') do match.advance(m,0) end
			timer.minutes,timer.seconds,timer.fraction=minutes-1,56,22
			match.advance(m,0x8000)
			match.advance(m,0)
			assert(m.credits==0 and timer.minutes==2*minutes-1 and timer.seconds==56)
			m.scene:dispose()
		end
	end,
	extended_match_time=function()
		local season<const> = cup.new(0x13,0,0)
		season.seconds_per_credit=120
		season.pads[1].side=1
		local m<const> = field_entry(season,6,1,3,0)
		assert(m.score.minutes==4 and m.score.seconds==0)
		while not m:has_tag('live_play') do match.advance(m,0) end
		m.score.goals[1],m.score.minutes,m.score.seconds=1,0,0
		m.credits=1
		for i=1,168 do match.advance(m,0) end
		match.advance(m,0x8000)
		for i=1,181 do match.advance(m,0) end
		assert(not m.result and m.credits==0 and m.score.goals[1]==1)
		assert(m.score.minutes==2 and m.score.seconds==0)
		m.scene:dispose()
	end,
	late_join_clock=function()
		local m<const> = start(2,128)
		while not m:has_tag('live_play') do match.advance(m,0) end
		local timer<const> = m.score
		timer.minutes,timer.seconds,timer.fraction=1,28,22
		match.advance(m,0x8000)
		assert(m.credits==0 and timer.minutes==1 and timer.seconds==28)
		for elapsed=1,55 do
			match.advance(m,0)
			assert(timer.minutes==2 and timer.seconds==58,'first paid second ended early')
		end
		match.advance(m,0)
		assert(timer.seconds==57)
	end,
	last_tick_cannot_extend_play=function()
		local m<const> = start(2,128)
		while not m:has_tag('live_play') do match.advance(m,0) end
		m.score.minutes,m.score.seconds,m.score.fraction=0,1,0
		match.advance(m,0x8000)
		assert(m.credits==0 and m.score.minutes==0 and m.score.seconds==0)
		match.advance(m,0)
		assert(m.result and not m.cup.pads[1].actor)
	end,
	no_admission_after_zero=function()
		local m<const> = start(2,128)
		while not m:has_tag('live_play') do match.advance(m,0) end
		m.score.minutes,m.score.seconds=0,0
		match.advance(m,0x8000)
		assert(m.result and m.credits==1 and not m.cup.pads[1].actor)
	end,
	late_join_replenishes_both_sides=function()
		local m<const> = start(2,128)
		match.advance(m,0x8000)
		match.advance(m,0x0400) -- member 1 grants the joining side 240 extra
		match.advance(m,0)
		confirm_team(m,1)
		-- As in the board capture, seed stamina one turn before admission:
		-- the field consumes stamina during the confirmation hold.
		for side=0,1 do
			local first<const> = side*11+1
			m.players[first].stamina=300
			m.players[first+1].stamina=0
			m.players[first+9].stamina=219
		end
		match.advance(m,0)
		assert(m.cup.pads[1].actor)
		assert(m.players[1].stamina==300 and m.players[12].stamina==540,'keep existing surplus')
		assert(m.players[2].stamina==240 and m.players[10].stamina==240,'restore the other team')
		assert(m.players[13].stamina==480 and m.players[21].stamina==480,'add the captain bonus after recovery')
	end,
	third_button_joins_without_spending_another_coin=function()
		local m<const> = start(2,128)
		match.advance(m,0x8000)
		match.advance(m,0x4000) -- coin, not the third action
		match.advance(m,0x0400)
		match.advance(m,1<<17)
		match.advance(m,0)
		match.advance(m,1<<17)
		for tick=1,30 do match.advance(m,0) end
		local guest<const> = m.cup.pads[1]
		assert(guest.actor and guest.member==1 and guest.side==1 and m.credits==2)
	end,
	join_deadlines=function()
		local field<const> = start(2,128)
		local guest<const> = field.cup.pads[1]
		local picker<const> = field.stations[1].director
		match.advance(field,0x8000)
		match.advance(field,0x1400)
		assert(guest.member==1 and picker.current_id=='member' and field.credits==0)
		for tick=2,480 do match.advance(field,0) end
		assert(picker.current_id=='member')
		match.advance(field,0x0800)
		assert(guest.member==1 and picker.current_id=='team')
		for tick=1,479 do match.advance(field,0) end
		assert(not guest.actor)
		match.advance(field,0x1400)
		assert(guest.actor and guest.side==1 and picker.current_id=='idle')
	end,
	left_joins_a_right_hand_cup=function()
		local m<const> = start(2,0x8000)
		match.advance(m,128);match.advance(m,16);match.advance(m,0);match.advance(m,4)
		match.advance(m,0);match.advance(m,32)
		for i=1,30 do match.advance(m,0) end
		local p<const>,q<const> = m.cup.pads[0],m.cup.pads[1]
		assert(m.teams[0].count==0 and m.teams[1].count==2 and q.captain==m.players[12] and p.captain==m.players[13])
		pk.begin(m)
		assert(m.shootout.taker==p and not m.shootout.goalkeeper.penalty.controller and m.shootout.first_side==1)
		controls.leave(m,p);pk.begin(m)
		assert(m.shootout.taker==q and m.shootout.side==1 and not m.shootout.goalkeeper.penalty.controller)
	end,
	two_members_one_team_never_share_an_actor=function()
		local m<const> = start(2,128)
		match.advance(m,0x8000);confirm_team(m,0);match.advance(m,0)
		local p<const>,q<const> = m.cup.pads[0],m.cup.pads[1]
		assert(m.teams[0].count==2 and m.teams[1].count==0 and p.captain==m.players[1] and q.captain==m.players[2])
		assert(p.member==q.member and p.dye==0 and q.dye==1)
		for i=1,850 do
			match.advance(m,(i%61<30 and 8 or 1)|((i%79<37 and 4 or 34)<<8))
			assert(p.actor~=q.actor and p.actor.control==p and q.actor.control==q)
		end
	end,
	away_release_is_not_home_credit=function()
		local m<const> = start(2,0x8080)
		local p<const>,q<const> = m.cup.pads[0],m.cup.pads[1]
		local a<const> = q.actor
		m.owner=a;a.has_ball=true;m.ball.flags=0xc001;m.ball.x=0x1a10<<16
		kick.launch(m,a,0,63,0x220000);controls.assign(q,m.players[13]);score.award(m,0x1600)
		assert(m.score.goals[1]==1 and q.goals==1 and q.total==1 and p.goals==0 and m.ball.released_by==q)
	end,
	regulation_penalty_score=function()
		local m<const> = start(2,0x8080)
		local taker<const> = m.cup.pads[0]
		pk.begin(m,0)
		local attempt<const> = m.shootout
		for tick=1,400 do
			m.keys=not attempt.locked and attempt.power==104 and 0x18 or 8
			pk.advance(m)
			if attempt.resolved~=0 then break end
		end
		assert(attempt.resolved==pk.scored)
		-- World: the net takes the ball on 3383, the score changes on 3444.
		for age=0,60 do
			assert(m.score.goals[0]==0 and taker.goals==0 and taker.total==0,'early penalty credit at '..age)
			pk.advance(m)
		end
		assert(m.score.goals[0]==1 and taker.goals==1 and taker.total==1)
		while not attempt.finished do pk.advance(m) end
		assert(m.score.goals[0]==1 and m.score.goals[1]==0 and taker.goals==1 and taker.total==1)
	end,
	penalty_dive_deadline=function()
		local m<const> = start(2,0x8080)
		-- P2 drives low and high into both corners. P1 chooses the same corner
		-- on the last eligible turn, then one turn too late.
		for _,aim in ipairs({4,8,5,9}) do
			local last<const> = aim&1==0 and 7 or 5
			for age=last,last+1 do
				pk.begin(m,1)
				local p<const> = m.shootout
				for tick=1,400 do
					m.keys=aim<<8
					if not p.locked and p.power==90 then m.keys=m.keys|0x1000 end
					if p.flight_age>=age then m.keys=m.keys|(aim&12) end
					pk.advance(m)
					if p.resolved~=0 then break end
				end
				assert(p.resolved~=0 and (p.resolved==pk.scored)==(age>last),'dive '..aim..' at age '..age)
			end
		end
	end,
	keeper_can_catch_only_during_the_dive=function()
		local m<const> = start(2,0x8080)
		pk.begin(m,1)
		local kick<const>,ball<const> = m.shootout,m.ball
		local keeper<const> = kick.goalkeeper
		-- Put the ball in reach to isolate the takeoff and landing boundaries.
		ball.y,ball.vx=0x500<<16,1<<16
		m.keys=4
		for height=0,1 do
			keeper:prepare_penalty(m.cup.pads[0])
			local reaction<const> = height==0 and 6 or 4
			local takeoff<const> = height==0 and 16 or 8
			kick.target,kick.power=1+4*height,90
			for age=0,takeoff+reaction-1 do
				kick.flight_age=age
				keeper:defend_penalty(m,kick,age)
				assert(keeper.penalty.z==0 and not keeper:try_save_penalty(kick,ball))
			end
			kick.flight_age=takeoff+reaction
			keeper:defend_penalty(m,kick,kick.flight_age)
			assert(keeper.penalty.z>0)
			kick.power=112
			assert(not keeper:try_save_penalty(kick,ball))
			kick.power=90
			assert(keeper:try_save_penalty(kick,ball))
			for tick=1,48 do keeper:defend_penalty(m,kick,tick) end
			assert(keeper.penalty.z==0 and not keeper:try_save_penalty(kick,ball))
		end
	end,
	taker_and_keeper_use_different_ports=function()
		local m<const> = start(2,0x8080)
		pk.begin(m,1)
		local p<const> = m.shootout
		local defender<const> = m.teams[0].goalkeeper
		local field_x<const>,field_y<const>,field_facing<const> = defender.fx,defender.fy,defender.facing
		assert(p.goalkeeper==defender and defender==m.players[11])
		assert(p.taker==m.cup.pads[1] and p.goalkeeper.penalty.controller==m.cup.pads[0])
		m.keys=(1<<16)|0x4000 -- P1 action and P2 coin must not lock P2 power
		for i=1,229 do pk.advance(m) end -- includes the regulation-only 45-tick transition
		assert(not p.locked and p.power>0)
		m.keys=1<<17;pk.advance(m)
		assert(p.locked and p.power==24)
		for i=231,299 do
			m.keys=i==272 and (4<<8) or (8<<8)
			pk.advance(m)
			if i==271 then assert(p.flight_age<0) end
			if i==272 then assert(p.flight_age==1 and p.power==24 and p.target==1) end
			if p.flight_age>=12 then break end
		end
		assert(p.target==1 and p.goalkeeper.penalty.dive_direction<0)
		m.keys=4;pk.advance(m);assert(p.goalkeeper.penalty.dive_direction==2)
		for tick=301,330 do pk.advance(m) end
		assert(defender.penalty.x~=0x200<<16 and defender.fx==field_x and defender.fy==field_y and defender.facing==field_facing)
		pk.begin(m,0);assert(m.shootout.goalkeeper==m.teams[1].goalkeeper and m.shootout.goalkeeper==m.players[22])
		assert(m.shootout.taker==m.cup.pads[0] and m.shootout.goalkeeper.penalty.controller==m.cup.pads[1])
	end,
	-- 207F2 / 1AF38: the CPU returns to its own two bookings after
	-- P1 takes over, gets booked and then leaves P2 to pay for extra time.
	separate_card_tallies=function()
		local m<const> = field_entry(cup.new(19,0,1),6,1,3,0)
		for i=1,250 do m:advance(0) end
		m.teams[0].fouls=2
		controls.attach(m,m.cup.pads[0],0)
		m:award_foul(m.players[3],m.players[14],0)
		for i=1,200 do
			m:advance(0)
			if m.score.caption==11 then break end
		end
		assert(m.score.caption==11,'the first human foul is yellow')
		for i=1,1600 do
			m:advance(0)
			if m:has_tag('live_play') then break end
		end
		assert(m:has_tag('live_play'))
		m.score.goals[1],m.score.minutes,m.score.seconds,m.credits=1,0,0,1
		for i=1,168 do m:advance(0) end
		m:advance(0x8000)
		for i=1,181 do m:advance(0) end
		assert(not m.result and m.teams[0].count==0)
		m:award_foul(m.players[4],m.players[15],0)
		for i=1,200 do
			m:advance(0)
			if m.score.caption==12 then break end
		end
		assert(m.score.caption==12,'the third CPU foul is red')
		m.scene:dispose()
	end,
	second_seat_can_pay_during_acceptance=function()
		local m<const> = start(2,0x8080)
		while m.tick<300 do match.advance(m,0) end
		m.score.goals[0],m.score.minutes,m.score.seconds=1,0,0
		local x<const>,y<const> = m.ball.x,m.ball.y
		for i=1,168 do match.advance(m,0) end
		match.advance(m,0x4040)
		match.advance(m,0x80)
		match.advance(m,0)
		assert(m.credits==2 and m.result.director.current_id=='accepted')
		match.advance(m,0x80)
		assert(m.credits==2)
		match.advance(m,0x8000)
		assert(m.credits==1)
		for i=1,177 do match.advance(m,0) end
		assert(m.result and m.ball.x==x and m.ball.y==y)
		match.advance(m,0)
		assert(not m.result and m.teams[0].count==1 and m.teams[1].count==1)
		assert(m.ball.x==x and m.ball.y==y and m.score.goals[0]==1)
		assert(m.score.minutes==3 and m.score.seconds==0 and m.score.fraction==54)
		m.score.minutes=0
		match.advance(m,0)
		assert(m.result.director.current_id=='time_up')
	end,
	away_port_pays_to_extend_a_versus_game=function()
		local m<const> = start(2,0x8080)
		while m.tick<300 do match.advance(m,0) end
		local tired<const>,fresh<const> = m.players[2],m.players[13]
		-- As in the board fixture, extend a third-round field with P2
		-- alone. The computer taking over P1 gains one unit of pace.
		m.round=3
		local pace<const>,home_pace<const> = fresh.walk,tired.walk
		tired:spend_stamina(tired.stamina)
		fresh.stamina=600
		m.score.goals[1]=1;m.score.minutes=0;m.score.seconds=0
		match.advance(m,0)
		for i=1,167 do match.advance(m,0) end
		assert(m.result.director.current_id=='offer')
		match.advance(m,0x4000);match.advance(m,0x8000)
		-- C7C to D30: the watch takes the payment one turn before
		-- acceptance, then the original pitch resumes after 180 ticks.
		for i=1,180 do match.advance(m,0) end
		assert(m.result)
		match.advance(m,0)
		assert(tired.stamina==240 and tired.face~='exhausted' and tired.walk==home_pace+1)
		assert(fresh.stamina==240 and fresh.walk==pace)
		assert(not m.result and m.credits==1 and m.score.goals[1]==1)
		assert(m.score.minutes==1 and m.teams[0].count==0 and m.teams[1].count==1 and m.cup.side==1)
	end,
}}
