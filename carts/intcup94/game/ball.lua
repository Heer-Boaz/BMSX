local ball_flags<const> = require('rules/ball_flags')
local effects<const> = require('game/field_effects')
local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16
-- x/y/z are signed 16.16; these are the live registers, not the truncated
-- actor-record words. Their integer half is exposed by the original stores.
local new<const> = function()
	return {parked=false,kicks=0,land_x=0,land_y=0,land_ticks=0,x=0,y=0xe80<<16,z=0,vx=0,vy=0,vz=0,speed=0,heading=0xc0,flags=0,
		old_speed=0,old_heading=0xc0,last_x=0,last_y=0,radius=0xe0,inner=0x58,spin=0}
end

-- 83a6..845e: leave the fractional halves alone when pulling the ball
-- toward the boot. A still player cancels horizontal speed, not gravity.
local foot<const> = function(ball,footballer)
	if footballer.x==ball.last_x and footballer.y==ball.last_y then ball.speed=0 end
	ball.last_x,ball.last_y=footballer.x,footballer.y
	local angle<const>,dist=geo.polar(ball.x//65536-footballer.x,ball.y//65536-footballer.y)
	local d<const> = ((angle-footballer.facing+128)&255)-128
	local reposition=false
	if d==0 then
		if dist>ball.radius then dist=ball.radius;reposition=true
		elseif dist<ball.inner then dist=ball.inner;reposition=true end
	else
		dist=math.min(dist,ball.radius)
		local size<const> = math.abs(d)
		if size<=8 then ball.heading=footballer.facing
		else
			local step<const> = size>32 and 16 or 8
			ball.heading=(ball.heading+(d<0 and step or -step))&255
			dist=dist-(dist>>3)
		end
		reposition=true
	end
	if reposition then
		local dx<const>,dy<const> = geo.vector(ball.heading,dist)
		ball.x=((footballer.x+dx//65536)<<16)|(ball.x&65535)
		ball.y=((footballer.y+dy//65536)<<16)|(ball.y&65535)
	end
	if dist<=ball.inner then ball.speed,ball.vz=0x22,-0x130000 end
end

-- 82b0..83a4 applies gravity first. Soft and hard contacts both clear
-- bit 12; the soft branch decays ground speed only on even game ticks.
local advance<const> = function(ball,tick)
	if ball.old_speed~=ball.speed or ball.old_heading~=ball.heading then
		ball.old_speed,ball.old_heading=ball.speed,ball.heading
		ball.vx,ball.vy=geo.vector(ball.heading,s16(ball.speed))
	end
	ball.x,ball.y=ball.x+ball.vx,ball.y+ball.vy
	if (ball.flags & ball_flags.powered)==0 then
		ball.vz=math.max(-0x800000,ball.vz-((ball.flags & 0x2000)~=0 and 0x1a000 or 0x1e000))
		ball.z=ball.z+ball.vz
		if ball.z<0 then
			local hard<const> = ball.vz < -0xd0000
			ball.flags=ball.flags & 0xefff
			if hard then
				ball.vz=(-ball.vz)>>1
				if ball.speed>32 or (ball.vz>0x200000 and ball.y//65536<=0x1a00) then
					local p<const> = effects.emit(ball,0,ball.x//65536,ball.y//65536,0)
					if p then p.aux=ball.heading end
				end
			else ball.vz=0 end
			ball.z=0
			if hard or tick&1==0 then
				ball.speed=ball.speed-(ball.speed>>2)
				if ball.speed<=4 then ball.speed=0 end
			end
		end
	end
	-- 7cb4..7cf6: on service re-entry clear only the out flags
	-- whose plane is actually back in bounds.
	if ball.flags&0x400~=0 then
		if math.abs(ball.x//65536)<0x1a00 then ball.flags=ball.flags&0xff5f end
		if ((ball.y//65536-0x100)&65535)<0x1801 then ball.flags=ball.flags&0xffbf end
		if ball.flags&0xe0==0 then ball.flags=ball.flags&0xfbff end
	end
	ball.spin=(ball.spin+ball.speed)&65535
	if ball.flags&ball_flags.power_mask~=0 and tick&1==0 then effects.emit(ball,0,ball.x//65536,ball.y//65536,ball.z//65536) end
end
-- 852a is the shared release datapath, after the caller's own sound.
local release<const> = function(match,footballer,h,speed,lift)
	if footballer~=match.owner then return end
	local ball<const> = match.ball
	ball.flags=(ball.flags&0x57ff)|0x1000
	ball.released_by=footballer.control;ball.kicks=ball.kicks+1;ball.heading,ball.speed,ball.vz=h,speed,lift
	footballer.has_ball=false
end
-- 85c8 releases a held ball without imparting velocity or changing last touch.
-- An uncontrolled actor does not overwrite the releasing controller word.
local drop<const> = function(match,footballer)
	if match.ball.flags&ball_flags.held==0 or footballer~=match.owner then return end
	if footballer.control then match.ball.released_by=footballer.control end
	match.ball.flags=match.ball.flags&0x7fff;footballer.has_ball=false
end
return {new=new,foot=foot,advance=advance,release=release,drop=drop}
