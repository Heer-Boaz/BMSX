local match<const> = require('game/match')
local ball<const> = require('game/ball')
local contact<const> = require('game/contact')
local team<const> = require('game/team')
local mix<const> = function(h,x) return (h ~ x)*0x1000193 end

-- Fresh MAME collection by actor 4124c8 (see receive_oracle.py).
-- Only invocation inputs enter this fixture. Later words are fingerprints,
-- never assigned to the physical actors.
-- Initial actor flags/X/Y of the preceding natural 2b924 scan.
local pool<const> = {
	{0x6001,0x40,0xfff},{0x5,0xf,0x10ac},{0x1,0x400,0x1000},{0x1,0x200,0x1600},
	{0x1,0x200,0xa00},{0x1,0x800,0x1000},{0x1,0xc00,0x1600},{0x1,0xc00,0xa00},
	{0x1,0xe00,0x1200},{0x1,0xe00,0xe00},{0x21,0x19ec,0xfe4},{0x101,0xfe00,0xa80},
	{0x101,0xfe00,0x1580},{0x101,0xfc90,0x1000},{0x101,0xf900,0xa00},{0x101,0xf900,0x1600},
	{0x101,0xf600,0x1000},{0x101,0xf300,0xa00},{0x101,0xf300,0x1600},{0x101,0xf100,0xe00},
	{0x101,0xf100,0x1200},{0x121,0xe61d,0xfe3},
}
local receipt<const> = {0x6879584b,0x707ae091,0x3b41f284,0x92f66740,0x464a16f3,0xac01e425,
	0x446a6744,0xfe98fe2c,0xec531b23,0x5010e181,0x1602d14c}
local receive_run<const> = function(height,facing,keys,vz,natural,count,expected)
	local m<const> = match.new()
	local a<const>, b<const> = m.teams[0][1], m.ball
	a.flags, a.pending, a.action, a.x, a.y = 0xc045, 2, 0x16994, 0xf, 0x10ac
	a.facing, a.heading, a.speed = facing, 0x50, 0x12
	b.flags, b.owner, b.x, b.y, b.z = 0x8000, a, 0xffec, 0x10c2, height
	b.angle, b.speed, b.vz, b.dx, b.dy = 0x43, 0, vz, 0xfffe, 16
	b.age, b.curve, b.next_x, b.next_y = 0, 0, 0xffe0, 0x1125
	local h = 0x811c9dc5
	for tick = 1, count do
		m.sound_count = 0
		local yield<const> = contact.receive(m,a,keys)
		assert(yield == (tick < count))
		h=mix(mix(h,yield and a.graphic or 0),m.sound_count == 0 and 0 or m.sounds[1])
		h=mix(mix(mix(mix(h,a.x),a.y),a.facing),a.speed)
		h=mix(mix(mix(mix(mix(h,b.x),b.y),b.z),b.angle),b.speed)
		h=mix(mix(mix(h,b.dx),b.dy),b.vz)
		h=mix(mix(mix(mix(h,b.next_x),b.next_y),b.age),b.flags)
		if natural then
			assert(h == receipt[tick],string.format('MAME collection slot %d: %08x',tick,h))
			if yield then ball.advance(b) end
		end
	end
	assert(h == expected,string.format('receiver final: %08x',h))
end

local fall_run<const> = function(slot, initial, marks)
	local m<const> = match.new()
	m.phase = 'play'
	local a<const> = m.teams[0][slot]
	a.x,a.y,a.heading,a.facing,a.speed,a.flags,a.pending = initial[1],initial[2],initial[3],initial[4],initial[5],initial[6],initial[7]
	a.recovery_delay, a.rise_pose, a.phase, a.action = 17,0,0x46,0x168d6
	local h = 0x811c9dc5
	for i = 1, 86 do
		match.advance(m,0)
		local sound = 0
		for j = 1, m.sound_count do if m.sounds[j] == 0x6d then sound = m.sounds[j] end end
		assert((sound == 0x6d) == (i == 21))
		h=mix(mix(mix(h,a.action),a.graphic),sound)
		h=mix(mix(mix(h,a.x),a.y),a.height)
		h=mix(mix(mix(h,a.heading),a.facing),a.speed)
		h=mix(mix(mix(h,a.phase),a.impulse),a.rise_pose)
		if i % 16 == 0 or i == 86 then assert(h == marks[(i+15) >>> 4],string.format('MAME fall slot %d: %08x',i,h)) end
	end
	match.advance(m,0)
	assert(a.pending == 0 and a.action == 0 and (a.flags & 0xc000) == 0)
end

return {
	kind='unit',
	tests={
		natural_field_scan_picks_the_kickoff_receiver = function()
			local m<const> = match.new()
			m.phase = 'play'
			local b<const> = m.ball
			b.flags,b.x,b.y,b.angle,b.speed,b.next_x,b.next_y = 0,0xffec,4290,67,17,0xffe0,4389
			b.target_x,b.target_y,b.flight,b.owner,b.age = 0xfff0,4303,-1,m.teams[0][0],8
			for i = 0,21 do
				local a<const>, p<const> = m.teams[i//11][i%11], pool[i+1]
				a.flags,a.x,a.y = p[1],p[2],p[3]
			end
			local incoming<const> = team.relations(m)
			local h = 0x811c9dc5
			for side = 0,1 do
				local t<const> = m.teams[side]
				for i = 0,10 do local a<const> = t[i]
					h=mix(mix(mix(mix(mix(h,a.flags),a.ball_angle),a.ball_distance),a.target_angle),a.target_distance)
				end
				for i=1,4 do h=mix(h,t.ball_order[i]) end
				for i=1,4 do h=mix(h,t.target_order[i]) end
			end
			assert(incoming == 893 and mix(h,incoming) == 0x3ad0f355)
			assert(contact.fielders(m,incoming))
			assert(b.owner == m.teams[0][1] and b.owner.pending == 2 and (b.flags & 0x8000) ~= 0)
			assert(b.speed == 0 and b.vz == 0)
		end,
		rebound_preserves_owner_and_special_scan_uses_the_caller_byte = function()
			local m<const> = match.new()
			m.phase, m.rng = 'play', 0x205
			local b<const>, struck<const> = m.ball, m.teams[1][3]
			b.flags,b.age,b.x,b.y,b.z,b.angle,b.speed,b.protection = 0x1000,8,0x1000,0x1200,0xc0,0x1234,48,100
			for side=0,1 do for i=0,9 do m.teams[side][i].ball_distance=0x200 end end
			struck.ball_distance=0x80
			local owner<const> = b.owner
			assert(contact.fielders(m,0))
			assert((b.flags & 0xf800) == 0x2000 and b.owner == owner and b.last_touch == struck and m.impact == 8)
			assert(struck.pending == 4 and struck.facing == 0x12b4 and m.sounds[1] == 0x6f)
			assert(b.speed == 12 and b.flight == 27 and b.angle == 2 and b.protection == 0xffff)
			assert(b.vz == 27*0xe000-466033)
			b.flags,b.speed,b.age=0x100,42,8
			for side=0,1 do
				local a<const> = m.teams[side][1]
				a.ball_distance,a.pending=0x180,0
			end
			struck.ball_distance=0x200
			m.sound_count=0
			assert(not contact.fielders(m,0x100) and m.sound_count == 0)
			assert(not contact.fielders(m,0x101) and m.sound_count == 2)
			assert(m.teams[0][1].pending == 4 and m.teams[1][1].pending == 4 and (b.flags & 0x8000) == 0)
			b.y = 0x27f
			match.boundaries(m)
			assert(m.phase == 'throw' and m.restart_side == 0 and b.owner.side == 0)
		end,
		original_attract_kickoff_receive = function()
			receive_run(0,0xb0,0,0,true,11,0x1602d14c)
		end,
		high_low_fraction_and_input_bypass = function()
			receive_run(191,15,0,0x193eabcd,false,11,0xc67932b2)
			receive_run(192,16,16,0x193eabcd,false,11,0xbe1b04df)
			receive_run(448,239,8,0x193eabcd,false,11,0xaed41472)
			receive_run(0xffff,240,0,0x193eabcd,false,11,0xefd19a93)
			receive_run(239,0x117,24,0x193eabcd,false,1,0x51301346)
		end,
		backwards_impact_from_original_match = function()
			fall_run(9,{0x1691,0xd8f,6,0x7e,0x13,0xc005,4},
				{0x2ac4255e,0xd49966d6,0x6ee7270d,0x6d341847,0xc5990ce7,0xb8dc7ab7})
		end,
		forwards_impact_from_original_match = function()
			fall_run(3,{0xfd2f,0x14c5,0xa0,0xa0,2,0xc001,0x40},
				{0x81dd3226,0x48749d2a,0x0ddac5a7,0x862c2e0b,0xd019d7ab,0x02f5c1cb})
		end,
		controller_resumes_in_the_receivers_slot = function()
			for bypass = 0,1 do
				local m<const> = match.new()
				repeat match.advance(m,0) until m.ball.owner.slot == 1 and (m.ball.flags & 0x8000) ~= 0
				local a<const> = m.ball.owner
				assert(a.action == 0x168d6 and a.pending == 2)
				local x<const>, y<const> = a.x, a.y
				if bypass == 0 then
					for i = 1,10 do
						match.advance(m,i == 1 and 8 or 24)
						assert(a.action == 0x16a74 and a.x == x and a.y == y and (m.ball.flags & 0x800) ~= 0)
						assert(i ~= 1 or m.sounds[1] == 0x6b)
					end
				end
				match.advance(m,24)
				assert(a.action == 0 and a.wind == 0 and a.speed == 0 and a.x == x and a.y == y)
				assert((m.ball.flags & 0x8800) == 0x8000 and a.pending == 0 and m.sound_count == 0)
				match.advance(m,24)
				assert(m.selected == a and a.wind == 1 and a.speed > 0)
			end
		end,
	},
}
