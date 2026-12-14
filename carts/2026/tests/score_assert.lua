local portrait<const> = require('game/captain_portrait')
require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local clock<const> = require('cartlib/clock')
local score<const> = require('game/score')

return {kind='unit',tests={
	captain_changes_expression = function()
		local match<const> = field_entry(cup.new(0x13, 3, 0), 6, 1, 3, 0)
		local pad<const> = match.cup.pads[0]
		portrait.update(match.timelines, pad, 'hit')
		assert(pad.portrait == 35)
		portrait.update(match.timelines, pad, 'knockdown')
		assert(pad.portrait == 11, 'knockdown reused hit')
		portrait.update(match.timelines, pad, 'idle')
		assert(pad.portrait == 3)
		portrait.update(match.timelines, pad, 'win')
		assert(pad.portrait == 67, 'result card did not start on the second drawing')
		for i = 1, 4 do portrait.update(match.timelines, pad, 'win') end
		assert(pad.portrait == 75)
		portrait.update(match.timelines, pad, 'loss')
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
		assert(s.goals[1]==1 and s.goals[0]==0 and a.goals==1 and s.kind==4,'scorer and team')
		local flight,mesh,layers,scroll=0x811c9dc5,0x811c9dc5,0x811c9dc5,0x811c9dc5
		for i=0x13b9,0x14dc do
			if i<=0x1428 then
				flight=(flight~b.x)*16777619;flight=(flight~b.y)*16777619;flight=(flight~b.z)*16777619
				flight=(flight~b.flags)*16777619;flight=(flight~b.speed)*16777619
				flight=(flight~b.heading)*16777619;flight=(flight~b.vz)*16777619
			end
			match.advance(m,0)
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
		local s<const> = score.new()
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
		assert(s.goals[1]==1 and a.goals==0 and s.kind==-1,'own goal charged to the wrong side')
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
				assert(not s.banner and not s.milestone)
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
		assert(s.goals[0]==2 and a.goals==1 and s.kind==1,'one-goal lead at 0:30')
	end,
}}
