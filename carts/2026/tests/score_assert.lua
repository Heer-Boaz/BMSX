local ball_flags<const> = require('rules/ball_flags')
local aem<const> = require('cartlib/aem')
local assets<const> = require('cart_assets')
local tournament_rules<const> = require('rules/tournament')
local portrait<const> = require('game/captain_portrait')
require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local clock<const> = require('cartlib/clock')
local slide<const> = require('content/announcements').slide
local score<const> = require('game/score')

-- 2C812: ordinary shots lose ten units per turn until they reverse.
-- A powered shot keeps pushing through the last stretch of the net.
local impact<const> = function(speed, powered)
	for side=-1,1,2 do
		local fixture<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local ball<const>, mesh<const> = fixture.ball, fixture.net
		mesh:enter_goal()
		ball.x, ball.y, ball.z = side * 0x1b00 << 16, (0xe00 + side * 0x240) << 16, 0x100 << 16
		local heading<const> = side == 1 and 0 or 128
		ball.flags, ball.speed, ball.heading = powered and ball_flags.powered or 0, speed, heading
		local duration<const> = powered and 36 or 28
		for turn=1,duration do
			mesh:advance(ball)
			fixture.field_effects:advance()
			assert(mesh.graphic~=0 and (mesh.draw_x<0)==(side<0))
			if powered then
				assert(ball.heading==heading and ball.speed==speed)
			elseif turn==(speed+9)//10 then
				assert(ball.heading~=heading and ball.speed==(speed >>> 2)+8)
			end
			ball:advance(turn)
		end
		fixture.field_effects:advance()
		assert(mesh.graphic==0 and ball.flags & ball_flags.in_net==0)
		fixture.scene:dispose()
	end
end

return {kind='unit',tests={
	opening_to_first_live_turn=function()
		local field<const> = match.new(cup.new(0x13,0,0),6,1,3,0,0,0x94e)
		local board<const> = field.score
		for tick=-69,241 do
			assert(field.tick==tick)
			match.advance(field,0)
			if tick == -26 then assert(aem.current('sfx', assets.audio_cue_89)) end
			if tick == 158 then assert(aem.current('sfx', assets.audio_cue_95)) end
			assert(board.fraction==54)
			if tick>=-66 and tick<=54 then
				assert(board.caption==1 and board.slide==slide(tick+66))
			elseif tick>=118 and tick<=238 then
				assert(board.caption==2 and board.slide==slide(tick-118))
			else
				assert(board.caption==0)
			end
		end
		match.advance(field,0)
		assert(board.fraction==53)
	end,
	one_match_cup_opens_with_final_call=function()
		local season<const> = cup.new(0x13,0,0,tournament_rules.format(1))
		field_entry(season,6,1,3,0)
		assert(aem.current('sfx', assets.audio_cue_90))
		assert(not aem.current('sfx', assets.audio_cue_89))
	end,
	crowd_clocks=function()
		local field<const> = match.new(cup.new(0x13,0,0),6,1,3,0,0,0x94e)
		local crowd<const> = field.crowd
		field.scroll_y = 206
		for turn=1,7 do crowd:advance() end
		assert(crowd.frame == 0)
		crowd:set_celebrating(true)
		assert(crowd.frame == 0)
		-- The watch strip cannot publish during the seven-turn lead-in.
		for turn=1,72 do
			if turn == 12 then field.scroll_y = 75 end
			crowd:advance()
			assert(crowd.frame == (turn < 8 and 0 or 4 + ((turn - 8) >>> 3) % 8))
		end
		crowd:set_celebrating(false)
		for turn=1,8 do crowd:advance() end
		assert(crowd.frame == 4)
		-- 18 visible turns so far. The watch strip resumes at 24, not 8.
		field.scroll_y = 206
		for turn=1,5 do crowd:advance() end
		assert(crowd.frame == 4)
		crowd:advance()
		assert(crowd.frame == 3)
		for turn=1,8 do crowd:advance() end
		assert(crowd.frame == 0)
	end,
	goal_frame_and_aperture=function()
		local field<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local ball<const> = field.ball
		for side=-1,1,2 do
			local crossing<const> = ((side * 0x1a01) << 16) | 0xabcd
			for _,y in ipairs({0xb20,0x10e0}) do
				ball.x, ball.y, ball.z = side*0x19ff << 16, y << 16, 0x240 << 16
				assert(not ball:resolve_boundaries(true))
				ball.x = crossing
				assert(ball:resolve_boundaries(true))
			end
			ball.x = side*0x19ff << 16
			assert(not ball:resolve_boundaries(true))
			for _, hit in ipairs({{0xb1f, 0}, {0x10e1, 0}, {0xe00, 0x241}}) do
				ball.x, ball.y, ball.z = crossing, hit[1] << 16, hit[2] << 16
				ball.flags, ball.heading = 0x301, 193
				assert(not ball:resolve_boundaries(true))
				assert(ball.x == ((side * 0x19ff) << 16) + 0xabcd and ball.heading == 191)
				assert(ball.flags == 1 and not ball.exit_x)
			end
			ball.x, ball.y, ball.z = side * 0x1a00 << 16, 0xe00 << 16, 0
			assert(not ball:resolve_boundaries(true) and not ball.exit_x)
		end
	end,
	side_and_roof = function()
		local fixture<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local ball<const>, mesh<const> = fixture.ball, fixture.net
		mesh:enter_goal()
		ball.x, ball.y, ball.z = 0x1a800000, 0x0aff4321, 0x02611234
		ball.speed, ball.heading, ball.vz = 60, 16, 0x30001
		mesh:advance(ball)
		assert(ball.y == 0x0b004321 and ball.z == 0x02601234)
		assert(ball.speed == 15 and ball.heading == 240 and ball.vz == -0x18001)
		assert(mesh.graphic == 0)
		ball.x, ball.y = 0x1a000000, 0x11010000
		mesh:advance(ball)
		assert(ball.y == 0x11010000 and ball.speed == 15)
	end,
	-- 7E06: last free place versus a full field on the same incoming shot.
	crowded_net = function()
		for side=-1,1,2 do
			for occupied=10,11 do
				local field<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
				local ball<const>,effects<const> = field.ball,field.field_effects
				for i=1,occupied do effects:spray(i,0xe00,0) end
				field.net:enter_goal()
				ball.x,ball.y,ball.z=(side*0x1b20<<16)|0x1234,0xe00<<16,0x120<<16
				local heading<const> = side==1 and 0 or 128
				ball.flags,ball.speed,ball.heading=0x1880,64,heading
				field.net:advance(ball)
				effects:advance()
				assert(effects.visible==11)
				if occupied==10 then
					assert(field.net.graphic~=0 and ball.speed==54 and ball.heading==heading)
				else
					assert(field.net.graphic==0 and ball.speed==16 and ball.heading~=heading)
					assert(ball.x==((side*0x1aff<<16)|0x1234))
				end
				field.scene:dispose()
			end
		end
	end,
	soft_net = function() impact(39,false) end,
	medium_net = function() impact(40,false) end,
	hard_net = function() impact(64,false) end,
	powered_net = function() impact(64,true) end,
	captain_changes_expression = function()
		local match<const> = field_entry(cup.new(0x13, 3, 0), 6, 1, 3, 0)
		local pad<const> = match.cup.pads[0]
		portrait.update(match.timelines, pad, 'hit')
		assert(pad.portrait == 35)
		portrait.update(match.timelines, pad, 'knockdown')
		assert(pad.portrait == 11, 'knockdown reused hit')
		portrait.update(match.timelines, pad, 'idle')
		assert(pad.portrait == 3)
		portrait.update(match.timelines, pad, 'win', true)
		assert(pad.portrait == 67, 'result card did not start on the second drawing')
		for i = 1, 4 do portrait.update(match.timelines, pad, 'win', true) end
		assert(pad.portrait == 75)
		portrait.update(match.timelines, pad, 'loss', true)
		assert(pad.portrait == 115)
	end,
	coaches_change_with_lead = function()
		local m<const> = field_entry(cup.new(0x13, 0, 0), 6, 1, 3, 0)
		local home<const>, away<const> = m.score.panels[0], m.score.panels[1]
		m.owner, m.ball.x = m.players[16], 0x1a10 << 16
		for lead = 1, 3 do
			score.award(m, 0x13b8)
			for i = 1, 200 do
				m.state_machines:update_clock(clock.gameplay)
				if home.frame ~= -1 then break end
			end
			local home_pose<const> = lead == 1 and 13 or lead == 2 and 4 or 10
			assert(home.frame == 16 * home.coach + home_pose, 'conceding coach at lead '..lead)
			assert(away.frame == 16 * away.coach + (lead == 1 and 1 or 7), 'scoring coach at lead '..lead)
			for i = 1, 100 do m.state_machines:update_clock(clock.gameplay) end
			assert(home.frame == -1 and away.frame == -1)
		end
	end,
	french_net_and_screen_tasks=function()
		-- 7c82: the ball at the end of the actual scoring tick, before
		-- its next integration. No next position, collision or frame is fed in.
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local b<const>,s<const>,a<const> = m.ball,m.score,m.players[16]
		b.x,b.y,b.z=0x1a1e0a8c,0x0cc3bd9a,0x0185c000
		b.flags,b.speed,b.heading,b.vz=0x5001,63,246,0x10e000
		m.owner=a;s.minutes=0;s.seconds=53;s.fraction=36
		m.tick=0x13b9-0x94e
		score.award(m,0x13b8)
		assert(s.goals[1]==1 and s.goals[0]==0 and a.goals==1,'scorer and team')
		local flight,mesh,layers,scroll=0x811c9dc5,0x811c9dc5,0x811c9dc5,0x811c9dc5
		for i=0x13b9,0x14dc do
			if i<=0x1428 then
				flight=(flight~b.x)*16777619;flight=(flight~b.y)*16777619;flight=(flight~b.z)*16777619
				flight=(flight~b.flags)*16777619;flight=(flight~b.speed)*16777619
				flight=(flight~b.heading)*16777619;flight=(flight~b.vz)*16777619
			end
			match.advance(m,0)
			if i >= 0x13c0 and i < 0x13c0 + 64 then assert(m.crowd.frame == 4 + ((i - 0x13c0) >>> 3)) end
			local n<const> = m.net
			if n.graphic~=0 then
				mesh=(mesh~i)*16777619;mesh=(mesh~(n.graphic|(n.mirror and 0x80000000 or 0)))*16777619
				mesh=(mesh~(n.x&65535))*16777619
			end
			if i<=0x145d then
				layers=(layers~s.zoom)*16777619
				layers=(layers~s.panels[0].frame)*16777619;layers=(layers~s.panels[1].frame)*16777619
			end
			if i>=0x1460 and i<=0x14d8 and i&1==0 and (i<0x1488 or i>=0x14b0) then
				assert(s.large,'large score not active')
				scroll=(scroll~i)*16777619;scroll=(scroll~((s.slide&65535)~32768))*16777619
			end
		end
		-- dev/tools/score_digests.py on a cold right-route capture.
		assert(flight==0x52773dc2,'112 ball publications: '..flight)
		assert(mesh==0x97d17a29,'28 net composites: '..mesh)
		assert(layers==0xedd6a206,'independent coach/GOAL programs: '..layers)
		assert(scroll==0x729ee685,'score slide: '..scroll)
		assert(not s.large and s.seconds==53 and s.fraction==36,'clock or presentation still advancing')
	end,
	countdown_crosses_minute_and_stops_at_zero=function()
		local s<const> = score.new(cup.new(0x13,0,0))
		for i=1,55*30 do score.clock(s) end
		assert(s.minutes==1 and s.seconds==0 and s.fraction==54)
		for i=1,55 do score.clock(s) end
		assert(s.minutes==0 and s.seconds==59 and s.fraction==54)
		for i=1,55*59+1 do score.clock(s) end
		assert(s.minutes==0 and s.seconds==0 and s.fraction==54)
	end,
	own_goal_has_no_scorer_or_goal_letters=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local s<const>,a<const> = m.score,m.players[1]
		m.owner=a;m.ball.x=0x1a10<<16
		score.award(m,0x1600)
		assert(s.goals[1]==1 and a.goals==0,'own goal charged to the wrong side')
		for i=1,130 do m.state_machines:update_clock(clock.gameplay);assert(s.zoom==-1,'own goal ran the regular GOAL program') end
		assert(s.panels[0].action==6 and s.panels[1].action==2)
	end,
	no_trick_for_team_total_or_a_ninth_goal=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local a<const>,s<const> = m.players[16],m.score
		m.owner=a;m.ball.x=0x1a10<<16
		for _,prior in ipairs({0,3,6,8,255}) do
			a.goals=prior;s.goals[1]=prior==0 and 2 or 5
			score.award(m,0x13b8)
			for i=1,200 do
				m.state_machines:update_clock(clock.gameplay)
				assert(not s.banner)
			end
			assert(s.large and s.info.goals==((prior+1)&255))
		end
	end,
	late_lead=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local s<const>,a<const> = m.score,m.players[1]
		m.owner=a;s.goals[1]=1
		m.ball.x=-0x1a10<<16;s.goals[0]=1;s.minutes=0;s.seconds=30
		score.award(m,0x1600)
		assert(s.goals[0]==2 and s.goals[1]==1 and a.goals==1,'one-goal lead at 0:30')
	end,
}}
