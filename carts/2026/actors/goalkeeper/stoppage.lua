local animation<const> = require('actors/goalkeeper/animation')
local rng<const> = require('game/random').advance
local phase<const> = require('rules/match_phase')
local movement<const> = require('actors/goalkeeper/states').movement
local poses<const> = require('content/goalkeeper_actions')

local gesture<const> = function(self,pose)
	self.movement,self.gesture=movement.guarding,pose
end

-- Stoppages advance off-camera too. A cutaway suspends the current
-- gesture; the next live ball cancels it and returns the turn to defence.
local during_break<const> = function(update)
	return function(self)
		local current<const> = self.scene.members.match.phase
		if current==phase.ball_out then return update(self) end
		if current==phase.foul or current==phase.super_shot_cutaway then
			self.movement=movement.ready
			return
		end
		return '/tracking'
	end
end

-- Stance and destination belong to the shared state definition. Only
-- the manual pause playhead varies between keepers. The decision turn
-- follows the 29..60 idle turns and consumes the next random sample.
local waiting<const> = function(stance,action)
	local pause<const> = function(self)
		self.gesture,self.movement=0,stance
		self.timelines:play('pause'):set_frame_count(30+(rng(self.scene.members.match)&31))
	end
	return {
		entering_state=pause,
		update=during_break(function(self)
			self.movement=stance
			if self.timelines:advance('pause').playing then return end
			if rng(self.scene.members.match)&3==0 then return action end
			pause(self)
		end),
		exiting_state=function(self) self.timelines:stop('pause') end,
	}
end

local definition<const> = function()
	local posing<const> = during_break(animation.advance)
	return {
		exiting_state=function(self) self.gesture=0 end,
		states={
			ready=waiting(movement.ready,'/stoppage/stretch'),
			guarding=waiting(movement.guarding,'/stoppage/fold_arms'),
			stretch={update=posing,timelines=animation.strip(poses.stretch,gesture,'/stoppage/guarding')},
			fold_arms={update=posing,timelines=animation.strip(poses.fold_arms,gesture,'/stoppage/ready')},
		},
	}
end

return {definition=definition}
