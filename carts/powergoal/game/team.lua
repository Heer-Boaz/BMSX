local data<const> = require('game/rom_data')
local ball<const> = require('game/ball')
local geo<const> = require('game/geometry')
local field<const> = require('game/field')
local player<const> = require('game/player')
local signed16<const> = require('game/words').signed16
local ranges<const>: *u16 = data.goal_range
local avoids<const>: *u16 = data.avoid_turn
local stand<const>: *u16 = data.keeper_stand
local walk<const>: *u16 = data.keeper_move

-- 2b924: strict WORD comparisons preserve pool order on ties. The four
-- IDs also identify their actor records; no duplicate host pointer array.
local rank<const> = function(slots, distances, slot, d)
	if d >= distances[4] then return end
	local n = 4
	while n > 1 and d < distances[n-1] do
		distances[n], slots[n] = distances[n-1], slots[n-1]
		n = n-1
	end
	distances[n], slots[n] = d, slot
end

local relations<const> = function(m)
	local b<const> = m.ball
	local tx, ty = b.next_x, b.next_y
	if b.flight >= 0 then
		tx, ty = b.target_x, b.target_y
		if b.speed > 16 and b.curve == 0 then
			local dx<const>, dy<const> = geo.vector(b.angle,256)
			tx, ty = tx-dx, ty-dy
		end
	elseif (b.flags & 0x8000) ~= 0 and b.speed == 0 then tx, ty = b.owner.x, b.owner.y end
	tx = math.max(-0x1c20,math.min(0x1c20,signed16(tx))) & 0xffff
	ty = math.max(0x260,math.min(0x1da0,signed16(ty)))
	local same<const> = tx == b.x and ty == b.y
	local incoming = 0
	for side = 0, 1 do
		local t<const> = m.teams[side]
		local db<const>, dt<const> = m.ball_distances, m.target_distances
		for i = 1, 4 do db[i], dt[i] = 0x7fff, 0x7fff end
		for i = 0, 10 do
			local a<const> = t[i]
			a.flags = a.flags & 0xfffb
			if (a.flags & 1) ~= 0 then
				a.ball_angle, a.ball_distance = geo.polar(b.x-a.x, b.y-a.y)
				if same then a.target_angle, a.target_distance = a.ball_angle, a.ball_distance
				else a.target_angle, a.target_distance = geo.polar(tx-a.x, ty-a.y) end
				if (a.flags & 0x8060) == 0 and ((b.flags & 0x3000) == 0 or a ~= b.owner) then
					rank(t.ball_order,db,i,a.ball_distance)
					rank(t.target_order,dt,i,a.target_distance)
				end
			end
		end
		if (b.flags & 0x8000) == 0 then
			local a<const> = t[t.target_order[1]]
			incoming = b.flight < 0 and a.target_distance or a.ball_distance
			if incoming <= 0x300 then a.flags = a.flags | 4 end
		end
	end
	return incoming -- D1.w at 2bc00, used by special ball contact
end

-- Original positive-speed acceleration and eight-bit steering (2f9f0).
local run<const> = function(m, a, angle, limit)
	local d<const> = ((angle-a.heading+128) & 255)-128
	if a.y >= 0x380 and a.y <= 0x1c80 and math.abs(signed16(a.x)) <= 0x1ac0 then
		angle = (a.heading+math.min(14, math.max(-14, d))) & 255
	end
	a.heading = angle
	if a.speed >= limit then a.speed = limit
	elseif a.speed < a.minimum then a.speed = a.minimum
	else a.speed = math.min(limit, a.speed+math.max(1, (limit-a.speed) >> 4)) end
	if (m.tick & 3) == 0 then a.look = a.heading end
	field.turn(a,a.look); field.displace(a); player.locomotion(a)
end

-- Ordinary formation offsets (333c8) and the fast/slow/stop portions of
-- 33236. The keeper does not index the ten-player formation ROM.
local formation<const> = function(m, a)
	local b<const> = m.ball
	local x, y = b.x, b.y
	if b.flight >= 0 then x, y = b.target_x, b.target_y
	elseif (b.flags & 0x8000) ~= 0 then x, y = b.owner.x, b.owner.y end
	x = signed16(x)
	if b.owner.side == a.side then x = x + (a.side == 1 and 0x300 or -0x300) end
	x = math.max(-0x1000, math.min(0x1000, x-(x // 4)))
	y = (signed16(y)-0x1000) // 2
	local angle<const>, dist<const> = geo.polar(a.home_x+x-a.x, a.home_y+y-(y // 4)-a.y)
	local distance, threshold = dist >> 4, 3
	if a.speed == 0 then
		a.wait = (a.wait+1) & 0xffff
		threshold = math.max(6, 20-(a.ball_distance >> 8))
		if a.wait < 30 then distance = 0 end
	end
	if distance <= threshold then
		a.speed, a.slow, a.heading = 0, 0, a.ball_angle
		field.turn(a,a.heading)
	else
		if distance <= 16 then a.slow = 8
		elseif (b.flags & 0x8000) ~= 0 then distance = distance >> 1 end
		if a.slow >= 0 then a.slow = a.slow-1 end
		a.heading = angle
		if a.slow >= 0 then distance = distance >> 1 else distance = math.min(a.run+3, distance) end
		local change = (distance-a.speed) // 16
		if change == 0 then change = 1 end
		a.speed = math.min(a.run+3, a.speed+change)
		if (m.tick & 3) == 0 then a.look = a.heading end
		field.turn(a,a.look); field.displace(a)
	end
	player.locomotion(a)
end

-- 2fe.. and 30260: the goal/keeper and the two live defenders determine
-- shot availability, target corner and avoidance; no prerecorded AI tracks.
local attack<const> = function(m, t, a)
	local other<const> = m.teams[1-a.side]
	local goal<const> = a.side == 1 and 0x1c00 or -0x1c00
	local angle, dist = geo.polar(goal-a.x, 0x1000-a.y)
	-- 30d04/30d6e: the continuation and the timer word are separate.
	-- Zero is a live countdown value, not "not aiming".
	if a.ai_pc == 0x30d6e then
		angle = a.aim
	elseif dist <= ranges[((angle+8) & 255) >> 4] then
		local keeper<const> = other[10]
		local strength = 2
		if a.y >= 0xd00 and a.y <= 0x1300 then
			angle = a.side == 1 and 0 or 128
			local f<const> = (keeper.facing+128-angle) & 255
			if f <= 12 or f >= 244 then angle = geo.polar(goal-a.x, (f < 128 and 0xd08 or 0x12f8)-a.y)
			else
				local dx<const> = (goal-a.x+0x300) & 0xffff
				if dx <= 0x600 then strength = 0 elseif ((dx+0x300) & 0xffff) <= 0xc00 then strength = 1 end
			end
		else
			angle, dist = geo.polar(goal-a.x, (keeper.y < a.y and 0x11e0 or 0xe20)-a.y)
			local jitter<const> = (((m.rng & 255) ~ 128)-128) // 32
			angle = (angle+jitter) & 255
			if dist <= 0x600 then strength = 1 end
		end
		a.ai_pc, a.aim, a.strength = 0x30d6e, angle, strength
		a.ai_delay = (12-(((a.tech+a.kicking) & 255) >> 3)-t.level) & 0xffff
	else
		a.ai_pc = 0
		if a.role == 3 or a.role == 7 then
			angle = geo.polar((a.side == 1 and 0x1900 or -0x1900)-a.x, (a.y > 0x1000 and 0x1e00 or 0x200)-a.y)
		end
		local one<const>, two<const> = other[other.ball_order[1]], other[other.ball_order[2]]
		local radius<const> = 0x400+(m.difficulty+t.level)*8
		if one.ball_distance <= radius then
			local d1<const> = (one.ball_angle-angle+0x90) & 0xe0
			local d2 = 0
			if two.ball_distance <= radius then d2 = (two.ball_angle-angle+0x90) & 0xe0 end
			local turn = signed16(avoids[(d1 >> 2)+(d2 >> 5)])
			if turn < 0 then turn = (m.rng & 0x100) ~= 0 and 64 or -64 end
			angle = angle+turn
		end
		angle = (angle+16) & 0xe0
		if (a.y <= 0x500 and angle > 128) or (a.y >= 0x1b00 and angle < 128) then
			if (angle & 127) == 64 then angle = a.side == 1 and 0 or 128 else angle = (angle+63) & 128 end
		end
		if (signed16(a.x) >= 0x1980 and (angle < 64 or angle > 192))
			or (signed16(a.x) <= -0x1980 and angle > 64 and angle < 192) then
			if a.y < 0xd00 or a.y > 0x1300 or ((a.side == 1) ~= (signed16(a.x) >= 0)) then angle = a.y > 0x1000 and 192 or 64 end
		end
	end
	if a.ai_pc == 0x30d6e then
		a.ai_delay = (a.ai_delay-1) & 0xffff
		if signed16(a.ai_delay) < 0 then
			a.ai_pc, a.heading = 0, a.aim
			player.kick(m, a, 16, a.strength, a.aim)
			return
		end
	end
	run(m, a, angle, a.dribble)
end

local cpu<const> = function(m, t, a)
	local b<const> = m.ball
	if a.action ~= 0 then player.action_tick(m, a, 0, a.heading); return end
	if (b.flags & 0x8000) ~= 0 and b.owner == a then attack(m, t, a); return end
	if ((b.flags & 0x8000) ~= 0 and b.owner.side == a.side) or t.target_order[1] ~= a.slot then
		a.ai_pc = 0
		formation(m,a)
	elseif (b.flags & 0x8000) == 0 then
		a.ai_pc = 0
		run(m, a, a.target_angle, a.run+5)
	elseif t.defend_ticks < 0x28-((a.defence+a.tech) >> 1)-t.level then
		a.ai_pc = 0
		formation(m,a)
	else
		-- 315ba and 316d2 share the actor's delay word at +ba. Entering
		-- a new continuation executes its first decrement this same tick.
		if a.ai_pc ~= 0x316d2 then
			if a.ai_pc ~= 0x315ba then a.ai_pc, a.ai_delay = 0x315ba, 0 end
			a.ai_delay = (a.ai_delay-1) & 0xffff
			if signed16(a.ai_delay) < 0 then
				local stats<const> = (a.defence+a.tech) & 255
				if a.target_distance <= 0x300 and (m.rng & 63) <= (a.defence >> 2)+t.level then
					a.ai_pc, a.aim = 0x316d2, a.target_angle
					a.ai_delay = (10-(stats >> 3)-(t.level >> 1)) & 0xffff
				else
					a.aim = (a.target_angle+16) & 0xe0
					a.ai_delay = (0x18-(stats >> 2)-t.level) & 0xffff
				end
			end
		end
		if a.ai_pc == 0x316d2 then
			a.ai_delay = (a.ai_delay-1) & 0xffff
			if signed16(a.ai_delay) < 0 then
				a.ai_pc, a.heading = 0, a.aim
				player.tackle(m,a)
				return
			end
		end
		run(m, a, a.aim, a.run-3)
	end
end

-- 1c2e6 tracking target; the keeper has a 512-unit arc around either goal
-- and separate start/stop thresholds for walking. The keeper atlas follows
-- 218ac/218dc frames rather than field-player costume substitution.
local keeper<const> = function(m, a)
	local b<const> = m.ball
	local x, y = signed16(b.x), signed16(b.y)
	if (b.flags & 0x8000) ~= 0 then x, y = signed16(b.owner.x), signed16(b.owner.y) end
	local origin<const> = math.min(0x1080, math.max(0xf80, y))
	x = math.min(0, math.abs(x)-0x1c00)
	if a.side == 1 then x = -x end
	local angle<const> = geo.keeper_polar(x, y-origin)
	local dx<const>, dy<const> = geo.vector(angle, 512)
	local target<const>, distance<const> = geo.keeper_polar((a.side == 0 and 0x1c00 or -0x1c00)+dx-a.x, origin+dy-a.y)
	if distance > 0x100 then a.speed = a.run elseif distance < 0x20 then a.speed = 0 end
	a.facing, a.heading = a.ball_angle, target
	if a.speed ~= 0 then field.displace(a) end
	if a.speed ~= a.moved or a.remaining <= 0 then
		if a.speed ~= a.moved then a.stage = 0 else a.stage = a.stage+1 end
		a.moved = a.speed
		if a.speed == 0 then a.stage = a.stage % 3; a.remaining = stand[a.stage*2]+1
		else a.stage = a.stage % 6; a.remaining = walk[a.stage*2]+1 end
	end
	a.remaining = a.remaining-1
	local frame
	if a.speed == 0 then frame = stand[a.stage*2+1] else frame = walk[a.stage*2+1] end
	a.graphic = frame+(((a.facing+16) & 255) >> 5)
end

return {relations=relations, cpu=cpu, keeper=keeper}
