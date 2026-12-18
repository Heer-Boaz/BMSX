require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local kick<const> = require('game/kick')

local rank<const> = require('game/relations').rank
local take_contact<const> = require('services/possession').take_contact
local dismiss<const> = require('services/roster').remove

-- France's captain has a forward option and a backward one. In each
-- situation the next pass under pressure should go to the forward.
local next_pass<const> = function(situation)
	local m<const> = field_entry(cup.new(0x13,0,0),6,4,3,0)
	m.flow:transition_to('/open_play')
	local ball<const>,captain<const> = m.ball,m.players[12]
	local replacement<const> = situation=='dismissed_captain'
	local forward<const> = m.players[replacement and 15 or 13]
	for i=1,22 do
		m.players[i].x,m.players[i].y=-0x1200,0xe80
	end
	if replacement then
		-- D108 changes the shirt. On consecutive French touches the
		-- first slot still looks for slot 3, not slot 2's outlet (1).
		dismiss(m,captain)
		m.history=1
	elseif situation=='turnover' then
		-- He previously passed to this same forward, then had to defend.
		captain.last_receiver=forward.slot
		m.owner,m.players[1].has_ball=m.players[1],true
		ball.flags,m.history=0x8000,0
		rank(m,m.ranks,0,0xe80,true)
		captain:update(m,2691)
	else
		-- Both outlets for the defender are unavailable. He must carry before
		-- the captain gets the ball in the same attack.
		for i=16,17 do
			if situation=='airborne' then
				m.players[i].y=0x500+(i-16)*0x400
				m.players[i].state_machines:dispatch('side_kick')
			else
				dismiss(m,m.players[i])
			end
		end
		local defender<const> = m.players[18]
		ball.flags,m.history=1,1
		take_contact(defender,m)
		rank(m,m.ranks,0,0xe80,true)
		defender:update(m,2691)
		assert(defender.has_ball)
	end
	m.players[1].x,m.players[1].y=0,0xf80
	forward.x,m.players[replacement and 13 or 15].x=0x400,-0x400
	captain.x,captain.y,captain.facing,captain.target=0,0xe80,0,0
	ball.x,ball.y,ball.z,ball.flags,ball.speed=0,0xe80<<16,0,m.history&1,26
	take_contact(captain,m)
	rank(m,m.ranks,0,0xe80,true)
	for tick=2692,2705 do
		captain:update(m,tick)
		if tick<2705 then assert(captain.has_ball) end
	end
	assert(not captain.has_ball and ball.speed==36 and ball.heading==0
		and math.abs(ball.land_x-forward.x)<=1 and ball.land_y==forward.y,
		'expected forward pass, speed='..ball.speed..' x='..ball.land_x..' y='..ball.land_y)
	m.scene:dispose()
end

-- The intended receiver and his marker are straight ahead. Only the
-- third runner can get free; move him outside passing range for the lob.
local pressure_pass<const> = function(free, striking)
	local m<const> = field_entry(cup.new(0x13,0,0),6,4,12,0)
	m.flow:transition_to('/open_play')
	local ball<const>, carrier<const> = m.ball,m.players[12]
	for i=1,22 do
		m.players[i].x,m.players[i].y=-0x1200,0xe80
	end
	m.players[1].x,m.players[2].x,m.players[2].y=0x100,0,0xb80
	m.players[13].x=0x400
	m.players[14].x,m.players[14].y=0,free and 0x1380 or 0x1800
	carrier.x,carrier.y,carrier.facing,carrier.target=0,0xe80,0,0
	carrier.receiver,carrier.last_receiver,carrier.new_turn=m.players[13],-1,false
	carrier.held_ticks,carrier.has_ball,m.owner=0,true,carrier
	ball.x,ball.y,ball.z,ball.flags=0,0xe80<<16,0,0x8001
	if striking then
		local defender<const> = m.players[1]
		defender.facing=0
		defender.state_machines:dispatch('captain_strike')
	end
	rank(m,m.ranks,0,0xe80,true)
	for tick=1,12 do
		carrier:update(m,tick)
		if not carrier.has_ball then break end
	end
	if striking then
		assert(carrier.has_ball and carrier.x>0,'a missed strike should leave the carrier free to advance')
		return
	end
	assert(not carrier.has_ball and ball.land_ticks>0,'carrier did not release a pass')
	if free then
		assert(ball.speed==36 and ball.land_x==0 and math.abs(ball.land_y-0x1380)<=1,'pass missed the open runner '..ball.land_x..','..ball.land_y..' speed '..ball.speed)
	else
		assert(ball.speed==38 and ball.land_x==0xa7f and ball.land_y==0xe80,'pass did not clear the defence '..ball.land_x..','..ball.land_y..' speed '..ball.speed)
	end
end

-- World 2700: the keeper screens the direct shot and the carrier
-- crosses instead of targeting a teammate. Measure release, not AI state.
local cross<const> = function(round,setup,expected)
	local m<const> = field_entry(cup.new(0x13,0,0),6,round,3,0)
	m.flow:transition_to('/open_play')
	local carrier<const>,keeper<const>,ball<const> = m.players[12],m.players[11],m.ball
	keeper.x,keeper.y=setup.keeper_x,setup.keeper_y
	carrier.x,carrier.y,carrier.facing,carrier.target=0x1600,setup.y,setup.incoming,setup.incoming
	carrier.held_ticks,carrier.has_ball,carrier.new_turn=setup.held,true,setup.held==0
	m.rng,m.owner=setup.rng,carrier
	ball.x,ball.y,ball.z,ball.flags=carrier.x<<16,carrier.y<<16,0,0x8001
	for elapsed=0,expected.delay do
		carrier:update(m,2700+elapsed)
		if elapsed<expected.delay then assert(carrier.has_ball,'premature cross') end
	end
	assert(not carrier.has_ball and ball.speed==expected.speed and ball.heading==expected.heading,
		'wrong cross from Y='..setup.y..' speed='..ball.speed..' heading='..ball.heading)
	m.scene:dispose()
end

-- Draw the keeper off the ground with a high shot. The rebound must
-- arrive during a real save, not a simulated keeper status bit.
local draw_save<const> = function(m,keeper)
	local ball<const>,shooter<const> = m.ball,m.players[12]
	m.owner=shooter
	shooter.has_ball=true
	ball.x,ball.y,ball.z=(keeper.x-16*54)<<16,keeper.y<<16,40<<16
	ball.flags=0xc001
	kick.launch(m,shooter,0,54,0x282000)
	for i=1,16 do
		m.tick=i
		keeper:update()
		if keeper.z>0 then return end
		ball:advance(i)
	end
	error('keeper never left the ground')
end

-- Start at 2f810 with independently observed positions, the nominated
-- teammate and the live ball. Neither a pass, its target, a shot, the
-- release tick nor the action poses are chosen by the test.
local compare<const> = function(t,last,s,f,poses)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	local a<const>,r<const>,k<const>,b<const> = m.players[s[1]+1],m.players[s[7]+1],m.players[11],m.ball
	m.flow:transition_to('/open_play')
	k.x,k.y=s[12],s[13]
	k.fx,k.fy=k.x<<16,k.y<<16
	if s.rebound then draw_save(m,k) end
	local previous_kicks<const> = b.kicks
	m.owner=a;a.has_ball=true
	a.x,a.y,a.facing,a.target,a.held_ticks=s[2],s[3],s[4],s[5],s[6]
	a.new_turn=false;a.receiver=r;r.bearing,r.distance=s[8],s[9]
	m.rng,m.history=s[10],s[11]
	a.visible=true;a.screen_x=0;b.last_x,b.last_y=a.x,a.y
	b.x,b.y,b.z,b.vz,b.speed,b.heading,b.flags=f[1],f[2],f[3],f[4],f[5],f[6],f[7]
	local hb,hp=0x811c9dc5,0x811c9dc5
	for i=t,last do
		m.tick=i-0x94e
		local busy<const> = a:update(m,i)
		if not busy then a:animate(m) end
		a:publish_pose()
		if b.flags&0x8800==0x8000 then b:follow_boot(a) end
		b:advance(m.tick)
		hp=(hp~a.graphic)*16777619;hb=(hb~b.x)*16777619;hb=(hb~b.y)*16777619
		hb=(hb~b.z)*16777619;hb=(hb~b.vz)*16777619;hb=(hb~b.speed)*16777619
		hb=(hb~b.heading)*16777619;hb=(hb~b.flags)*16777619
	end
	assert(b.kicks==previous_kicks+1 and not a.has_ball,'no release')
	assert(hb==f[8],'attack: ball '..hb)
	assert(hp==poses,'attacking composites '..hp)
end
-- 2EB1C / 2EB8A: possession changes during the pivot. Contact
-- still places the ball but must not redirect the new owner's flight.
local late_contact<const> = function(action,turns,x,y)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	m.flow:transition_to('/open_play')
	local player<const>,ball<const> = m.players[12],m.ball
	player.x,player.y,player.facing,player.target=0,0xe00,128,0
	player.pass_speed,player.pass_reach=33,0x1000
	m.owner,player.has_ball=player,true
	player.state_machines:dispatch(action)
	m.owner,player.has_ball=m.players[1],false
	ball.x,ball.y,ball.z=0x500<<16,0x1100<<16,0x123<<16
	ball.speed,ball.heading=0x25,0x33
	for turn=1,turns do player:update(m,0xa40+turn) end
	assert(ball.z==0 and ball.x==x<<16 and ball.y==y<<16,'missing contact after turnover')
	assert(ball.speed==0x25 and ball.heading==0x33 and m.owner==m.players[1],'redirected the new flight')
	m.scene:dispose()
end

return {kind='unit',phase_cycles={french_attack_before_and_after_goal=635040000,loose_recovery_and_french_rebounds=635040000},tests={
	late_pass=function() late_contact('turn_to_pass',10,0x3f,0xe00) end,
	late_shot=function() late_contact('turn_to_shoot',10,0x500,0x1100) end,
	late_backheel=function() late_contact('backheel',12,0x3f,0xe00) end,
	long_cross_threshold=function()
		-- One field unit changes the doubled span from 14FE to 1500.
		local wing<const> = {y=0x502,keeper_x=0x1a00,keeper_y=0xc00,rng=0x101,incoming=64,held=0}
		cross(2,wing,{delay=5,speed=34,heading=64})
		wing.y=0x501
		cross(2,wing,{delay=0,speed=63,heading=64})
		wing.incoming=0
		cross(2,wing,{delay=10,speed=63,heading=64})
	end,
	reverse_cross=function()
		-- The target lies behind the carrier: the word span wraps.
		local wing<const> = {y=0xf00,keeper_x=0x1a00,keeper_y=0xeff,rng=0x101,incoming=192,held=1}
		cross(1,wing,{delay=5,speed=33,heading=192})
		cross(2,wing,{delay=0,speed=63,heading=192})
		local first_touch<const> = {y=0x1200,keeper_x=0x1900,keeper_y=0xf08,rng=0x2fe,incoming=192,held=0}
		cross(2,first_touch,{delay=0,speed=63,heading=192})
	end,
	redirect_under_pressure=function() pressure_pass(true) end,
	carry_past_missed_strike=function() pressure_pass(true,true) end,
	reuse_forward_after_turnover=function() next_pass('turnover') end,
	pass_after_captain_dismissal=function() next_pass('dismissed_captain') end,
	pass_after_exhausted_options=function() next_pass('dismissed_outlets') end,
	pass_after_airborne_outlets=function() next_pass('airborne') end,
	clear_blocked_lanes=function() pressure_pass(false) end,
	standing_shot_after_control=function()
		local game<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local kicker<const> = game.cup.pads[0].actor
		game.flow:transition_to('/open_play');game.owner=kicker;kicker.has_ball=true;game.ball.flags=0x8000
		kicker.x,kicker.y,kicker.facing=0,0xe00,128
		kicker.command=63
		kicker:update(game,0)
		kicker.command=63~24
		kicker:update(game,1)
		assert(game.ball.kicks==1 and not kicker.has_ball and game.ball.heading==128 and game.ball.speed==63)
		kicker.command=63~4
		for tick=2,25 do kicker:update(game,tick) end
		assert(kicker.x==0,'still following through')
		kicker:update(game,26)
		assert(kicker.x>0,'can move after the shot')
	end,
	-- World 2.2O: hold up for sixty turns, then leave the stick neutral.
	-- The first recovery is a stationary ball, not a received pass.
	loose_recovery_and_french_rebounds=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		local player<const>,ball<const> = m.players[9],m.ball
		for i=0x94e,3914 do match.advance(m,i>=0xa65 and i<0xaa1 and 1 or 0) end
		assert(player.has_ball,'USA recovers the loose ball')
		local x<const> = player.x
		match.advance(m,0)
		assert(player.x>x,'receiver keeps his formation step before control transfers')
		for i=3916,4087 do match.advance(m,0) end
		assert(player.has_ball and ball.speed==0,'neutral stick holds the ball until France closes')
		match.advance(m,0)
		assert(m.players[16].has_ball,'France wins the challenge')
		for i=4089,4732 do match.advance(m,0) end
		assert(m.players[11].has_ball,'USA keeper collects the attack')
		for i=4733,4761 do match.advance(m,0) end
		assert(not m.players[11].has_ball and ball.speed==40 and ball.heading==128,'keeper clears upfield')
		for i=4762,6092 do match.advance(m,0) end
		assert(m.score.goals[1]==1 and m.players[1].has_ball,'USA restarts after the first goal')
		for i=6093,6361 do match.advance(m,0) end
		assert(player.has_ball,'USA cuts off the French dribble')
		for i=6362,6953 do match.advance(m,0) end
		assert(ball.speed==31 and ball.heading==97,'keeper deflects the first shot')
		for i=6954,7175 do match.advance(m,0) end
		assert(ball.speed==27 and ball.heading==141,'keeper reaches the second shot')
		for i=7176,7218 do match.advance(m,0) end
		assert(ball.speed==63 and ball.heading==15,'French forward turns and shoots on the rebound')
		for i=7219,7247 do match.advance(m,0) end
		assert(m.score.goals[1]==2 and ball.speed==15 and ball.heading==143,'side net softens the rebound')
		for i=7248,7877 do match.advance(m,0) end
		assert(m.players[1].has_ball,'USA kicks off after the second goal')
		for i=7878,8409 do match.advance(m,0) end
		assert(ball.speed==63 and ball.heading==8,'French forward finishes the twisting volley')
		for i=8410,9324 do match.advance(m,0) end
		assert(m.players[1].has_ball and m.score.goals[1]==3,'USA restarts after the volley')
		for i=9325,11497 do match.advance(m,0) end
		assert(m.result and m.score.goals[0]==0 and m.score.goals[1]==3,'France wins 3-0 at full time')
	end,
	french_attack_before_and_after_goal=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		local h=0x811c9dc5
		for i=0x94e,0xb42 do
			match.advance(m,i>=0xa65 and i<0xaa1 and 8 or 0)
			local s<const> = m.score
			if i==0x94e then assert(s.minutes==1 and s.seconds==30 and s.fraction==54 and s.caption==1) end
			if i==0x9ec then assert(s.caption==2 and s.slide==0,'KICK OFF has not arrived') end
			if i==0xa40 then assert(s.fraction==53 and s.caption==0 and s.flag==1) end
			if i>=0xa40 then
				local b<const>,o<const> = m.ball,m.owner
				h=(h~b.x)*16777619;h=(h~b.y)*16777619;h=(h~b.z)*16777619;h=(h~b.vz)*16777619
				h=(h~b.speed)*16777619;h=(h~b.heading)*16777619;h=(h~b.flags)*16777619
				h=(h~(o.side*11+o.slot))*16777619
			end
		end
		assert(m.score.minutes==1 and m.score.seconds==26 and m.score.fraction==15,'55-tick countdown')
		assert(m.ball.kicks==1 and m.owner==m.players[5],'first French pass not intercepted by USA')
		assert(h==0xdd647843,'uninterrupted ball trajectory: '..h)
		-- World right route: the interceptor cushions the ball, then
		-- France takes it back while P1 leaves the stick neutral.
		local receiver<const> = m.owner
		match.advance(m,0)
		local ball<const> = m.ball
		assert(receiver.has_ball and math.abs((ball.x >>> 16)-receiver.x)<0x40
			and math.abs((ball.y >>> 16)-receiver.y)<0x40,'first touch ran away from the boot')
		for tick=2884,2918 do
			match.advance(m,0)
			assert(receiver.has_ball,'early turnover')
		end
		match.advance(m,0)
		assert(not receiver.has_ball and m.owner.side==1 and m.owner.has_ball,'French recovery')
		for tick=2920,2921 do match.advance(m,0) end
		assert(m.cup.pads[0].actor~=receiver and m:has_tag('live_play') and not m.set_piece,
			'control should leave the fallen player without a whistle')
		for tick=2922,2957 do match.advance(m,0) end
		assert(m.owner.side==1 and m.owner.has_ball and ball.heading==16,'France shields the ball')
		for tick=2958,3170 do match.advance(m,0) end
		assert(ball.speed==54 and ball.heading==1,'French shot')
		match.advance(m,0)
		assert(m.players[11].touched and not m.players[11].has_ball
			and ball.speed==27 and ball.heading==109,'US keeper parries the shot')
		for tick=3172,3360 do match.advance(m,0) end
		assert(ball.speed==54 and ball.heading==223,'second French shot')
		match.advance(m,0)
		assert(ball.speed==27 and ball.heading==153 and not m.players[11].has_ball,'second parry')
		for tick=3362,3617 do match.advance(m,0) end
		assert(m.players[11].has_ball,'keeper catches the third attempt')
		local shooter<const> = m.players[13]
		local x<const> = shooter.x
		match.advance(m,0)
		assert(shooter.x<x,'the shooter should turn back immediately after the catch')
		for tick=3619,3957 do match.advance(m,0) end
		assert(not m.players[11].has_ball and ball.speed==40 and ball.heading==128 and ball.z>0,
			'keeper punts upfield without input')
		for tick=3958,4041 do match.advance(m,0) end
		assert(m.cup.pads[0].actor==m.players[5],'P1 covers the punt while the receiver runs')
		for tick=4042,4065 do match.advance(m,0) end
		local french_keeper<const> = m.players[22]
		local before_receipt<const> = french_keeper.x
		match.advance(m,0)
		assert(french_keeper.x>before_receipt and french_keeper.z==0,
			'French keeper steps off the line instead of jumping for a pass already received')
		assert(m.players[7].has_ball and m.cup.pads[0].actor==m.players[5],'first touch precedes the switch')
		match.advance(m,0)
		assert(m.cup.pads[0].actor==m.players[7],'P1 takes over the receiver')
		for tick=4068,4261 do match.advance(m,0) end
		assert(m.players[12].has_ball and ball.z>0,'France controls the return pass before it bounces')
		for tick=4262,4450 do match.advance(m,0) end
		assert(m.owner==m.players[14] and ball.speed==34 and ball.heading==144,
			'France dribbles across the box instead of shooting on receipt')
		for tick=4451,5100 do match.advance(m,0) end
		assert(m.score.goals[0]==0 and m.score.goals[1]==1 and m.players[16].goals==1,
			'The French teammate in slot 16 opens the scoring')
		for tick=5101,6122 do match.advance(m,0) end
		assert(m.owner==m.players[12] and ball.heading==128 and ball.speed==26,
			'France takes possession after the US restart')
		for tick=6123,6249 do match.advance(m,0) end
		assert(m.owner==m.players[15] and ball.z>0 and ball.heading==160,
			'The wide player meets the pass in the air')
		for tick=6250,6488 do match.advance(m,0) end
		assert(m.owner==m.players[12] and ball.speed==54 and ball.heading==229,
			'France wins the ball back and shoots across goal')
		for tick=6489,6500 do match.advance(m,0) end
		assert(ball.speed==54 and ball.heading==229,'shot still clear of the diving keeper')
		match.advance(m,0)
		assert(ball.speed==27 and ball.heading==103,'the US keeper parries across the box')
		for tick=6502,6596 do match.advance(m,0) end
		assert(m.players[11].has_ball,'keeper comes off his line to collect the loose ball')
		for tick=6597,6935 do match.advance(m,0) end
		assert(not m.players[11].has_ball and ball.speed==40 and ball.heading==128 and ball.z>0,
			'keeper sends the ball back upfield')
		for tick=6936,7044 do match.advance(m,0) end
		assert(m.players[3].has_ball,'USA takes the punt at midfield')
		for tick=7045,7412 do match.advance(m,0) end
		assert(m.players[1].has_ball,'USA recovers the loose ball after the switch')
		for tick=7413,7445 do match.advance(m,0) end
		assert(m.players[17].has_ball,'France wins the next challenge')
		for tick=7446,7948 do match.advance(m,0) end
		assert(ball.speed==54 and ball.heading==216,'France shoots across the keeper from the wing')
		for tick=7949,7956 do match.advance(m,0) end
		assert(m.players[11].facing==96,'keeper turns into the shot before the catch')
		for tick=7957,7961 do match.advance(m,0) end
		assert(m.players[11].has_ball,'keeper catches the cross-shot without a rebound')
		for tick=7962,8410 do match.advance(m,0) end
		assert(m.players[3].has_ball,'second punt reaches the same midfielder')
		for tick=8411,8789 do match.advance(m,0) end
		assert(ball.speed==33 and ball.heading==192 and ball.z>>16==28,'France floats the return pass')
		for tick=8790,8814 do match.advance(m,0) end
		local defender<const> = m.players[9]
		local before<const> = defender.x
		match.advance(m,0)
		assert(before-defender.x==26,'four knockdowns have slowed the defender')
		for tick=8816,8980 do match.advance(m,0) end
		assert(m.players[11].has_ball,'USA keeper collects the loose ball after the duel')
		for tick=8981,9428 do match.advance(m,0) end
		assert(m.players[1].has_ball,'third punt reaches the American captain')
		for tick=9429,9831 do match.advance(m,0) end
		local resting<const> = m.players[8]
		local x<const>,y<const> = resting.x,resting.y
		for tick=9832,9881 do
			match.advance(m,0)
			assert(resting.x==x and resting.y==y,'tired defender left his rest early')
		end
		match.advance(m,0)
		assert(resting.x>x,'defender rejoins play after catching his breath')
		for tick=9883,9949 do match.advance(m,0) end
		assert(m.players[11].has_ball,'USA keeper saves the next French shot')
		for tick=9950,10475 do match.advance(m,0) end
		assert(m.result and m.score.goals[0]==0 and m.score.goals[1]==1,"France wins 1-0 at full time")
	end,
	pass_into_the_box=function()
		compare(0xbc0,0xbca,{11,0x1246,0xb27,0,0,0x36,14,0xbf,0x776,0x8ca8,5,0x17e8,0xce8},
			{0x12c1e660,0xb27afb2,0xf4000,0x6b000,26,0,0xc001,0x0fa375d5},0x6acb3ac8)
	end,
	cross_back_across_goal=function()
		compare(0xc1c,0xc26,{14,0x13aa,0x13f3,32,32,0x13,12,0x2b,0x386,0x34a,11,0x1858,0x102d},
			{0x1402fcb0,0x144c42fe,0x174000,0xffff3000,26,32,0xc001,0x38993559},0x8fda3324)
	end,
	first_time_shot=function()
		compare(0xc49,0xc51,{12,0x1395,0x1007,0xf0,0xf0,0,11,0xac,0x1b5,0xc94f,0x17,0x1839,0xebb},
			{0x13fba7b0,0xfdc385e,0x170000,0x2f000,0,0xf0,0xc001,0x8ecda821},0xc0b28cfe)
	end,
	angled_rebound=function()
		compare(0xd13,0xd1b,{11,0x1650,0x10cc,0,0,0,12,0xa,0x325,0xc14b,0xbd,0x183b,0x100f},
			{0x16c540a4,0x10cc13e2,0,0,0,0,0xc001,0xaf753084},0xcbf66805)
	end,
	high_return_against_committed_keeper=function()
		compare(0xd47,0xd53,{12,0x14b7,0xd82,8,8,0,13,0x4a,0x567,0xeeb6,0x17b,0x16ac,0xe6c,rebound=true},
			{0x152fa9e2,0xd9a8ce0,0x57d000,0xffe58000,0,8,0xc001,0xacc79ed4},0x8b87067a)
	end,
}}
