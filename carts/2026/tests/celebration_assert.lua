local relations<const> = require('game/relations')
local rom<const> = require('bmsx/assets')
local assign<const> = require('game/controls').assign
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local clock<const> = require('cartlib/clock')
local score<const> = require('game/score')

-- Cold 2.2O inputs: registers at the goal plane, then the actor words,
-- camera work area and RNG at the handoff to 24ac6. No subsequent state
-- is supplied to the simulation. See dev/tools/restart_digests.py.
local usa<const> = {
	start=0xe40,goal=0xe21,scorer=2,selected=2,kind=7,
	rng=0xa6f3,minutes=1,seconds=27,fraction=21,
	ball={0xe5db5f26,0x10c4c014,0x624000,0x1000,63,108,0xffe60000},
	camera={-400,185,-6697,4151,8,236,14,-2,0},actors={
		{-3913,3013,128}, {-5558,3683,112}, {-5980,1588,64}, {-5101,4626,128},
		{-3838,1875,96}, {-3878,2742,96}, {-2864,4013,128}, {-1908,2023,96},
		{-1853,2897,128}, {-1582,5065,128}, {6088,3554,128}, {-1502,2656,128},
		{-1650,4731,128}, {-2519,1733,96}, {-2519,5966,160}, {-3392,2427,96},
		{-3427,4441,128}, {-5419,2229,96}, {-5221,3584,128}, {-5598,5528,160},
		{-6131,2694,72}, {-6230,4029,84},
	},staff={
		{1,44,-1,2}, {2,0,8,20}, {3,14,7,2}, {4,0,10,20}, {5,42,4,2}, {6,0,3,20}, {7,32,5,2}, {8,0,6,20}
	},bench={
		coach=1, watch=176, frame=12, rest=81, next_exercise=11,
	}
}
local france<const> = {
	start=0x13d7,goal=0x13b8,scorer=16,selected=10,kind=4,
	rng=0x21c5,minutes=0,seconds=53,fraction=36,
	ball={0x1a1e0a8c,0xcc3bd9a,0x185c000,0x5001,63,246,0x10e000},
	camera={395,116,6644,3054,8,138,-8,-2,0},actors={
		{1806,3063,0}, {1885,3865,0}, {2713,1694,0}, {2916,6019,224},
		{3741,2998,0}, {4883,2714,0}, {1096,3395,0}, {5430,3074,128},
		{5202,2814,0}, {6257,3610,216}, {6024,3422,139}, {6407,2578,32},
		{5582,4009,224}, {4745,2983,0}, {4865,6065,224}, {6562,3374,216},
		{4921,4520,224}, {1902,2599,0}, {1701,4057,0}, {1755,5876,224},
		{-324,3891,0}, {-6105,3546,3},
	},staff={
		{1,18,0,2}, {2,0,6,20}, {3,9,0,2}, {5,11,7,2}, {6,0,10,20}, {7,46,16,2}, {8,0,19,20}, {9,41,6,1}, {10,0,7,19}
	},bench={
		coach=4, watch=167, frame=9, rest=137, next_exercise=29,
	}
}

-- Only kinds 7 and 4 were selected by an unmodified game. For the other
-- five runs the debugger changed *only* 4127d1 at 16fae on the French goal.
-- Each row: return, spot, kickoff caption command, live; explicit pose
-- interval; hashes of scorer, poses, lens, pan, 64 centre steps, 20 homes,
-- coach draws and goal-line draws (in original task order).
local runs<const> = {
	{0x14ef,0x152b,0x1645,0x16c1,0x13d7,0x14ee,0x94ecbf45,0xc1151fd0,0x240a1dc5,0xbea1b370,0xb7018edc,0x491ecced,0x36a0631f,0xcfe2a906},
	{0x162d,0x1669,0x16d0,0x174c,0x14b7,0x162c,0x4c6c2a64,0x01a7bdd1,0xd00c8e45,0x63c8259d,0x8f0a37d5,0x491ecced,0xb0b2730c,0x3ea3ca7f},
	{0x160d,0x1649,0x16b9,0x1735,0x14cf,0x160c,0xcfc749cf,0x1112f14b,0x85a02645,0xdb9968bf,0x7b5a121b,0x491ecced,0x86ad7dfb,0xf69bb04e},
	{0x1671,0x16c2,0x1735,0x17b1,0x14fc,0x161e,0x26ee04b6,0xf18d38fc,0x3e9d9b45,0x0244ece0,0x2dcb5ce5,0x491ecced,0xc9aab2cd,0x2552b46f},
	{0x16a5,0x16e1,0x178a,0x1806,0x15a1,0x16a4,0x196ce828,0x005f6b50,0xa2d53245,0xe0a953f3,0x08c1045b,0x491ecced,0xf5d4ec74,0x3aa2923e},
	{0x16a7,0x16e3,0x178c,0x1808,0x15a3,0x16a6,0xdab2cb5e,0xe4cd2490,0xc39e11c5,0xdaa9da31,0x08c1045b,0x491ecced,0x55c57362,0x3aa2923e},
	{0x1049,0x1085,0x116c,0x11e8,0xf83,0x1048,0x3f4c4f12,0xd4ef2911,0xb6404485,0x10a325e0,0x514f343b,0x184d7f2d,0x5147d5ad,0x60cfd498},
}

local sprites<const> = require('video/pitch_sprites')
local kit<const> = require('content/footballer_poses')
local count_duet<const> = function(picture,graphic)
	if graphic>=kit.pair_right and graphic<kit.pair_left+5 then
		picture.poses=picture.poses+1
	end
end

local compare<const> = function(t,f,kind,prior)
	t:wait_until('world started',function() return tournament~=nil end,100)
	local e<const> = runs[kind]
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0,t)
	local b<const>,s<const>,c<const> = m.ball,m.score,m.tracking
	local owner<const> = m.players[f.scorer]
	owner.goals=prior or 0
	m.owner=owner;assign(m.cup.pads[0],m.players[f.selected])
	local v<const> = f.ball
	b.x,b.y,b.z,b.flags,b.speed,b.heading,b.vz=v[1],v[2],v[3],v[4],v[5],v[6],v[7]
	s.minutes,s.seconds,s.fraction=f.minutes,f.seconds,f.fraction
	-- Vary the scoring circumstances, not the chosen routine.
	if kind==1 then s.seconds=30 end
	local seconds<const> = s.seconds
	score.award(m,kind==f.kind and f.goal or kind-2)
	for i=1,22 do
		local a<const>,r<const> = m.players[i],f.actors[i]
		a.x,a.y,a.facing=r[1],r[2],r[3];a.approach=false
	end
	for i=f.goal+1,f.start-1 do
		-- At handoff the players still see the previous ball publication.
		if i==f.start-1 then relations.rank(m,m.ranks,b.x//65536,b.y//65536,true) end
		b:advance(i);m.net:advance(b);m.state_machines:update_clock(clock.gameplay)
		m.field_effects:advance()
	end
	assert(m:has_tag('scorer_released') and not m.restart.active)
	local k<const> = f.camera
	c.subject=b;m.scroll_x,m.scroll_y=k[1],k[2]
	c.x,c.y,c.heading,c.lead,c.delay,c.last_dx,c.last_dy=k[3],k[4],k[5],k[6],k[7],k[8],k[9]
	-- Both captures have one visible trio. The first substitute is
	-- mid-exercise (eight turns left in pose 2 or one left in pose 1).
	local seats<const> = f.bench
	local coach<const> = m.bench[seats.coach]
	local active<const>, resting<const> = m.bench[seats.coach+1], m.bench[seats.coach+2]
	coach.state_machines:transition_to('coach:/watch')
	coach.wait = seats.watch
	active.state_machines:transition_to('substitute:/first')
	active.timelines:seek('body',seats.frame)
	active.repeats, active.wait = 2, seats.rest
	resting.state_machines:transition_to('substitute:/rest_first')
	resting.wait = seats.next_exercise
	-- All admitted attendants are tracking the ball at handoff. A
	-- negative hold selects another look on their next visible turn.
	for index, row in ipairs(f.staff) do
		local member<const> = m.goal_line[row[1]]
		member.state_machines:dispatch('enter_view')
		member.delay, member.hold, member.cell = row[2], row[3], row[4]
		m.goal_line.order[index] = row[1]
	end
	m.goal_line.count = #f.staff
	if f.scorer==16 then
		-- Slot 7 is three ticks into the third get-up pose when the
		-- goal is scored. The celebration waits for the real recovery.
		local a<const> = m.players[8]
		a.state_machines:transition_to('duel:/victim/get_up')
		a.timelines:seek('contact',87)
	end
	m.rng=f.rng;m.tick=f.start-0x94e
	local run,pose,lens,pan,centre,homes=0x811c9dc5,0x811c9dc5,0x811c9dc5,0x811c9dc5,0x811c9dc5,0x811c9dc5
	local active,spot,display=0,0,0
	local prop_turns,airborne,top,joined=0,0,0,0
	local picture<const> = {}
	local bench,staff=0x811c9dc5,0x811c9dc5
	local whistles=0
	m.referee:on({event='blow_whistle',handler=function() whistles=whistles+1 end})
	for tick=f.start,e[4]+150 do
		if (tick-f.start)%40==0 then t:wait_ticks(1) end
		match.advance(m,0)
		-- World 410668: seven turns facing the ball before taking up the ready pose.
		if f==usa and tick>=0x1067 and tick<=0x106e then
			local pose<const> = tick<0x106e and kit.face_ball or kit.ready
			local body<const> = m.players[18].graphic
			assert(body>=pose and body<pose+8,'return stance at '..tick..': '..body)
		end
		-- World 410068: only the slide changes from running to circling
		-- while facing the scorer. The two duets keep the running cadence.
		local runner<const> = m.players[12]
		if kind==2 or kind==3 or kind==5 or kind==6 then
			local circling<const> = runner.graphic>=kit.circle and runner.graphic<kit.look_back
			assert(circling==(kind==2 and tick>=0x14f0 and tick<=0x162f),'unexpected circling pose at '..tick)
		end
		if kind==2 and tick==0x14f0 then
			assert(runner.graphic==kit.circle+8+4,'slide: restart the circling gait on the approach beat')
		elseif kind==2 and tick==0x14f8 then
			assert(runner.graphic==kit.circle+32+3,'slide: look inward while running across the goal')
		elseif kind==3 and tick==0x13d8 then
			assert(runner.graphic==kit.run+1,'solo: teammates run around the scorer')
		elseif (kind==5 or kind==6) and tick==0x14fc then
			assert(runner.graphic==kit.run+32+4,'duet: keep running when the partner arrives')
		end
		-- 250AE: a change of destination does not restart the running
		-- cycle. Only players who stopped to pose start on the first step.
		if kind==2 and tick==0x1630 then
			assert(runner.graphic==kit.run+8+3,'keep the last circling beat on the run home')
		elseif kind==4 and tick==0x161f then
			assert(owner.graphic==kit.run+4,'start a fresh stride after the group pose')
		elseif kind==4 and tick==0x1671 then
			assert(owner.graphic==kit.run+16+4,'keep the scorer in stride when turning home')
		elseif kind==5 and tick==0x16a6 then
			assert(runner.graphic==kit.run+40+6,'keep running after the jumping duet')
		elseif kind==6 and tick==0x16a8 then
			assert(runner.graphic==kit.run+48+6,'keep running after the waving duet')
			assert(owner.graphic==kit.run+6 and m.players[17].graphic==kit.run+5,'both partners start afresh')
		end
		if kind==5 or kind==6 then
			if owner.prop then
				prop_turns=prop_turns+1
				top=math.max(top,owner.draw_z)
			elseif owner.draw_z>0 then
				airborne=airborne+1
				if airborne==24 then
					picture.poses=0
					sprites.compose(m,picture,count_duet)
					assert(picture.poses==2,'both players must be visible until landing')
				end
			end
			local partner<const> = m.restart.partner
			if partner and owner.x==partner.x and owner.y==partner.y and owner.draw_z==0 then
				joined=joined+1
				-- 24D3E: the landing pose already contains both players.
				if joined==1 or joined==260 then
					picture.poses=0
					sprites.compose(m,picture,count_duet)
					assert(picture.poses==1,'expected one combined pose, got '..picture.poses)
				end
			end
		end
		if f==france and kind==4 then
			-- 136B6 → BC98: the fourth USA player runs back off camera.
			-- His first ten visible steps use the normal field gait.
			if tick>=0x16a5 and tick<=0x16ae then
				local runner<const> = m.players[4]
				local step<const> = tick<0x16a7 and 0 or tick<0x16a9 and 8 or tick<0x16ac and 16 or 24
				assert(runner.visible and runner.graphic==kit.run+step+5,'returning USA player at '..tick..': '..runner.graphic)
			end
			-- 17118 / 171da on a paid World game. Neither boundary
			-- coincides with starting or stopping the large score slide.
			assert((s.info.name~=nil)==(tick>=0x145b and tick<0x1686),'French scorer FIX at '..tick)
			if prior then
				assert((s.banner~=nil)==(tick>=0x145e and tick<0x14d8),'milestone visibility')
				assert(s.large==(tick>=0x14db and tick<0x1555),'large result overlaps milestone')
				if tick==0x1486 then assert(s.slide==0 and s.banner.image==(prior==2 and rom.image_announce_hat_trick_addr or rom.image_announce_double_hat_trick_addr)) end
			end
			if tick==0x145b then
				assert(string.from_bytes(s.info.country,3)=='FRA' and string.from_bytes(s.info.name,13)=='   N.MONLO   ')
				assert(s.info.shirt==7 and s.info.goals==1+(prior or 0) and s.info.fouls==0)
			end
		end
		if tick<e[1] then
			run=(run~(owner.x&65535))*16777619;run=(run~(owner.y&65535))*16777619;run=(run~owner.facing)*16777619
			lens=(lens~c.angle)*16777619;lens=(lens~c.focal)*16777619
			pan=(pan~(m.scroll_x&65535))*16777619;pan=(pan~(m.scroll_y&65535))*16777619
		end
		if tick>=e[5] and tick<=e[6] then
			pose=(pose~tick)*16777619;pose=(pose~owner.graphic)*16777619
			if f==usa then
				assert(owner.layer2==0 and owner.layer3==0,'standing layers under the lineup pose')
			end
		end
		if tick>=e[1] and tick<e[1]+64 then
			centre=(centre~(b.x>>16))*16777619;centre=(centre~(b.y>>16))*16777619
			centre=(centre~c.angle)*16777619;centre=(centre~c.focal)*16777619
		end
		local g<const> = m.restart
		if b.parked and active==0 then active=tick end
		if g.spotted and spot==0 then spot=tick end
		if s.caption==2 and display==0 then display=tick end
		for i=1,6,3 do
			local coach<const> = m.bench[i]
			if coach.visible then
				bench=(bench~tick)*16777619;bench=(bench~(i-1))*16777619;bench=(bench~coach.pose)*16777619
			end
		end
		for j=1,m.goal_line.count do
			local i<const> = m.goal_line.order[j]
			local a<const> = m.goal_line[i]
			staff=(staff~tick)*16777619;staff=(staff~(i-1))*16777619;staff=(staff~a.pose)*16777619
		end
		if m:has_tag('live_play') then
			for i=1,22 do
				local a<const> = m.players[i]
				if a.slot~=10 then homes=(homes~(a.x&65535))*16777619;homes=(homes~(a.y&65535))*16777619 end
			end
			if kind==5 or kind==6 then
				if kind==5 then
					assert(prop_turns==3*33 and top==136,'jumping laps or prop duration')
				else
					assert(prop_turns==4*46 and top==0,'running laps or prop duration')
				end
				assert(airborne==24 and joined==260,'partner flight or landing hold')
				assert(not owner.prop and owner.draw_z==0,'prop or altitude left after celebration')
			end
			assert(run==e[7] and pose==e[8],'scorer movement or gesture')
			assert(lens==e[9] and pan==e[10],'camera tilt, focal distance or scroll')
			assert(centre==e[11] and homes==e[12],'centre return or formation')
			assert(active==e[1] and spot==e[2] and display==e[3]+3 and tick==e[4],'restart timing')
			assert(whistles==1 and m.referee.x//65536==0 and m.referee.y//65536==0x1000,
				'referee signals the restart at the centre')
			assert(bench==e[13] and staff==e[14],'visible bench/goal-line actors')
			assert(s.minutes==f.minutes and s.seconds==seconds and s.fraction==f.fraction,'clock ran during stoppage')
			assert(s.goals[owner.side]==1 and s.goals[1-owner.side]==0 and owner.goals==1+(prior or 0),'score lost during return')
			match.advance(m,0)
			local us_goal<const> = owner.side==0
			assert(m.owner.side==1-owner.side and m.owner.slot==0 and b.flags==(us_goal and 0xc001 or 0x8000),'kickoff ownership')
			assert(b.x//65536==(us_goal and 27 or -30) and b.y//65536==(us_goal and 3669 or 3727)
				and b.heading==(us_goal and 248 or 112) and b.speed==26 and b.vz==684032,'first kick')
			return
		end
	end
	error('no kickoff')
end
return {kind='integration',phase_cycles={usa_row=203212800,french_touchline=203212800,third_personal_goal=203212800,sixth_personal_goal=203212800,late_lead=203212800,slide=203212800,
	solo=203212800,jumping_pair=203212800,running_pair=203212800,unpaired_scorer=203212800,own_goal=203212800},tests={
	unpaired_scorer=function(t)
		t:wait_until('world started',function() return tournament~=nil end,100)
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0,t)
		-- The last outfielder has no eligible teammate in a later slot.
		local scorer<const> = m.players[10]
		m.owner=scorer
		m.ball.x,m.ball.y,m.ball.z=-0x1a03<<16,0xe00<<16,10<<16
		m.ball.flags,m.ball.speed,m.ball.vz,m.ball.heading=0x3880,35,0xa9000,128
		score.award(m,4)
		local waving=0
		for i=1,1800 do
			if i%40==0 then t:wait_ticks(1) end
			match.advance(m,0)
			if scorer.prop then waving=waving+1 end
			assert(not m.restart.partner and scorer.draw_z==0,'leap without a partner')
			if m:has_tag('live_play') then
				assert(waving==4*46 and not scorer.prop and m.restart.pending==0)
				return
			end
		end
		error('unpaired scorer did not release play')
	end,
	own_goal=function(t)
		t:wait_until('world started',function() return tournament~=nil end,100)
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0,t)
		local player<const>,ball<const> = m.players[1],m.ball
		m.owner=player
		ball.x,ball.y,ball.z=0x1a03<<16,0xc20<<16,10<<16
		ball.flags,ball.speed,ball.vz,ball.heading=0x3880,35,0xa9000,0
		score.award(m,m.tick+m.field_clock)
		local opponent<const> = m.players[12]
		local home<const>,away<const> = m.score.panels[0],m.score.panels[1]
		local x,y
		local kneeling, moving, coaches = 0,false,false
		for i=1,1200 do
			if i%40==0 then t:wait_ticks(1) end
			match.advance(m,0)
			if home.frame~=-1 and away.frame~=-1 then coaches=true end
			if player.graphic>=0x2d1 and player.graphic<=0x2e0 then
				assert(m.tracking.lock==player and m.tracking.locked)
				if kneeling>0 and (opponent.x~=x or opponent.y~=y) then moving=true end
				x,y=opponent.x,opponent.y
				kneeling=kneeling+1
			end
			if m:has_tag('live_play') then
				assert(coaches, 'both coaches react to an own goal')
				assert(moving, 'opposing players move while the scorer kneels')
				assert(kneeling==420 and player.goals==0 and m.score.goals[1]==1)
				assert(not m.tracking.locked and m.restart.pending==0)
				assert(ball.x//65536==0 and ball.y//65536==0xe80)
				return
			end
		end
		error('own goal did not release play')
	end,
	usa_row=function(t) compare(t,usa,7) end,
	french_touchline=function(t) compare(t,france,4) end,
	third_personal_goal=function(t) compare(t,france,4,2) end,
	sixth_personal_goal=function(t) compare(t,france,4,5) end,
	late_lead=function(t) compare(t,france,1) end,
	slide=function(t) compare(t,france,2) end,
	solo=function(t) compare(t,france,3) end,
	jumping_pair=function(t) compare(t,france,5) end,
	running_pair=function(t) compare(t,france,6) end,
}}
