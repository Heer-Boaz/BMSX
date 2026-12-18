local aem<const> = require('cartlib/aem')
local assets<const> = require('cart_assets')
local restart_kind<const> = require('rules/restart_kind')
require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local score<const> = require('game/score')
local set<const> = require('game/set_piece')
local enabled<const> = require('game/sound').enabled
local s16<const> = require('game/words').signed16

-- Reproduce with dev/tools/setpiece_digests.py. Positions/eligibility
-- are inputs to 177b0. All positions, headings, composites and ball words
-- after dispatch are calculated in the cart, not played back from MAME.
local lineup<const> = function(m,side,words)
	for i=0,9 do
		local a<const> = m.players[side*11+i+1]
		if not a.assignment then
			a.x,a.y=s16(words[i*3+1]),s16(words[i*3+2])
			a.place=words[i*3+3]==0 and 2 or 3
		end
	end
end

local compare<const> = function(kind,slot,state,entry,flight,commands,choice,aim)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	local b<const>,a<const> = m.ball,m.players[slot+1]
	local out<const>,spot<const>,owner<const>,flags<const> = state[1],state[2],state[3],state[4]
	local placed<const>,whistle<const>,release<const> = flight[1],flight[2],flight[3]
	m.owner=m.players[owner+1]
	b.flags=flags;m.owner.has_ball=flags&0x8000~=0
	b.x,b.y,b.z=entry[5],entry[6],entry[7];m.rng=entry[4]
	local calls<const> = {[0]=assets.audio_cue_0c, assets.audio_cue_0a, assets.audio_cue_09}
	b.exit_x,b.exit_y=s16(spot>>16),s16(spot)
	set.resolve_exit(m)
	local g<const> = m.set_piece
	assert(g.kind==kind and g.side==a.side)
	if choice then lineup(m,a.side,choice) end
	for i=1,30 do m.restarts:update() end
	assert(g.taker==a,'wrong player appointed')
	if aim then lineup(m,a.side,aim) end
	a.fx,a.fy,a.facing=entry[1],entry[2],entry[3]
	a.x,a.y=a.fx >>> 16,a.fy >>> 16;a.visible=true
	local ha,hp,hb,hs=0x811c9dc5,0x811c9dc5,0x811c9dc5,0x811c9dc5
	local ci=1
	for t=out+31,release+5 do
		m.tick=t-0x94e
		if ci<=#commands and commands[ci]==t then a.command=commands[ci+1];ci=ci+2 end
		if kind==restart_kind.goal_kick then a:update() else a.restart_director:update() end
		if m.restarts.active_frame_work then m.restarts:update() end
		if t==out+41 then assert(aem.current('sfx',calls[kind]),'missing boundary call') end
		if not b.parked then b:advance(m.tick) end
		if t<placed then
			ha=(ha~(a.x&65535))*16777619;ha=(ha~(a.y&65535))*16777619;ha=(ha~a.facing)*16777619
		elseif t<=release then
			hs=(hs~(a.x&65535))*16777619;hs=(hs~(a.y&65535))*16777619
			if kind~=restart_kind.goal_kick or a.movement~=0 then hs=(hs~a.facing)*16777619 end
			if kind==restart_kind.throw_in or (kind==restart_kind.goal_kick and a.movement==0) then
				local kit<const> = a.kit<<16
				hp=(hp~(a.graphic|(a.plain&1==0 and kit or 0)))*16777619
				if a.layer2~=0 then hp=(hp~(a.layer2|(a.plain&2==0 and kit or 0)))*16777619 end
			end
		end
		assert((m.set_piece~=nil)==(t<whistle),'whistle at '..t)
		assert(b.kicks==(t<release and 0 or 1),'release at '..t)
		if t>=release then
			hb=(hb~b.x)*16777619;hb=(hb~b.y)*16777619;hb=(hb~b.z)*16777619
			hb=(hb~b.vz)*16777619;hb=(hb~b.speed)*16777619;hb=(hb~b.heading)*16777619;hb=(hb~b.flags)*16777619
		end
	end
	assert(m.score.caption==0)
	assert(ha==flight[6],'approach '..ha)
	assert(b.land_x==s16(flight[4]) and b.land_y==s16(flight[5]),'land '..b.land_x..' '..b.land_y)
	assert(hs==flight[9],'placing, aiming and release stance '..hs)
	assert(hp==flight[7],'submitted layers and palette '..hp)
	assert(hb==flight[8],'six ball ticks '..hb)
	if kind==restart_kind.corner then
		-- A direct goal interrupts play but must not cut off the scorer's
		-- kicking pose or allow the celebration to start during recovery.
		b.x,b.y,b.z=0x1a10<<16,0xe00<<16,0
		score.award(m,m.tick)
		assert(m.owner==a and a.assignment and a.action~=0)
		for turn=1,30 do match.advance(m,0) end
		assert(a.assignment and a.action==0 and not m.restart.active)
		for turn=1,30 do match.advance(m,0) end
		assert(not a.assignment and m.restart.active and m.score.goals[a.side]==1)
	end
end

local us_candidates<const> = {0x3c2,0xf61,0x1,0x2f2,0x130c,0x1,0x5b4,0xa0e,0x1,0xb8e,0x1781,0x1,0x676,0xc10,0x1,0xa99,0xd94,0x1,0xd3c,0x1292,0x1,0x608,0xb04,0x1,0x745,0xdb9,0x1,0x928,0x1041,0x1}

local goal_lines<const> = function(last)
	for goal=0,1 do
		for edge=0,1 do
			local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
			local x<const> = goal==0 and 0x1a08 or -0x1a08
			local y<const> = edge==0 and 0x900 or 0x1390
			m.ball.flags,m.ball.x,m.ball.y=last,x<<16,y<<16
			assert(not m.ball:resolve_boundaries(true))
			set.resolve_exit(m)
			local g<const> = m.set_piece
			assert(g.side==1-last and (g.kind==restart_kind.corner)==(last==goal))
			if g.kind==restart_kind.corner then
				assert(g.x==(goal==0 and 0x1a80 or -0x1a80) and g.y==(edge==0 and 0x80 or 0x1980))
			else assert(g.x==x and g.y==y) end
			m.scene:dispose()
		end
	end
end

-- World 2721: a miss travels behind the line before it meets the net.
-- The second field turn is already part of the restart announcement.
local outside_net<const> = function(side,y,heading,high,wall,speed)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	for i=1,250 do match.advance(m,0) end
	local ball<const> = m.ball
	ball.flags,ball.speed,ball.heading=0x1000,64,heading
	ball.x,ball.y=(side*0x19f0)<<16,y<<16
	ball.z,ball.vz=(high and 0x270 or 0x80)<<16,high and -0x5ffff or 0
	match.advance(m,0)
	local award<const> = side==1 and restart_kind.corner or restart_kind.goal_kick
	assert(m.set_piece.kind==award and ball.speed==64,'miss before net contact')
	match.advance(m,0)
	assert(ball.speed==speed,'net contact speed '..ball.speed)
	assert(ball.y >>> 16==wall and ball.heading==((-heading)&255),'side net did not return the ball')
	if high then assert(ball.z >>> 16==0x260 and ball.vz==0x4dfff,'roof did not return the ball') end
	match.advance(m,0)
	assert(ball.speed==speed and m.set_piece.kind==award and m.set_piece.side==1)
	assert(m.score.goals[0]==0 and m.score.goals[1]==0)
	m.scene:dispose()
end

return {kind='unit',phase_cycles={cold_far_line=135475200,throw_after_challenge=135475200},tests={
	near_miss_crowd=function()
		for _,y in ipairs({0x57f,0x580,0x1580,0x1581}) do
			local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
			aem.stop('reactions')
			m.ball.exit_x,m.ball.exit_y,m.ball.flags=-0x1a02,y,0x20
			set.resolve_exit(m)
			local reaction<const> = aem.current('reactions',assets.audio_cue_39)
			assert((reaction~=nil)==(enabled(0x39) and (y==0x580 or y==0x1580)),'crowd reaction at '..y)
			m.scene:dispose()
		end
	end,
	near_side_net=function() outside_net(1,0xabc,32,false,0xb00,32) end,
	far_side_net=function() outside_net(1,0x1144,224,false,0x1100,32) end,
	net_roof=function() outside_net(1,0xe00,0,true,0xe00,32) end,
	net_seam=function() outside_net(1,0xabc,32,true,0xb00,16) end,
	left_net_seam=function() outside_net(-1,0xabc,96,true,0xb00,16) end,
	dead_ball_hits_rear_net_without_changing_restart=function()
		for side=-1,1,2 do
			local field<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
			local ball<const> = field.ball
			ball.x,ball.y,ball.z=side*0x1af0<<16,0xe00<<16,0x100<<16
			ball.exit_x,ball.exit_y=side*0x1a02,0xabc
			ball.flags,ball.heading,ball.speed,ball.vz=0x20,side==1 and 0 or 128,64,0
			assert(not ball:resolve_boundaries(false))
			-- World 2.2O, 7CAC at 2624: force the crossing after the
			-- end-line call. Both nets slow the same shot on 2625..2627.
			for i,speed in ipairs({54,44,34}) do
				ball:advance(2624+i)
				assert(not ball:resolve_boundaries(false))
				field.field_effects:advance()
				assert(field.net.graphic~=0 and ball.speed==speed)
				assert(ball.exit_x==side*0x1a02 and ball.exit_y==0xabc)
			end
			set.resolve_exit(field)
			assert(field.set_piece.kind==(side==1 and restart_kind.corner or restart_kind.goal_kick))
			field.scene:dispose()
		end
	end,
	dead_ball_hits_post_without_changing_restart=function()
		local field<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local ball<const> = field.ball
		ball.x, ball.y, ball.z = 0x1a08 << 16, 0xb0a << 16, 0x40 << 16
		ball.exit_x, ball.exit_y = 0x1a02, 0xabc
		ball.flags, ball.heading = 0x1320, 0xc1
		assert(not ball:resolve_boundaries(false))
		assert(ball.x == 0x19ff << 16 and ball.heading == 0xbf and ball.flags == 0x1020)
		assert(ball.exit_x == 0x1a02 and ball.exit_y == 0xabc)
	end,
	first_crossing_survives_wall_and_keeper_delay=function()
		local field<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		for tick=1,250 do match.advance(field,0) end
		local ball<const> = field.ball
		field.flow:transition_to('/keeper_possession')
		ball.x, ball.y, ball.flags = 0x1a08 << 16, 0x1901 << 16, 1
		assert(not ball:resolve_boundaries(false))
		ball.x, ball.y = 0x1b10 << 16, (0x1c08 << 16) | 9
		ball.heading, ball.speed = 47, 79
		assert(not ball:resolve_boundaries(false))
		assert(ball.heading == 209 and ball.speed == 39 and ball.y == (0x1c00 << 16) + 9)
		ball.parked = true
		field.flow:transition_to('/open_play')
		match.advance(field,0)
		local restart<const> = field.set_piece
		assert(restart.kind == restart_kind.throw_in and restart.side == 0)
		assert(restart.x == 0x1a08 and restart.y == 0x1901 and not ball.exit_x)
	end,
	keeper_service_cancels_pending_exit=function()
		local field<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		for tick=1,250 do match.advance(field,0) end
		local ball<const> = field.ball
		ball.x, ball.y = -0x1a08 << 16, 0xe00 << 16
		assert(not ball:resolve_boundaries(false) and ball.exit_x == -0x1a08)
		ball.flags, ball.parked = 0x400, true
		field.flow:transition_to('/open_play')
		match.advance(field,0)
		assert(not ball.exit_x and not field.set_piece)
	end,
	-- No division of the task here: a pad held at kickoff drives all 22
	-- actors, officials and the live ball. The full-field receiver/angle
	-- difference after release is recorded in uitbal.md, not made a spec.
	throw_after_challenge=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		for i=0x94e,0xac4 do match.advance(m,i>=0xa2e and 1 or 0) end
		-- 177B0 prefers the second player within 0x500, even mid-strike.
		local closest<const>,thrower<const> = m.players[12],m.players[13]
		closest.x,closest.y=0x40,0x1980
		thrower.x,thrower.y=0x40,0x1900
		thrower.state_machines:dispatch('standing_strike')
		for i=1,120 do
			match.advance(m,0)
			if m.ball.parked and m.owner==thrower and thrower.throw_strip then return end
		end
		error('second player did not take the throw')
	end,
	cold_far_line=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		local thrower,whistled,released
		for i=0x94e,0xbb0 do
			local restart<const> = m.set_piece
			match.advance(m,i>=0xa2e and 1 or 0)
			local b<const> = m.ball
			if i==0xaa7 then
				assert(m.set_piece.kind==restart_kind.throw_in and m.set_piece.x==0x40 and m.set_piece.y==0x190a and b.flags==0x8840)
			elseif i==0xac5 then
				thrower=m.set_piece.taker;assert(thrower==m.players[20] and not b.parked)
			end
			if i==0xaec then assert(b.parked and m.owner==thrower and thrower.throw_strip) end
			if restart and not m.set_piece then assert(i==0xb5f and b.parked);whistled=true end
			if whistled and not released and not b.parked then
				assert(i==0xb68 and b.speed==32 and b.flags&0x40~=0);released=true
			end
			if released and b.flags&0x8000~=0 then
				assert(b.flags&0xe0==0 and m.owner~=thrower);return
			end
		end
		error('no legal first receiver after the throw')
	end,
	last_touch_home=function() goal_lines(0) end,
	last_touch_away=function() goal_lines(1) end,
	touch_far=function()
		compare(0x2,
			0x13,
			{0xaa7,0x40190a,0x0,0x8840},
			{0xf9bcffff,0x17560000,0xc0,0xaf59,0x9fcc,0x3b14,0x0},
			{0xaec,0xb5f,0xb68,0x2e1,0x11f1,0xaa332a32,0x6c989a99,0xe48314f3,0xadfad37d},
			{0xaec,0x3b},
			{0x3e6,0xea8,0x1,0x2f9,0x12b0,0x1,0xc00,0xa68,0x1,0xae0,0x15dd,0x1,0x4,0xb7d,0x1,0x42,0x1263,0x1,0xf91a,0xae6,0x1,0xf9ae,0xf48,0x1,0xf9bc,0x1756,0x1,0xf107,0xf13,0x1},
			{0x135e,0xb2e,0x1,0x1364,0x10de,0x1,0xe7c,0x89c,0x1,0xeda,0x1398,0x1,0x356,0x7ac,0x1,0x346,0x10d6,0x1,0xfb04,0x8be,0x1,0xfbfa,0xb1e,0x1,0x30,0x197a,0x0,0xf2d4,0xb9e,0x1})
	end,
	touch_us=function()
		compare(0x2,
			0x5,
			{0xd9e,0x128200fd,0xb,0x4841},
			{0xa990000,0xd940000,0xd0,0x0,0xb11e,0x5826,0x0},
			{0xe0f,0xf0a,0xf13,0x1268,0x8a8,0xcf838d58,0x2ecce421,0x360c0c8d,0x9175fca2},
			{0xe0f,0x37,0xe70,0x3f},
			us_candidates)
	end,
	touch_aim=function()
		compare(0x2,
			0x5,
			{0xd9e,0x128200fd,0xb,0x4841},
			{0xa990000,0xd940000,0xd0,0x0,0xb11e,0x5826,0x0},
			{0xe0f,0xe2a,0xe33,0xcbf,0x651,0xcf838d58,0x9ef6e421,0x67084d8d,0xff5bd382},
			{0xe0f,0x37,0xe2a,0x17},
			us_candidates)
	end,
	corner=function()
		compare(0x1,
			0xc,
			{0xd03,0x1a0612b0,0xa,0x824},
			{0xcfa0000,0x12ae0000,0x0,0x174e,0x9506,0x11dc,0x0},
			{0xd71,0xdbb,0xdbb,0x13aa,0xa02,0x5d2cbb35,0x811c9dc5,0x5ec6c0bf,0x9a44d96f},
			{0xd71,0x3f},
			{0xc04,0xf9a,0x1,0xcfa,0x12ae,0x1,0xbd6,0xbde,0x1,0x776,0x168c,0x1,0x444,0xba4,0x1,0x3fa,0x13f4,0x1,0xfbd4,0xb3a,0x1,0xfc38,0xe34,0x1,0xfccc,0x1636,0x1,0xf41c,0xe40,0x1})
	end,
	wide_shot=function()
		compare(0x0,
			0x15,
			{0xe1c,0xe5d008ee,0x1,0x824},
			{0xe6fc4eef,0xaaa4f30,0xa0,0xddb,0xd0d8,0x8f78,0x0},
			{0xe46,0xeec,0xeec,0xf8a0,0x1477,0x96027569,0x4e8a4765,0x3aff0783,0x2385136},
			{0xe46,0x3e})
	end,
}}
