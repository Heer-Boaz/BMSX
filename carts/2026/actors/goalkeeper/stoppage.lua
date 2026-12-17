local animation<const> = require('actors/goalkeeper/animation')
local rng<const> = require('game/random').advance
local movement<const> = require('actors/goalkeeper/states').movement
local poses<const> = require('content/goalkeeper_actions')

local gesture<const> = function(self,pose)
	self.movement,self.gesture=movement.guarding,pose
end

-- Stance and destination belong to the shared state definition. Only
-- the manual pause playhead varies between keepers. The decision turn
-- follows the 29..60 idle turns and consumes the next random sample.
local waiting<const> = function(stance,action,next_stance)
	local pause<const> = function(self)
		self.gesture,self.movement=0,stance
		self.timelines:play('pause'):set_frame_count(30+(rng(self.scene.members.match)&31))
	end
	return {
		entering_state=pause,
		update=function(self)
			local match<const> = self.scene.members.match
			if match:has_tag('hold_defence') then
				self.movement=movement.ready
				return
			end
			if not match:has_tag('boundary_restart') then
				self:apply_team_skills() -- 113D8
				return '/tracking'
			end
			self.movement=stance
			if self.timelines:advance('pause').playing then return end
			-- 11384 skips the gesture draw altogether when out of shot.
			if self.visible and rng(match)&3==0 then
				if self.seen_kick~=match.ball.kicks then return next_stance end
				return action
			end
			pause(self)
		end,
		exiting_state=function(self) self.timelines:stop('pause') end,
	}
end

-- 12BC0 / 12C10 test the delivery, not the whistle. Both interruption
-- and completion return through one standing turn at 113AC. Tracking
-- consumes the kick on the following turn.
local posing<const> = function(strip,stance)
	return {
		update=function(self)
			if self.seen_kick~=self.scene.members.match.ball.kicks then return stance end
			animation.advance(self)
		end,
		timelines=animation.strip(strip,gesture,stance),
	}
end

local definition<const> = function()
	local ready<const>,guarding<const> = '/stoppage/ready','/stoppage/guarding'
	return {
		exiting_state=function(self) self.gesture=0 end,
		states={
			ready=waiting(movement.ready,'/stoppage/stretch',guarding),
			guarding=waiting(movement.guarding,'/stoppage/fold_arms',ready),
			stretch=posing(poses.stretch,guarding),
			fold_arms=posing(poses.fold_arms,ready),
		},
	}
end

return {definition=definition}
