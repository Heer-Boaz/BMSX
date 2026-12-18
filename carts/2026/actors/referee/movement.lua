local pitch<const> = require('rules/pitch')
local publish<const> = require('video/camera').publish_official
local geo<const> = require('game/geometry')
local divs<const> = require('game/words').divs
local random<const> = require('game/random').advance
local steps<const>: *word = geo.ref_step
local throw_in<const> = require('rules/restart_kind').throw_in

local turn<const> = function(self,limit)
	local delta = ((self.facing-self.aim+128)&255)-128
	if delta>limit then delta=limit elseif delta< -limit then delta=-limit end
	self.facing=(self.facing-delta)&255
end

-- 20c1a..20ce6. Resample every seven turns; never advance the shared
-- random stream for a direction which cannot trigger that gesture.
local observe<const> = function(self)
	local match<const> = self.scene.members.match
	local dx<const> = (match.ball.x >>> 16)-(self.x >>> 16)
	local dy<const> = (match.ball.y >>> 16)-(self.y >>> 16)
	self.busy=false
	self.aim=geo.polar(dx,dy)&0xf0
	local octant<const> = (self.aim+16)&0xe0
	if octant~=((self.facing+16)&0xe0) then return '/turn_to_ball' end
	if (octant&127)==64 and random(match)<255 then return '/gesture' end
	if dx>=-1152 and dx<1152 and dy>=-1152 and dy<1152 then
		self.facing,self.cycle=octant,0
		return '/watch'
	end
	if (octant&127)==0 and random(match)<192 then return '/evade' end
	return '/follow'
end

local follow<const> = function(self)
	turn(self,4)
	local octant<const> = self.facing>>4
	self.x=self.x+steps[octant]
	self.y=self.y+steps[(octant+12)&15]
	self.cycle=(self.cycle+1)&31
end

local track<const> = function(path,appearance,move)
	return {
		entering_state=function(self)
			self.appearance=appearance
			self.observation_in=7
			if move then move(self) end
			publish(self)
		end,
		update=function(self)
			self.observation_in=self.observation_in-1
			if self.observation_in==0 then
				-- Continuing the same gait is not an FSM exit and re-entry.
				local next_action<const> = observe(self)
				if next_action~=path then return next_action end
				self.observation_in=7
			end
			if move then move(self) end
			publish(self)
		end,
	}
end

-- 20e8c / 216da: the final step belongs to the arrival pose.
local approach<const> = function(self,x,y,dx,dy,speed)
	local heading<const>,distance<const> = geo.polar(dx,dy)
	self.busy=true
	self.aim=(heading+16)&0xe0
	self.x,self.y=x<<16,y<<16
	local duration<const> = distance//speed
	self.steps_left=duration-1
	if duration==0 then self.vx,self.vy=dx<<16,dy<<16
	else self.vx,self.vy=divs(dx<<16,duration),divs(dy<<16,duration) end
end

local gait<const> = function(self,stride)
	self.stride=self.stride+stride
	if self.stride>=65536 then
		self.stride=self.stride-65536
		self.cycle=(self.cycle+4)&31
	end
end

-- 2103C: the same asymmetric box gates approach, escape and recapture.
local within_reach<const> = function(dx,dy)
	return dx>=-384 and dx<384 and dy>=-768 and dy<768
end

-- 20F82: run at the last sampled target, not its new position every
-- tick. Beyond the camera the same vector advances twice (20F2A).
local chase<const> = function(self)
	local match<const> = self.scene.members.match
	local target<const> = match.invader.focus
	local x<const>,y<const> = self.x >>> 16,self.y >>> 16
	local dx<const>,dy<const> = target.x-x,target.y-y
	-- 20F96 tests reach before 20F9C renews the exhausted vector.
	local reached<const> = within_reach(dx,dy)
	if self.steps_left<0 or (self.steps_left==0 and not reached) then
		approach(self,x,y,dx,dy,20)
	end
	if reached then
		self.appearance,self.check_in='standing',0
		return '/wait_for_invader'
	end
	self.steps_left=self.steps_left-1
	turn(self,8)
	self.x,self.y=self.x+self.vx,self.y+self.vy
	gait(self,23405)
	local run_x<const>,run_y<const> = self.x,self.y
	local sx<const>,sy<const> = publish(self)
	if self.steps_left>0 and (sx< -192 or sx>=192 or sy< -64 or sy>=240) then
		self.steps_left=self.steps_left-1
		self.x,self.y=run_x+self.vx,run_y+self.vy
	end
end

-- 20FA8–21024: once close, wait for the invader to pass. That edge
-- starts the final 70 running turns. Reassess the gap every fourth turn.
local wait_for_invader<const> = function(self)
	if self.check_in==0 then
		local target<const> = self.scene.members.match.invader.focus
		local dx<const>,dy<const> = target.x-(self.x >>> 16),target.y-(self.y >>> 16)
		if not within_reach(dx,dy) then return '/escort' end
		self.aim=geo.polar(dx,dy)
	end
	self.check_in=(self.check_in+1)&3
	turn(self,8)
	publish(self)
end

local escort<const> = function(self)
	local target<const> = self.scene.members.match.invader.focus
	local dx<const>,dy<const> = target.x-(self.x >>> 16),target.y-(self.y >>> 16)
	if self.check_in==0 then
		if within_reach(dx,dy) then return '/watch_invader' end
		self.aim=geo.polar(dx,dy)
	end
	self.check_in=(self.check_in+1)&3
	turn(self,8)
	self.x=self.x+((dx<0 and -12 or 12)<<16)
	if dy~=0 then self.y=self.y+((dy<0 and -2 or 2)<<16) end
	gait(self,14043)
	publish(self)
end

local centre_run<const> = function(self)
	local x<const>,y<const> = self.x >>> 16,self.y >>> 16
	approach(self,x,y,-x,0x1000-y,36)
end

-- 20a98 / 20ae0: take the last step short of the crossing and turn
-- towards the line. A throw and a corner choose opposite reference axes.
local line_run<const> = function(self)
	local restart<const> = self.scene.members.match.set_piece
	local throwing<const> = restart.kind==throw_in
	local x<const>,y<const> = self.x >>> 16,self.y >>> 16
	local left<const> = restart.x<(throwing and x or 0)
	self.mirror=left
	local dx<const> = restart.x+(left and 256 or -256)-x
	local dy<const> = restart.y-y+(throwing and 0 or (restart.y>=0xe80 and 64 or -64))
	approach(self,x,y,dx,dy,36)
end

-- 20948: approach one body length short of the offender.
local card_run<const> = function(self)
	local offender<const> = self.scene.members.match.set_piece.offender
	local x<const>,y<const> = self.x >>> 16,self.y >>> 16
	approach(self,x,y,offender.x-x,offender.y-y+(offender.y>=y and -256 or 256),32)
end

-- 20a3c: step perpendicular to the shot line, away from the nearer
-- touchline. 20a72 uses the high word of a signed Q15 product.
local free_kick_run<const> = function(self)
	local restart<const> = self.scene.members.match.set_piece
	local goal<const> = restart.side==0 and -pitch.goal_line or pitch.goal_line
	local angle<const> = geo.polar(restart.x-goal,restart.y-pitch.restart_split)
	local quarter<const> = restart.side==0 and -64 or 64
	local dx<const>,dy<const> = geo.vector(angle+(restart.y<pitch.restart_split and -quarter or quarter),0x300)
	local x<const>,y<const> = self.x >>> 16,self.y >>> 16
	approach(self,x,y,restart.x+(dx >>> 16)-x,restart.y+(dy >>> 16)-y,20)
end

local run<const> = function(plan,stride,arrival)
	local step<const> = function(self)
		if self.steps_left<=0 then return arrival end
		self.steps_left=self.steps_left-1
		self.x,self.y=self.x+self.vx,self.y+self.vy
		gait(self,stride)
		turn(self,8)
		publish(self)
	end
	return {
		entering_state=function(self)
			plan(self)
			self.appearance,self.cycle,self.stride='running',0,0
			return step(self)
		end,
		update=step,
	}
end

return {
	chase=chase, wait_for_invader=wait_for_invader, escort=escort,
	observe=observe,
	watch=track('/watch','standing'),
	turn_to_ball=track('/turn_to_ball','standing',function(self) turn(self,4) end),
	follow=track('/follow','running',follow),
	run_to_centre=run(centre_run,42130,'/lineup'),
	run_to_line=run(line_run,42130,'/face_line'),
	run_to_offender=run(card_run,37449,'/raise_card'),
	run_to_free_kick=run(free_kick_run,23405,'/observe'),
	turn=turn,
}
