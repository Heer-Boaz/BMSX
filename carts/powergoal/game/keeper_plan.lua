local data<const> = require('game/rom_data')
local geo<const> = require('game/geometry')
local words<const> = require('game/words')
local s16<const>, divs<const> = words.signed16, words.divs
local polar<const>, vector<const> = geo.keeper_polar, geo.keeper_vector
local q<const>: *u16 = data.cosine_q15
local tables<const>: *u16 = data.keeper_sequences

-- 22a86: the centre of the 512-unit arc follows Y within the goal mouth.
local target<const> = function(k,x,y)
	local mag<const> = math.abs(s16(x))
	x = s16(mag) > 0x1c00 and 0 or mag-0x1c00
	local origin<const> = math.min(0x1080,math.max(0xf80,s16(y)))
	if k.side == 1 then x = -x end
	local angle<const> = polar(x,y-origin)
	local dx<const>, dy<const> = vector(angle,512)
	return ((k.side == 1 and -0x1c00 or 0x1c00)+dx) & 0xffff, (origin+dy) & 0xffff
end

-- 4ef4: signed perpendicular intersection; the two axial paths and DIVS
-- quotient overflow are separate original branches.
local intercept<const> = function(k,b)
	local angle<const> = b.angle
	local sn<const>, cs<const> = s16(q[(angle+192) & 255]), s16(q[angle & 255])
	local x,y
	if sn == 0 then x,y = k.x,b.y
	elseif cs == 0 then x,y = b.x,k.y
	else
		local slope<const> = divs(sn*256,cs)
		if slope < -32768 or slope > 32767 then x,y = k.x,b.y
		elseif slope == 0 then x,y = b.x,k.y
		else
			local iy<const> = s16(b.y)*256-s16(b.x)*slope
			local n<const> = divs(k.x << 16,slope)+s16(k.y)*256-iy
			x = divs(n,s16(slope-divs(-65536,slope))) & 0xffff
			y = ((s16(x)*slope+iy) >> 8) & 0xffff
		end
	end
	local a<const> = polar(x-b.x,y-b.y)
	return x,y,((a-angle+16) & 255) < 33
end

-- 23406 returns the LAST position inside the pitch. Once the first
-- word step is inside, constant signed dx cannot wrap back into the pitch.
local extend<const> = function(b,y)
	local test = s16(b.dx)
	if s16(b.x) < 0 then test = s16(-test) end
	if test <= 0 then return test & 0xffff,y,false end
	local dx<const> = s16(b.dx)
	local x<const> = s16(b.x+dx)
	if math.abs(x)>0x1c00 then return b.x,b.y,true end
	local n = 1
	if dx < 0 then n = n+(0x1c00+x) // -dx else n = n+(0x1c00-x) // dx end
	return (b.x+dx*n) & 0xffff,(b.y+b.dy*n) & 0xffff,true
end

local height<const> = function(b,t)
	return (b.z+((b.vz*t-0xe000*t*t) >> 16)) & 0xffff
end
local near<const> = function(x,y)
	local mag<const> = math.abs(s16(x))
	return mag >= 0x1864 and mag <= 0x1c00 and s16(y) >= 0xc9c and s16(y) <= 0x1364
end

-- The ROM explicitly skips DIVU for a zero word, retaining the dividend.
local travel<const> = function(distance,speed)
	if speed ~= 0 then return distance // speed end
	return distance
end
local jump_time<const> = function(table_addr,h)
	local base<const> = (table_addr-0x21894) >> 1
	local i = 0
	while h >= s16(tables[base+i]) do i=i+1 end
	return i+1
end

-- 23056. The lofted branch supplies a signed timing deficit here rather
-- than the ball height. Preserve that live register rather than recomputing it.
local alternate<const> = function(k,v)
	local jump = 0
	if s16(v)>0x180 and s16(v-0x180)<=0xef then jump=jump_time(0x22820,s16(v-0x180)) end
	k.jump = jump
	local rem<const> = (k.distance-jump*k.dive_speed) & 0xffff
	if s16(rem)>=0 then
		k.move_ticks = travel(rem,k.run)
		local wait<const> = (k.arrival-k.move_ticks-jump) & 0xffff
		if s16(wait)>=0 then k.wait_ticks,k.mode=wait,0x41; return end
	else
		k.move_ticks = 0
		local wait<const> = (k.arrival-jump) & 0xffff
		if s16(wait)>=0 then k.wait_ticks,k.stride,k.mode=wait,travel(k.distance,jump),0x42; return end
	end
	local move<const> = (travel(k.distance,k.dive_speed)-jump) & 0xffff
	if s16(move)>=0 then
		k.move_ticks=move
		local wait<const> = (k.arrival-move-jump) & 0xffff
		if s16(wait)>=0 then k.wait_ticks,k.mode=wait,0x43; return end
	end
	k.wait_ticks,k.move_ticks,k.mode=0,s16(k.arrival)>=30 and k.arrival-30 or 0,0x44
end

-- 22eea, 2313a. The projected curve starts from the CURRENT live ball,
-- includes the zero-th step, and changes its direction every fourth step.
local shot<const> = function(k,b)
	k.lofted,k.low,k.forced=false,false,false
	local x,y,ok = intercept(k,b)
	if not ok then
		x,y,ok=extend(b,y)
		if not ok then k.mode=0x48; return end
	end
	k.ix,k.iy=x,y
	k.low=s16(b.vz >> 16)<16 and s16(b.z)<0x150
	local mag<const> = math.abs(s16(x))
	if mag<0x1800 then k.mode=0x48; return end
	if mag>=0x1c00 then x,y=extend(b,y); k.ix,k.iy=x,y end
	if y>=0x1580 or y<0xa80 then k.mode=0x48; return end
	k.facing,k.distance= polar(x-k.x,y-k.y)
	local _<const>,d<const> = polar(x-b.x,y-b.y)
	k.arrival=travel(d,b.speed)
	if b.curve~=0 and not k.low then
		if s16(k.arrival)>60 then k.arrival=60 end
		x,y=b.x,b.y
		local a,turn<const> = b.angle,(b.curve & 128)~=0 and -1 or 1
		for i=0,k.arrival do
			local dx<const>,dy<const> = vector(a,b.speed)
			x,y=(x+dx) & 0xffff,(y+dy) & 0xffff
			if (i & 3)==3 then a=a+turn end
		end
		k.ix,k.iy=x,y
		k.facing,k.distance= polar(x-k.x,y-k.y)
		if not near(x,y) then k.mode=0x48; return end
	end
	k.move_ticks=travel(k.distance,k.run)
	k.iz=height(b,k.arrival)
	if s16(k.arrival)>=s16(k.move_ticks) then
		local jump=0
		if s16(k.iz)>0x1a0 and s16(k.iz-0x220)<=0x1f0 then jump=jump_time(0x227e6,s16(k.iz-0x220)) end
		k.jump=jump
		local need<const> = (jump+k.move_ticks) & 0xffff
		if s16(k.arrival)>=s16(need) then k.wait_ticks,k.mode=(k.arrival-need) & 0xffff,0x40; return end
	end
	alternate(k,k.iz)
end

local loft_intercept<const> = function(k,b)
	k.lofted,k.forced=true,false
	k.facing,k.distance= polar(k.ix-k.x,k.iy-k.y)
	local _<const>,d<const> = polar(k.ix-b.x,k.iy-b.y)
	k.arrival,k.move_ticks=travel(d,b.speed),travel(k.distance,k.run)
	local jump=0
	if s16(k.iz)>0x180 and s16(k.iz-0x180)<=0x220 then jump=jump_time(0x227e6,s16(k.iz-0x180)) end
	k.jump=jump
	local need<const> = (jump+k.move_ticks) & 0xffff
	local rem<const> = (k.arrival-need) & 0xffff
	if s16(k.arrival)<s16(need) then alternate(k,rem); return end
	k.wait_ticks,k.mode=rem,0x40
end

-- 22c1c: two original, bounded height searches against the launch target.
local rewind_curve<const> = function(b,ticks)
	local x,y=b.target_x,b.target_y
	local turn<const> = (b.curve & 128)~=0 and -1 or 1
	local angle=b.angle+turn*(b.flight >> 2)
	local steps=(b.flight-ticks) & 0xffff
	if steps==0 then steps=0x10000 end -- DBRA
	for i=1,steps do
		local dx<const>,dy<const> = vector(angle,b.speed)
		x,y=(x-dx) & 0xffff,(y-dy) & 0xffff
		if (i & 3)==0 then angle=angle-turn end
	end
	return x,y
end
local loft<const> = function(k,b)
	local x,y=b.target_x,b.target_y
	local total<const> = b.flight & 0xffff
	if math.abs(s16(x))>0x1c00 then
		if s16(math.abs(s16(b.x)))<=0x1c00 and s16(y)>=0xbd4 and s16(y)<=0x142c then
			local t=total
			if b.curve~=0 then
				local turn<const> = (b.curve & 128)~=0 and -1 or 1
				local angle=b.angle+turn*(total >> 2)
				local i=0
				repeat
					local dx<const>,dy<const> = vector(angle,b.speed)
					x,y=(x-dx) & 0xffff,(y-dy) & 0xffff
					if math.abs(s16(x))<0x1bd0 then break end
					t=(t-1) & 0xffff; i=i+1
					if (i & 3)==0 then angle=angle-turn end
				until t==0
			else
				repeat
					t=(t-1) & 0xffff
					if t==0 then break end
					x,y=(x-b.dx) & 0xffff,(y-b.dy) & 0xffff
				until math.abs(s16(x))<0x1bd0
			end
			k.ix,k.iy,k.arrival,k.iz,k.mode=x,y,t,height(b,t),0x10
			return k.iz,x
		end
	elseif near(x,y) then
		if ((b.flags >> 14) & 1)==k.side then k.mode=0; return x,y end
		for mode=2,1,-1 do
			local t=total
			local z<const> = mode==2 and 0x3d0 or 0x1c0
			repeat t=(t-1) & 0xffff until t==0 or s16(height(b,t))>=z
			if mode==1 or s16(t)>=12 then
				k.loft_ticks=t
				local px,py
				if b.curve~=0 then px,py=rewind_curve(b,t)
				else
					local n<const> = (total-t) & 0xffff
					px,py=(x-b.dx*n) & 0xffff,(y-b.dy*n) & 0xffff
				end
				if near(px,py) then k.mode=mode; return px,py end
			end
		end
		k.loft_ticks,k.mode=total,0; return x,y
	end
	k.loft_ticks,k.mode=total,0xff; return x,y
end
return {target=target, near=near, shot=shot, loft=loft, loft_intercept=loft_intercept}
