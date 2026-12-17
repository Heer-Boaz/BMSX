require('tests/football_world')
local grapple<const> = require('actors/footballer/grappling')
local moves<const> = require('content/grapples')
local combat<const> = require('actors/footballer/duels')
local hit<const> = require('actors/footballer/hit_reactions').hit
local contact<const> = require('rules/contact')
local cup<const> = require('game/cup')
local players<const> = require('tests/field_entry').players

local setup<const> = function()
	local m<const> = players(cup.new(0x13,0,0),6,1,3,0)
	local a<const>,v<const> = m.players[1],m.players[12]
	m.flow:transition_to('/open_play');m.tick=300;m.owner=m.players[2];m.ball.flags=0x8000;m.owner.has_ball=true
	a.x,a.y,a.screen_x,a.screen_y=0,0x1000,0,100;a.facing,a.target=0,0
	m.referee.x,m.referee.y,m.referee.facing,m.referee.busy=-0x40<<16,0x1000<<16,0,false
	for i=12,21 do m.players[i].x=0x1600;m.players[i].y=0x800 end
	v.y=a.y
	return m,a,v
end

-- Original at A63..A73, C4EC. D2/D4 supply the drawing while +08
-- still contains FC80. The landing (A74) is the ONLY notice in this hit.
rodata height: u8[] = {24,45,63,78,90,99,105,108,108,105,99,90,78,63,45,24,0}

-- B490/B550 and C442: the grab publishes three paired kit sprites on
-- the same anchor. On the release tick the holder and thrown player again
-- move independently. Exercise both strips, including the reversed facing.
local compare_throw<const> = function(west)
	local match<const>,thrower<const>,opponent<const> = setup()
	local direction<const> = west and -1 or 1
	local facing<const> = west and 128 or 0
	thrower.target=facing;thrower.mark=opponent;opponent.x=64*direction
	match.referee.busy=true
	match.owner.has_ball=false;match.owner=opponent;opponent.has_ball=true
	assert(grapple.try_throw(thrower,thrower.x))
	assert(not opponent.has_ball and match.ball.flags&0x8000==0)
	for tick=0,14 do
		assert(thrower.gripped==opponent and opponent:resume_action())
		assert(thrower.kick_graphic==(west and 0x306 or 0x301)+tick//5)
		assert(thrower.pair_graphic==(west and 0x311 or 0x30b)+tick//5)
		thrower:resume_action()
	end
	assert(not thrower.gripped and not opponent.held_by and opponent.x==thrower.x)
	for tick=0,26 do
		opponent:resume_action()
		assert(opponent.x==direction*128 and opponent.air_x==direction*(128+8*(tick+1)))
		assert(opponent.kick_graphic==(west and 0x314 or 0x30e)+math.min(2,tick//12))
		if tick==26 then break end
		assert(thrower.kick_graphic==(west and 0x309 or 0x304)+(tick>=20 and 1 or 0))
		thrower:resume_action()
	end
	opponent:resume_action()
	assert(opponent.x==direction*480 and opponent.draw_z==0,'the second push lands the player beyond the arc')
	assert(not thrower.duel.active_frame_work and thrower.kick_graphic==0)
end

-- This slot has already taken its turn when the grip ends. Nothing
-- advances the released player until its own turn comes around again.
local reverse_order<const> = function(move,facing)
	local match<const>,victim<const>,holder<const> = setup()
	holder.x=0;holder.target=facing;holder.mark=victim
	victim.x=facing==0 and 64 or -64
	assert(grapple.try_throw(holder,holder.x))
	for _,pose in ipairs(move.paired) do
		for i=1,pose.hold do
			assert(holder.gripped==victim and victim.held_by==holder)
			assert(holder.kick_graphic==pose.value.holder and holder.pair_graphic==pose.value.opponent)
			victim:resume_action()
			holder:resume_action()
		end
	end
	assert(not victim.held_by and not holder.gripped and not victim.air_x)
	victim:resume_action()
	assert(victim.air_x and victim.draw_z>0)
	match.scene:dispose()
end

-- A43C..A480: same button, different approach and cabinet clock.
-- Check loss of possession, separation and return to normal play.
local neutral<const> = function(heading,clock)
	local match<const>,challenger<const>,carrier<const> = setup()
	match.referee.busy=true
	match.field_clock=clock
	match.owner.has_ball=false
	match.owner=carrier
	carrier.has_ball=true
	carrier.x,carrier.facing=200,heading
	assert(combat.try_duel(match,challenger,0,challenger.y,15))
	return challenger,carrier,match
end

local finish_pair<const> = function(holder,carrier)
	assert(not carrier.has_ball and carrier.held_by==holder)
	for tick=1,380 do
		holder:resume_action()
		carrier:resume_action()
	end
	assert(not carrier.held_by and not carrier:resume_action() and not holder:resume_action())
end

-- C028: same impact, but a head-on sweep launches the carrier.
local sweep<const> = function(facing)
	local match<const>,defender<const>,carrier<const> = setup()
	carrier.x,carrier.facing=0,facing
	match.owner.has_ball=false
	match.owner,carrier.has_ball=carrier,true
	local tick,impact,landing=0,nil,nil
	carrier:on({event='sweep_hit',handler=function() impact=tick end})
	carrier:on({event='sweep_landing',handler=function() landing=tick end})
	hit(carrier,defender,contact.keep_facing|contact.captain_sweep)
	for i=0,22 do
		tick=i
		carrier:resume_action()
	end
	assert(not carrier.has_ball and impact==0)
	if facing==128 then
		assert(landing==22 and carrier.draw_z==0 and carrier.x==529,'first skid step on landing')
	else
		assert(not landing and carrier.draw_z==0,'no landing during a ground skid')
	end
	match.scene:dispose()
end

return {kind='unit',tests={
	sweep_air=function() sweep(128) end,
	sweep_ground=function() sweep(0) end,
	western_wrench=function()
		local match<const>,holder<const>,carrier<const> = setup()
		match.referee.busy=true
		match.field_clock=0
		holder.target=128
		match.owner.has_ball=false
		match.owner=carrier
		-- The carrier is turning east when caught facing west.
		carrier.x,carrier.facing,carrier.target,carrier.has_ball=-200,128,0,true
		assert(combat.try_duel(match,holder,0,holder.y,15))
		finish_pair(holder,carrier)
		assert(holder.x==256 and carrier.x==-220 and carrier.y==holder.y-128)
	end,
	neutral_inside_grip=function()
		local match<const>,holder<const>,carrier<const> = setup()
		match.owner.has_ball=false
		match.owner=carrier
		carrier.x,carrier.facing,carrier.has_ball=384,0,true
		assert(combat.try_duel(match,holder,0,holder.y,15))
		assert(not carrier.has_ball and carrier.held_by==holder)
	end,
	neutral_outside_grip=function()
		local match<const>,holder<const>,carrier<const> = setup()
		-- B722 includes -384, B732 excludes +384.
		holder.target=128
		carrier.x,carrier.facing=-384,128
		match.owner.has_ball=false
		match.owner=carrier
		carrier.has_ball=true
		assert(combat.try_duel(match,holder,0,holder.y,15))
		for tick=1,20 do holder:resume_action();carrier:resume_action() end
		assert(carrier.has_ball and not carrier.held_by and not holder:resume_action())
	end,
	wrench_from_behind=function()
		local holder<const>,carrier<const> = neutral(0,0)
		finish_pair(holder,carrier)
		assert(holder.x==-256 and carrier.x==-220 and carrier.y==holder.y-128)
	end,
	lift_from_behind=function()
		local holder<const>,carrier<const> = neutral(0,1)
		finish_pair(holder,carrier)
		assert(holder.x==-128 and carrier.x==568 and carrier.y==holder.y+32)
	end,
	pin_from_side=function()
		local holder<const>,carrier<const> = neutral(64,0)
		finish_pair(holder,carrier)
		assert(holder.x==0 and carrier.x==160 and carrier.y==holder.y-1)
	end,
	trip_field_position=function()
		local match<const>,challenger<const>,carrier<const> = setup()
		match.referee.busy=true
		carrier.x,carrier.y,carrier.facing,carrier.command=0,0xe00,96,59
		hit(carrier,challenger,contact.trip|contact.keep_facing)
		for turn=1,17 do
			carrier:resume_action()
			assert(carrier.x==0 and carrier.y==0xe00,'the trip must not move the field record in flight')
		end
		carrier:resume_action()
		assert(carrier.x==-306 and carrier.y==0xf20,'the landing includes the last horizontal step')
		match.scene:dispose()
	end,
	goal_during_recovery=function()
		local match<const>,challenger<const>,victim<const> = setup()
		match.referee.busy=true
		hit(victim,challenger,contact.knock_back)
		for turn=1,21 do assert(victim:resume_action()) end
		match.flow:transition_to('/goal_celebration')
		for turn=1,24 do assert(victim:resume_action(),'finish getting up before joining the celebration') end
		assert(not victim:resume_action(),'a goal cuts short the wait on the ground')
		match.scene:dispose()
	end,
	diagonal_trip=function()
		local challenger<const>,carrier<const> = neutral(96,0)
		carrier.command=11
		for i=1,3 do challenger:resume_action();carrier:resume_action() end
		assert(carrier.has_ball)
		challenger:resume_action();carrier:resume_action()
		assert(not carrier.has_ball)
		for i=1,150 do challenger:resume_action();carrier:resume_action() end
		assert(carrier.x<200 and not carrier:resume_action())
	end,
	captain_counter=function()
		local challenger<const>,carrier<const>,match<const> = neutral(128,1)
		local teammate<const> = match.players[13]
		teammate.x,teammate.y=800,carrier.y
		local jumps,rising=0,false
		for i=1,400 do
			local height<const> = carrier.draw_z
			carrier:resume_action();challenger:resume_action();teammate:resume_action()
			if not rising and carrier.draw_z>height then jumps=jumps+1 end
			rising=carrier.draw_z>height
		end
		assert(not carrier.has_ball and jumps==3 and not carrier:resume_action(),'bounces '..jumps)
		assert(teammate.x<carrier.x and not teammate:resume_action(), "teammate came to help")
	end,
	-- 1751E makes a recalled player unavailable before his first
	-- step. A slide already in progress cannot steal the restart.
	slide_during_recall = function()
		local match<const>,defender<const>,carrier<const> = setup()
		match.owner.has_ball=false
		match.owner,carrier.has_ball=carrier,true
		defender.state_machines:dispatch('slide')
		carrier.x=defender.x+32
		require('game/formation').recall(match,carrier.side)
		defender:resume_action()
		assert(carrier.has_ball and not defender.has_ball,'slide took possession after the recall')
		match.scene:dispose()
	end,
	late_ordinary_slide = function()
		local match<const>, _, carrier<const> = setup()
		local defender<const> = match.players[2]
		defender.x,defender.y,defender.target=0,carrier.y,0
		defender.has_ball,carrier.has_ball,match.owner=false,true,carrier
		defender.state_machines:dispatch('slide')
		for tick = 2,24 do defender:resume_action() end
		carrier.x=defender.x+32
		defender:resume_action()
		assert(defender.has_ball and not carrier.has_ball)
		assert(not carrier:resume_action() and carrier.draw_z==0,'last contact should leave the carrier standing')
	end,
	last_slide_contact = function()
		local match<const>, defender<const>, carrier<const> = setup()
		match.owner.has_ball = false
		match.owner, carrier.has_ball = carrier, true
		carrier.x = 0x1600
		defender.state_machines:dispatch('slide')
		for tick = 2, 24 do defender:resume_action() end
		assert(match.owner == carrier)
		carrier.x = defender.x + 32
		defender:resume_action()
		assert(match.owner == defender and not carrier.has_ball and carrier.attacker == defender)
		for tick = 1, 5 do assert(defender:resume_action()) end
		assert(not defender:resume_action() and defender.z == 0)
	end,
	last_reach_contact = function()
		local match<const>, holder<const>, opponent<const> = setup()
		opponent.x, opponent.facing = 540, 0
		assert(combat.try_duel(match, holder, 24, holder.y, 11))
		opponent.x = 0x1600
		for tick = 2, 15 do holder:resume_action() end
		assert(not opponent.held_by)
		opponent.x = holder.air_x + moves.grab_reach
		holder:resume_action()
		assert(opponent.held_by == holder and holder.gripped == opponent)
	end,
	paired_throw_east=function() compare_throw(false) end,
	paired_throw_west=function() compare_throw(true) end,
	longer_first_hold_only_affects_east=function()
		moves.east.throw.paired[1].hold=12
		combat.register()
		reverse_order(moves.east.throw,0)
		reverse_order(moves.west.throw,128)
	end,
	independent_grips=function()
		local match<const>,first<const>,one<const> = setup()
		local second<const>,two<const> = match.players[3],match.players[13]
		first.mark,second.mark=one,two
		second.target,second.x=first.target,first.x
		one.x,two.x=64,64
		assert(grapple.try_throw(first,first.x))
		local opening<const> = moves.east.throw.paired[1]
		for i=1,opening.hold do first:resume_action() end
		assert(grapple.try_throw(second,second.x))
		assert(first.pair_graphic~=second.pair_graphic and second.pair_graphic==opening.value.opponent)
		local paired<const> = moves.east.throw.paired
		for i=2,#paired do
			for tick=1,paired[i].hold do
				first:resume_action()
				second:resume_action()
			end
		end
		assert(not one.held_by and two.held_by==second)
		one:resume_action()
		assert(one.air_x and not two.air_x)
		for i=1,opening.hold do second:resume_action() end
		assert(not two.held_by and not two.air_x)
	end,
	cancel_moving_grip=function()
		local match<const>,holder<const>,victim<const> = setup()
		victim.x,victim.facing,victim.command=540,0,11
		assert(combat.try_duel(match,holder,24,holder.y,11))
		for _,pose in ipairs(moves.east.lunge.reach) do
			local ticks<const> = pose.value.can_grab and 1 or pose.hold
			for tick=1,ticks do holder:resume_action() end
		end
		assert(holder.gripped==victim and holder.air_x>holder.x)
		local x<const> = victim.x
		holder.state_machines:dispatch('cancel_grip')
		assert(not holder.air_x and not holder.pair_graphic and not holder:resume_action())
		assert(not victim.held_by and not victim:resume_action() and victim.x==x)
		assert(not match.set_piece)
	end,
	cancel_before_release=function()
		local match<const>,holder<const>,victim<const> = setup()
		holder.mark=victim;victim.x=64
		assert(grapple.try_throw(holder,holder.x))
		holder:resume_action()
		holder.state_machines:dispatch('cancel_grip')
		assert(not holder.gripped and not holder.duel.active_frame_work and not victim.held_by)
		assert(not victim.duel.active_frame_work and not victim.air_x)
		assert(grapple.try_throw(holder,holder.x))
	end,
	jump_lands_in_view=function()
		local m<const>,a<const>,v<const> = setup()
		a.x,a.y=-0x4a7,0xe3e;v.x,v.y=-0x380,0xdd0
		a.facing=128;m.referee.x,m.referee.y=-0x540<<16,0xe30<<16
		hit(v,a,9)
		for i=0,16 do
			assert(v:resume_action() and v.draw_z==height[i],'World flight tick '..i)
			assert(v.x== -0x380 and v.air_x== -0x380-(i+1)*32 and not m.set_piece)
		end
		v:resume_action()
		assert(v.air_x==nil and v.x== -0x5c0 and v.draw_z==0 and v.kick_graphic==0x2fc)
		assert(m.set_piece.offender==a and m.owner==m.players[2])
	end,
	close_a_knee_is_not_a_free_kick=function()
		local m<const>,a<const>,v<const> = setup()
		m.ball.flags=0xc001;m.owner.has_ball=false;m.owner=v;v.has_ball=true;v.x=128;v.facing=128
		a.last_command=63;a.command=(~20)&63
		a:update(m,m.tick)
		assert(a.kick_graphic==0x4c1 and a.draw_z==32 and v.hit_flags==8 and v.facing==a.facing)
		v:resume_action();v:publish_pose()
		assert(not v.has_ball and m.ball.flags&0x8000==0 and m.owner==v)
		assert(v.graphic==0x2b1 and not m.set_piece)
		for i=1,130 do a:resume_action();v:resume_action();assert(not m.set_piece) end
		assert(not a.duel.active_frame_work and not v.duel.active_frame_work and m.cup.pads[0].fouls==0)
	end,
	neutral_a_uses_original_diagonal_and_fixed_poses=function()
		local m<const>,a<const>,v<const> = setup()
		a.facing,a.target=160,160;v.x=96;v.facing=0;a.last_command=63;a.command=(~16)&63
		a:update(m,m.tick)
		assert(a.kick_graphic==0x433 and a.shadowless and a.x==-17 and a.y==0xfef)
		assert(a.facing==128 and v.hit_flags==8 and v.facing==128)
		for i=2,8 do a:resume_action() end
		assert(a.kick_graphic==0x434 and not a.shadowless and not m.set_piece)
	end,
	airborne_b_probes_behind_the_boot=function()
		local m<const>,a<const>,v<const> = setup()
		v.x=320;v.facing=128
		assert(combat.try_duel(m,a,24,a.y,11))
		assert(a.kick_graphic==0x327 and a.x==20 and not v.duel.active_frame_work)
		for i=2,9 do a:resume_action();assert(not v.duel.active_frame_work) end
		a:resume_action()
		assert(v.attacker==a and v.hit_flags==9 and m.owner~=v,'signed B reach at x=200')
		m.referee.facing=128 -- a knockdown behind the official is not awarded
		for i=1,125 do a:resume_action();v:resume_action();assert(not m.set_piece) end
		assert(not a.duel.active_frame_work and not v.duel.active_frame_work)
	end,
	standing_strike_tests_slot_order=function()
		local m<const>,a<const>,v<const> = setup()
		local v2<const> = m.players[13]
		v.x,v2.x,v2.y=-280,-250,v.y;a.target=64
		assert(combat.try_duel(m,a,0,a.y+24,14))
		assert(v.hit_flags==9 and not v2.duel.active_frame_work and a.action==0x2ad)
		for i=1,18 do assert(a:resume_action()) end
		assert(not a:resume_action() and not m.set_piece)
	end,
	directional_grip_checks_after_the_third_pose=function()
		local m<const>,a<const>,v<const> = setup()
		v.x=540;v.facing=0
		assert(combat.try_duel(m,a,24,a.y,11))
		assert(a.air_x==48 and a.x==0 and a.kick_graphic==0x317)
		for i=2,11 do a:resume_action();assert(not v.held_by) end
		a:resume_action()
		assert(v.held_by==a and a.pair_graphic==0x31f and a.x==308)
		for i=1,15 do a:resume_action() end
		assert(not v.held_by and v.hit_flags==11)
		v:resume_action()
		assert(m.set_piece.x==308 and v.x==404 and v.kick_graphic==0x322)
	end,
}}
