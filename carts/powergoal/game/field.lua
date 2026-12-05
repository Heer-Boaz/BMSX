local words<const> = require('game/words')
local proj<const> = require('game/projection')
local vector<const> = require('game/geometry').vector
local signed16<const> = words.signed16

-- 16f38, including the 16f6e projection-gated goalmouth bounds.
local displace<const> = function(a)
	local dx<const>, dy<const> = vector(a.heading, a.speed)
	a.moved_speed = a.speed
	a.x, a.y = (a.x + dx) & 0xffff, (a.y + dy) & 0xffff
end

local bound<const> = function(a)
	local x = signed16(a.x)
	if x < 0 then x = signed16(-x) end
	local y<const> = signed16(a.y)
	if y < 0x100 then a.y, a.moved_speed = 0x100, 0; return end
	if y > 0x1fc0 then a.y, a.moved_speed = 0x1fc0, 0; return end
	if y <= 0xd00 or y >= 0x1300 then
		if x >= 0x1c04 and x <= 0x1d20 then
			if y <= 0xd00 and y > 0xcc0 then a.y, a.moved_speed = 0xcc0, 0 end
			if y >= 0x1300 and y < 0x1340 then a.y, a.moved_speed = 0x1340, 0 end
		end
		return
	end
	if x < 0x1c04 or x >= 0x1d40 then return end
	if x > 0x1ca0 then
		local edge = 0x1ca0
		if x > 0x1d00 then edge = 0x1d40 end
		if signed16(a.x) < 0 then a.x = (-edge) & 0xffff else a.x = edge end
		a.moved_speed = 0
		if edge == 0x1d40 then return end
	end
	if y < 0xd40 then a.y, a.moved_speed = 0xd40, 0
	elseif y > 0x12c0 then a.y, a.moved_speed = 0x12c0, 0 end
end

-- The actor scenarios use the F3 projection gate at 16f6e.
local move<const> = function(a, c)
	displace(a)
	if c.mode ~= 0 or c.bounds_off ~= 0 then return end
	local _<const>, px<const>, py<const> = proj.project(c, a.x, a.y, 0)
	if proj.visible(px, py) then bound(a) end
end

-- 170b0, used by 16f30 (not by the airborne victim prefix).
local turn<const> = function(a, heading)
	local target<const> = heading & 0xf8
	local old<const> = a.facing
	if target == old then return end
	local diff<const> = (target - old) & 0xffff
	if (target < old and signed16(diff) < -128) or (target >= old and diff < 128) then
		a.facing = (old + 8) & 0xf8
	else a.facing = (old - 8) & 0xf8 end
end

-- 2b288. The owner pointer itself is not cleared by this helper.
local release<const> = function(a, b)
	if (b.flags & 0x8000) == 0 or b.owner ~= a.address then return end
	a.flags = a.flags & 0xffbf
	b.flags = b.flags & 0x47ff
	b.age, b.curve = 0, 0
end

return { displace = displace, bound = bound, move = move, turn = turn, release = release }
