local effects<const> = require('game/field_effects')
local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16
-- x/y/z are signed 16.16; these are the live registers, not the truncated
-- actor-record words. Their integer half is exposed by the original stores.
local new<const> = function()
	return {parked=false,kicks=0,land_x=0,land_y=0,land_ticks=0,x=0,y=0xe80<<16,z=0,vx=0,vy=0,vz=0,speed=0,heading=0xc0,flags=0,
		p1_kick=false,old_speed=0,old_heading=0xc0,last_x=0,last_y=0,radius=0xe0,inner=0x58,spin=0}
end

-- 83a6..845e: leave the fractional halves alone when pulling the ball
-- toward the boot. A still player cancels horizontal speed, not gravity.
local foot<const> = function(b,a)
	if a.x==b.last_x and a.y==b.last_y then b.speed=0 end
	b.last_x,b.last_y=a.x,a.y
	local angle<const>,dist=geo.polar(b.x//65536-a.x,b.y//65536-a.y)
	local d<const> = ((angle-a.facing+128)&255)-128
	local reposition=false
	if d==0 then
		if dist>b.radius then dist=b.radius;reposition=true
		elseif dist<b.inner then dist=b.inner;reposition=true end
	else
		dist=math.min(dist,b.radius)
		local size<const> = math.abs(d)
		if size<=8 then b.heading=a.facing
		else
			local step<const> = size>32 and 16 or 8
			b.heading=(b.heading+(d<0 and step or -step))&255
			dist=dist-(dist>>3)
		end
		reposition=true
	end
	if reposition then
		local dx<const>,dy<const> = geo.vector(b.heading,dist)
		b.x=((a.x+dx//65536)<<16)|(b.x&65535)
		b.y=((a.y+dy//65536)<<16)|(b.y&65535)
	end
	if dist<=b.inner then b.speed,b.vz=0x22,-0x130000 end
end

-- 82b0..83a4 applies gravity first. Soft and hard contacts both clear
-- bit 12; the soft branch decays ground speed only on even game ticks.
local advance<const> = function(b,tick)
	if b.old_speed~=b.speed or b.old_heading~=b.heading then
		b.old_speed,b.old_heading=b.speed,b.heading
		b.vx,b.vy=geo.vector(b.heading,s16(b.speed))
	end
	b.x,b.y=b.x+b.vx,b.y+b.vy
	if (b.flags & 0x100)==0 then
		b.vz=math.max(-0x800000,b.vz-((b.flags & 0x2000)~=0 and 0x1a000 or 0x1e000))
		b.z=b.z+b.vz
		if b.z<0 then
			local hard<const> = b.vz < -0xd0000
			b.flags=b.flags & 0xefff
			if hard then
				b.vz=(-b.vz)>>1
				if b.speed>32 or (b.vz>0x200000 and b.y//65536<=0x1a00) then
					local p<const> = effects.emit(b,0,b.x//65536,b.y//65536,0)
					if p then p.aux=b.heading end
				end
			else b.vz=0 end
			b.z=0
			if hard or tick&1==0 then
				b.speed=b.speed-(b.speed>>2)
				if b.speed<=4 then b.speed=0 end
			end
		end
	end
	-- 7cb4..7cf6: on service re-entry clear only the out flags
	-- whose plane is actually back in bounds.
	if b.flags&0x400~=0 then
		if math.abs(b.x//65536)<0x1a00 then b.flags=b.flags&0xff5f end
		if ((b.y//65536-0x100)&65535)<0x1801 then b.flags=b.flags&0xffbf end
		if b.flags&0xe0==0 then b.flags=b.flags&0xfbff end
	end
	b.spin=(b.spin+b.speed)&65535
	if b.flags&0x300~=0 and tick&1==0 then effects.emit(b,0,b.x//65536,b.y//65536,b.z//65536) end
end
-- 852a is the shared release datapath, after the caller's own sound.
local release<const> = function(m,a,h,speed,lift)
	if a~=m.owner then return end
	local b<const> = m.ball
	b.flags=(b.flags&0x57ff)|0x1000
	b.p1_kick=a==m.selected;b.kicks=b.kicks+1;b.heading,b.speed,b.vz=h,speed,lift
	a.has_ball=false
end
-- 85c8 releases a held ball without imparting velocity or changing last touch.
-- An uncontrolled actor does not overwrite the releasing controller word.
local drop<const> = function(m,a)
	if m.ball.flags&0x8000==0 or a~=m.owner then return end
	if a==m.selected then m.ball.p1_kick=true end
	m.ball.flags=m.ball.flags&0x7fff;a.has_ball=false
end
return {new=new,foot=foot,advance=advance,release=release,drop=drop}
