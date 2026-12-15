local ball<const> = require('game/ball')
local sound<const> = require('audio/match').request
local signed16<const> = require('game/words').signed16
local data<const> = require('game/rom_data')
local placements<const>: *u16 = data.receive_offsets
local bases<const>: *u16 = data.receive_base

-- 2aa74. Called in the ball task, after relations. 0xb8a queues a
-- continuation on the contacted actor; it never runs the actor in this slot.
local fielders<const> = function(m, incoming)
	local b<const> = m.ball
	if m.phase ~= 'play' or (b.flags & 0x8000) ~= 0 or b.age < 8 then return false end
	for side = 0, 1 do
		local t<const> = m.teams[side]
		for i = 0, 9 do
			local a<const> = t[i]
			if (a.flags & 0xa041) == 1 and ((b.z-a.height) & 0xffff) <= 0x1c0 then
				local special<const> = (b.flags & 0x100) ~= 0
				local opponent<const> = ((b.flags >> 14) & 1) ~= side
				local radius = 0x180
				if not special then radius = opponent and 0x80 or (b.speed > 0x28 and 0xb0 or 0xa0) end
				if a.ball_distance <= radius then
					if b.speed <= 16 then b.angle = a.facing
					elseif special or (opponent and signed16(b.protection) >= 0 and ((a.reception+(m.rng & 15)) & 255) < b.protection
							and b.speed > 0x22 and (m.rng & 0x100) == 0) then
						if special and (incoming & 255) == 0 then break end
						a.pending, a.action = a.pending | 4, 0x168d6
						a.facing = (b.angle & 0xff00) | ((b.angle+128) & 255)
						sound(m,0x6f)
						if not special then
							b.last_touch = a
							local distance, speed = (m.rng & 255)+0x1a0, b.speed >> 2
							if speed <= 12 then speed, distance = 12, distance-0x60 end
							ball.deflect(b,m.rng >> 8,distance,speed)
							m.impact = 8 -- 410836
							return true
						end
					else
						a.pending, a.action = a.pending | 2, 0x168d6
						if b.flight >= 0 or b.speed > 0x24 then
							a.facing = (b.angle & 0xff00) | ((b.angle+128) & 255)
							a.heading = a.facing
						end
					end
					if b.speed <= 16 or not special then
						ball.claim(b,a)
						b.speed, b.vz = 0, 0
						return true
					end
				end
			end
		end
	end
	return false
end

-- 16994..16a8a. A false result is the tail JMP to 14ba8, not a yield.
-- Tables hold three DBRA words, a signed terminator, then the pose numbers.
local receive<const> = function(m,a,keys)
	local b<const> = m.ball
	if a.action == 0x16994 then
		a.flags, a.pending = a.flags & 0x7fff, a.pending & 0xfffd
		a.speed, a.moved_speed = 0, 0
		b.angle, b.vz, b.speed = a.facing, 0xfffc0000 | (b.vz & 0xffff), 2
		local dir<const> = (a.facing & 0xff00) | ((a.facing+16) & 255)
		local ix<const> = ((dir >> 5) & 15) << 1
		b.x, b.y = (a.x+placements[ix]) & 0xffff, (a.y+placements[ix+1]) & 0xffff
		if (keys & 48) ~= 0 and (keys & 15) ~= 0 then return false end
		b.flags = b.flags | 0x800
		sound(m,0x6b)
		a.receiving_sequence = signed16(b.z) < 0xc0 and data.receive_low or data.receive_high
		local seq<const>: *u16 = a.receiving_sequence
		a.stage, a.remaining, a.action = 0, seq[0], 0x16a74
	else
		a.remaining = (a.remaining-1) & 0xffff
		if a.remaining == 0xffff then
			a.stage = a.stage+1
			local seq<const>: *u16 = a.receiving_sequence
			a.remaining = seq[a.stage]
			if (a.remaining & 0x8000) ~= 0 then
				a.speed, b.flags = 0, b.flags & 0xf7ff
				return false
			end
		end
	end
	local seq<const>: *u16 = a.receiving_sequence
	a.graphic = bases[0]+(seq[4+a.stage] << 3)+(((a.facing & 0xff00) | ((a.facing+16) & 255)) >> 5)
	if b.z ~= 0 then
		-- 2adcc updates XYZ exactly once. Every forward sample is that same
		-- point; only the ninth XY currently has a consumer in relations.
		ball.step(b,b.curve)
		b.next_x, b.next_y = b.x, b.y
	end
	return true
end

return {fielders=fielders, receive=receive}
