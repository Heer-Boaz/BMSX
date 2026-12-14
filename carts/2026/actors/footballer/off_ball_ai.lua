local ball_flags<const> = require('rules/ball_flags')
local field_kit<const> = require('content/footballer_poses')
local geo<const> = require('game/geometry')
local scan<const> = require('game/relations').scan
local attack<const> = require('actors/footballer/attack_ai')
local challenge<const> = require('actors/footballer/challenges')
local s16<const> = require('game/words').signed16
local intercept<const>: *u8 = geo.intercept
local choose_lane<const> = require('game/formation').choose
local evade<const>: *u16 = geo.evade

local stand<const> = function(match,footballer)
	scan(match,footballer,footballer.x,footballer.y)
	footballer.target=(footballer.bearing+16)&0xe0
	footballer:turn_toward(footballer.target);footballer.last_face=footballer.facing
	if footballer.distance<=0x400 then footballer:set_ready_stance() end
end

-- 2e672/2e7d2: positioning runs and ball pursuit are different tasks.
local position<const> = function(match,footballer,x,y,stop)
	local h<const>,d<const> = geo.polar(x-footballer.x,y-footballer.y)
	if d<=stop then stand(match,footballer);return end
	footballer.boost=footballer.boost+(math.min(d,640)-640)//64
	if ((h-footballer.target+3)&255)>6 then footballer.target=h end
	footballer.x,footballer.y=footballer:step_for_ai()
	scan(match,footballer,footballer.x,footballer.y)
	local turn<const> = (footballer.target-footballer.facing)&255
	if turn<128 and footballer.turn_sign<0 then
		footballer.turn_sign=1
		if turn<=64 then footballer.facing=footballer.last_face end
	elseif turn>=128 and footballer.turn_sign>=0 then
		footballer.turn_sign=-1
		if turn>=192 then footballer.facing=footballer.last_face end
	end
	footballer.last_face=footballer.facing;footballer.moving=true
end

-- 2f07e..2f340. A draw occurs on entry, including when a lane is
-- unchanged. The jittered destination, not an entire formation, persists.
local formation<const> = function(match,footballer)
	local ball<const> = match.ball
	choose_lane(match,footballer,ball.x//65536,ball.y//65536,true)
	local sx<const> = footballer.screen_x
	footballer.boost=(footballer.defending and footballer.defend_bonus or footballer.attack_bonus)+((sx< -232 or sx>=232) and 10 or 0)
	position(match,footballer,footballer.aim_x,footballer.aim_y,32)
end

local wait_ball<const>,chase<const>,rest<const>,carry<const>,cover_wait<const>,cover<const> = 1,2,3,4,5,6
local attack_heading<const> = function(footballer,h)
	if (footballer.y<=0x2a0 and h>128) or (footballer.y>=0x1760 and h<128) then
		if (h&127)==64 then h=footballer.side==0 and 128 or 0 else h=(h+63)&128 end
	end
	if (footballer.side==0 and footballer.x>=0x1860 and (h<64 or h>192)) or
		(footballer.side~=0 and footballer.x<= -0x1860 and h>64 and h<192) then h=h<128 and 64 or 192 end
	return h
end

-- 2f964 / 2ec14, first-round carrier. The nearest opponent influences
-- the chosen direction via the ROM's signed octant adjustment.
local start_carry<const> = function(match,footballer,t)
	footballer.last_receiver=-1
	local r<const> = footballer.receiver
	local h=(r and r.distance<=0xe00 and footballer.role>3) and (r.bearing+16)&0xe0 or (footballer.side==0 and 0 or 128)
	local opp<const> = match.ranks[1-footballer.side][1]
	if not opp.reaction and opp.distance<=0x600+8*(match.difficulty+match.skill) then
		local sector<const> = (((opp.bearing+16)&0xe0)-h)&255
		local steer=s16(evade[(sector>>2)+4])
		if steer<0 then steer=(match.rng&1)~=0 and 64 or 192 end
		h=(h+steer)&255
	end
	footballer.target=attack_heading(footballer,(h+128)&255)
	footballer.task=carry;footballer.remaining=1+math.max(5,19-((((t&7)+match.difficulty)//2+match.skill+match.round)//2))
end

local begin_chase<const> = function(match,footballer,t)
	local ball<const> = match.ball
	local speed=ball.speed
	if (ball.flags&ball_flags.held)~=0 and (not match.owner.control or match.owner.command&15~=15) then speed=match.owner.walk+match.owner.boost end
	footballer.target=speed>16 and (footballer.bearing+16)&0xe0 or footballer.bearing
	footballer.pursuing=true;footballer.task=chase
	footballer.remaining=1+math.max(4,22+(match.round<=1 and 3 or 0)-(((t&7)+match.difficulty)>>2)-match.skill-match.round)
end

local advance<const> = function(match,footballer,t)
	local ball<const> = match.ball
	if footballer.attack.active_frame_work then
		footballer.attack:update()
		-- A delivery hands the slot to its follow-through. A completed
		-- running shot, by contrast, releases it for a new decision.
		if footballer.attack.active_frame_work or footballer.footwork.active_frame_work then return end
	end
	local defending<const> = footballer.side~=(ball.flags&1)
	footballer.boost=0
	if footballer.defending~=defending then
		-- 2e7c2 is a DBRA wait; unlike the movement loops it doesn't
		-- terminate early on a possession change.
		if footballer.task==chase and not defending then
			footballer.task=rest;footballer.remaining=12-(match.difficulty>>3)
		elseif footballer.task~=wait_ball and footballer.task~=rest then footballer.remaining=0;footballer.task=0 end
		footballer.pursuing=false;footballer.defending=defending
	end
	::dispatch::
	if footballer.remaining==0 then
		if footballer.has_ball then
			if attack.decide(match,footballer,t) then return end
			start_carry(match,footballer,t)
		elseif footballer.task==wait_ball and defending then
			begin_chase(match,footballer,t)
		elseif footballer.task==cover_wait and defending and footballer.distance>=0x300 then
			footballer.task=cover
		elseif defending and match.teams[footballer.side].count>0 then
			-- 2fc2e: the human team's two support players do not use
			-- the opponent CPU's delayed tackle selection.
			local order<const> = match.ranks[footballer.side]
			local run=false
			if footballer.switch_wait>0 then footballer.switch_wait=footballer.switch_wait-1;stand(match,footballer);return
			elseif not order[1].control then run=(order[1]==footballer or order[2]==footballer)
			elseif order[1].reaction or order[1].distance>0x380 then
				if order[2]==footballer then
					if footballer.distance<=0x3c0 then stand(match,footballer);return end
					run=true
				end
			end
			if run then
				footballer.task=chase;footballer.remaining=8-(match.skill>>1)
				local speed=ball.speed
				if (ball.flags&ball_flags.held)~=0 then speed=match.owner.walk+match.owner.boost end
				if speed<=16 then footballer.target=footballer.bearing
				else footballer.target=(ball.heading+intercept[((footballer.bearing-ball.heading+8)&0xf0)>>4])&0xe0 end
			elseif footballer.role==9 and ((ball.x//65536)&65535)>=0xa00 then
				footballer.task=cover_wait;footballer.remaining=16
			elseif footballer.pursuing then footballer.pursuing=false;footballer.task=rest;footballer.remaining=12-(match.difficulty>>3)
			else footballer.task=0 end
		elseif defending and match.ranks[footballer.side][1]==footballer and
			(ball.flags&ball_flags.held~=0 or ball.flags&0x2000==0) then
			local dx<const>,dy<const> = footballer.aim_x-ball.x//65536,footballer.aim_y-ball.y//65536
			if ball.flags&ball_flags.held==0 or ball.speed==0 or dx*dx+dy*dy<=0x640000 or footballer.distance<=512 then
				if not footballer.pursuing then
					local sx<const> = footballer.screen_x
					footballer.task=wait_ball
					footballer.remaining=1+math.max(5,20+(match.round<=1 and 3 or 0)-(match.difficulty>>2)-match.skill-match.round+
						((sx< -240 or sx>=240) and 8 or 0)+(math.abs(footballer.x)>=0x1200 and 1 or 0))
				else
					local limit<const> = math.min(0x240,0x11c+4*((t&7)+match.difficulty+2*(match.skill+2*match.round)))
					if ball.flags&ball_flags.held~=0 and footballer.distance<=limit and (ball.speed==0 or
						(match.rng&31)<=2*match.round+match.skill+24-(match.round<=1 and 8 or 0)) then
						footballer.target=(footballer.bearing+16)&0xe0
						-- 9ed6/a370 scan from the proposed step before A
						-- dispatch. b352 does not commit that walk step.
						local x<const>,y<const> = footballer:step_for_ai()
						scan(match,footballer,x,y)
						if (match.rng&31)>=footballer.challenge_skill and footballer.mark_dist>=0x14400 then
							footballer.state_machines:dispatch('slide');return
						end
					end
					begin_chase(match,footballer,t)
				end
			else footballer.task=0 end
		elseif not defending and ball.flags&0xa000==0x2000 and ball.land_ticks>0 and
			(match.landing[footballer.side][1]==footballer or match.landing[footballer.side][2]==footballer) then
			footballer.aim_x=math.max(-0x1980,math.min(0x1980,ball.land_x));footballer.aim_y=math.max(0x180,math.min(0x1880,ball.land_y))
			footballer.pursuing=true;footballer.task=0
			if match.landing[footballer.side][1]==footballer then footballer.boost=4;position(match,footballer,footballer.aim_x,footballer.aim_y,32)
			else
				local h<const> = geo.polar(ball.x//65536-footballer.aim_x,ball.y//65536-footballer.aim_y)
				local dx<const>,dy<const> = geo.vector(h,768)
				footballer.boost=2;position(match,footballer,footballer.aim_x+dx//65536,footballer.aim_y+dy//65536,64)
			end
			return
		elseif footballer.pursuing then
			footballer.pursuing=false;footballer.task=rest;footballer.remaining=12-(match.difficulty>>3)
		elseif not defending and (ball.flags&ball_flags.held)~=0 and footballer.distance<=512 then
			local h<const> = (footballer.bearing+128)&255
			if (footballer.side==0 and h>=64 and h<=192) or (footballer.side~=0 and (h<=64 or h>=192)) then
				local dx<const>,dy<const> = geo.vector(h,1280)
				footballer.aim_x=math.max(-0x1980,math.min(0x1980,match.owner.x+dx//65536))
				footballer.aim_y=math.max(0x180,math.min(0x1880,match.owner.y+dy//65536))
				local sx<const> = footballer.screen_x
				footballer.boost=footballer.attack_bonus+((sx< -232 or sx>=232) and 10 or 0)
				footballer.task=0;position(match,footballer,footballer.aim_x,footballer.aim_y,32);return
			end
			footballer.task=rest;footballer.remaining=13
		else footballer.task=0 end
	end
	if footballer.task==cover then
		-- 2ee44: support the goal from the midpoint to the live ball.
		local bx<const>,by<const> = ball.x//65536,ball.y//65536
		local h<const>,d<const> = geo.polar(bx+((0x1900-bx)//2)-footballer.x,by+((0xe80-by)//2)-footballer.y)
		if d<=64 then footballer.task=0;footballer.remaining=0;goto dispatch
		else
			footballer.target=h
			local x<const>,y<const> = footballer:step_for_ai()
			footballer.moving=true
			if d<=512 then
				footballer.x,footballer.y=x,y
				local dir<const> = geo.polar(bx-x,by-y)
				if ((dir-footballer.target+32)&0xc0)~=128 then footballer.facing,footballer.target=dir,dir;footballer.stride=field_kit.ready
				elseif footballer.facing~=footballer.target then
					footballer.state_machines:dispatch('look_back')
				end
			else scan(match,footballer,x,y);challenge.shadow(footballer,x,y) end
			footballer.remaining=1
		end
		return
	elseif footballer.task==wait_ball or footballer.task==rest or footballer.task==cover_wait then stand(match,footballer)
	elseif footballer.task==chase or footballer.task==carry then
		local before<const> = footballer.facing
		local x<const>,y<const> = footballer:step_for_ai()
		footballer.moving=true;scan(match,footballer,x,y)
		if footballer.has_ball then footballer.held_ticks=footballer.held_ticks+1;challenge.carry(match,footballer,x,y,before) else challenge.shadow(footballer,x,y) end
	else formation(match,footballer);return end
	footballer.remaining=footballer.remaining-1
end
return {advance=advance}
