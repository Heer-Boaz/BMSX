local ball_flags<const> = require('rules/ball_flags')
local geo<const> = require('game/geometry')
local words<const> = require('game/words')
local s16<const> = words.signed16
local table_base<const>: *u16 = require('cartlib/rom_dir').resource('ic_lens').addr
-- 68e4..6970: 79d8 indexes the reverse quarter-wave at 255-angle.
-- Only a change of lens requires new projection coefficients.
local latch<const> = function(c)
	-- 68e4 runs after the actor tasks: 6760 sees the PREVIOUS line table
	-- even when the camera task just changed the angle/focal registers.
	local angle<const>,focal<const> = c.angle,c.focal
	if c.projected_angle==angle and c.projected_focal==focal and c.projected_height==c.height then return end
	local sn<const>,cs<const> = table_base[angle],table_base[255-angle]
	local product<const> = 2*cs*focal
	c.projected_angle,c.projected_focal,c.sin,c.cos=angle,focal,sn,cs
	c.projected_height=c.height;c.field_y=nil
	c.factor=product//65536;c.base=(focal<<16)//c.height
	c.slope=words.divs((focal<<16)//(c.height+sn*1024//65536)-c.base,product//((c.height<<7)+sn*2))
end

-- 6760 / 67d2. Unlike 2.5O, the flight path DOES NOT add z to zoom.
-- The stage's actor/ground rows use the affine progression from 69b0.
local project<const> = function(c,x,y,z)
	local dx<const> = s16(x-(c.scroll_x<<4))
	local dy<const> = s16(y-((c.scroll_y+16)<<4))
	local l<const> = c.tracking
	local div<const> = s16(l.height+(l.sin*dy)//0x80000)
	if div<=0 then return 0,dx,-256 end
	local row,scale
	if z==0 then
		row=words.divs(l.factor*dy,div)//16
		scale=l.base+s16(row)*l.slope
	else
		row=words.divs(s16((l.sin*(z&65535)+l.cos*dy)//0x80000)*l.focal,div)
		scale=(l.focal<<16)//div
	end
	local lo<const> = dx*(scale&65535)
	local hi<const> = dx*(scale//65536)+lo//65536
	if hi < -32768 or hi>32767 then return 0,s16(lo),256 end
	return scale,hi//16,s16(row+16)
end

-- 6760/c73e: publish once. The previous projection is also read by
-- field AI; projecting only at presentation would change its decisions.
local publish_actor<const> = function(match,a)
	local sc<const>,x<const>,y<const> = project(match,a.air_x or a.x,a.y,a.draw_z)
	a.scale,a.screen_x,a.screen_y=sc,x,y
	a.visible=sc>0 and x>=-224 and x<224 and y>=-128 and y<256
end

-- 6a26 walks up the raster until the first inverse-projected texel
-- reaches the far rim. Its quotient is monotone up to the horizon.
-- Find that same transition without building/scanning 224 line records.
local field_edge<const> = function(c,y,rim)
	if c.field_y==y and c.rim==rim then return c.edge end
	c.field_y,c.rim=y,rim
	local distance<const> = rim-y
	local product<const> = 2*c.cos*c.projected_focal
	local lo,hi=0,224
	while lo<hi do
		local n<const> = (lo+hi)>>1
		local d<const> = product-2*n*c.sin
		if d<=0 or words.divu((n*c.projected_height)<<16,d)>=distance then hi=n else lo=n+1 end
	end
	c.edge=lo-1
	if lo<224 then
		local sc<const> = c.base+c.edge*c.slope
		c.wall_dy=words.divu(-1,sc+c.slope)
	end
	return c.edge
end
-- 16b78..16e24: regular play follows the previous tick's holder or the
-- loose ball. A new player heading must persist for 15 ticks before the
-- camera looks ahead. Do not reverse a pan because of camera motion alone.
local new<const> = function()
	local c<const> = {pan_limit=224,subject=nil,lock=nil,locked=false,offset_y=0,heading=0,lead=0,delay=0,x=0,y=0,last_dx=0,last_dy=0,offset_x=0,frac_x=0,frac_y=0}
	c.angle,c.focal,c.height=128,344,120;latch(c);return c
end

-- Task 1f has three independently slewed lens registers (16ae8,
-- 16b16, 16b3e). The free-kick view is 40/98/158, not the PK's 0/80/80.
local settle<const> = function(c,angle,height,focal)
	c.angle=c.angle+math.max(-2,math.min(2,angle-c.angle))
	c.height=c.height+math.max(-1,math.min(1,height-c.height))
	c.focal=c.focal+math.max(-8,math.min(8,focal-c.focal))
	return c.angle==angle and c.height==height and c.focal==focal
end

local follow<const> = function(match)
	if match.net_shake.playing then
		match.timelines:advance('net_shake')
		return
	end
	local c<const>,b<const> = match.tracking,match.ball
	local a,x,y
	if c.lock then a=c.lock elseif b.flags&ball_flags.held==0 then a=b else a=match.owner end
	if a==b then
		x,y=b.x//65536,b.y//65536
		c.lead=b.heading;c.heading=8 -- 16ba6 BFFFO on the zero command byte
	else
		x,y=a.x,a.y
		if c.heading~=a.facing then c.delay=14
		else c.delay=s16(c.delay-1);if c.delay<0 then c.lead=a.facing end end
		c.heading=a.facing
	end
	if a~=c.subject then c.last_dx,c.last_dy,c.frac_x,c.frac_y=0,0,0,0;c.subject=a end
	local sc<const>,col,row=project(match,x,y,0)
	local dx,dy
	if sc==0 then
		dx=(x//16>=match.scroll_x) and 28 or -28
		dy=(y//16>=match.scroll_y) and 48 or -48
	else
		col=col+c.offset_x;row=row-96+c.offset_y
		local set<const> = c.locked or c.offset_x~=0
		if not set and c.delay<0 then
			local vx<const>,vy<const> = geo.vector(c.lead,64)
			col=col+(vx+128)//65536
			row=row+(vy+128)//131072
		end
		if col==0 then c.last_dx,c.frac_x=0,0 end
		if set then
			-- 16ccc/16dcc carry signed Q16 remainders between camera
			-- steps; X truncates toward zero, Y uses the upper word.
			local xstep<const> = (math.max(-2*c.pan_limit,math.min(2*c.pan_limit,col))<<12)+c.frac_x
			dx=words.divs(xstep,65536);c.frac_x=xstep-dx*65536
			if row==0 then c.last_dy,c.frac_y=0,0 end
			local ystep<const> = (math.max(-768,math.min(768,row))<<12)+c.frac_y
			dy=ystep//65536;c.frac_y=ystep-words.divs(ystep,65536)*65536
		else
			col=math.max(-2*c.pan_limit,math.min(2*c.pan_limit,col))+8;dx=col//16
			if col<0 and col>=-14 then dx=0 end
			dy=math.max(-768,math.min(768,row))//16
			if dy==0 then c.last_dy=0 end
		end
	end
	if dx~=0 and (c.last_dx==0 or (dx~c.last_dx)>=0 or x+c.offset_x~=c.x or ((c.locked or c.offset_x~=0) and math.abs(col)>24)) then
		c.last_dx=dx;match.scroll_x=math.max(-400,math.min(400,match.scroll_x+dx))
	end
	if dy~=0 and (c.last_dy==0 or (dy~c.last_dy)>=0 or y+c.offset_y~=c.y or ((c.locked or c.offset_x~=0) and math.abs(row)>24)) then
		c.last_dy=dy;match.scroll_y=math.max(-16,math.min(368,match.scroll_y+dy))
	end
	c.x,c.y=x+c.offset_x,y+c.offset_y
end
return {project=project,publish_actor=publish_actor,field_edge=field_edge,latch=latch,settle=settle,new=new,follow=follow}
