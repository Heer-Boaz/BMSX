local signed16<const> = require('game/words').signed16
local vector<const> = require('game/geometry').vector

-- 2b22a / 2b288. Last touch survives a release and determines endline and
-- goal awards; held is separate from the last owner's identity.
local claim<const> = function(b, a)
	if b.held and b.owner == a then return end
	b.held, b.owner, b.age, b.curve, b.flight, b.shot = true, a, 0, 0, -1, false
	b.angle, b.speed, b.vz = a.facing, 0, 0
end

-- 2b01e and 2afb4: release to a distance, or launch a ground shot.
local pass<const> = function(b, a, angle, distance, speed)
	b.held, b.owner, b.age, b.curve, b.shot = false, a, 0, 0, false
	b.flight, b.angle, b.speed = distance // speed, angle, speed
	b.vz = b.flight * 0xe000
	local dx<const>, dy<const> = vector(angle, distance)
	b.target_x, b.target_y = (b.x+dx) & 0xffff, (b.y+dy) & 0xffff
end

local shoot<const> = function(b, a, angle, speed, vz, curve)
	local dx<const>, dy<const> = vector(a.facing, 64)
	b.x, b.y, b.z = (a.x+dx) & 0xffff, (a.y+dy) & 0xffff, 0
	b.held, b.owner, b.age, b.curve, b.shot = false, a, 0, curve, true
	b.angle, b.speed, b.vz, b.flight = angle, speed, vz, -1
end

-- 2ad4e step (the rolling ball has independent XY and signed 16.16 Z).
local step<const> = function(b)
	b.vz = b.vz - 0x1c000
	b.z = (b.z + (b.vz >> 16)) & 0xffff
	if signed16(b.z) < 0 then
		b.z, b.curve = 0, 0
		if b.vz >= -0xc0000 then b.vz = 0 else b.vz = (-b.vz) // 2 end
		if b.speed == 0 then b.dx, b.dy = 0, 0; return end
		local drag = 1
		if not b.held and b.speed >= 0x20 then drag = b.speed >> 1; drag = drag - (drag >> 2) end
		b.speed = (b.speed-drag) & 0xffff
		if b.speed < 2 then b.speed, b.dx, b.dy = 0, 0, 0; return end
	elseif (b.age & 3) == 0 then b.angle = (b.angle & 0xff00) | ((b.angle+b.curve) & 255) end
	b.dx, b.dy = vector(b.angle, b.speed)
	b.x, b.y = (b.x+b.dx) & 0xffff, (b.y+b.dy) & 0xffff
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
	if b.age < 0x4000 then b.age = b.age + 1 end
	if b.held then follow(b)
	elseif b.flight > 0 then b.flight = b.flight - 1
	elseif b.shot and b.speed < 0x20 then b.shot = false end
	step(b)
	-- 2ace4: the ninth future XYZ is consumed by relations (+70/+72).
	-- This bounded lookahead updates only its own working trajectory.
	local p<const> = b.forecast
	p.x, p.y, p.z, p.vz, p.speed = b.x, b.y, b.z, b.vz, b.speed
	p.angle, p.curve, p.held, p.age = b.angle, b.curve, b.held, b.age
	for i = 1, 9 do p.age = p.age+1; step(p) end
	b.next_x, b.next_y = p.x, p.y
	if b.z == 0 then b.flight, b.curve = -1, 0 end
end

return {claim = claim, pass = pass, shoot = shoot, step = step, advance = advance}
