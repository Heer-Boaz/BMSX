local match_phase<const> = require('rules/match_phase')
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
local stand<const> = function(goalkeeper,ready)
	local oct<const> = ((goalkeeper.facing+16)&255)>>5
	local base=0xe85+15*oct+goalkeeper.break_cell
	local step=5
	if ready then base=0xe6d+oct;step=8 end
	goalkeeper.graphic=base+2*step
	if ((goalkeeper.facing-16)&255)<96 then goalkeeper.layer2,goalkeeper.layer3=base,base+step
	else goalkeeper.layer2,goalkeeper.layer3=base+step,base end
end

-- d2/d3 keep their fractional halves across task yields, including while
-- standing. These are stored on the goalkeeper, not on the render packet.
local motion<const> = require('game/keeper_motion')
local publish<const> = function(goalkeeper)
	if not goalkeeper.visible then return end
	if goalkeeper.service==service.high and goalkeeper.flash>=0 then
		local g<const> = goalkeeper.base+((23-goalkeeper.flash)>>2)
		if goalkeeper.layer2==0 then goalkeeper.layer2=g else goalkeeper.layer3=g end
		goalkeeper.flash=goalkeeper.flash-1
	end
	if goalkeeper.motion==0 then return end
	if goalkeeper.motion>=3 then stand(goalkeeper,goalkeeper.motion==4);return end
	local oct<const> = ((goalkeeper.facing+16)&255)>>5
	goalkeeper.layer2,goalkeeper.layer3=0,0
	if goalkeeper.motion==2 then
		if goalkeeper.gait>=160 then goalkeeper.gait=goalkeeper.gait>=320 and 0 or goalkeeper.gait-160 end
		goalkeeper.graphic=0xf5d+oct+((goalkeeper.gait>>2)&0x38)+(((goalkeeper.facing-goalkeeper.move_heading)&128)~=0 and 40 or 0)
	else
		if goalkeeper.gait>=320 then goalkeeper.gait=goalkeeper.gait>640 and 0 or goalkeeper.gait-320 end
		goalkeeper.graphic=0xf0d+oct+((goalkeeper.gait>>2)&0x78)
	end
end

-- 11360..113d6. The clip test reads the LAST PUBLISHED screen words:
-- 13374/12c54 only store those on a successful clip, and zero initially
-- lies inside the box. An off-camera keeper still rolls the idle choice.
rodata gesture_time: u8[] = {9,5,13,5,5,4,4,4}
rodata gesture_cell: u8[] = {0,1,2,1,0,0,3,4}
local stoppage<const> = function(match,goalkeeper)
	if goalkeeper.break_left==0 then
		local i=goalkeeper.break_frame
		if i==-1 then
			if rng(match)&3==0 then
				i=goalkeeper.folded and 5 or 0
				goalkeeper.folded=not goalkeeper.folded
			end
		elseif i==0 and not goalkeeper.waiting_out then
			goalkeeper.folded=(match.tick+match.field_clock)&0x8000~=0;goalkeeper.waiting_out=true;i=-1
		end
		if i<0 then
			goalkeeper.break_left=(rng(match)&31)+30;goalkeeper.break_cell=0;goalkeeper.break_frame=-1
			goalkeeper.break_motion=goalkeeper.folded and 3 or 4
		else
			goalkeeper.break_left=gesture_time[i];goalkeeper.break_cell=gesture_cell[i]
			goalkeeper.break_motion=3
			if i==4 or i==7 then goalkeeper.break_frame=-2 else goalkeeper.break_frame=i+1 end
		end
	end
	goalkeeper.motion=goalkeeper.break_motion;goalkeeper.break_left=goalkeeper.break_left-1
end

local advance<const> = function(match,goalkeeper)
	goalkeeper.motion=0;goalkeeper.layer2=0;goalkeeper.layer3=0;goalkeeper.layer4=0;goalkeeper.plain=0
	if goalkeeper.power_hit then
		special.hit(match,goalkeeper)
		if goalkeeper.impact then return end
	end
	if goalkeeper.parry and special.parry(goalkeeper) then return end
	if goalkeeper.service~=0 then
		if service.advance(match,goalkeeper) then return end
	elseif goalkeeper.mode~=0 then
		if save.advance(match,goalkeeper) then return end
		if goalkeeper.has_ball then
			goalkeeper.service=service.turn;goalkeeper.service_tick=0
			service.advance(match,goalkeeper);return
		end
	end
	if match.phase==match_phase.foul or match.phase==match_phase.super_shot_cutaway then goalkeeper.motion=4;return end
	if match.phase==match_phase.ball_out then stoppage(match,goalkeeper);return end
	if goalkeeper.waiting_out then goalkeeper.waiting_out=false;goalkeeper.break_frame=0;goalkeeper.break_left=0;goalkeeper.break_cell=0 end
	if match.phase==match_phase.keeper_possession then goalkeeper.motion=4;return end
	if match.phase==match_phase.field_entry and match.tick>=58 then goalkeeper.motion=4;return end
	local ball<const> = match.ball
	local bx<const>,by<const> = ball.x//65536,ball.y//65536
	local gx<const> = goalkeeper.side==0 and 0x1a00 or -0x1a00
	local issued<const> = goalkeeper.seen_kick~=ball.kicks
	if issued then
		goalkeeper.seen_kick=ball.kicks
		-- 11498..114a6: an issued powered shot clears the keeper's
		-- ordinary pass-flight flag. He holds his arc, not the lead line.
		goalkeeper.flight=ball.flags&0x300==0;plan.launch(match,goalkeeper,ball)
		if goalkeeper.mode~=0 and save.advance(match,goalkeeper) then return end
	elseif ball.flags&0x8000~=0 or ball.z>>16==0 then goalkeeper.flight=false end
	local tx,ty,view
	local speed=goalkeeper.walk
	local own_half<const> = (bx<0)==(goalkeeper.side==1)
	-- 1157e / 11240: the two approach rectangles differ on entry and
	-- on continuation. Follow the actual carrier, not the ball's foot.
	if ball.flags&0x8000~=0 and own_half and (ball.flags&1)~=goalkeeper.side then
		local x<const> = math.abs(bx)
		if goalkeeper.closing then goalkeeper.closing=x>=0x1200 and x<0x1a00 and by>=0x580 and by<0x1580
		else goalkeeper.closing=x>=0x1700 and x<0x1a00 and by>=0x980 and by<0x1280 end
	else goalkeeper.closing=false end
	local line=false
	if goalkeeper.flight and own_half and ball.flags&0x8000==0 then
		local y<const> = by+(s16(q[(ball.heading+192)&255])*(16-goalkeeper.lag)*ball.speed)//32768
		if y>=0xb80 and y<=0x1080 then
			tx=goalkeeper.side==0 and 0x1900 or -0x1900;ty=y;line=true;goalkeeper.closing=false
		end
	end
	if goalkeeper.closing then
		local p<const> = match.owner
		tx=p.x+((p.x<0)~=(math.abs(p.x)>0x1900) and -128 or 128);ty=p.y
		speed=speed*2
	elseif not line then
		local target_y
		if by>0xe00 then target_y=(math.min(by,0x1100)+0xb00)//2
		else target_y=(math.min(by,0xb00)+0x1100)//2 end
		view=(geo.polar(gx-bx,target_y-by)+128)&255
		tx,ty=gx+(s16(q[view])*goalkeeper.arc_x)//65536,target_y+(s16(q[(view+192)&255])*goalkeeper.arc_y)//65536
	end
	local dx<const>,dy<const> = tx-goalkeeper.x,ty-goalkeeper.y
	local d<const> = dx*dx+dy*dy
	local radius<const> = speed*(goalkeeper.walking and 2 or 4)
	goalkeeper.walking=d>=radius*radius
	if not goalkeeper.walking then goalkeeper.facing=geo.turn_toward(goalkeeper.facing,(goalkeeper.closing or line) and geo.polar(dx,dy) or view);goalkeeper.motion=line and 4 or 3;return end
	local h<const> = geo.polar(dx,dy)
	local sideways<const> = not goalkeeper.closing and not line and d<=0x10000
	goalkeeper.facing=geo.turn_toward(goalkeeper.facing,sideways and view or h)
	local vx<const>,vy<const> = geo.vector(h,speed)
	motion.move(goalkeeper,vx,vy);goalkeeper.gait=(goalkeeper.gait+8)&65535;goalkeeper.motion=sideways and 2 or 1;goalkeeper.move_heading=h
end
-- 1324c: the conceding keeper has a different disappointment program
-- from the ten field players. The camera leaving him ends the last pose;
-- he is not part of the controller's formation-ready barrier at 1722a.
local concede<const> = function(match,goalkeeper)
	local own<const> = match.owner==goalkeeper
	if own then match.tracking.lock=goalkeeper;match.tracking.locked=true end
	goalkeeper.layer4=0;goalkeeper.plain=0
	stand(goalkeeper,true)
	for i=0,11+(rng(match)&31) do coroutine.yield() end
	local base<const> = 0x108b+15*(goalkeeper.facing>>5)
	goalkeeper.layer2=0;goalkeeper.layer3=0
	for i=15,0,-1 do goalkeeper.graphic=base+(i>>3);coroutine.yield() end
	goalkeeper.graphic=base-1-(((match.tick+match.field_clock)>>2)&1)
	if own then
		for i=1,360 do coroutine.yield() end
		match.restart.active=false
	else repeat coroutine.yield() until not goalkeeper.visible end
	goalkeeper.goal_task=nil;goalkeeper.motion=4;stand(goalkeeper,true)
end
return {new=new,advance=advance,publish=publish,concede=concede,stand=stand}
