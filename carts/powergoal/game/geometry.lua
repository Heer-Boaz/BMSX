local words<const> = require('game/words')
local data<const> = require('game/rom_data')
local signed16<const> = words.signed16
local q14<const>: *u16 = data.cosine
local q15<const>: *u16 = data.cosine_q15
local atan<const>: *u8 = data.octants

-- 2062: MULS.W / ASL.L #2 / SWAP. Return word displacements, also for
-- negative lengths. Consumers add these to the original word coordinates.
local vector<const> = function(angle, length)
	local speed<const> = signed16(length)
	return (signed16(q14[angle & 255]) * speed * 4) >> 16,
		(signed16(q14[(angle + 192) & 255]) * speed * 4) >> 16
end

-- 23448 uses the rounded half of the Q15 coefficient, not the Q14
-- table used by field players (71 of the ROM coefficients differ).
local keeper_vector<const> = function(angle, length)
	local speed<const> = signed16(length)
	return (((signed16(q15[angle & 255])+1) >>> 1)*speed*4) >> 16,
		(((signed16(q15[(angle+192) & 255])+1) >>> 1)*speed*4) >> 16
end

-- ADD.B then LSR.W; the high byte is not cleared by the addition.
local octant<const> = function(angle)
	return ((angle & 0xff00) | ((angle+16) & 255)) >> 5
end

-- 2bc1c -> 2bc3a: octant lookup followed by unsigned Q15 distance division. The two
-- -32768 deltas are DIVU.W overflow: the original keeps the dividend word.
local polar<const> = function(dx, dy)
	dx, dy = signed16(dx), signed16(dy)
	local q = 0
	if dx < 0 then dx, q = -dx, 2 end
	if dy < 0 then dy, q = -dy, q+1 end
	if dy > dx then dx, dy, q = dy, dx, q+4 end
	if dx == 0 then return 0, 0 end
	local index = 0
	if dy ~= 32768 then index = (dy << 9) // dx end
	local base<const> = atan[index]
	local angle = base
	if q == 1 then angle = -base elseif q == 2 then angle = 128-base
	elseif q == 3 then angle = base+128 elseif q == 4 then angle = 64-base
	elseif q == 5 then angle = base-64 elseif q == 6 then angle = base+64
	elseif q == 7 then angle = -base-64 end
	return angle & 255, ((dx << 15) // q15[base]) & 0xffff
end

-- 4dce/4ea8: the older direction helper used by restart and keeper.
-- Different table precision, zero-vector direction and DIVS overflow result
-- from 2bc1c; those two game calls are not interchangeable.
local short_atan<const>: *u8 = data.short_octants
local keeper_polar<const> = function(dx,dy)
	local sx<const>, sy<const> = signed16(dx), signed16(dy)
	local x, y = math.abs(sx), math.abs(sy)
	local swap<const> = y > x
	if swap then x, y = y, x end
	if x == 0 then return 64, 0 end
	local angle
	local ratio<const> = words.divu(signed16(y)*64,x)
	if ratio > 65535 then angle = (signed16(y*64) < 0 and 192 or 64)
	else
		angle = short_atan[ratio]
		if swap then angle = 64-angle end
		if sx < 0 then angle = 128-angle end
		if sy < 0 then angle = -angle end
		angle = angle & 255
	end
	local coordinate, index = sx, angle
	if swap then coordinate, index = sy, (angle+192) & 255 end
	local divisor<const> = signed16(q15[index])
	if divisor == 0 then return angle, 0 end
	local distance<const> = words.divs(coordinate*32768,divisor)
	if distance < -32768 or distance > 32767 then return angle, 0x7fff end
	return angle, distance & 0xffff
end

return {vector = vector, polar = polar, keeper_polar = keeper_polar, keeper_vector = keeper_vector, octant = octant}
