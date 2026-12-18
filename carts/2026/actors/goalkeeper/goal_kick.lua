local views<const> = require('content/field_views')
local animation<const> = require('actors/goalkeeper/animation')
local kit<const> = require('content/goalkeeper_poses')
local state<const> = require('actors/goalkeeper/states')
local possession<const> = require('services/possession')
local geo<const> = require('game/geometry')
local motion<const> = require('actors/goalkeeper/movement')
local rng<const> = require('game/random').advance
local kick<const> = require('game/kick')
local set<const> = require('game/set_piece_actor')

local rules<const> = require('rules/restarts')
local action<const> = require('content/goalkeeper_actions').goal_kick

-- 1303C. The appointment is made after the field turns. Claim the ball
-- and lock the camera only on the next turn of the appointed keeper.
local begin<const> = function(self)
	local match<const> = self.scene.members.match
	local restart<const> = match.set_piece
	self.spot_x=restart.x<0 and -0x1900 or 0x1900
	self.spot_y=restart.y>0xe80 and 0x1200 or 0xa00
	self.approach_speed=self.walk*2
	possession.claim(match,self)
	match.tracking.lock,match.tracking.locked=match.ball,true
	match.tracking.lens_target=views.play
	return '/goal_kick/approach'
end

local approach<const> = function(self)
	if not self:run_to_mark(self.spot_x,self.spot_y,self.approach_speed) then return '/goal_kick/face' end
end

local face<const> = function(self)
	if not self:face_restart(self.spot_x>0 and 128 or 0) then return '/goal_kick/aim' end
end

local place<const> = function(self)
	local match<const> = self.scene.members.match
	local camera<const>,ball<const> = match.tracking,match.ball
	local x<const> = self.spot_x
	camera.lock,camera.offset_x,camera.offset_y=self,self.side==0 and -120 or 120,0
	ball.x=((x+(x<0 and 448 or -448))<<16)|(ball.x&65535)
	ball.y=(self.spot_y<<16)|(ball.y&65535)
	ball.z=ball.z&65535
	ball.speed,ball.vz,ball.parked=0,0,false
	ball.flags=ball.flags&0xe41b
	possession.claim(match,self)
	self.x,self.y=self.fx >>> 16,self.fy >>> 16
	self.movement=state.movement.ready
	self.human_kick=match.teams[self.side].count>0
	self.kick_command=(match.tick+match.field_clock)&3>1 and 62 or 63
	self.input_ticks_left=(self.human_kick and rules.human_turns or rules.cpu_turns)-1
end

local aim<const> = function(self)
	self.movement=state.movement.ready
	if not rules.delivery_due(self) then return end
	if self.human_kick then self.kick_command=self.command end
	self.aim_row=(self.kick_command&3)-1
	return self.aim_row==2 and '/goal_kick/run_up' or '/goal_kick/angle'
end

local angle<const> = function(self)
	local x<const> = self.side==0 and 0x1850 or -0x1850
	local y<const> = self.spot_y+(self.aim_row==0 and 256 or -256)
	if not self:run_to_mark(x,y,self.walk) then return '/goal_kick/run_up' end
end

local run_up<const> = function(self)
	local ball<const> = self.scene.members.match.ball
	local heading<const>,distance<const> = geo.polar((ball.x >>> 16)-(self.fx >>> 16),(ball.y >>> 16)-(self.fy >>> 16))
	local vx<const>,vy<const> = geo.vector(heading,math.max(0,distance-16))
	self.run_dx,self.run_dy=(vx >>> 16)<<12,(vy >>> 16)<<12
	self.kick_heading=heading
	-- 131AE latches the composite independently of the changing facing.
	self.base=kit.goal_kick+9*(((heading+16)&255)>>5)
	self.movement=state.movement.action_pose
	self.layer2,self.layer3=0,0
end

local kick_pose<const> = function(self,sample)
	self.graphic=self.base+sample.pose
	if sample.stride then
		self.facing=geo.turn_toward(self.facing,self.kick_heading)
		-- 131CA uses 135C2 even while the kick hides the running pose.
		self.gait=(self.gait+8)&65535
		motion.step(self,self.run_dx,self.run_dy)
	end
end

local release<const> = function(self)
	local match<const> = self.scene.members.match
	local rx<const>,ry<const> = rng(match),rng(match)
	local tx<const> = (0x700+(rx&511))*(self.side==0 and 1 or -1)
	local ty<const> = self.aim_row==2 and self.spot_y or ((self.aim_row==0 and 0x600 or 0x1400)+(ry&255)-128)
	self:emit('keeper_punt')
	kick.pass_to(match,self,tx,ty,action.speed)
	set.whistle(match)
end

local states<const> = function()
	return {
		assigned={update=begin},
		approach={entering_state=approach,update=approach},
		face={entering_state=face,update=face},
		aim={entering_state=place,update=aim},
		angle={entering_state=angle,update=angle},
		run_up={
			entering_state=run_up,update=animation.advance,
			timelines=animation.strip(action.run_up,kick_pose,'/goal_kick/follow'),
		},
		follow={
			entering_state=release,update=animation.advance,
			timelines=animation.strip(action.follow,kick_pose,function(self)
				self.seen_kick=self.scene.members.match.ball.kicks
				self.walking,self.tracking_flight=false,false
				return '/ready'
			end),
		},
	}
end

return {states=states}
