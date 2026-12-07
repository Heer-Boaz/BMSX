local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16
local plan<const> = require('game/keeper_plan')
local save<const> = require('game/keeper_save')
local rng<const> = require('game/random').advance
local service<const> = require('game/keeper_service')
local q<const>: *u16 = geo.cosine

-- db22 / 110d4 / 1174a. A goalkeeper has his own live task: the field
-- player's role, dribble and nearest-player scans do not run in this slot.
local special<const> = require('game/special_keeper')
local new<const> = function(team,side,difficulty)
	local rows<const>: *u16 = team.formation+60
	local x<const>,y<const> = s16(side==0 and rows[1] or -rows[1]),rows[2]
	local reach<const> = math.max(0,15-team.catch)+32-difficulty
	return {side=side,slot=10,role=rows[0],goals=0,fouls=0,face=0,x=x,y=y,z=0,draw_z=0,fx=(x<<16)|(x<0 and 65535 or 0),fy=y<<16,fz=0,
		facing=side==0 and 128 or 0,walk=team.keeper_walk,kit=side,
		arc_x=0x340+reach*8,arc_y=0x600+reach*4,walking=false,closing=false,
		break_left=0,break_frame=0,break_cell=0,gait=0,graphic=0xe7d,layer2=0,layer3=0,has_ball=false,
		service=0,service_tick=0,layer4=0,plain=0,boost=0,command=63,last_command=63,distance=65535,seen_kick=0,flight=false,mode=0,motion=0,line_x=0,line_y=0,
		lag=12}
end

-- 13368 / 12c34: the ready pose and the keeper on his arc both submit
-- three layers. The painter order changes with the facing byte.
local stand<const> = function(a,ready)
	local oct<const> = ((a.facing+16)&255)>>5
	local base=0xe85+15*oct+a.break_cell
	local step=5
	if ready then base=0xe6d+oct;step=8 end
	a.graphic=base+2*step
	if ((a.facing-16)&255)<96 then a.layer2,a.layer3=base,base+step
	else a.layer2,a.layer3=base+step,base end
end

-- d2/d3 keep their fractional halves across task yields, including while
-- standing. These are stored on the goalkeeper, not on the render packet.
local motion<const> = require('game/keeper_motion')
local publish<const> = function(a)
	if not a.visible then return end
	if a.service==service.high and a.flash>=0 then
		local g<const> = a.base+((23-a.flash)>>2)
		if a.layer2==0 then a.layer2=g else a.layer3=g end
		a.flash=a.flash-1
	end
	if a.motion==0 then return end
	if a.motion>=3 then stand(a,a.motion==4);return end
	local oct<const> = ((a.facing+16)&255)>>5
	a.layer2,a.layer3=0,0
	if a.motion==2 then
		if a.gait>=160 then a.gait=a.gait>=320 and 0 or a.gait-160 end
		a.graphic=0xf5d+oct+((a.gait>>2)&0x38)+(((a.facing-a.move_heading)&128)~=0 and 40 or 0)
	else
		if a.gait>=320 then a.gait=a.gait>640 and 0 or a.gait-320 end
		a.graphic=0xf0d+oct+((a.gait>>2)&0x78)
	end
end

-- 11360..113d6. The clip test reads the LAST PUBLISHED screen words:
-- 13374/12c54 only store those on a successful clip, and zero initially
-- lies inside the box. An off-camera keeper still rolls the idle choice.
rodata gesture_time: u8[] = {9,5,13,5,5,4,4,4}
rodata gesture_cell: u8[] = {0,1,2,1,0,0,3,4}
local stoppage<const> = function(m,a)
	if a.break_left==0 then
		local i=a.break_frame
		if i==-1 then
			if rng(m)&3==0 then
				i=a.folded and 5 or 0
				a.folded=not a.folded
			end
		elseif i==0 and not a.waiting_out then
			a.folded=(m.tick+m.field_clock)&0x8000~=0;a.waiting_out=true;i=-1
		end
		if i<0 then
			a.break_left=(rng(m)&31)+30;a.break_cell=0;a.break_frame=-1
			a.break_motion=a.folded and 3 or 4
		else
			a.break_left=gesture_time[i];a.break_cell=gesture_cell[i]
			a.break_motion=3
			if i==4 or i==7 then a.break_frame=-2 else a.break_frame=i+1 end
		end
	end
	a.motion=a.break_motion;a.break_left=a.break_left-1
end

local advance<const> = function(m,a)
	a.motion=0;a.layer2=0;a.layer3=0;a.layer4=0;a.plain=0
	if a.power_hit then
		special.hit(m,a)
		if a.impact then return end
	end
	if a.parry and special.parry(a) then return end
	if a.service~=0 then
		if service.advance(m,a) then return end
	elseif a.mode~=0 then
		if save.advance(m,a) then return end
		if a.has_ball then
			a.service=service.turn;a.service_tick=0
			service.advance(m,a);return
		end
	end
	if m.phase==6 or m.phase==8 then a.motion=4;return end
	if m.phase==3 then stoppage(m,a);return end
	if a.waiting_out then a.waiting_out=false;a.break_frame=0;a.break_left=0;a.break_cell=0 end
	if m.phase==4 then a.motion=4;return end
	if m.phase==0 and m.tick>=58 then a.motion=4;return end
	local b<const> = m.ball
	local bx<const>,by<const> = b.x//65536,b.y//65536
	local gx<const> = a.side==0 and 0x1a00 or -0x1a00
	local issued<const> = a.seen_kick~=b.kicks
	if issued then
		a.seen_kick=b.kicks
		-- 11498..114a6: an issued powered shot clears the keeper's
		-- ordinary pass-flight flag. He holds his arc, not the lead line.
		a.flight=b.flags&0x300==0;plan.launch(m,a,b)
		if a.mode~=0 and save.advance(m,a) then return end
	elseif b.flags&0x8000~=0 or b.z>>16==0 then a.flight=false end
	local tx,ty,view
	local speed=a.walk
	local own_half<const> = (bx<0)==(a.side==1)
	-- 1157e / 11240: the two approach rectangles differ on entry and
	-- on continuation. Follow the actual carrier, not the ball's foot.
	if b.flags&0x8000~=0 and own_half and (b.flags&1)~=a.side then
		local x<const> = math.abs(bx)
		if a.closing then a.closing=x>=0x1200 and x<0x1a00 and by>=0x580 and by<0x1580
		else a.closing=x>=0x1700 and x<0x1a00 and by>=0x980 and by<0x1280 end
	else a.closing=false end
	local line=false
	if a.flight and own_half and b.flags&0x8000==0 then
		local y<const> = by+(s16(q[(b.heading+192)&255])*(16-a.lag)*b.speed)//32768
		if y>=0xb80 and y<=0x1080 then
			tx=a.side==0 and 0x1900 or -0x1900;ty=y;line=true;a.closing=false
		end
	end
	if a.closing then
		local p<const> = m.owner
		tx=p.x+((p.x<0)~=(math.abs(p.x)>0x1900) and -128 or 128);ty=p.y
		speed=speed*2
	elseif not line then
		local target_y
		if by>0xe00 then target_y=(math.min(by,0x1100)+0xb00)//2
		else target_y=(math.min(by,0xb00)+0x1100)//2 end
		view=(geo.polar(gx-bx,target_y-by)+128)&255
		tx,ty=gx+(s16(q[view])*a.arc_x)//65536,target_y+(s16(q[(view+192)&255])*a.arc_y)//65536
	end
	local dx<const>,dy<const> = tx-a.x,ty-a.y
	local d<const> = dx*dx+dy*dy
	local radius<const> = speed*(a.walking and 2 or 4)
	a.walking=d>=radius*radius
	if not a.walking then a.facing=geo.turn_toward(a.facing,(a.closing or line) and geo.polar(dx,dy) or view);a.motion=line and 4 or 3;return end
	local h<const> = geo.polar(dx,dy)
	local sideways<const> = not a.closing and not line and d<=0x10000
	a.facing=geo.turn_toward(a.facing,sideways and view or h)
	local vx<const>,vy<const> = geo.vector(h,speed)
	motion.move(a,vx,vy);a.gait=(a.gait+8)&65535;a.motion=sideways and 2 or 1;a.move_heading=h
end
-- 1324c: the conceding keeper has a different disappointment program
-- from the ten field players. The camera leaving him ends the last pose;
-- he is not part of the controller's formation-ready barrier at 1722a.
local concede<const> = function(m,a)
	local own<const> = m.owner==a
	if own then m.tracking.lock=a;m.tracking.locked=true end
	a.layer4=0;a.plain=0
	stand(a,true)
	for i=0,11+(rng(m)&31) do coroutine.yield() end
	local base<const> = 0x108b+15*(a.facing>>5)
	a.layer2=0;a.layer3=0
	for i=15,0,-1 do a.graphic=base+(i>>3);coroutine.yield() end
	a.graphic=base-1-(((m.tick+m.field_clock)>>2)&1)
	if own then
		for i=1,360 do coroutine.yield() end
		m.restart.active=false
	else repeat coroutine.yield() until not a.visible end
	a.goal_task=nil;a.motion=4;stand(a,true)
end
return {new=new,advance=advance,publish=publish,concede=concede,stand=stand}
