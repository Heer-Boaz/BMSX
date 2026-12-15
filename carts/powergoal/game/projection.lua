local words<const> = require('game/words')
local signed16<const> = words.signed16

-- 4580 / 45fa: return D0.l scale, D2.w X, D3.w Y, including both
-- original sentinel branches. The 224 ground scanline scales live in ROM
-- for the isolated camera fixture, not a Lua table per frame.
local project<const> = function(c, x, y, z)
	local dx<const> = signed16(x - ((c.scroll_x - c.shake_x) << 4))
	local dy<const> = signed16(y - ((c.scroll_y - c.shake_y + 16) << 4))
	local sum<const> = ((dy * signed16(c.sin)) // 0x80000) + signed16(c.distance)
	if sum <= 0 then return 0, dx & 0xffff, 0xff00 end
	local divisor<const> = signed16(sum)
	local scale, row
	if z == 0 then
		local quotient<const> = words.divs(signed16(c.ground_factor) * dy, divisor) // 16
		row = signed16(quotient)
		if row >= 0 and quotient < 0 then return 0, dx & 0xffff, 0xff00 end
		local rows<const>: *word = c.rows
		if row >= 0 and row < 224 then scale = rows[row]
		else scale = row * signed16(c.slope) + rows[0] end
	else
		local numerator<const> = ((c.sin * z + signed16(c.cos) * dy) // 0x80000) * signed16(c.focal >> 16)
		row = words.divs(numerator, divisor)
		scale = words.divu(c.focal, divisor)
	end
	-- MULS.L/BVS. The split product tests the signed high half without
	-- widening to Float (and losing bits), even on ARM32.
	local lo<const> = dx * (scale & 0xffff)
	local hi<const> = dx * (scale // 0x10000) + (lo // 0x10000)
	if hi < -0x8000 or hi > 0x7fff then return 0, lo & 0xffff, 0x100 end
	if z ~= 0 then scale = scale + (((c.cos >> 8) * z) >> 2) end
	return scale, (hi // 16) & 0xffff, (row + 16) & 0xffff
end

local visible<const> = function(x, y)
	return ((x + 224) & 0xffff) < 448 and ((y + 128) & 0xffff) < 384
end

-- 4716 isotropic zoom or 4730 with the original optional Y correction.
local zoom<const> = function(c, scale, tilt)
	local shrink<const> = (0x40000 - scale) // 1024
	if signed16(shrink) < 0 then return 0 end
	local x<const> = shrink & 0xff
	local y = x
	local angle<const> = signed16(c.tilt)
	if tilt and angle ~= 0 and angle < 80 then
		local adjust
		if angle < 40 then adjust = 40 - angle else adjust = 80 - angle end
		if signed16(c.distance) > 111 then
			adjust = (((adjust & 255) ~ 128) - 128) // 2
			if signed16(c.distance) <= 159 then adjust = adjust + adjust // 2 end
		end
		y = (x + adjust) & 0xff
	end
	return (y << 8) | x
end

return { project = project, visible = visible, zoom = zoom }
