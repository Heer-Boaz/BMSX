local geo<const> = require('game/geometry')
local player<const> = require('game/player')
local scan<const> = require('game/relations').scan
local attack<const> = require('game/attack')
local challenge<const> = require('game/challenge')
local s16<const> = require('game/words').signed16
local intercept<const>: *u8 = geo.intercept
local lanes<const>: *u8 = geo.lanes
local columns<const>: *u16 = geo.lane_x
local bonus<const>: *u16 = geo.position_bonus
local evade<const>: *u16 = geo.evade

local next_word<const> = require('game/random').advance

local stand<const> = function(m,a)
	scan(m,a,a.x,a.y)
	a.target=(a.bearing+16)&0xe0
	player.turn(a,a.target);a.last_face=a.facing
	if a.distance<=0x400 then player.ready(a) end
end

-- 2e672/2e7d2: positioning runs and ball pursuit are different tasks.
local position<const> = function(m,a,x,y,stop)
	local h<const>,d<const> = geo.polar(x-a.x,y-a.y)
	if d<=stop then stand(m,a);return end
	a.boost=a.boost+(math.min(d,640)-640)//64
	if ((h-a.target+3)&255)>6 then a.target=h end
	a.x,a.y=player.run(a)
	scan(m,a,a.x,a.y)
	local turn<const> = (a.target-a.facing)&255
	if turn<128 and a.turn_sign<0 then
		a.turn_sign=1
		if turn<=64 then a.facing=a.last_face end
	elseif turn>=128 and a.turn_sign>=0 then
		a.turn_sign=-1
		if turn>=192 then a.facing=a.last_face end
	end
	a.last_face=a.facing;a.moving=true
end

-- 2f07e..2f340. A draw occurs on entry, including when a lane is
-- unchanged. The jittered destination, not an entire formation, persists.
local formation<const> = function(m,a)
	local b<const> = m.ball
	local r<const> = next_word(m)
	local col=math.min(11,math.max(0,((b.x//65536)+0x1800)//1024))
	if a.side~=0 then col=11-col end
	local lane<const> = lanes[(a.side*10+a.role)*12+col]&127
	if a.lane~=lane then
		a.lane=lane
		local row<const> = math.min(5,math.max(0,((b.y//65536)-0x100)//1024))
		local x=s16(columns[lane&15]);if a.side~=0 then x=-x end
		a.aim_x=x+(((r&255)~128)-128)*2
		if a.defending then a.aim_x=a.aim_x+(a.side==0 and 512 or -512) end
		a.aim_y=((lane&0x70)<<6)+(((r>>8)~128)-128)*2+0x300+(row>=3 and 0x400 or 0)
	end
	local sx<const> = a.screen_x
	a.boost=bonus[a.side*2+(a.defending and 1 or 0)]+((sx< -232 or sx>=232) and 10 or 0)
	position(m,a,a.aim_x,a.aim_y,32)
end

local wait_ball<const>,chase<const>,rest<const>,carry<const>,cover_wait<const>,cover<const> = 1,2,3,4,5,6
local attack_heading<const> = function(a,h)
	if (a.y<=0x2a0 and h>128) or (a.y>=0x1760 and h<128) then
		if (h&127)==64 then h=a.side==0 and 128 or 0 else h=(h+63)&128 end
	end
	if (a.side==0 and a.x>=0x1860 and (h<64 or h>192)) or
		(a.side~=0 and a.x<= -0x1860 and h>64 and h<192) then h=h<128 and 64 or 192 end
	return h
end

-- 2f964 / 2ec14, first-round carrier. The nearest opponent influences
-- the chosen direction via the ROM's signed octant adjustment.
local start_carry<const> = function(m,a,t)
	a.last_receiver=-1
	local r<const> = a.receiver
	local h=(r and r.distance<=0xe00 and a.role>3) and (r.bearing+16)&0xe0 or (a.side==0 and 0 or 128)
	local opp<const> = m.ranks[1-a.side][1]
	if not opp.reaction and opp.distance<=0x600+8*(m.difficulty+m.skill) then
		local sector<const> = (((opp.bearing+16)&0xe0)-h)&255
		local steer=s16(evade[(sector>>2)+4])
		if steer<0 then steer=(m.rng&1)~=0 and 64 or 192 end
		h=(h+steer)&255
	end
	a.target=attack_heading(a,(h+128)&255)
	a.task=carry;a.remaining=1+math.max(5,19-((((t&7)+m.difficulty)//2+m.skill+m.round)//2))
end

local begin_chase<const> = function(m,a,t)
	local b<const> = m.ball
	local speed=b.speed
	if (b.flags&0x8000)~=0 and (m.owner~=m.selected or m.nibble~=15) then speed=m.owner.walk+m.owner.boost end
	a.target=speed>16 and (a.bearing+16)&0xe0 or a.bearing
	a.pursuing=true;a.task=chase
	a.remaining=1+math.max(4,22+(m.round<=1 and 3 or 0)-(((t&7)+m.difficulty)>>2)-m.skill-m.round)
end

local advance<const> = function(m,a,t)
	local b<const> = m.ball
	if a.play~=0 and attack.resume(m,a) then return end
	local defending<const> = a.side~=(b.flags&1)
	a.boost=0
	if a.defending~=defending then
		-- 2e7c2 is a DBRA wait; unlike the movement loops it doesn't
		-- terminate early on a possession change.
		if a.task==chase and not defending then
			a.task=rest;a.remaining=12-(m.difficulty>>3)
		elseif a.task~=wait_ball and a.task~=rest then a.remaining=0;a.task=0 end
		a.pursuing=false;a.defending=defending
	end
	::dispatch::
	if a.remaining==0 then
		if a.has_ball then
			if attack.decide(m,a,t) then return end
			start_carry(m,a,t)
		elseif a.task==wait_ball and defending then
			begin_chase(m,a,t)
		elseif a.task==cover_wait and defending and a.distance>=0x300 then
			a.task=cover
		elseif defending and a.side==0 then
			-- 2fc2e: the human team's two support players do not use
			-- the opponent CPU's delayed tackle selection.
			local order<const> = m.ranks[0]
			local run=false
			if a.switch_wait>0 then a.switch_wait=a.switch_wait-1;stand(m,a);return
			elseif order[1]~=m.selected then run=(order[1]==a or order[2]==a)
			elseif m.selected.reaction or m.selected.distance>0x380 then
				if order[2]==a then
					if a.distance<=0x3c0 then stand(m,a);return end
					run=true
				end
			end
			if run then
				a.task=chase;a.remaining=8-(m.skill>>1)
				local speed=b.speed
				if (b.flags&0x8000)~=0 then speed=m.owner.walk+m.owner.boost end
				if speed<=16 then a.target=a.bearing
				else a.target=(b.heading+intercept[((a.bearing-b.heading+8)&0xf0)>>4])&0xe0 end
			elseif a.role==9 and ((b.x//65536)&65535)>=0xa00 then
				a.task=cover_wait;a.remaining=16
			elseif a.pursuing then a.pursuing=false;a.task=rest;a.remaining=12-(m.difficulty>>3)
			else a.task=0 end
		elseif defending and m.ranks[a.side][1]==a and
			(b.flags&0x8000~=0 or b.flags&0x2000==0) then
			local dx<const>,dy<const> = a.aim_x-b.x//65536,a.aim_y-b.y//65536
			if b.flags&0x8000==0 or b.speed==0 or dx*dx+dy*dy<=0x640000 or a.distance<=512 then
				if not a.pursuing then
					local sx<const> = a.screen_x
					a.task=wait_ball
					a.remaining=1+math.max(5,20+(m.round<=1 and 3 or 0)-(m.difficulty>>2)-m.skill-m.round+
						((sx< -240 or sx>=240) and 8 or 0)+(math.abs(a.x)>=0x1200 and 1 or 0))
				else
					local limit<const> = math.min(0x240,0x11c+4*((t&7)+m.difficulty+2*(m.skill+2*m.round)))
					if b.flags&0x8000~=0 and a.distance<=limit and (b.speed==0 or
						(m.rng&31)<=2*m.round+m.skill+24-(m.round<=1 and 8 or 0)) then
						a.target=(a.bearing+16)&0xe0
						-- 9ed6/a370 scan from the proposed step before A
						-- dispatch. b352 does not commit that walk step.
						local x<const>,y<const> = player.run(a)
						scan(m,a,x,y)
						if (m.rng&31)>=a.challenge_skill and a.mark_dist>=0x14400 then
							challenge.slide(a);challenge.drift(a);return
						end
					end
					begin_chase(m,a,t)
				end
			else a.task=0 end
		elseif not defending and b.flags&0xa000==0x2000 and b.land_ticks>0 and
			(m.landing[a.side][1]==a or m.landing[a.side][2]==a) then
			a.aim_x=math.max(-0x1980,math.min(0x1980,b.land_x));a.aim_y=math.max(0x180,math.min(0x1880,b.land_y))
			a.pursuing=true;a.task=0
			if m.landing[a.side][1]==a then a.boost=4;position(m,a,a.aim_x,a.aim_y,32)
			else
				local h<const> = geo.polar(b.x//65536-a.aim_x,b.y//65536-a.aim_y)
				local dx<const>,dy<const> = geo.vector(h,768)
				a.boost=2;position(m,a,a.aim_x+dx//65536,a.aim_y+dy//65536,64)
			end
			return
		elseif a.pursuing then
			a.pursuing=false;a.task=rest;a.remaining=12-(m.difficulty>>3)
		elseif not defending and (b.flags&0x8000)~=0 and a.distance<=512 then
			local h<const> = (a.bearing+128)&255
			if (a.side==0 and h>=64 and h<=192) or (a.side~=0 and (h<=64 or h>=192)) then
				local dx<const>,dy<const> = geo.vector(h,1280)
				a.aim_x=math.max(-0x1980,math.min(0x1980,m.owner.x+dx//65536))
				a.aim_y=math.max(0x180,math.min(0x1880,m.owner.y+dy//65536))
				local sx<const> = a.screen_x
				a.boost=bonus[a.side*2]+((sx< -232 or sx>=232) and 10 or 0)
				a.task=0;position(m,a,a.aim_x,a.aim_y,32);return
			end
			a.task=rest;a.remaining=13
		else a.task=0 end
	end
	if a.task==cover then
		-- 2ee44: support the goal from the midpoint to the live ball.
		local bx<const>,by<const> = b.x//65536,b.y//65536
		local h<const>,d<const> = geo.polar(bx+((0x1900-bx)//2)-a.x,by+((0xe80-by)//2)-a.y)
		if d<=64 then a.task=0;a.remaining=0;goto dispatch
		else
			a.target=h
			local x<const>,y<const> = player.run(a)
			a.moving=true
			if d<=512 then
				a.x,a.y=x,y
				local dir<const> = geo.polar(bx-x,by-y)
				if ((dir-a.target+32)&0xc0)~=128 then a.facing,a.target=dir,dir;a.stride=0x633
				elseif a.facing~=a.target then
					a.turn_graphic=0x663+(((a.facing+16)&255)>>5)
					a.facing=a.target;a.turn_command=a.command;a.turn_hold=4
				end
			else scan(m,a,x,y);challenge.shadow(a,x,y) end
			a.remaining=1
		end
		return
	elseif a.task==wait_ball or a.task==rest or a.task==cover_wait then stand(m,a)
	elseif a.task==chase or a.task==carry then
		local before<const> = a.facing
		local x<const>,y<const> = player.run(a)
		a.moving=true;scan(m,a,x,y)
		if a.has_ball then a.held_ticks=a.held_ticks+1;challenge.carry(m,a,x,y,before) else challenge.shadow(a,x,y) end
	else formation(m,a);return end
	a.remaining=a.remaining-1
end
return {advance=advance}
