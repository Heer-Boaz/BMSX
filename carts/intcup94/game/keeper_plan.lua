local geo<const> = require('game/geometry')
local word<const> = require('game/words')
local s16<const>,divs<const> = word.signed16,word.divs
local q<const>: *u16 = geo.cosine

-- 7466..7500: same signed perpendicular intersection as PG 4ef4.
-- 2.2O consumes the whole live ball position and the keeper's word X/Y.
local crossing<const> = function(a,b,bx,by,cs,sn)
	local x,y
	if sn==0 then x,y=a.x,by
	elseif cs==0 then x,y=bx,a.y
	else
		local slope<const> = divs(sn*256,cs)
		if slope< -32768 or slope>32767 then x,y=a.x,by
		elseif slope==0 then x,y=bx,a.y
		else
			local intercept<const> = by*256-bx*slope
			x=s16(divs(divs(a.x<<16,slope)+a.y*256-intercept,s16(slope-divs(-65536,slope))))
			y=s16((x*slope+intercept)//256)
		end
	end
	return x,y,((geo.polar(x-bx,y-by)-b.heading+16)&255)<33
end
local arrival<const> = function(b,x,y,bx,by)
	local _<const>,d<const> = geo.polar(x-bx,y-by)
	local n<const> = d//b.speed
	return n,s16((b.z>>16)+((b.vz*n-(b.flags&0x2000~=0 and 0xd000 or 0xf000)*n*n)//65536))
end

-- 116d0 predicts the goal-plane crossing; 11882 first tries the nearer
-- perpendicular instead. The arc, endpoints, jump tables and gravity
-- are NOT Power Goal's. No ball trajectory is stepped or allocated here.
local launch<const> = function(m,a,b)
	local h<const> = b.heading
	local cs<const>,sn<const> = s16(q[h]),s16(q[(h+192)&255])
	local bx<const>,by<const> = b.x//65536,b.y//65536
	local gx<const> = a.side==0 and 0x1a00 or -0x1a00
	local goal=false
	if cs~=0 and ((cs<0)==(a.side==1)) then
		local slope=divs(sn*256,cs)
		if slope< -32768 or slope>32767 then slope=0 end -- DIVS.V at 116f8
		local y<const> = s16(by-(slope*bx)//256+(slope*gx)//256)
		a.line_x,a.line_y=gx+(-256*cs)//65536,y+(-256*sn)//65536
		goal=y>=0xa80 and y<0x1180
	end
	if not goal then
		-- 114b0: a fast ball crossing the end line within the mouth.
		local dx<const>,dy<const> = geo.vector(h,b.speed*32)
		goal=math.abs(s16(bx+dx//131072))>0x1880 and ((s16(by*2+dy//131072)//2-0xb00)&65535)<0x600
	end
	if not goal or b.speed==0 or b.flags&0x300~=0 then return end
	local x,y,ok<const> =crossing(a,b,bx,by,cs,sn)
	if not ok then return end
	if math.abs(x)>0x1980 then x,y=a.line_x,a.line_y end
	local n,z=arrival(b,x,y,bx,by)
	if z<=0 then return end
	z=math.max(0,z-0x170)
	if z>0x1b0 then
		x,y=a.line_x,a.line_y;n,z=arrival(b,x,y,bx,by);z=math.min(0x1b0,z-0x170)
	end
	local dir<const>,distance<const> = geo.polar(x-a.x,y-a.y)
	local low<const> = z>0 and z<=0xef
	local data<const> = low and geo.low_dive or geo.high_dive
	local values<const>: *word = data
	local table<const>: *u16 = data+8
	local jump=0
	if z~=0 then
		repeat jump=jump+1 until z<=table[jump] or jump>table[0]
	end
	local speed<const> = a.walk
	local stride=speed+(speed>>1)
	local run=distance//speed
	local wait=n-run-jump
	local drift,fast=false,false
	if wait<0 then
		drift=true
		local rest<const> = distance-stride*jump
		if rest<0 then run=0;stride=distance//jump;wait=n-jump
		else
			run=rest//speed;wait=n-run-jump
			if wait<0 then
				fast=true;run=distance//stride-jump;wait=n-run-jump
				if run<0 or wait<0 then run=math.max(0,n-jump);wait=0 end
			end
		end
	end
	a.facing=dir;a.jump_heading=dir;a.run_ticks=run;a.wait_ticks=wait;a.jump_ticks=jump;a.jump_stride=stride
	a.diving=drift;a.touched=false;a.low_jump=low;a.jump_vz=values[0];a.gravity=values[1]
	a.vx,a.vy=geo.vector(dir,fast and stride or speed)
	local near_axis<const> = ((h+32)&127)<64
	if not near_axis then a.sequence=(drift or low) and 2 or 1
	elseif ((m.field_clock+m.tick)&1)==0 then a.sequence=drift and (low and 4 or 3) or 1
	else a.sequence=drift and low and 6 or 5 end
	a.mode=1
end
return {launch=launch}
