local sound<const> = require('game/sound')
local pose<const> = require('game/poses').start
local geo<const> = require('game/geometry')
local rank<const> = require('game/relations').rank
local s16<const> = require('game/words').signed16

-- 8520. Both teams publish the same kick to the ball and both keepers.
local launch<const> = function(m,a,h,speed,lift)
	sound.play(0x1a) -- 8520, including an attempted aerial contact
	local b<const> = m.ball
	b.flags=(b.flags&0x57ff)|0x1000
	b.p1_kick=a==m.selected;b.kicks=b.kicks+1;b.heading,b.speed,b.vz=h,speed,lift
	a.has_ball=false
end

-- cf10..cffa, human shot toward the negative-X goal. The program aims
-- inside the posts only in its approach zone; midfield keeps stick heading.
local shoot<const> = function(m,a,tick)
	local b<const> = m.ball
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
	b.z=b.z&65535;launch(m,a,h,63,0x220000);pose(a,0x171,0)
end

-- a91a..a9be and 8460. A pass has a target point, not constant gravity
-- plus a hardwired trajectory. The number of flight ticks sets its lift.
local pass_to<const> = function(m,a,tx,ty,speed)
	sound.play(0x19) -- 8460
	local b<const> = m.ball
	local angle<const>,distance<const> = geo.polar(tx-b.x//65536,ty-b.y//65536)
	b.flags=(b.flags & 0x77ff)|0x3000
	b.land_x,b.land_y,b.land_ticks=tx,ty,distance//speed
	rank(m,m.landing,tx,ty,false)
	b.p1_kick=a==m.selected;b.kicks=b.kicks+1;b.heading,b.speed,b.vz=angle,speed,(b.land_ticks*0xd0)<<8
	a.has_ball=false
end
local pass<const> = function(m,a,x,y,speed,reach)
	local b<const> = m.ball
	local dx<const>,dy<const> = geo.vector(a.target,reach)
	local tx<const>,ty<const> = s16(x+dx//0x20000),s16(y+dy//0x20000)
	local ex<const>,ey<const> = s16(b.x//65536-x),s16(b.y//65536-y)
	if ex*ex+ey*ey>=0x1000 then
		local fx<const>,fy<const> = geo.vector(a.target,0x80)
		b.x=((x+fx//0x20000)<<16)|(b.x&65535)
		b.y=((y+fy//0x20000)<<16)|(b.y&65535)
	end
	pass_to(m,a,tx,ty,speed)
	b.z=b.z&65535
	a.facing=a.target
end
return {launch=launch,shoot=shoot,pass=pass,pass_to=pass_to}
