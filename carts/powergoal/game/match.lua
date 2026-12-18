local data<const> = require('game/rom_data')
local signed16<const> = require('game/words').signed16
local geo<const> = require('game/geometry')
local team<const> = require('game/team')
local sound<const> = require('audio/match').request
local time_presets<const>: *u16 = data.match_seconds
local player<const> = require('game/player')
local ball<const> = require('game/ball')
local contact<const> = require('game/contact')
local reaction<const> = require('game/reaction')
local field<const> = require('game/field')
local speeds<const>: *u16 = data.roster_speeds
local skills<const>: *u8 = data.roster_skills
local counts<const>: *u16 = data.kickoff_sequence
local kick_fwd<const>: *u16 = data.kick_fwd
local kick_back<const>: *u16 = data.kick_back
local idle<const>: *u16 = data.idle_base
local keeper<const> = require('game/keeper')
local difficulty<const>: *u16 = data.difficulty

local advance_rng<const> = require('game/random').advance
local aim<const> = require('game/aim')
local corner<const> = require('game/corner')
local taker_slot<const> = require('game/corner_taker').advance

-- 2f340 formation tables, then 10748 kicker. Unlike the analysis fixtures
-- no previously running actor or RAM snapshot is restored at match start.
local kickoff<const> = function(m, kicking)
	local b<const> = m.ball
	m.phase, m.restart_side, m.kick_stage, m.remaining = 'kickoff', kicking, 0, counts[0]
	b.flags, b.x, b.y, b.z, b.speed, b.vz, b.dx, b.dy = 0, 0, 0x1000, 0, 0, 0, 0, 0
	for side = 0, 1 do
		local t<const> = m.teams[side]
		local points<const>: *u16 = side == kicking and t.kick or t.receive
		local sign<const> = 1-side*2
		for i = 0, 10 do
			local a<const> = t[i]
			a.x, a.y = (points[i*2]*sign) & 0xffff, (points[i*2+1]*sign+0x1000) & 0xffff
			a.keeper_captive=false
			a.rest,a.shift_pose,a.shift_wait=0,0,0
			a.flags, a.pending, a.height = 1 | (side << 8) | (i == 10 and 0x20 or 0), 0, 0
			a.heading, a.facing = side == 0 and 128 or 0, side == 0 and 128 or 0
			a.look = a.facing
			a.speed, a.action, a.walk, a.wind, a.stage, a.remaining, a.moved = 0, 0, 0, 0, 0, 0, -1
			a.ai_pc, a.ai_delay, a.wait, a.slow, a.idle_time, a.idle_pose = 0, 0, 0, 0, 0, 0
		end
	end
	local t<const> = m.teams[kicking]
	local a<const> = t[0]
	b.next_x,b.next_y,b.target_x,b.target_y,b.last_launch=b.x,b.y,b.x,b.y,0
	m.ball_stopped,m.corner_request,m.corner_announcement=false,0,0
	m.aim.active,m.aim.draw=false,false
	ball.claim(b, a)
	b.angle = a.facing
	local nearest, minimum = 1, 0xffff
	for i = 1, 8 do
		local other<const> = t[i]
		local dx<const>, dy<const> = signed16(other.x-a.x), signed16(other.y-a.y)
		local d<const> = (dx*dx+dy*dy) >> 16
		if d < minimum then nearest, minimum = i, d end
	end
	m.kick_angle, m.kick_distance = geo.keeper_polar(t[nearest].x-a.x, t[nearest].y-a.y)
	local back<const> = (m.kick_angle & 128) ~= 0
	m.kick_pose = back and kick_back[0] or kick_fwd[0]
	a.y = b.y+(back and 1 or -1)
	team.relations(m)
	for side = 0, 1 do
		local side_team<const> = m.teams[side]
		for i = 0, 9 do side_team[i].graphic = idle[0]+(side_team[i].facing >> 5) end
		keeper.reset(side_team[10])
	end
	a.graphic = m.kick_pose+counts[1]
	m.selected = kicking == 0 and a or m.teams[0][m.teams[0].target_order[1]]
end

local new<const> = function()
	local m<const> = {teams={}, aim={active=false,draw=false}, corners={[0]=0,[1]=0}, ball_distances={}, target_distances={}, ball={flags=0,forecast={}}, score={[0]=0, [1]=0},
		tick=0, keys=0, rng=0, impact=0, sounds={}, sound_count=0, seconds=time_presets[0], subsecond=59, difficulty=difficulty[0], goal_side=-1}
	for side = 0, 1 do
		local t<const> = {human=side == 0, kick=side == 0 and data.kick0 or data.kick1, receive=side == 0 and data.receive0 or data.receive1,
			level=0, ball_order={0,0,0,0}, target_order={0,0,0,0}}
		m.teams[side] = t
		t.defend_ticks = 0
		local shape<const>: *u16 = side == 0 and data.shape0 or data.shape1
		local roles<const>: *u8 = side == 0 and data.role0 or data.role1
		for i = 0, 10 do
			local n<const> = (side*11+i)*3
			local a<const> = {side=side, slot=i, run=speeds[n], dribble=speeds[n+1], minimum=speeds[n+2],
				recovery_delay=skills[n*2], reception=skills[n*2+1], tech=skills[n*2+2], kicking=skills[n*2+4], defence=skills[n*2+5],
				kit=side*3+(i == 10 and 2 or 0), graphic=0, ball_angle=0, ball_distance=0}
			if i == 10 then
				a.ids,a.xs,a.ys,a.zs,a.draw_kits={},{},{},{},{}
			else
				a.home_x, a.home_y = signed16(shape[i*2])*(1-side*2), 0x1000+signed16(shape[i*2+1])*(1-side*2)
				a.role = roles[i]
			end
			t[i] = a
		end
	end
	kickoff(m, 0)
	return m
end

-- Field 2b.. and award ca22/cc30. Crossing the plane is strict. The team
-- awarded a goal depends on which net it entered, even on an own goal.
local boundaries<const> = function(m)
	local b<const> = m.ball
	local x<const>, y<const> = signed16(b.x), signed16(b.y)
	local endline<const> = math.abs(x) > 0x1c00
	if not endline and y >= 0x280 and y <= 0x1d80 then
		b.flags=b.flags & 0xff00
		if ((x+0x1800) & 0xffff)> 0x3000 and ((y-0xb80) & 0xffff)<=0x900 then b.flags=b.flags | 8 end
		if ((x+0x1400) & 0xffff)> 0x2800 and ((y-0x700) & 0xffff)<=0x1200 then b.flags=b.flags | 16 end
		return
	end
	if m.phase=='corner' then
		b.flags=(b.flags & 0xff00) | (endline and 0x20 or 0x40)
		return
	end
	if endline and b.y >= 0xd00 and b.y <= 0x1300 and b.z <= 0x280 then
		if b.y < 0xd30 or b.y > 0x12d0 or b.z > 0x250 then
			b.owner.flags = b.owner.flags & 0xffbf
			b.flags, b.flight, b.curve, b.protection = (b.flags & 0x47ff) | 4, -1, 0, 0xffff
			b.angle = (128-b.angle-((((m.rng >> 8) ~ 128)-128) >>> 3)) & 255
			b.speed = b.speed-(b.speed >>> 2)
			local hi<const> = signed16(b.vz >> 16)
			b.vz = ((hi-(hi >>> 2)) << 16) | (b.vz & 0xffff)
			b.x = x < 0 and 0xe400 or 0x1c00
			m.impact = (m.impact+16) & 0xffff
			sound(m,0x70); sound(m,0x89)
		else
			local side<const> = x < 0 and 0 or 1
			m.score[side] = (m.score[side]+1) & 0xffff
			m.goal_side, m.restart_side, m.phase, m.remaining = side, 1-side, 'goal', 80
			if b.owner.side == side then sound(m,0x2a); sound(m,0x9e); sound(m,0x89)
			elseif b.owner.side == 0 then sound(m,0x88) end
			ball.release(b,b.owner)
		end
		return
	end
	-- Field out_request: a deflection counts for the restart, not the last kick.
	b.owner = b.last_touch
	b.flags = (b.flags & 0xbfff) | (b.owner.side << 14)
	local side<const> = 1-b.owner.side
	if endline and ((x<0)==(b.owner.side==1)) then corner.award(m,x,y); return end
	m.restart_side, m.remaining = side, 30
	sound(m,0x71)
	if not endline then
		m.phase = 'throw'
		b.y = y <= 0x1000 and 0x280 or 0x1d80
	else
		m.phase = 'goal kick'
		local off<const> = advance_rng(m) & 0x1ff
		b.x = ((x < 0 and -1 or 1)*(0x1800+off)) & 0xffff
		local dy<const> = advance_rng(m) & 0x1ff
		b.y = y <= 0x1000 and 0xb80+dy or 0x1480-dy
	end
	b.z, b.vz, b.speed = 0, 0, 0
	team.relations(m)
	local t<const> = m.teams[side]
	local taker = t[0]
	if m.phase == 'goal kick' then taker = t[10]
	else
		for i = 1, 9 do if t[i].ball_distance < taker.ball_distance then taker = t[i] end end
	end
	m.taker = taker
	ball.claim(b, taker)
	b.angle = taker.facing
	taker.x, taker.y, taker.speed, taker.action, taker.wind = b.x, b.y, 0, 0, 0
	if side == 0 then m.selected = taker end
end

-- Original callback runs at the receiver's actor slot. A handler that
-- tail-jumps to 14ba8 continues straight into this slot's controller, with
-- the four cleared (active-low FF) input bytes, not a resampled button.
local resume_contact<const> = function(m,a,keys)
	local pc = a.action
	if pc == 0x168d6 then
		a.flags = a.flags | 0xc000
		-- The two field contact producers use bits 1/2/6; highest goes first.
		pc = (a.pending & 0x40) ~= 0 and 0x16ab2 or ((a.pending & 4) ~= 0 and 0x16b66 or 0x16994)
		a.action = pc
	end
	if pc == 0x16994 or pc == 0x16a74 then
		if contact.receive(m,a,keys) then return true end
		pc = 0x14ba8
	elseif pc == 0x16b66 or pc == 0x16bee or pc == 0x16ab2 or pc == 0x16b34 or pc == 0x16c42 or pc == 0x1734e then
		local call<const>, base<const>, pose<const>, effect<const> = reaction.advance(a,m.ball,0)
		if call ~= 0 then
			if call ~= 0x17a3a then
				field.displace(a)
				if call == 0x17368 or a.action == 0x16b34 then field.turn(a,a.heading) end
			end
			local bases<const>: *u16 = base
			a.graphic = bases[0]+pose+(((a.facing & 0xff00) | ((a.facing+16) & 255)) >> 5)
			if effect ~= 0 then sound(m,effect) end
			return true
		end
		pc = 0x14ba8
	end
	if pc == 0x14ba8 then
		a.flags, a.action, a.speed, a.moved_speed, a.height = a.flags & 0x1fff, 0, 0, 0, 0
		a.wind, a.kick_button, a.walk, a.ai_pc, a.ai_delay = 0, 0, 0, 0, 0
	end
	return false
end

local angles<const>: *u16 = data.input_angles
local match_tick<const> = function(m,keys,previous,pressed)
	if m.phase == 'goal' then
		m.remaining = m.remaining-1
		if m.remaining == 0 then kickoff(m, m.restart_side) end
		return
	end
	if m.phase == 'kickoff' then
		m.remaining = m.remaining-1
		if m.remaining <= 0 then
			m.kick_stage = m.kick_stage+1
			m.remaining = counts[m.kick_stage*2]
			if (m.remaining & 0x8000) ~= 0 then
				local kicker<const> = m.ball.owner
				ball.pass(m, kicker, m.kick_angle, m.kick_distance, 32, 0, false)
				m.phase = 'play'
				sound(m,0x52)
				kicker.flags = kicker.flags | 0x8000
				kicker.action, kicker.stage, kicker.remaining = 0x10748, m.kick_stage, m.remaining & 255
			end
		end
		local kicker<const> = m.teams[m.restart_side][0]
		kicker.graphic = m.kick_pose+counts[m.kick_stage*2+1]
		if m.phase ~= 'play' then return end
	elseif m.phase == 'keeper' then
		keeper.advance(m,m.taker,keys)
		if not m.ball_stopped then ball.advance(m.ball); team.relations(m) end
		return
	elseif m.phase ~= 'play' and m.phase ~= 'corner' then
		local a<const> = m.taker
		local t<const> = m.teams[m.restart_side]
		local nearest, least = 0, 0xffff
		for i = 0, 9 do
			if t[i] ~= a then
				local _<const>, d<const> = geo.polar(t[i].x-a.x, t[i].y-a.y)
				if d < least then nearest, least = i, d end
			end
		end
		local angle, dist<const> = geo.polar(t[nearest].x-a.x, t[nearest].y-a.y)
		if a.side == 0 and (keys & 15) ~= 0 then angle = angles[(~keys) & 15] end
		a.facing, a.heading = angle, angle
		if a.slot ~= 10 then player.locomotion(a) end
		m.remaining = m.remaining-1
		if m.remaining > 0 or (a.side == 0 and m.remaining > -180 and (pressed & 48) == 0) then return end
		m.phase = 'play'
		sound(m,0x52)
		ball.pass(m, a, angle, math.min(0x1200, dist), 40, 0, false)
	end
	local b<const> = m.ball

	-- 7eec..7f08 / 8028..8056: the operator period counts 60 original
	-- game ticks per second. 6218 also requires ordinary play to end.
	if m.phase=='play' then
		m.subsecond = m.subsecond-1
		if m.subsecond < 0 then
			m.subsecond, m.seconds = 59, m.seconds-1
			if m.seconds == 0 then m.phase = 'full time'; return end
		end
		-- P1 follows possession; retain a running action when no new receiver
		-- has possession. Never detach kick/tackle continuation from its actor.
		if (b.flags & 0x8000) ~= 0 and b.owner.side == 0 then m.selected = b.owner
		elseif m.selected.slot == 10 or m.selected.action == 0 or m.selected.action == 0x10748 then m.selected = m.teams[0][m.teams[0].target_order[1]] end
	end
	for side = 0, 1 do
		local t<const> = m.teams[side]
		t.level = math.min(6,m.score[1-side])*2
		if b.owner.side == side then t.defend_ticks = 0 else t.defend_ticks = math.min(0x384,t.defend_ticks+1) end
		for i = 0, 9 do
			local a<const> = t[i]
			local was_taker<const> = (a.action>=0xe810 and a.action<=0xea7e) or a.action==0x10afe
			if was_taker then taker_slot(m,a,keys,previous) end
			if not was_taker or a.action==0x14ba8 then
				if a.action == 0x10748 and not a.keeper_captive then
					a.graphic = m.kick_pose+counts[a.stage*2+1]
					a.remaining = a.remaining-1
					if a.remaining == 0 then
						a.stage = a.stage+1; a.remaining = counts[a.stage*2]
						if a.remaining == 0 then a.action, a.flags = 0, a.flags & 0x1fff end
					end
				elseif not a.keeper_captive then
					local k, p = keys, pressed
					local yielded = false
					if a.action >= 0x168d6 or a.action==0x14ba8 then
						yielded = resume_contact(m,a,m.selected == a and k or 0)
						k, p = 0, 0
					end
					if not yielded then
						if m.phase=='corner' and a.action==0 then team.formation(m,a)
						elseif m.selected == a and m.phase=='play' then player.control(m,a,k,p) else team.cpu(m,t,a) end
					end
				end
				field.bound(a)
			end
		end
		keeper.advance(m,t[10],side==0 and keys or 0)
	end
	if m.ball_stopped then return end
	ball.advance(b)
	local incoming<const> = team.relations(m)
	contact.fielders(m,incoming)
	boundaries(m)
end

-- Actors, ball and the state-4 match task have distinct resume slots.
-- A newly created aim/announcement worker runs after the ball in the same
-- tick, but a callback of an earlier actor waits for its next roster slot.
local advance<const> = function(m,keys)
	m.sound_count=0
	if m.phase=='full time' then return end
	m.tick=m.tick+1
	advance_rng(m)
	local previous<const> = m.keys
	m.keys=keys
	match_tick(m,keys,previous,keys & ~previous)
	if m.corner_announcement~=0 then corner.announce(m) end
	if m.aim.active or m.aim.draw then aim.advance(m) end
	if m.corner_request~=0 then corner.dispatch(m) end
end

return {new=new, advance=advance, boundaries=boundaries}
