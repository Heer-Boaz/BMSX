local geo<const> = require('game/geometry')
local ball<const> = require('game/ball')
local match<const> = require('game/match')
local team<const> = require('game/team')
local presets<const>: *u16 = require('game/rom_data').match_seconds
local axes<const> = {0,1,16,63,64,511,512,0x1c00,0x7fff,0x8000,0x8001,0xffc0,0xffff}
-- Produced by match_oracle.py running the untampered 2.5O program and M19 C.
local paths<const> = {
	{0,4096,0,66,32,6*0xe000,0, 0x4c1e86ce,0xdf227e95,0xf4712e05,0x3cc5bed5},
	{0xed00,4224,0,128,64,0x2e0000,1, 0xf4110c0a,0x13023824,0x3918d70c,0x6ba01bc8},
	{0x1bd0,0x12d1,0x240,0xf6,0x3c,-0xc0000,255, 0xd0fc1638,0xfd026494,0x78371d1d,0x11c052bf},
	{0xfff0,0x271,0,0xc0,29,0,0, 0x1c3957ef,0x53716f98,0xc4be5128,0x8ebaa620},
}
local mix<const> = function(h,v) return (h ~ v)*0x1000193 end

return {
	kind = 'unit',
	tests = {
		two_original_polar_routines = function()
			local h = 0x811c9dc5
			for i = 1, #axes do
				for j = 1, #axes do
					local a<const>, d<const> = geo.polar(axes[i],axes[j])
					local ka<const>, kd<const> = geo.keeper_polar(axes[i],axes[j])
					h = mix(mix(mix(mix(h,a),d),ka),kd)
				end
			end
			assert(h == 0x18d5cb3c,string.format('direction and distance: %08x',h))
		end,
		ordinary_kicks_bounces_and_forecast = function()
			for i = 1, #paths do
				local p<const> = paths[i]
				local b<const> = {x=p[1],y=p[2],z=p[3],angle=p[4],speed=p[5],vz=p[6],curve=p[7],
					age=0,flight=i == 1 and 6 or -1,flags=i == 1 and 0x2000 or 0x1000,protection=0xffff,forecast={}}
				local h = 0x811c9dc5
				for tick = 1, 80 do
					ball.advance(b)
					h = mix(mix(mix(h,b.x),b.y),b.z)
					h = mix(mix(mix(mix(h,b.angle),b.speed),b.dx),b.dy)
					h = mix(mix(mix(h,b.vz),b.age),b.flight & 0xffff)
					h = mix(mix(h,b.next_x),b.next_y)
					if tick % 20 == 0 then assert(h == p[7+tick//20],string.format('path %d tick %d: %08x',i,tick,h)) end
				end
			end
		end,
		goal_mouth_own_goal_posts_and_touchline = function()
			local m<const> = match.new()
			local b<const> = m.ball
			m.phase = 'play'
			b.x, b.y, b.z = 0xe400, 0x12d0, 0x250
			match.boundaries(m)
			assert(m.phase == 'play' and m.score[0] == 0)
			b.x, b.y = 0xe3ff, 0x12d1
			match.boundaries(m)
			assert(m.phase == 'play' and b.x == 0xe400 and m.score[0] == 0)
			b.x, b.y, b.z = 0x1c01,0xd30,0x250
			match.boundaries(m)
			assert(m.phase == 'goal' and m.score[1] == 1 and m.restart_side == 0)
			m.phase = 'play'
			b.x, b.y = 0x40,0x27f
			match.boundaries(m)
			assert(m.phase == 'throw' and m.restart_side == 1 and b.y == 0x280)
		end,
		cpu_finishes_a_shot_and_a_tackle_at_high_score = function()
			local m<const> = match.new()
			local t<const> = m.teams[1]
			local a<const> = t[0]
			a.x, a.y, a.heading, a.facing = 0x1af0, 0x1000, 0, 0
			ball.claim(m.ball,a)
			-- 30d04: a normal positive delay holds the ball up to and
			-- including zero. 30d6e shoots on the first negative word.
			local delay<const> = 12-(((a.tech+a.kicking) & 255) >> 3)
			for i = 1, delay do
				team.cpu(m,t,a)
				assert((m.ball.flags & 0x8000) ~= 0 and (m.ball.flags & 0x1000) == 0)
			end
			team.cpu(m,t,a)
			assert((m.ball.flags & 0x1000) ~= 0 and (m.ball.flags & 0x8000) == 0)
			-- Six opposition goals give level 12: using a positive timer
			-- as the state tag would strand the CPU in both preparations.
			a.x, a.y, a.action, t.level = 0x1af0, 0x1000, 0, 12
			ball.claim(m.ball,a)
			team.cpu(m,t,a)
			assert((m.ball.flags & 0x1000) ~= 0 and (m.ball.flags & 0x8000) == 0 and a.action == 0x159c4)
			a.action, a.target_angle, a.target_distance = 0, 128, 0x80
			t.target_order[1], t.defend_ticks, m.rng = a.slot, 48, 0
			ball.claim(m.ball,m.teams[0][0])
			team.cpu(m,t,a)
			assert(a.action == 0x15b18 and a.facing == 128)
		end,
		regulation_clock_and_final_whistle_boundary = function()
			local m<const> = match.new()
			assert(presets[0] == 90 and presets[1] == 120 and presets[2] == 150 and presets[3] == 180)
			for i = 1, 15 do match.advance(m,0) end
			assert(m.phase == 'kickoff' and m.seconds == 90 and m.subsecond == 59)
			for i = 1, 60 do match.advance(m,0) end
			assert(m.phase == 'play' and m.seconds == 89 and m.subsecond == 59)
			-- A named last-tick unit input. The separate physical regulation
			-- timeline runs the entire default period and rematches via Start.
			m.seconds, m.subsecond = 1, 0
			match.advance(m,0)
			assert(m.seconds == 0 and m.phase == 'full time')
		end,
	},
}
