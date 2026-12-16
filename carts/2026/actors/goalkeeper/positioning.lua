local pitch<const> = require('rules/pitch')
local result<const> = require('cartlib/behaviour_tree/result')
local flags<const> = require('rules/ball_flags')
local motion<const> = require('actors/goalkeeper/movement')
local movement<const> = require('actors/goalkeeper/states').movement
local geo<const> = require('game/geometry')
local available<const> = require('game/relations').available
local crossing<const> = require('actors/goalkeeper/saves').crossing
local s16<const> = require('game/words').signed16
local cosine<const>: *u16 = geo.cosine

local step<const> = function(self,heading,speed,guard_heading)
	self.facing=geo.turn_toward(self.facing,guard_heading or heading)
	local vx<const>,vy<const> = geo.vector(heading,speed)
	motion.step(self,vx,vy)
	self.gait=(self.gait+8)&65535
	self.movement=guard_heading and movement.shuffling or movement.running
	self.move_heading=heading
end

-- On the arc the keeper can face the ball while shuffling sideways.
-- When chasing a player or covering the goal line he faces his destination.
local cover<const> = function(self,x,y,speed,stance,guard_heading)
	local dx<const>,dy<const> = x-self.x,y-self.y
	local distance_squared<const> = dx*dx+dy*dy
	local radius<const> = speed*(self.walking and 2 or 4)
	self.walking=distance_squared>=radius*radius
	if not self.walking then
		self.facing=geo.turn_toward(self.facing,guard_heading or geo.polar(dx,dy))
		self.movement=stance
		return true
	end
	step(self,geo.polar(dx,dy),speed,distance_squared<=256*256 and guard_heading)
end

-- Zones are measured from midfield on either side. Use the ball for
-- admission but close on the player, not on the dribbling foot.
local close_down<const> = function(zone,spacing,pace)
	return function(self)
		local match<const> = self.scene.members.match
		local ball<const> = match.ball
		if ball.flags&flags.held==0 or ball.flags&1==self.side then return result.failure end
		local x<const>,y<const> = ball.x//65536,ball.y//65536
		if (x<0)~=(self.side==1) or math.abs(x)<zone.start or math.abs(x)>=zone.stop
			or y<zone.top or y>=zone.bottom then return result.failure end
		local carrier<const> = match.owner
		local offset<const> = (carrier.x<0)~=(math.abs(carrier.x)>0x1900) and -spacing or spacing
		-- 11288: a committed carrier keeps the keeper in his stance.
		if cover(self,carrier.x+offset,carrier.y,self.walk*pace,movement.guarding) and available(carrier) then
			self.challenge_target=carrier
			return result.success
		end
		return result.running
	end
end

-- 114E4 → 11208: from round three the recorded landing point
-- takes priority over projecting the ball's current velocity.
local cover_delivery<const> = function(zone,first_round)
	return function(self)
		local match<const> = self.scene.members.match
		local ball<const> = match.ball
		if not self.tracking_flight or match.round<first_round or (ball.x<0)~=(self.side==1) then return result.failure end
		local x<const>,y<const> = ball.land_x,ball.land_y
		if math.abs(x)<zone.start or math.abs(x)>=zone.stop or y<zone.top or y>=zone.bottom then return result.failure end
		cover(self,x,y,self.walk,movement.ready)
		return result.success
	end
end

local cover_pass<const> = function(line,top,bottom,lead)
	return function(self)
		if not self.tracking_flight or self.on_target then return result.failure end
		local ball<const> = self.scene.members.match.ball
		if (ball.x<0)~=(self.side==1) or ball.flags&flags.held~=0 or ball.flags&1==self.side then return result.failure end
		local _<const>,vy<const> = geo.vector(ball.heading,ball.speed)
		local anticipation<const> = (lead-self.lag)&255
		local y<const> = ball.y//65536+vy*anticipation//65536
		if y<top or y>bottom then return result.failure end
		cover(self,self.side==0 and line or -line,y,self.walk,movement.ready)
		return result.success
	end
end

-- 11612–1162E: from three body lengths out, rush only if all five
-- rear players are active and distant. TST clears carry on a missing
-- or downed player, ending DBCC just like a nearby defender.
local sweep<const> = function(zone,pace,entering)
	return function(self)
		local match<const> = self.scene.members.match
		local ball<const> = match.ball
		if self.tracking_flight or ball.flags&flags.held~=0 then return result.failure end
		local x<const>,y<const> = ball.x//65536,ball.y//65536
		if (x<0)~=(self.side==1) or math.abs(x)<zone.start or math.abs(x)>=zone.stop
			or y<zone.top or y>=zone.bottom then return result.failure end
		local heading,distance<const> = geo.polar(x-self.x,y-self.y)
		if distance>=0x300 then
			local last<const> = self.side*11+10
			for i=last,last-4,-1 do
				local defender<const> = match.players[i]
				if defender.distance<=0x400 or not available(defender) then return result.failure end
			end
		end
		-- 112ae fixes the crossing on entry. 112de measures the remaining
		-- travel to that same point until the keeper commits to the ball.
		if entering then
			self.sweep_x=nil
			if self.on_target and ball.speed>16 then
				local h<const> = ball.heading & 255
				local cx<const>,cy<const> = crossing(self,x,y,s16(cosine[h]),s16(cosine[(h+192)&255]))
				if motion.in_penalty_area(cx,cy) then self.sweep_x,self.sweep_y=cx,cy end
			end
		end
		local speed<const> = self.walk*pace
		if self.sweep_x then
			local cx<const>,cy<const> = self.sweep_x,self.sweep_y
			local _<const>,travel<const> = geo.polar(cx-x,cy-y)
			if travel>2*ball.speed then
				local dx<const>,dy<const> = cx-self.x,cy-self.y
				local radius<const> = speed*(self.walking and 2 or 4)
				local squared<const> = dx*dx+dy*dy
				self.walking=squared>=radius*radius
				if squared>radius*radius then
					step(self,geo.polar(dx,dy),speed)
					return result.running
				end
			end
			self.sweep_x=nil
		end
		-- 1133a: no stopping radius when chasing the ball itself.
		step(self,heading,speed)
		return result.running
	end
end

local guard_arc<const> = function(self)
	local ball<const> = self.scene.members.match.ball
	local x<const>,y<const> = ball.x//65536,ball.y//65536
	local goal<const> = self.side==0 and pitch.goal_line or -pitch.goal_line
	local centre
	if y>0xe00 then centre=(math.min(y,0x1100)+0xb00)//2
	else centre=(math.min(y,0xb00)+0x1100)//2 end
	local facing<const> = (geo.polar(goal-x,centre-y)+128)&255
	local dx<const>,dy<const> = geo.vector(facing,1)
	cover(self,goal+dx*self.arc_x//131072,centre+dy*self.arc_y//131072,self.walk,movement.guarding,facing)
	return result.success
end

return {sweep=sweep,cover_delivery=cover_delivery,close_down=close_down,cover_pass=cover_pass,guard_arc=guard_arc}
