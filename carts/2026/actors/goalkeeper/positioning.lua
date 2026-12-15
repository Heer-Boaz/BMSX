local pitch<const> = require('rules/pitch')
local result<const> = require('cartlib/behaviour_tree/result')
local flags<const> = require('rules/ball_flags')
local motion<const> = require('actors/goalkeeper/movement')
local movement<const> = require('actors/goalkeeper/states').movement
local geo<const> = require('game/geometry')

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
		return
	end
	local heading<const> = geo.polar(dx,dy)
	local sideways<const> = guard_heading and distance_squared<=256*256
	self.facing=geo.turn_toward(self.facing,sideways and guard_heading or heading)
	local vx<const>,vy<const> = geo.vector(heading,speed)
	motion.step(self,vx,vy)
	self.gait=(self.gait+8)&65535
	self.movement=sideways and movement.shuffling or movement.running
	self.move_heading=heading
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
		cover(self,carrier.x+offset,carrier.y,self.walk*pace,movement.guarding)
		return result.running
	end
end

local cover_pass<const> = function(line,top,bottom,lead)
	return function(self)
		if not self.covering_pass then return result.failure end
		local ball<const> = self.scene.members.match.ball
		if (ball.x<0)~=(self.side==1) or ball.flags&flags.held~=0 or ball.flags&1==self.side then return result.failure end
		local _<const>,vy<const> = geo.vector(ball.heading,ball.speed)
		local y<const> = ball.y//65536+vy*(lead-self.lag)//65536
		if y<top or y>bottom then return result.failure end
		cover(self,self.side==0 and line or -line,y,self.walk,movement.ready)
		return result.success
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

return {close_down=close_down,cover_pass=cover_pass,guard_arc=guard_arc}
