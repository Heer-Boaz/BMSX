local views<const> = require('content/field_views')
local ball_flags<const> = require('rules/ball_flags')
local geo<const> = require('game/geometry')
local words<const> = require('game/words')
local s16<const> = words.signed16
local table_base<const>: *u16 = require('bmsx/assets').bin_ic_lens_addr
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
	c.factor=product >>> 16;c.base=(focal<<16)//c.height
	c.slope=words.divs((focal<<16)//(c.height+(sn*1024 >>> 16))-c.base,product//((c.height<<7)+sn*2))
end

-- 6760 / 67d2. Unlike 2.5O, the flight path DOES NOT add z to zoom.
-- The stage's actor/ground rows use the affine progression from 69b0.
local project_relative<const> = function(l,dx,dy,z)
	local div<const> = s16(l.height+((l.sin*dy) >>> 19))
	if div<=0 then return 0,dx,-256 end
	local row,scale
	if z==0 then
		row=words.divs(l.factor*dy,div) >>> 4
		-- 6794 tests the word before 6798 tests the full quotient.
		local line<const> = s16(row)
		if line>=0 and row<0 then return 0,dx,-256 end
		scale=l.base+line*l.slope
	else
		row=words.divs(s16((l.sin*(z&65535)+l.cos*dy) >>> 19)*l.focal,div)
		scale=(l.focal<<16)//div
	end
	local lo<const> = dx*(scale&65535)
	local hi<const> = dx*(scale >>> 16)+(lo >>> 16)
	if hi < -32768 or hi>32767 then return 0,s16(lo),256 end
	return scale,hi >>> 4,s16(row+16)
end

local project<const> = function(c,x,y,z)
	local dx<const> = s16(x-(c.scroll_x<<4))
	local dy<const> = s16(y-((c.scroll_y+16)<<4))
	return project_relative(c.tracking,dx,dy,z)
end

-- 6760/c73e: publish once. The previous projection is also read by
-- field AI; projecting only at presentation would change its decisions.
local publish_actor<const> = function(match,a)
	local sc<const>,x<const>,y<const> = project(match,a.air_x or a.x,a.air_y or a.y,a.draw_z)
	a.scale,a.screen_x,a.screen_y=sc,x,y
	a.visible=sc>0 and x>=-224 and x<224 and y>=-128 and y<256
end

-- 208C2 reloads the field coordinates after 6760, retaining only
-- projected X's fractional word. Keep this out of every other projection.
local publish_official<const> = function(official)
	local match<const> = official.scene.members.match
	local x<const>,y<const> = official.x >>> 16,official.y >>> 16
	local scale<const>,sx<const>,sy<const> = project(match,x,y,0)
	local dx<const> = x-(match.scroll_x<<4)
	official.x,official.y=(x<<16)|(((dx*scale)>>4)&65535),y<<16
	return sx,sy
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
	return c.edge
end
-- 16b78..16e24: regular play follows the previous tick's holder or the
-- loose ball. A new player heading must persist for 15 ticks before the
-- camera looks ahead. Do not reverse a pan because of camera motion alone.
local new<const> = function()
	local c<const> = {pan_limit=224,pan_dx=0,pan_dy=0,subject=nil,lock=nil,locked=false,offset_y=0,heading=0,lead=0,delay=0,x=0,y=0,last_dx=0,last_dy=0,offset_x=0,frac_x=0,frac_y=0}
	c.angle, c.height, c.focal = views.play.angle, views.play.height, views.play.focal
	latch(c)
	return c
end

-- A camera cut starts both PF2 scroll stages at the new page origin.
local cut<const> = function(match,x,y)
	local c<const> = match.tracking
	match.scroll_x,match.scroll_y=x,y
	c.pending_x,c.raster_y=x,y
	c.raster_x,c.split_y=x,y
	c.pan_dx=0
end

-- 666c..66b6: the page origin and pitch/terrace split trail the
-- vertical scroll by one turn. Shift before the pan, even on a turn
-- without a presentation. The lens and actor projections stay live.
local advance_scroll<const> = function(match)
	local c<const> = match.tracking
	c.raster_x,c.split_y=c.pending_x,c.raster_y
	c.pending_x,c.raster_y=match.scroll_x,match.scroll_y
end

-- 6D78–6E2E: raise and tilt the lens while the round sign enters.
-- For angles 0..126 the high product at 6DA6 is -78..0, so the high
-- word after adding 4EB4A0 is always 78. MOVEQ B4 starts at -76.
local opening<const> = function(match,frame)
	local lens<const> = match.tracking
	local angle<const> = frame*2
	if angle==views.play.angle then
		lens.angle,lens.height=views.play.angle,views.play.height
		match.scroll_y=160
	else
		lens.angle,lens.height=angle,math.min(2+angle,views.play.height)
		local offset<const> = words.divs(0xa57e0000,table_base[255-angle])
		match.scroll_y=160+(((65536+offset)*112) >>> 16)
	end
	latch(lens)
end

-- 70F8/7164: a field pan spends at most 15 horizontal units per
-- turn. Finish that pan, including its vertical step, before retargeting.
local pan<const> = function(match,c,dx,dy)
	local step<const> = math.max(-15,math.min(15,dx))
	match.scroll_x=math.max(-400,math.min(400,match.scroll_x+step))
	c.pan_dx=dx-step
	if c.pan_dx~=0 then
		c.pan_dy=dy
	elseif dy~=0 then
		match.scroll_y=math.max(-16,math.min(368,match.scroll_y+dy))
	end
end

local follow<const> = function(match)
	if match.field_effects.shake.playing then return end
	local c<const>,b<const> = match.tracking,match.ball
	if c.pan_dx~=0 then return pan(match,c,c.pan_dx,c.pan_dy) end
	local a,x,y
	if c.lock then a=c.lock elseif b.flags&ball_flags.held==0 then a=b else a=match.owner end
	if a==b then
		x,y=b.x >>> 16,b.y >>> 16
		c.lead=b.heading;c.heading=8 -- 16ba6 BFFFO on the zero command byte
	else
		x,y=a.x,a.y
		if c.heading~=a.facing then c.delay=14
		else c.delay=s16(c.delay-1);if c.delay<0 then c.lead=a.facing end end
		c.heading=a.facing
	end
	if a~=c.subject then c.last_dx,c.last_dy,c.frac_x,c.frac_y=0,0,0,0;c.subject=a end
	local _<const>,col,row=project(match,x,y,0)
	local dx,dy
	-- 16C42 / 16D40: sentinel rows force a turn even against the previous pan.
	if row==256 or row==-256 then
		dx=(x >>> 4>=match.scroll_x) and 28 or -28
		dy=(y >>> 4>=match.scroll_y) and 48 or -48
		c.frac_x=0
		c.last_dx,c.last_dy=dx,dy
	else
		col=col+c.offset_x;row=row-96+c.offset_y
		local set<const> = c.locked or c.offset_x~=0
		if not set and c.delay<0 then
			local vx<const>,vy<const> = geo.vector(c.lead,64)
			col=col+((vx+128) >>> 16)
			row=row+((vy+128) >>> 17)
		end
		if col==0 then c.last_dx,c.frac_x=0,0 end
		if set then
			-- 16ccc/16dcc carry signed Q16 remainders between camera
			-- steps; X truncates toward zero, Y uses the upper word.
			local xstep<const> = (math.max(-2*c.pan_limit,math.min(2*c.pan_limit,col))<<12)+c.frac_x
			dx=words.divs(xstep,65536);c.frac_x=xstep-dx*65536
			if row==0 then c.last_dy,c.frac_y=0,0 end
			local ystep<const> = (math.max(-768,math.min(768,row))<<12)+c.frac_y
			dy=ystep >>> 16;c.frac_y=ystep-words.divs(ystep,65536)*65536
		else
			col=math.max(-2*c.pan_limit,math.min(2*c.pan_limit,col))+8;dx=col >>> 4
			if col<0 and col>=-14 then dx=0 end
			dy=math.max(-768,math.min(768,row)) >>> 4
			-- 16DF0 also clears the carry from the previous locked pan.
			if dy==0 then c.last_dy,c.frac_y=0,0 end
		end
		if dx~=0 and (c.last_dx==0 or (dx~c.last_dx)>=0 or x+c.offset_x~=c.x or (set and math.abs(col)>24)) then
			c.last_dx=dx
		else dx=0 end
		if dy~=0 and (c.last_dy==0 or (dy~c.last_dy)>=0 or y+c.offset_y~=c.y or (set and math.abs(row)>24)) then
			c.last_dy=dy
		else dy=0 end
	end
	pan(match,c,dx,dy)
	c.x,c.y=x+c.offset_x,y+c.offset_y
end

-- 16ae8/16b16/16b3e: slew the three registers independently. Pan with
-- the preceding projection, then publish the new lens for the field slots.
local track_field<const> = function(match)
	local lens<const> = match.tracking
	-- 70F8 and 7164 yield inside the pan; the lens task resumes afterwards.
	local target<const> = lens.pan_dx==0 and lens.lens_target
	if target then
		lens.angle = lens.angle + math.max(-2, math.min(2, target.angle - lens.angle))
		lens.height = lens.height + math.max(-1, math.min(1, target.height - lens.height))
		lens.focal = lens.focal + math.max(-8, math.min(8, target.focal - lens.focal))
		if lens.angle == target.angle and lens.height == target.height and lens.focal == target.focal then
			lens.lens_target = nil
		end
	end
	follow(match)
	if target or lens.projected_height ~= lens.height then latch(lens) end
end

return {project=project,project_relative=project_relative,publish_actor=publish_actor,publish_official=publish_official,field_edge=field_edge,latch=latch,track_field=track_field,new=new,cut=cut,advance_scroll=advance_scroll,follow=follow,opening=opening}
