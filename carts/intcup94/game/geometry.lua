local rom<const> = require('cartlib/rom_dir')
local words<const> = require('game/words')
local s16<const> = words.signed16
local address<const> = rom.resource('ic_geometry').addr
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
return {turn_toward=turn_toward,cosine=address,vector=vector,polar=polar,formation=address+580,lanes=address+712,lane_x=address+952,
	position_bonus=address+1000,evade=address+1008,team_stats=address+1136,ref_step=address+1152,intercept=address+1216,high_dive=address+1232,low_dive=address+1268,keeper_skill=address+1308,receivers=address+1315,second_formation=address+1476}
