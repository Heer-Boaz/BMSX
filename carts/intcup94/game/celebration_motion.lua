local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16
local divs<const> = require('game/words').divs
local project<const> = require('video/camera').project
local wait<const> = coroutine.yield
local blob<const> = require('cartlib/rom_dir').resource('ic_scene').addr
local offsets<const>: *u16 = blob
local cosine<const>: *u16 = geo.cosine

-- 240be, not the quantised joystick turn: the last partial step lands
-- on the exact byte; a half-turn goes in the positive direction.
local turn<const> = function(a,h)
	local d<const> = (a.facing-h)&255
	if d<128 then a.facing=(a.facing-math.min(8,d))&255
	else a.facing=(a.facing+math.min(8,256-d))&255 end
end

-- 24168/2417e/2512a: the animation accumulator is a word, distinct
-- from the moving coordinates; 2512a shows a different five-step gait.
local stride<const> = function(a,speed,base,limit)
	local n<const> = a.scene_frac+(speed<<16)//72
	if n>=65536 then a.scene_step=(a.scene_step+8)%limit end
	a.scene_frac=n&65535
	local oct<const> = ((a.facing+16)&255)>>5
	a.graphic=base+a.scene_step+oct
end

-- 24106/24212: DIVS.L in both axes; latch the point reached, not a snap
-- to the destination. 24252 can consume two steps on a single *offscreen*
-- tick while returning home. The second step has no facing or pose call.
local leg<const> = function(a,x,y,speed)
	local dx<const>,dy<const> = x-a.x,y-a.y
	local h<const>,distance<const> = geo.polar(dx,dy)
	local n<const> = distance//speed
	if n==0 then return h,1,dy,dx end
	return h,n,divs(dx<<16,n),divs(dy<<16,n)
end
local line<const> = function(m,a,x,y,speed,quick,clamp)
	local h<const>,n,vx<const>,vy<const> = leg(a,x,y,speed)
	local fx,fy=a.x<<16,a.y<<16
	while n>0 do
		turn(a,h)
		fx,fy=fx+vx,fy+vy;a.x,a.y=fx//65536,fy//65536
		if clamp and a.y>0x1980 then a.y=0x1980 end
		stride(a,speed,0xb9,80);n=n-1
		if quick and n>0 then
			local _<const>,sx<const>,sy<const> = project(m,a.x,a.y,0)
			if ((sx+208)&65535)>=416 or ((sy+80)&65535)>=336 then
				fx,fy=fx+vx,fy+vy;a.x,a.y=fx//65536,fy//65536;n=n-1
			end
		end
		wait()
	end
	return vx,fx,fy,h
end

-- 24302/2432e/2440e: one bend uses (control.high+1) repeated
-- word-at-a-time steps. The double is AFTER extracting the high word.
local bend<const> = function(a,h,control,speed,base,limit,clamp,snap)
	local step<const> = control&255
	local d<const> = (h-a.facing)&255
	local aligned<const> = d<step or d>=256-step
	if aligned then
		if not snap then return true end
		-- 24406 adds the *remainder after* the byte subtraction/addition.
		-- 24394 instead copies the requested heading without that remainder.
		if base==0x63b then a.facing=(h+(d<128 and -step or step))&255 else a.facing=h end
	else a.facing=(a.facing+(d<128 and step or -step))&255 end
	local vx<const> = (s16(cosine[a.facing])*speed//65536)*2
	local vy<const> = (s16(cosine[(a.facing+192)&255])*speed//65536)*2
	for i=0,control>>8 do
		a.x,a.y=a.x+vx,a.y+vy
		if clamp and a.y>0x1980 then a.y=0x1980 end
		stride(a,speed,base,limit);wait()
	end
	return aligned
end

-- 24296: bend until aligned or until the turn allowance wraps; complete
-- the leg with the original linear counter. 250cc snaps only AFTER it.
local curved<const> = function(m,a,x,y,control,speed,quick,clamp)
	local allowance=96
	while allowance+(control&255)<256 do
		allowance=allowance+(control&255)
		local h<const> = geo.polar(x-a.x,y-a.y)
		if bend(a,h,control,speed,0xb9,80,clamp,false) then a.facing=h;break end
	end
	return line(m,a,x,y,speed,quick,clamp)
end

local pursue<const> = function(a,x,y,control,speed)
	local h<const> = geo.polar(x-a.x,y-a.y)
	bend(a,h,control,speed,0xb9,80,true,true)
end

-- 249f2 byte pairs (duration, frame); the processor yields even on
-- the last tick of a pose. These are ROM instructions, not captured poses.
local sequence<const> = function(a,base,index,skip)
	local p<const>: *u8 = blob+offsets[index]
	a.layer2=0;a.layer3=0
	local i=skip
	while p[i+1]~=255 do
		a.graphic=base+p[i+1]
		for t=1,p[i] do wait() end
		i=i+2
	end
end

local home<const> = function(m,a)
	local rows<const>: *u16 = m.score.side==1 and m.teams[a.side].formation or m.teams[a.side].reverse
	local idx<const> = a.slot*3
	local x<const>,y<const> = rows[idx+1],rows[idx+2]
	return a.side==0 and x or -x,y
end
return {leg=leg,line=line,curved=curved,bend=bend,turn=turn,pursue=pursue,sequence=sequence,home=home,
	offsets=offsets,blob=blob,stride=stride}
