local publish<const> = require('video/camera').publish_official
local geo<const> = require('game/geometry')
local divs<const> = require('game/words').divs
local random<const> = require('game/random').advance
local steps<const>: *word = geo.ref_step
local throw_in<const> = require('rules/restart_kind').throw_in

-- Watching and lining up finish the turn exactly. The approach to an
-- offender uses the different 754e dead zone shared with goalkeepers.
local turn<const> = function(self,limit)
	local delta = ((self.facing-self.aim+128)&255)-128
	if delta>limit then delta=limit elseif delta< -limit then delta=-limit end
	self.facing=(self.facing-delta)&255
end

-- 20c1a..20ce6. Resample every seven turns; never advance the shared
-- random stream for a direction which cannot trigger that gesture.
local observe<const> = function(self)
	local match<const> = self.scene.members.match
	local dx<const> = match.ball.x//65536-self.x//65536
	local dy<const> = match.ball.y//65536-self.y//65536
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
local approach<const> = function(self,x,y,dx,dy)
	local heading<const>,distance<const> = geo.polar(dx,dy)
	self.busy=true
	self.aim=(heading+16)&0xe0
	self.x,self.y=x<<16,y<<16
	return dx,dy,distance//36,1
end

local centre_run<const> = function(self)
	local x<const>,y<const> = self.x//65536,self.y//65536
	return approach(self,x,y,-x,0x1000-y)
end

-- 20a98 / 20ae0: take the last step short of the crossing and turn
-- towards the line. A throw and a corner choose opposite reference axes.
local line_run<const> = function(self)
	local restart<const> = self.scene.members.match.set_piece
	local throwing<const> = restart.kind==throw_in
	local x<const>,y<const> = self.x//65536,self.y//65536
	local left<const> = restart.x<(throwing and x or 0)
	self.mirror=left
	local dx<const> = restart.x+(left and 256 or -256)-x
	local dy<const> = restart.y-y+(throwing and 0 or (restart.y>=0xe80 and 64 or -64))
	return approach(self,x,y,dx,dy)
end

-- 20e8c: stop one body length before the offender. A zero-length
-- approach preserves fractional position and raises the card immediately.
local card_run<const> = function(self)
	local offender<const> = self.scene.members.match.set_piece.offender
	local x<const>,y<const> = self.x//65536,self.y//65536
	local dx<const> = offender.x-x
	local dy<const> = offender.y-y+(offender.y>=y and -256 or 256)
	local heading<const>,distance<const> = geo.polar(dx,dy)
	self.aim=heading
	if distance>=32 then self.x,self.y=x<<16,y<<16 end
	return dx,dy,distance//32,0
end

local run<const> = function(plan,stride,steer,arrival)
	local step<const> = function(self)
		if self.steps_left<=0 then return arrival end
		self.steps_left=self.steps_left-1
		self.x,self.y=self.x+self.vx,self.y+self.vy
		self.stride=self.stride+stride
		if self.stride>=65536 then
			self.stride=self.stride-65536
			self.cycle=(self.cycle+4)&31
		end
		steer(self)
	end
	return {
		entering_state=function(self)
			local dx<const>,dy<const>,duration<const>,short<const> = plan(self)
			self.appearance,self.cycle,self.stride='running',0,0
			self.steps_left=duration-short
			if self.steps_left>0 then
				self.vx,self.vy=divs(dx<<16,duration),divs(dy<<16,duration)
			end
			return step(self)
		end,
		update=step,
	}
end

-- 20ed4 projects each stride of the run before the next field turn.
local steer_run<const> = function(self)
	turn(self,8)
	publish(self)
end

return {
	observe=observe,
	watch=track('/watch','standing'),
	turn_to_ball=track('/turn_to_ball','standing',function(self) turn(self,4) end),
	follow=track('/follow','running',follow),
	run_to_centre=run(centre_run,42130,steer_run,'/lineup'),
	run_to_line=run(line_run,42130,steer_run,'/face_line'),
	run_to_offender=run(card_run,37449,function(self)
		self.facing=geo.turn_toward(self.facing,self.aim)
	end,'/raise_card'),
	turn=turn,
}
