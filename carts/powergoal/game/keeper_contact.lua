local data<const> = require('game/rom_data')
local ball<const> = require('game/ball')
local sound<const> = require('audio/match').request
local s16<const> = require('game/words').signed16
local vector<const> = require('game/geometry').keeper_vector
local rectangles<const>: *u16 = data.keeper_rect
local hands<const>: *u16 = data.keeper_hand_xy
local dive_xy<const>: *u16 = data.keeper_dive_xy
local parry_xy<const>: *u16 = data.keeper_parry_xy

-- 23448. Unlike field motion this writes +04 without changing +88/+5c.
local move<const> = function(k,angle,speed)
	local dx<const>,dy<const> = vector(angle,speed)
	k.moved_speed,k.x,k.y=speed,(k.x+dx) & 0xffff,(k.y+dy) & 0xffff
end
local allowed<const> = function(m,k,x,y)
	local mag<const> = math.abs(s16(x))
	return mag>=(m.difficulty>=10 and not m.teams[k.side].human and 0x1700 or 0x1800) and mag<=0x1c00 and s16(y)>=0x700 and s16(y)<=0x1900
end

-- 213aa and 213ce have different prefixes and one shared contact body.
-- Same-team clearances do NOT claim the ball: the last touch changes but
-- the owner/history pointer does not. Opponent eligibility returns BMI.
local test<const> = function(m,k,diving)
	local b<const> = m.ball
	local i=0
	if diving then i=12 elseif (b.flags & 0x8000)==0 then i=b.speed>40 and 8 or 4 end
	k.clearance=false
	if m.phase~='play' or (b.flags & 0x8100)~=0 or (k.flags & 0x2040)~=0 then return false end
	if s16(b.z-k.height)>=(diving and 0x200 or 0x220) then return false end
	if ((b.x-k.x+rectangles[i]) & 0xffff)>=rectangles[i+1] or ((b.y-k.y+rectangles[i+2]) & 0xffff)>=rectangles[i+3] then return false end
	if ((b.flags >> 14) & 1)~=k.side then return true end
	k.flags,b.last_touch=k.flags | 0x2000,k
	if s16(b.z)>0x60 or s16(b.speed)>=0x38 then
		sound(m,0x6b)
		ball.pass(m,k,(b.angle & 0xff00) | ((b.angle+128) & 255),0x100,16,b.curve,true)
	else
		k.clearance=true
		b.owner.flags=b.owner.flags & 0xffbf
		sound(m,0x7c)
		ball.pass(m,k,k.side==1 and 0 or 128,0x1800,0x40,0,false)
	end
	return false
end

-- 1fcda / 1ce90 / 21770: the hand and parry use different offsets
-- and different signed X clamps. Z is set by the issuing action.
local position<const> = function(k,b,kind)
	local i<const> = (k.dir & 7)*2
	local t: *u16 = hands
	if kind==0x1ce90 then t=dive_xy elseif kind==0x217be then t=parry_xy end
	local x=s16(k.x+t[i])
	if x<0 then x=-math.min(-x,0x1c00) elseif kind==0x217be then x=math.min(x,0x1c00) end
	b.x,b.y=x & 0xffff,(k.y+t[i+1]) & 0xffff
end

-- 2162e reads 408115 (FRAME low byte), not the separate 40e860 RNG.
local parry<const> = function(m,k)
	local b<const>, frame<const> = m.ball,m.tick
	local angle,distance,speed
	sound(m,0x89)
	k.flags,b.last_touch=(k.flags & 0xffbf) | 0x2000,k
	if k.directed then
		angle=(b.last_launch & 0xff00) | ((b.last_launch-15+(frame & 31)) & 255)
		distance,speed=0xa00,24+(frame & 15)
	else
		m.impact=16
		local spread<const> = frame & 63
		if k.mode<0x41 then
			b.x,b.y,b.z=k.x,k.y,(k.height+0x300) & 0xffff
			angle=(k.side==1 and 0 or 64)-31+spread
			if k.side==0 then
				if angle>=0 and angle<64 then angle=64+spread elseif angle> -64 then angle=192-spread end
			else
				if angle>64 then angle=64-spread elseif angle< -64 then angle=192+spread end
			end
			distance,speed=0x700,32+(frame & 7)
		else
			angle=(k.side==1 and 0 or 128)-31+spread
			distance,speed=s16(b.speed)>24 and 0x600 or 0x400,24+(frame & 7)
		end
		angle=angle & 255
	end
	sound(m,0x6b)
	ball.deflect(b,angle,distance,speed)
end

-- Match request 5 and stopping the ball task are independent: the holding
-- bounce can wake that task while the match clock remains stopped.
local hold_match<const> = function(m,k)
	m.phase,m.taker,m.restart_side,m.ball_stopped='keeper',k,k.side,true
	if m.teams[k.side].human then m.selected=k end
end
return {move=move,allowed=allowed,test=test,position=position,parry=parry,hold_match=hold_match}
