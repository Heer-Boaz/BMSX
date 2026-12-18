require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local assets<const> = require('cart_assets')
local controls<const> = require('game/controls')
local aem<const> = require('cartlib/aem')
local stands<const> = require('game/stands')
local enabled<const> = require('game/sound').enabled
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local possession<const> = require('services/possession')
local kick<const> = require('game/kick')
local orders<const> = require('game/orders')
local actions<const> = require('rules/special_menu')
local set_piece<const> = require('game/set_piece')

local lob<const> = function(height,extend)
	local season<const> = cup.new(0x13,0,0)
	if extend then
		local second<const> = season.pads[1]
		controls.admit(second)
		second.side,second.member=1,7
	end
	local m<const> = field_entry(season,extend and 11 or 6,1,3,0)
	if extend then
		while not m:has_tag('live_play') do m:advance(0) end
		m.score.minutes,m.score.seconds,m.score.goals[1]=0,0,1
		m.credits=1
		for i=1,168 do m:advance(0) end
		m:advance(128)
		for i=1,181 do m:advance(0) end
		assert(not m.result and m.teams[1].count==0)
	end
	m.flow:transition_to('/open_play')
	local keeper<const>,shooter<const>,ball<const> = m.players[11],m.players[12],m.ball
	keeper.x,keeper.y=5500,0xe80
	keeper.fx,keeper.fy=keeper.x<<16,keeper.y<<16
	ball.x,ball.y,ball.z=4096<<16,keeper.fy,height<<16
	possession.claim(m,shooter)
	kick.launch(m,shooter,0,54,34<<16)
	return m,keeper,ball
end

-- World 114B0: a diagonal shot aimed wide can still draw the keeper.
-- The 32-tick projection travels 059C by 03BF or FA63 by FC40.
local diagonal<const> = function(x,y,saved)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	m.flow:transition_to('/open_play')
	local sign<const> = x<0 and -1 or 1
	local keeper<const>,shooter<const>,ball<const> = m.players[x<0 and 22 or 11],m.players[x<0 and 1 or 12],m.ball
	keeper.x,keeper.y=x+sign*500,y+sign*334
	keeper.fx,keeper.fy=keeper.x<<16,keeper.y<<16
	ball.x,ball.y,ball.z=x<<16,y<<16,250<<16
	possession.claim(m,shooter)
	kick.launch(m,shooter,x<0 and 0x98 or 0x18,54,34<<16)
	for tick=0xa66,0xa70 do
		m.tick=tick-m.field_clock
		if tick==0xa70 then m.rng=x<0 and 0x3223 or 0x132a end
		keeper:update()
		if tick<0xa70 then
			assert(ball.speed==54 and not keeper.has_ball)
			ball:advance(tick)
		end
	end
	if not saved then assert(not keeper.has_ball and ball.speed==54)
	elseif x<0 then assert(keeper.has_ball and ball.parked)
	else assert(not keeper.has_ball and ball.speed==27) end
	m.scene:dispose()
end

-- The projector can reject a keeper without suspending his task. Fold
-- exactly the ordered composites submitted to 2f7a, not a stale pose.
local pose<const> = function(h,a)
	h=(h~a.fx)*16777619;h=(h~a.fy)*16777619;h=(h~a.fz)*16777619
	h=(h~a.facing)*16777619
	if not a.visible then return h*16777619 end
	local n<const> = 1+(a.layer2~=0 and 1 or 0)+(a.layer3~=0 and 1 or 0)
	h=(h~n)*16777619;h=(h~a.graphic)*16777619
	if a.layer2~=0 then h=(h~a.layer2)*16777619 end
	if a.layer3~=0 then h=(h~a.layer3)*16777619 end
	return h
end

-- Original shot releases, before the next keeper dispatch. The touch
-- word belongs to the rest of the match; all prediction, motion, contact,
-- flight, layers and recovery are computed by production BLua32.
local replay<const> = function(t,e,last,fx,fy,face,gait,x,y,z,vz,heading,r,ek,eb)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	local a<const>,b<const> = m.players[11],m.ball
	m.flow:transition_to('/open_play');m.rng=r
	a.fx,a.fy,a.x,a.y=fx,fy,fx >>> 16,fy >>> 16
	a.facing,a.gait=face,gait;a.visible=true
	b.kicks=1;b.flags=0x5001;b.x,b.y,b.z,b.vz=x,y,z,vz;b.speed=54;b.heading=heading
	local hk,hb=0x811c9dc5,0x811c9dc5
	for i=t+1,last do
		m.tick=i-0x94e;a:update();a:publish_pose();b:advance(m.tick)
		hk=pose(hk,a)
		if i<=e then
			hb=(hb~b.x)*16777619;hb=(hb~b.y)*16777619;hb=(hb~b.z)*16777619;hb=(hb~b.vz)*16777619
			hb=(hb~b.speed)*16777619;hb=(hb~b.heading)*16777619;hb=(hb~b.flags)*16777619
		end
	end
	assert(hk==ek,'keeper motion and submitted layers: '..hk)
	assert(hb==eb,'ball through palm contact: '..hb)
end
-- World 2.2O: the ball reaches the keeper after his field turn at 2700.
local pickup<const> = function(height)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	m.flow:transition_to('/open_play')
	stands.silence()
	local keeper<const>,ball<const> = m.players[11],m.ball
	keeper.x,keeper.y,keeper.facing=0x17ca,0xd86,128
	keeper.fx,keeper.fy=keeper.x<<16,keeper.y<<16
	ball.x,ball.y,ball.z=keeper.fx,keeper.fy,height<<16
	ball.flags,ball.heading,ball.speed,ball.vz,ball.contact_delay=0x5001,128,54,0,0
	possession.resolve_contacts(m)
	assert(keeper.has_ball)
	ball:advance(2700)
	return m,keeper,ball
end

local reception<const> = function(height,response,turn)
	local m<const>,keeper<const>,ball<const> = pickup(height)
	for tick=2701,turn do
		m.tick=tick-m.field_clock
		keeper:update()
		if tick==2712 or tick==turn then
			assert(keeper.x==0x170a and keeper.y==0xd86 and ball.speed==8,'slide at '..tick..': '..keeper.x)
		end
		if tick==response-1 or tick==response then
			assert((aem.current('break')~=nil)==(tick==response and enabled(stands.reaction)),'reaction at '..tick)
		end
		if tick>=turn-1 then
			assert((aem.current('terrace')~=nil)==(tick==turn and enabled(stands.ambience)),'turn at '..tick)
		end
	end
	m.scene:dispose()
end

return {kind='unit',phase_cycles={open_play_both_goals=67737600},tests={
	high_pickup=function() reception(250,2713,2743) end,
	low_pickup=function() reception(64,2747,2747) end,
	pickup_outside_area=function()
		local m<const>,keeper<const> = pickup(250)
		keeper.x,keeper.fx=0x1990,0x1990<<16
		m.tick=2701-m.field_clock
		keeper:update()
		assert(keeper.x==0x1965)
		m.scene:dispose()
	end,
	keeper_punt=function()
		local m<const>,keeper<const>,ball<const> = pickup(250)
		controls.assign(m.cup.pads[0],keeper)
		keeper.command,keeper.last_command=63,47
		aem.stop('sfx')
		for tick=2701,2801 do
			m.tick=tick-m.field_clock
			keeper:update()
			if tick==2777 then
				assert(not keeper.has_ball and ball.z>>16==320 and ball.speed==29,'punt drop')
				assert(not aem.current('sfx',assets.audio_cue_1a),'kick sounded on release from hands')
			end
			if not ball.parked then ball:advance(tick) end
		end
		assert(ball.speed==40 and ball.heading==128 and ball.vz>0,'punt strike')
		assert(aem.current('sfx',assets.audio_cue_2d) and aem.current('sfx',assets.audio_cue_19))
		m.scene:dispose()
	end,
	-- 11FF8 reads the live threshold. USA starts on zero in round
	-- one, then holds rolls through eight after a paid extension.
	extension_catch=function()
		for roll=8,9 do
			local m<const>,keeper<const>,ball<const> = lob(650,true)
			for tick=2700,2744 do
				m.tick=tick-m.field_clock
				if tick==2744 then m.rng=roll==8 and 0xf365 or 0x3365 end
				keeper:update()
				if not ball.parked then ball:advance(tick) end
			end
			if roll==8 then assert(keeper.has_ball and ball.parked,'keeper should hold the lob')
			else assert(not keeper.has_ball and ball.speed==27,'keeper should punch the lob') end
			m.scene:dispose()
		end
	end,
	diagonal_depth=function()
		diagonal(0x12e4,0xdac,false)
		diagonal(0x12e5,0xdac,true)
		diagonal(-0x12e3,0xe54,false)
		diagonal(-0x12e4,0xe54,true)
	end,
	diagonal_width=function()
		diagonal(0x1388,0xf20,true)
		diagonal(0x1388,0xf21,false)
	end,
	diving_catch=function()
		local m<const>,keeper<const>,ball<const> = lob(650)
		stands.silence()
		for tick=2700,2744 do
			m.tick=tick-m.field_clock
			if tick==2744 then m.rng=0xf363 end
			keeper:update()
			if not ball.parked then ball:advance(tick) end
			if tick==2743 then assert(not keeper.has_ball and not aem.current('break')) end
		end
		assert(keeper.has_ball and ball.parked,'missed diving catch')
		assert((aem.current('break')~=nil)==enabled(stands.reaction))
		m.scene:dispose()
	end,
	-- World 120A2 / D9C0: after steering through east, the parry
	-- sends the lob north-west. Steering down still bends it north.
	steer_parried_lob=function()
		local m<const>,keeper<const>,ball<const> = lob(736)
		ball.heading=256
		for tick=2701,2746 do
			m.tick=tick-m.field_clock
			if tick==2745 then m.rng=5935 end
			keeper:update()
			ball:advance(tick)
		end
		assert(ball.speed==27 and ball.y >>> 16==3691,'lob did not rebound')
		m.cup.special_menu=true
		local pad<const> = m.cup.pads[0]
		pad.order,pad.curving=actions.banana,true
		for tick=2747,2750 do
			m.tick=tick-m.field_clock
			orders.poll(m,1,0,0)
			keeper:update()
			ball:advance(tick)
		end
		assert(ball.x >>> 16==6328 and ball.y >>> 16==3638,'rebound '..(ball.x >>> 16)..','..(ball.y >>> 16))
		m.scene:dispose()
	end,
	turn_after_deflected_lob=function()
		local m<const>,keeper<const>,ball<const> = lob(100)
		keeper.x,keeper.y=6100,0xfac
		keeper.fx,keeper.fy=keeper.x<<16,keeper.y<<16
		for tick=2700,2737 do
			m.tick=tick-m.field_clock
			keeper:update()
			ball:advance(tick)
			if tick==2729 then ball.heading=64 end
			if tick==2736 then assert(keeper.x==6100 and keeper.facing==128) end
		end
		assert(keeper.x>6100 and keeper.y>0xe80 and keeper.facing==120,'keeper waited too long for the original shot')
		m.scene:dispose()
	end,
	lob_over_crossbar=function()
		local m<const>,keeper<const>,ball<const> = lob(650)
		for tick=2700,2716 do
			m.tick=tick-m.field_clock
			keeper:update()
			if tick==2711 then ball.x=0x19ff<<16 end
			ball:advance(tick)
			if tick==2711 then
				assert(not ball:resolve_boundaries(true))
				set_piece.resolve_exit(m)
			elseif tick>2711 then
				assert(keeper.x==5775 and keeper.z==0,'keeper continued running after the ball went out')
			end
		end
		m.scene:dispose()
	end,
	-- 17648 → 17562: align the appointment with a real dive. The sign
	-- keeps advancing while the keeper completes the airborne part.
	goal_kick_during_dive=function()
		local m<const>,keeper<const>,ball<const> = lob(650)
		for tick=2700,2743 do
			m.tick=tick-m.field_clock
			keeper:update()
			ball:advance(tick)
		end
		m.tick=2744-m.field_clock
		ball.y=0x100<<16
		keeper:update()
		ball.exit_x,ball.exit_y,ball.flags=0x1a02,0xe00,0x21
		set_piece.resolve_exit(m)
		for i=1,29 do m.restarts:update() end
		assert(keeper.z>0 and not keeper.has_ball)
		m.restarts:update()
		local turn=30
		repeat
			keeper:update()
			assert(not keeper.has_ball,'keeper took the goal kick before landing')
			m.restarts:update()
			turn=turn+1
			if turn==41 then assert(aem.current('sfx',assets.audio_cue_0c),'goal kick call delayed by the dive') end
		until keeper.z==0
		assert(turn>=41,'the dive must overlap the announcement')
		keeper:update()
		assert(keeper.has_ball,'take possession on the turn after landing')
		m.scene:dispose()
	end,
	whistle_before_takeoff=function()
		-- Even launch: catch attempt. Odd launch: a punch can still
		-- deflect the dead ball, but must never grant possession.
		for start=2700,2701 do
			local m<const>,keeper<const>,ball<const> = lob(650)
			for tick=start,start+44 do
				m.tick=tick-m.field_clock
				keeper:update()
				ball:advance(tick)
				if tick==2743 then m:award_foul(m.players[13],m.players[1],0) end
			end
			assert(not keeper.has_ball and keeper.z==29)
			assert(ball.speed==(start==2700 and 54 or 27),'wrong contact after whistle')
			m.scene:dispose()
		end
	end,
	descending_lob_on_the_line=function()
		-- World 2701: the lob clears the keeper's first reach. At the
		-- goal line only the middle trajectory needs no jump at all.
		for height=736,738 do
			local m<const>,keeper<const>,ball<const> = lob(height)
			for tick=2701,2745 do
				m.tick=tick-m.field_clock
				keeper:update()
				ball:advance(tick)
			end
			if height==737 then
				m.tick=m.tick+1
				keeper:update()
				possession.resolve_contacts(m)
				assert(keeper.z==0 and keeper.has_ball,'expected a standing reception')
			else
				assert(keeper.z==29 and ball.speed==27 and ball.x >>> 16<6472,
					'low parry from '..height..': jump '..keeper.z..', ball speed '..ball.speed)
			end
			m.scene:dispose()
		end
	end,
	open_play_both_goals=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		local h=0x811c9dc5
		for i=0x94e,0xad5 do
			match.advance(m,i>=0xa65 and i<0xaa1 and 8 or 0)
			h=pose(pose(h,m.players[11]),m.players[22])
		end
		assert(h==0xe8cdaa5b,'both keepers from field entry: '..h)
	end,
	short_lateral_parry=function()
		replay(0xc51,0xc6e,0xc93,0x180c3ab2,0xebfb4fa,0x78,0x40,0x143fa2c8,0x100a8b8e,0x28e000,0x282000,1,0x97d8,0x6ab762c5,0x0ac23bb1)
	end,
	diagonal_dive=function()
		replay(0xd1b,0xd3d,0xd46,0x183b2f52,0x100f4990,0x69,0x90,0x16c286c0,0x1052ee1a,0x283000,0x282000,0xdf,0x258b,0xf77e1ff9,0x422605fc)
	end,
	high_lateral_parry=function()
		replay(0xd53,0xd7d,0xd7d,0x171bd004,0xe1af280,0xc1,0x48,0x15435632,0xd57e06c,0x285000,0x282000,0xf4,0x281f,0xf2e6a3aa,0x65e8622c)
	end,
}}
