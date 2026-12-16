require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local controls<const> = require('game/controls')
local kick<const> = require('game/kick')
local possession<const> = require('services/possession')
local flags<const> = require('rules/ball_flags')
local orders<const> = require('game/orders')
local actions<const> = require('rules/special_menu')
local cabinet<const> = require('tests/cabinet_start')
local special<const> = 1<<16

local board<const> = function(credits,versus)
	local season<const> = cup.new(0x13,0,0)
	season.special_menu=true
	if versus then
		controls.admit(season.pads[1])
		season.pads[1].side,season.pads[1].member=1,7
	end
	local match<const> = field(season,6,1,3,0)
	local pad<const> = season.pads[0]
	match.credits=credits
	for i=1,credits do match:advance(128);match:advance(0) end
	for i=1,130 do
		if match.stations[0]:has_tag('choosing_order') then break end
		match:advance(0)
	end
	assert(match.stations[0]:has_tag('choosing_order'))
	return match,pad
end

local choose<const> = function(row,credits)
	local match<const>,pad<const> = board(credits,false)
	for i=0,row do match:advance(2);match:advance(0) end
	match:advance(special)
	assert(not match.stations[0]:has_tag('choosing_order'))
	assert(match.credits==0 and pad.points==(credits==0 and 2 or credits==1 and 5 or 9))
	while not match:has_tag('live_play') do match:advance(0) end
	match:advance(0)
	return match,pad
end

local shoot<const> = function(row,credits,intercept,delay)
	local match<const>,pad<const> = choose(row,credits)
	if delay then match:advance(0) end
	local passer<const>,runner<const> = pad.actor,match.players[3]
	passer.x,passer.y,passer.facing,passer.target=0x800,0xe00,128,128
	runner.x,runner.y=-0x280,0xe00
	match.ball.x,match.ball.y=passer.x<<16,passer.y<<16
	local balance<const> = pad.points
	match:advance(special)
	for i=1,36 do match:advance(0) end
	assert(pad.points==balance and not match:has_tag('shot_cutaway'),'the setup pass is still in play')
	if intercept then
		possession.claim(match,match.players[12])
		match:advance(0)
		assert(pad.points==balance and not match:has_tag('shot_cutaway'),'an intercepted pass costs nothing')
		match.scene:dispose()
		return
	end
	local overhead<const> = row==actions.super and (match.field_clock+match.tick)&1~=0
	match:advance(0)
	assert(pad.points==(credits==1 and 1 or 3) and match:has_tag('shot_cutaway'))
	local deadline<const> = match.tick+380
	while match:has_tag('shot_cutaway') do
		assert(match.tick<deadline)
		match:advance(0)
	end
	assert(match.owner==runner and match.ball.speed==64)
	assert(match.ball.flags&flags.power_mask==(row==actions.hyper and flags.power_mask or flags.powered))
	assert(match.ball.z//65536==(overhead and 0x60 or 0x120),'launch height follows the clock at the end of the pass')
	match.scene:dispose()
end

-- World 2660–2662: a guard takes his flank, then the marked opponent
-- moves before the next decision. Keep other opponents out of the duel.
local guard_contact<const> = function(distance,delivery)
	local match<const>, pad<const> = choose(actions.guard,0)
	match:advance(special)
	local leader<const>, guard<const>, opponent<const> = pad.actor, match.players[10], match.players[12]
	leader.x,leader.y,leader.target=64,3688,136
	guard.x,guard.y,guard.facing=-233,3391,120
	for i=12,21 do match.players[i].x=0x1400 end
	opponent.x,opponent.y,opponent.facing=-546,3391,16
	guard.mark,guard.mark_dist=opponent,95000
	orders.poll(match,0,0,0)
	leader.x,leader.target=39,128
	guard:update(match,0)
	local start<const> = guard.x
	opponent.x,opponent.y=start-distance,guard.y
	orders.poll(match,0,0,0)
	leader.x=14
	guard:update(match,1)
	if distance==100 then
		assert(opponent.held_by==guard,'close guard grabs the opponent')
		-- World 2677/2704: the throw and landing are judged separately.
		local referee<const> = match.referee
		referee.busy,referee.facing=false,0
		referee.x,referee.y=(guard.x-300)<<16,guard.y<<16
		guard.screen_x,guard.screen_y=0,96
		if delivery=='pass' then
			kick.pass_to(match,leader,-0xa00,leader.y,35)
		elseif delivery=='shot' then
			kick.shoot(match,leader,128,false)
		end
		for i=2,42 do
			orders.poll(match,0,0,0)
			guard:update(match,i)
			opponent:update(match,i)
			assert(match:has_tag('live_play'),'the referee whistled during the protected throw')
		end
		assert(opponent.draw_z>0)
		guard:update(match,43)
		opponent:update(match,43)
		if delivery=='pass' then
			assert(match.set_piece and match.set_piece.offender==guard,'the landing after a pass is a foul')
		else
			assert(match:has_tag('live_play'),'the active guard remains exempt at landing')
		end
	elseif distance==768 then
		assert(guard.x==start-20,'guard starts a sideways kick at the limit')
	else
		assert(guard.x==start-32 and guard.y==3397,'guard stays alongside the carrier beyond reach')
	end
	match.scene:dispose()
end

-- Factory cabinet without the points board. Pulse C, release, then
-- press it again either standing still or with the last stamina spent.
local burst<const> = function(exhaust)
	local match<const> = field(cup.new(19,0,0),6,1,3,0)
	for tick=0x94e,2659 do match:advance(0) end
	local runner<const> = match.players[1]
	match:advance(8)
	match:advance(0)
	if exhaust then runner.stamina=2 end
	match:advance(special|8)
	match:advance(8)
	local x<const>,stamina<const> = runner.x,runner.stamina
	match:advance(exhaust and special|8 or special)
	assert(runner.stamina==stamina,'no second charge without direction or stamina')
	if exhaust then
		assert(stamina==0 and runner.x==x-29,'the last sprint keeps its pace on a fresh press')
	else
		assert(runner.x==x)
		match:advance(8)
		assert(runner.x==x-30,'a neutral press preserves the remaining sprint')
	end
	match.scene:dispose()
end

return {kind='unit',tests={
	lineup_suspends_purchases=function()
		local season<const> = cup.new(19,0,0)
		season.special_menu=true
		local m<const> = field(season,6,1,3,0)
		m.credits=1
		for i=1,84 do m:advance(0) end
		m:advance(128)
		assert(m.credits==1 and season.pads[0].points==2)
		for i=1,79 do m:advance(0) end
		m:advance(128)
		assert(m.credits==0 and season.pads[0].points==5)
		m.scene:dispose()
	end,
	winner_keeps_units=function()
		local m<const>,home<const> = board(0,true)
		m.cup.winner_stays=true
		local away<const> = m.cup.pads[1]
		m.credits=1
		m:advance(0x8080)
		assert(home.points==2 and away.points==5 and m.credits==0)
		m:advance(special | (special<<1))
		while not m:has_tag('live_play') do m:advance(0) end
		m.score.minutes,m.score.seconds,m.score.goals[1]=0,0,1
		local session<const> = cabinet.playing(m)
		for i=1,1650 do
			cabinet.step(session,0)
			if session.current~=m then break end
		end
		local next<const> = session.current
		assert(next.round==2 and away.points==5 and home.points==0)
		while next.tick<0 do next:advance(0) end
		next.credits=1
		next:advance(0x8000)
		assert(away.points==9 and next.credits==0)
		next.scene:dispose()
	end,
	continue_renews_first_purchase=function()
		local m<const>,pad<const> = board(2,true)
		m:advance(special | (special<<1))
		while not m:has_tag('live_play') do m:advance(0) end
		m.score.minutes,m.score.seconds,m.score.goals[0]=0,0,1
		m.credits=2
		for i=1,168 do m:advance(0) end
		m:advance(128)
		for i=1,181 do m:advance(0) end
		assert(not m.result and pad.points==11 and m.credits==1)
		m:advance(128)
		assert(pad.points==14 and m.credits==0)
		m.scene:dispose()
	end,
	return_after_extension=function()
		local m<const>,home<const> = board(0,true)
		local away<const> = m.cup.pads[1]
		local member<const>,country<const> = away.member,m.teams[1].id
		m.credits=3
		m:advance(0x8002)
		m:advance(0)
		m:advance(0x8000)
		m:advance(special | (special<<1))
		while not m:has_tag('live_play') do m:advance(0) end
		m:advance(0)
		m:advance(special | 8)
		assert(home.points==1 and away.points==9)
		m.score.minutes,m.score.seconds,m.score.goals[1]=0,0,1
		for i=1,168 do m:advance(0) end
		m:advance(0x8080)
		for i=1,181 do m:advance(0) end
		assert(home.actor and not away.actor and home.points==3 and m.credits==0)
		m:advance(special|8)
		assert(home.actor.boost==0,'the old sprint cannot restart')
		m:advance(0x40)
		m:advance(0)
		m:advance(0x8000)
		assert(m.credits==0 and not away.actor)
		m:advance(0)
		assert(away.actor.side==1 and away.member==member and m.teams[1].id==country)
		assert(away.points==11 and m.score.minutes==3 and m.score.seconds==0)
		m.scene:dispose()
	end,
	join_during_choice=function()
		local match<const> = board(0,false)
		match:advance(0x4000)
		match:advance(0)
		match:advance(0x8000)
		match:advance(0x1000)
		match:advance(0)
		match:advance(0x1000)
		for i=1,30 do match:advance(0) end
		assert(match.cup.pads[1].actor and match.cup.pads[1].points==2 and match.credits==1)
		assert(match.stations[0]:has_tag('choosing_order') and not match.stations[1]:has_tag('choosing_order'))
		match:advance(special)
		for i=1,130 do match:advance(0) end
		assert(match:has_tag('live_play') and match.cup.pads[1].actor)
		match.scene:dispose()
	end,
	independent_orders=function()
		local match<const>,pad<const> = board(0,true)
		match:advance(2 | 0x100)
		match:advance(special)
		assert(pad.order==actions.dash and match.stations[1]:has_tag('choosing_order'))
		match:advance(special<<1)
		assert(pad.order==actions.dash and match.cup.pads[1].order==actions.guard)
		match.scene:dispose()
	end,
	shared_countdown=function()
		local match<const>,pad<const> = board(0,true)
		local other<const> = match.stations[1]
		assert(other:has_tag('choosing_order'))
		-- 2DCA8: down, both, release up while still holding down.
		for _,keys in ipairs({2,3,2,0,special}) do match:advance(keys) end
		assert(pad.order==actions.overrun and other:has_tag('choosing_order'))
		for i=6,1200 do match:advance(0) end
		assert(other:has_tag('choosing_order') and not match:has_tag('live_play'))
		match:advance(0)
		assert(not other:has_tag('choosing_order') and not match.cup.pads[1].order)
		for i=1,130 do match:advance(0) end
		assert(match:has_tag('live_play') and pad.order==actions.overrun)
		match.scene:dispose()
	end,
	neutral_burst=function() burst(false) end,
	exhausted_burst=function() burst(true) end,
	super_shoot=function() shoot(actions.super,1) end,
	super_shoot_next_tick=function() shoot(actions.super,1,false,true) end,
	hyper_shoot=function() shoot(actions.hyper,2) end,
	intercept_super=function() shoot(actions.super,1,true) end,
	no_receiver=function()
		local match<const>,pad<const> = choose(actions.super,1)
		for i=2,10 do match.players[i].x=0x1900 end
		pad.actor.target=128
		match:advance(special)
		for i=1,37 do match:advance(0) end
		assert(pad.points==5 and not match:has_tag('shot_cutaway') and not pad.actor.has_ball)
		match.scene:dispose()
	end,
	guard_throw=function() guard_contact(100) end,
	guard_pass_during_throw=function() guard_contact(100,'pass') end,
	guard_shot_during_throw=function() guard_contact(100,'shot') end,
	guard_kick=function() guard_contact(768) end,
	guard_follow=function() guard_contact(769) end,
	guard=function()
		local match<const>,pad<const> = choose(actions.guard,0)
		local x<const> = match.players[10].x
		match:advance(special|8)
		for i=1,16 do match:advance(8) end
		assert(pad.points==0 and match.players[10].x<x)
		match.scene:dispose()
	end,
	ordinary_slide_during_order=function()
		local match<const>,pad<const> = choose(actions.slide,0)
		match:advance(special)
		local player<const> = match.players[2]
		controls.assign(pad,player)
		player.target=0
		local x<const> = player.x
		player.state_machines:dispatch('slide')
		assert(player.x-x==46,'ordinary tackle must retain its normal reach')
		match.scene:dispose()
	end,
	slide=function()
		local match<const>,pad<const> = choose(actions.slide,0)
		match.ball:drop(match.owner,match.owner)
		match.ball.x=0x1000<<16
		local player<const> = match.players[2]
		controls.assign(pad,player)
		player.target=0
		local x<const>,y<const> = player.x,player.y
		match:advance(special)
		assert(pad.points==1 and player.x-x==61 and player.y==y)
		assert(match.field_effects.visible>0, "the sliding trail must begin on the first step")
		match.scene:dispose()
	end,
	teammate_expiry_restores_formation=function()
		local season<const> = cup.new(19,0,0)
		season.special_menu=true
		local first<const>,second<const> = season.pads[0],season.pads[1]
		controls.admit(second)
		second.side=0
		local m<const> = field(season,6,1,3,0)
		while not m.stations[0]:has_tag('choosing_order') do m:advance(0) end
		m:advance(0x202)
		m:advance(0)
		m:advance(0x200)
		m:advance(0)
		m:advance(0x200)
		m:advance(special | (special<<1))
		while not m:has_tag('live_play') do m:advance(0) end
		m:advance(0)
		m:advance(special)
		m:advance(special<<1)
		assert(first.points==1 and second.points==0)
		local player<const> = m.players[8]
		local choose_lane<const> = require('game/formation').choose
		choose_lane(m,player,-0x1700,0xe00,true)
		choose_lane(m,player,0x1000,0xe00,true)
		local forward<const> = player.aim_x
		-- Last turn of P1's dash, while P2 still has time on overrun.
		first.duration=1
		m:advance(0)
		choose_lane(m,player,-0x1700,0xe00,true)
		choose_lane(m,player,0x1000,0xe00,true)
		assert(player.aim_x>forward+512)
		m.scene:dispose()
	end,
	overrun=function()
		local match<const>,pad<const> = choose(actions.overrun,0)
		local player<const> = match.players[8]
		local choose_lane<const> = require('game/formation').choose
		choose_lane(match,player,-0x1700,0xe00,true)
		choose_lane(match,player,0x1000,0xe00,true)
		local ordinary<const> = player.aim_x
		match:advance(special)
		choose_lane(match,player,-0x1700,0xe00,true)
		choose_lane(match,player,0x1000,0xe00,true)
		assert(pad.points==0 and player.aim_x<ordinary-512)
		match.scene:dispose()
	end,
	dash=function()
		local match<const>,pad<const> = choose(actions.dash,0)
		local player<const> = pad.actor
		local x<const> = player.x
		match:advance(special|8)
		assert(pad.points==1 and x-player.x>player.dribble)
		match.scene:dispose()
	end,
	steer_across_east=function()
		local match<const> = choose(actions.banana,1)
		match:advance(special)
		local ball<const> = match.ball
		ball.heading=252
		for i=1,2 do match:advance(4) end
		local y<const> = ball.y
		for i=1,2 do match:advance(4) end
		assert(ball.y>y, 'steering through east must bend the flight south')
		match.scene:dispose()
	end,
	steer_below_zero=function()
		local match<const> = choose(actions.banana,1)
		match:advance(special)
		local ball<const> = match.ball
		ball.heading=2
		for i=1,2 do match:advance(2) end
		local y<const> = ball.y
		for i=1,2 do match:advance(4) end
		assert(ball.y<y, 'after word underflow, east input must keep bending north')
		match.scene:dispose()
	end,
	steer_shot=function()
		local match<const>,pad<const> = choose(actions.banana,1)
		match:advance(special)
		local heading<const> = match.ball.heading
		match:advance(1)
		assert(heading~=match.ball.heading and not pad.actor.has_ball)
		for i=2,24 do match:advance(0) end
		assert(pad.points==5,'steering starts before payment')
		match:advance(0)
		assert(pad.points==2,'charge when the shot finishes')
		match.scene:dispose()
	end,
}}
