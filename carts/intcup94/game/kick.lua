local pose<const> = require('game/poses').start
local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16

-- cf10..cffa, human shot toward the negative-X goal. The program aims
-- inside the posts only in its approach zone; midfield keeps stick heading.
local shoot<const> = function(a,b,tick)
	local h=a.target
	if a.y>=0x300 and a.y<=0x1700 and a.x<=-0x1000 and ((h+64)&255)>128 then
		local d<const> = ((geo.polar(-0x1a00-a.x,0x1100-a.y)-h+128)&255)-128
		if d>=0 then h=(h+math.min(18,d)+(tick&1))&255
		else
			local other<const> = ((geo.polar(-0x1a00-a.x,0xb00-a.y)-h+128)&255)-128
			if other<0 then h=(h+math.max(-18,other)-(tick&1))&255 end
		end
	end
	-- a66a..a696 / 8520. The contact flag blocks re-capture by the shooter.
	a.target,a.facing=h,h
	b.flags=((b.flags & 0x5fff) & 0xf7ff)|0x1000
	b.kicks=b.kicks+1;b.heading,b.speed,b.vz=h,63,0x220000
	b.z=b.z&65535
	a.has_ball=false;pose(a,0x171,0)
end

-- a91a..a9be and 8460. A pass has a target point, not constant gravity
-- plus a hardwired trajectory. The number of flight ticks sets its lift.
local pass<const> = function(a,b,nibble,x,y)
	local speed,reach=35,0x1500
	if nibble==15 then speed,reach=32,0x800 end
	local dx<const>,dy<const> = geo.vector(a.target,reach)
	local tx<const>,ty<const> = s16(x+dx//0x20000),s16(y+dy//0x20000)
	local ex<const>,ey<const> = s16(b.x//65536-x),s16(b.y//65536-y)
	if ex*ex+ey*ey>=0x1000 then
		local fx<const>,fy<const> = geo.vector(a.target,0x80)
		b.x=((x+fx//0x20000)<<16)|(b.x&65535)
		b.y=((y+fy//0x20000)<<16)|(b.y&65535)
	end
	local angle<const>,distance<const> = geo.polar(tx-b.x//65536,ty-b.y//65536)
	b.flags=(b.flags & 0x77ff)|0x3000
	b.kicks=b.kicks+1;b.heading,b.speed,b.vz=angle,speed,((distance//speed)*0xd0)<<8
	b.z=b.z&65535
	a.facing=a.target;a.has_ball=false;pose(a,0x159,5)
end
return {shoot=shoot,pass=pass}
