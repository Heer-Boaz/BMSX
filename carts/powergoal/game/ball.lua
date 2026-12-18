local words<const> = require('game/words')
local signed16<const>, divs<const> = words.signed16, words.divs
local geometry<const> = require('game/geometry')
local vector<const> = geometry.vector
local corner_angles<const>: *u8 = require('game/rom_data').corner_release_angles

-- 30460: both corner takers and keepers use the live team ranking on
-- one in four frames. The other branch reads (does not advance) the RNG.
local release_target<const> = function(m,a)
	if (m.tick & 3)~=0 then
		local j<const> = signed16(m.rng) >>> 12
		local spread<const> = (((m.rng & 255) ~ 128)-128)*8
		if m.phase=='corner' then
			local b<const> = m.ball
			local index<const> = (signed16(b.x)<0 and 1 or 0)+(signed16(b.y)<=0x1000 and 2 or 0)
			return (corner_angles[index]+j) & 255,0xf00+spread
		end
		return ((a.side==1 and 0 or 128)+j) & 255,0x1200+spread
	end
	local t<const> = m.teams[a.side]
	local receiver<const> = t[t.ball_order[1+((m.rng >> 8) & 1)]]
	return geometry.polar(receiver.x-a.x,receiver.y-a.y)
end

-- The ball's first two F3 bytes are one flag word. Held (8000), last
-- owner's side (4000), a pass (2000), a shot (1000) and actor-driven
-- placement (0800) are independent, not exclusive movement modes.
local claim<const> = function(b, a)
	if (b.flags & 0x8000) ~= 0 then
		if b.owner == a then return end
		b.owner.flags = b.owner.flags & 0xffbf
	end
	b.flags = (b.flags & 0x87ff) | 0x8000 | (a.side << 14)
	a.flags = a.flags | 0x40
	b.owner, b.last_touch = a, a
	b.age, b.curve, b.flight, b.protection = 0, 0, -1, 0xffff
end

-- Original 2b288 leaves the owner pointer and the contact pointer intact.
local release<const> = function(b,a)
	if (b.flags & 0x8000) == 0 or b.owner ~= a then return end
	a.flags, b.flags = a.flags & 0xffbf, b.flags & 0x47ff
	b.age, b.curve = 0, 0
end

-- 2b01e/2b00c/2b004 and 2b0f0: ground/curved and height-corrected launches.
-- A receiver of an airborne ball reads the separate protection word +3e.
local pass<const> = function(m, a, angle, distance, speed, curve, airborne)
	local b<const> = m.ball
	a.flags = a.flags & 0xffbf
	b.flags = (b.flags & 0x47ff) | 0x2000
	b.age, b.curve, b.flight = 0, curve, distance // speed
	b.angle, b.speed, b.vz = angle, speed, b.flight*0xe000
	if airborne then
		for side=0,1 do
			local k<const> = m.teams[side][10]
			k.flags=k.flags | 0x10
		end
		b.vz = b.vz + divs((-b.z) << 16,signed16(b.flight))
	else b.last_launch = angle end
	b.dx, b.dy = vector(angle,speed)
	if curve ~= 0 then
		local turn = b.flight >> 3
		if (curve & 128) ~= 0 then turn = (turn & 0xff00) | ((-turn) & 255) end
		angle, distance = angle+turn, distance-(signed16(distance) >>> 6)
	end
	local dx<const>, dy<const> = vector(angle, distance)
	b.target_x, b.target_y = (b.x+dx) & 0xffff, (b.y+dy) & 0xffff
	b.protection = (m.rng & 15)+(airborne and 18 or 16)+a.kicking
end

local shoot<const> = function(b, a, angle, speed, vz, curve, rng)
	local dx<const>, dy<const> = vector(a.facing, 64)
	b.x, b.y, b.z = (a.x+dx) & 0xffff, (a.y+dy) & 0xffff, 0
	a.flags, b.flags = a.flags & 0xffbf, (b.flags & 0x47ff) | 0x1000
	b.age, b.curve, b.angle, b.speed, b.vz = 0, curve, angle, speed, vz
	b.last_launch = angle
	b.dx, b.dy = vector(angle,speed)
	b.protection = (rng & 15)+24+a.kicking
end

-- 2b1b8: a hard contact does not transfer ownership to the struck player.
local deflect<const> = function(b, angle, distance, speed)
	b.flags = (b.flags & 0x47ff) | 0x2000
	b.angle, b.speed = angle, speed
	local dx<const>, dy<const> = vector(angle,distance)
	b.target_x, b.target_y = (b.x+dx) & 0xffff, (b.y+dy) & 0xffff
	b.dx, b.dy = vector(angle,speed)
	b.flight = distance // speed
	b.vz = b.flight*0xe000 + divs((-b.z) << 16,signed16(b.flight))
	b.age, b.curve, b.protection = 0, 0, 0xffff
end

-- 2ad4e step (the rolling ball has independent XY and signed 16.16 Z).
local step<const> = function(b, curve)
	if (b.flags & 0x100) == 0 then
		b.vz = b.vz - 0x1c000
		b.z = (b.z + (b.vz >> 16)) & 0xffff
		if signed16(b.z) < 0 then
			b.z, curve = 0, 0
			if b.vz >= -0xc0000 then b.vz = 0 else b.vz = (-b.vz) >>> 1 end
			if (b.flags & 2) == 0 then
				if b.speed == 0 then b.dx, b.dy = 0, 0; return curve end
				local drag = 1
				if (b.flags & 0x8000) == 0 and b.speed >= 0x20 then drag = b.speed >> 1; drag = drag - (drag >> 2) end
				b.speed = (b.speed-drag) & 0xffff
				if b.speed < 2 then b.speed, b.dx, b.dy = 0, 0, 0; return curve end
			end
		elseif (b.age & 3) == 0 then b.angle = (b.angle & 0xff00) | ((b.angle+curve) & 255) end
	end
	b.dx, b.dy = vector(b.angle, b.speed)
	b.x, b.y = (b.x+b.dx) & 0xffff, (b.y+b.dy) & 0xffff
	return curve
end

-- 2ae20: dribble turns have their own heading and radius. A held ball is
-- NOT attached at a fixed offset; when stretched it slows separately.
local follow<const> = function(b)
	local a<const> = b.owner
	local diff = (b.angle-a.facing) & 255
	local straight = false
	if diff == 0 then
		local to<const> = (a.ball_angle-a.facing) & 255
		if to > 0x18 and to < 0xe8 then b.angle, diff = a.ball_angle, to
		elseif b.z <= 0x40 then straight = true end
	end
	if not straight then
		local turn = -8
		if diff >= 0x80 then diff, turn = (-diff) & 255, 8 end
		b.speed = 0
		if diff > 8 then b.angle = (b.angle+turn) & 255 else b.angle = a.facing end
		local radius = signed16(a.ball_distance-0x18)
		if radius <= 0x44 then radius = 0x44 end
		local dx<const>, dy<const> = vector(b.angle, radius)
		b.x, b.y = (a.x+dx) & 0xffff, (a.y+dy) & 0xffff
	elseif a.ball_distance <= 0x34 then
		b.speed = 0x14
		if b.z <= 0x18 then
			b.z, b.vz = 0, 0x60000
			local v<const> = a.speed + (a.speed >> 2) + 4
			if a.speed == 0 then b.speed = 0 elseif v >= 0x14 then b.speed = v end
		end
	elseif a.speed < a.dribble then b.speed = b.speed >> 1
	elseif b.speed ~= 0 and a.speed > b.speed then b.speed = a.speed-1 end
	local x<const>, y<const> = signed16(b.x), signed16(b.y)
	if x >= 0x1c00 then
		if signed16(a.x) > 0x1c00 then return end
		b.x, b.speed, b.vz = 0x1c00, 0, 0
	elseif x <= -0x1c00 then
		if signed16(a.x) < -0x1c00 then return end
		b.x, b.speed, b.vz = 0xe400, 0, 0
	end
	if y >= 0x1d80 and signed16(a.y) <= 0x1d80 then b.y, b.speed, b.vz = 0x1d80, 0, 0
	elseif y <= 0x280 and signed16(a.y) >= 0x280 then b.y, b.speed, b.vz = 0x280, 0, 0 end
end

local advance<const> = function(b)
	b.age = math.min((b.age+1) & 0xffff,0x4000)
	if signed16(b.protection) >= 0 then b.protection = (b.protection-1) & 0xffff end
	if (b.flags & 0x8000) ~= 0 then
		if (b.flags & 0x800) ~= 0 then return end
		follow(b)
	elseif (b.flags & 0x2000) ~= 0 then
		if b.flight < 0 then b.flags = b.flags & 0xdfff
		elseif b.flight > 0 then b.flight = b.flight-1 end
	elseif (b.flags & 0x1000) ~= 0 and b.speed < 0x20 then b.flags = b.flags & 0xefff end
	local curve = step(b,b.curve)
	-- 2ace4: the ninth future XYZ is consumed by relations (+70/+72).
	-- This bounded lookahead updates only its own working trajectory.
	local p<const> = b.forecast
	p.x, p.y, p.z, p.vz, p.speed = b.x, b.y, b.z, b.vz, b.speed
	p.angle, p.flags, p.age = b.angle, b.flags, b.age
	for i = 1, 9 do p.age = p.age+1; curve = step(p,curve) end
	b.next_x, b.next_y = p.x, p.y
	if b.z == 0 then b.flight, b.curve, b.protection = -1, 0, 0xffff end
end

return {release_target=release_target, claim=claim, release=release, pass=pass, shoot=shoot, deflect=deflect, step=step, advance=advance}
