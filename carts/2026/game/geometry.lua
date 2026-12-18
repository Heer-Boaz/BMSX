local rom<const> = require('bmsx/assets')
local words<const> = require('game/words')
local s16<const> = words.signed16
local address<const> = rom.bin_ic_geometry_addr
local cos<const>: *u16 = address
local octants<const>: *u8 = address+512

-- 2038 returns fractional Q15 components. Keep the low sixteen bits right
-- through 82f0; do not take the integer part in the caller's flight state.
local vector<const> = function(heading, amount)
	return s16(cos[heading & 255])*amount*2, s16(cos[(heading+192) & 255])*amount*2
end

-- 733c / 7416: the original short-octant direction/distance calculation,
-- also used by Power Goal's keeper_polar (not its newer fielder routine).
local polar<const> = function(dx,dy)
	local sx<const>,sy<const> = s16(dx),s16(dy)
	local x,y=math.abs(sx),math.abs(sy)
	local swap<const> = y>x
	if swap then x,y=y,x end
	if x==0 then return 64,0 end
	local ratio<const> = words.divu(s16(y)*64,x)
	local angle
	if ratio>65535 then angle=s16(y*64)<0 and 192 or 64
	else
		angle=octants[ratio]
		if swap then angle=64-angle end
		if sx<0 then angle=128-angle end
		if sy<0 then angle=-angle end
		angle=angle & 255
	end
	local axis,divisor=sx,s16(cos[angle])
	if swap then axis,divisor=sy,s16(cos[(angle+192)&255]) end
	if divisor==0 then return angle,0 end
	local d<const> = words.divs(axis*32768,divisor)
	if d < -32768 or d>32767 then return angle,0x7fff end
	return angle,d & 65535
end
-- 754e/758a: a displacement of at most eight retains the old heading;
-- unlike a field player a keeper need not end up facing a multiple of eight.
local turn_toward<const> = function(old,h)
	local d<const> = ((h-old+128)&255)-128
	if d>8 then return (old+8)&255 elseif d< -8 then return (old-8)&255 end
	return old
end
-- 173ac/1780a -> 13640. The positional task carries the fractional
-- registers for this run, not the normal outfielder's word-at-a-time gait.
-- 13640: D2/D3 are live Q16 registers. Arrival snaps the *record* to
-- the destination but leaves those registers alone for the caller.
local approach_mark<const> = function(actor,x,y,speed)
	local dx<const>,dy<const> = x-(actor.fx >>> 16),y-(actor.fy >>> 16)
	if math.abs(dx)<=speed and math.abs(dy)<=speed then actor.x,actor.y=x,y;return false end
	local heading<const> = polar(dx,dy)
	actor.facing=turn_toward(actor.facing,heading)
	local velocity_x<const>,velocity_y<const> = vector(heading,speed)
	actor.fx,actor.fy=actor.fx+velocity_x,actor.fy+velocity_y;actor.x,actor.y=actor.fx >>> 16,actor.fy >>> 16
	return true
end
return {approach_mark=approach_mark,turn_toward=turn_toward,cosine=address,vector=vector,polar=polar,lane_x=address+580,evade=address+628,
	ref_step=address+756,intercept=address+820,high_dive=address+836,low_dive=address+872,keeper_skill=address+912,close_evade=address+920}
