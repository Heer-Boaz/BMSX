local geo<const> = require('game/geometry')
local words<const> = require('game/words')
local s16<const> = words.signed16
-- 6e22 selects the regular kick-off angle/height. 68e4..6970 builds
-- the row slope from these coefficients and the stage focal distance.
local sin<const>,cos<const>,height<const>,focal<const> = 0x5a82,0x59f3,120,344
local product<const> = 2*cos*focal
local factor<const> = product//65536
local base<const> = (focal<<16)//height
local slope<const> = words.divs((focal<<16)//(height+sin*1024//65536)-base,
	product//((height<<7)+sin*2))

-- 6760 / 67d2. Unlike 2.5O, the flight path DOES NOT add z to zoom.
-- The stage's actor/ground rows use the affine progression from 69b0.
local project<const> = function(c,x,y,z)
	local dx<const> = s16(x-(c.scroll_x<<4))
	local dy<const> = s16(y-((c.scroll_y+16)<<4))
	local div<const> = s16(height+(sin*dy)//0x80000)
	if div<=0 then return 0,dx,-256 end
	local row,scale
	if z==0 then
		row=words.divs(factor*dy,div)//16
		scale=base+s16(row)*slope
	else
		row=words.divs(s16((sin*(z&65535)+cos*dy)//0x80000)*focal,div)
		scale=(focal<<16)//div
	end
	local lo<const> = dx*(scale&65535)
	local hi<const> = dx*(scale//65536)+lo//65536
	if hi < -32768 or hi>32767 then return 0,s16(lo),256 end
	return scale,hi//16,s16(row+16)
end

-- Original F3 display is flipped on both axes. Coordinates are relative
-- to the 320x224 active window (BMSX adds the surrounding eight lines).
local ground_row<const> = function(c,tex_y)
	local y<const> = (416-tex_y)<<4
	local dy<const> = y-((c.scroll_y+16)<<4)
	local div<const> = height+sin*dy//0x80000
	if div<=0 then return 0,0 end
	local row<const> = words.divs(factor*dy,div)//16
	return base+row*slope,224-row
end
-- 16b78..16e24: regular play follows the previous tick's holder or the
-- loose ball. A new player heading must persist for 15 ticks before the
-- camera looks ahead. Do not reverse a pan because of camera motion alone.
local new<const> = function()
	return {subject=nil,heading=0,lead=0,delay=0,x=0,y=0,last_dx=0,last_dy=0,offset_x=0,frac_x=0,frac_y=0}
end

local follow<const> = function(m)
	local c<const>,b<const> = m.tracking,m.ball
	local a,x,y
	if b.flags&0x8000==0 then
		a=b;x,y=b.x//65536,b.y//65536
		c.lead=b.heading;c.heading=8 -- 16ba6 BFFFO on the zero command byte
	else
		a=m.owner;x,y=a.x,a.y
		if c.heading~=a.facing then c.delay=14
		else c.delay=s16(c.delay-1);if c.delay<0 then c.lead=a.facing end end
		c.heading=a.facing
	end
	if a~=c.subject then c.last_dx,c.last_dy,c.frac_x,c.frac_y=0,0,0,0;c.subject=a end
	local sc<const>,col,row=project(m,x,y,0)
	local dx,dy
	if sc==0 then
		dx=(x//16>=m.scroll_x) and 28 or -28
		dy=(y//16>=m.scroll_y) and 48 or -48
	else
		col=col+c.offset_x;row=row-96
		local set<const> = c.offset_x~=0
		if not set and c.delay<0 then
			local vx<const>,vy<const> = geo.vector(c.lead,64)
			col=col+(vx+128)//65536
			row=row+(vy+128)//131072
		end
		if col==0 then c.last_dx,c.frac_x=0,0 end
		if set then
			-- 16ccc/16dcc carry signed Q16 remainders between camera
			-- steps; X truncates toward zero, Y uses the upper word.
			local xstep<const> = (math.max(-448,math.min(448,col))<<12)+c.frac_x
			dx=words.divs(xstep,65536);c.frac_x=xstep-dx*65536
			if row==0 then c.last_dy,c.frac_y=0,0 end
			local ystep<const> = (math.max(-768,math.min(768,row))<<12)+c.frac_y
			dy=ystep//65536;c.frac_y=ystep-words.divs(ystep,65536)*65536
		else
			col=math.max(-448,math.min(448,col))+8;dx=col//16
			if col<0 and col>=-14 then dx=0 end
			dy=math.max(-768,math.min(768,row))//16
			if dy==0 then c.last_dy=0 end
		end
	end
	if dx~=0 and (c.last_dx==0 or (dx~c.last_dx)>=0 or x+c.offset_x~=c.x or (c.offset_x~=0 and math.abs(col)>24)) then
		c.last_dx=dx;m.scroll_x=math.max(-400,math.min(400,m.scroll_x+dx))
	end
	if dy~=0 and (c.last_dy==0 or (dy~c.last_dy)>=0 or y~=c.y or (c.offset_x~=0 and math.abs(row)>24)) then
		c.last_dy=dy;m.scroll_y=math.max(-16,math.min(368,m.scroll_y+dy))
	end
	c.x,c.y=x+c.offset_x,y
end
return {project=project,ground_row=ground_row,new=new,follow=follow}
