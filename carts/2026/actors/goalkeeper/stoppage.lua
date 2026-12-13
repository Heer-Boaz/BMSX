local rng<const> = require('game/random').advance
local phase<const> = require('rules/match_phase')
local movement<const> = require('actors/goalkeeper/states').movement
local poses<const> = require('content/goalkeeper_actions')

local pause<const> = function(self,active)
	active.data.remaining=29+(rng(self.scene.members.match)&31)
	self.gesture=0
	self.movement=active.data.stance
end

local wait<const> = function(self,active)
	local data<const> = active.data
	if data.remaining==0 then
		if rng(self.scene.members.match)&3==0 then return data.gesture end
		pause(self,active)
	else
		data.remaining=data.remaining-1
		self.movement=data.stance
	end
end

local gesture<const> = function(self,pose)
	self.movement,self.gesture=movement.guarding,pose
end

-- Stoppages advance off-camera too. A cutaway suspends the current
-- gesture; the next live ball cancels it and returns the turn to defence.
local during_break<const> = function(update)
	return function(self,active)
		local current<const> = self.scene.members.match.phase
		if current==phase.ball_out then return update(self,active) end
		if current==phase.foul or current==phase.super_shot_cutaway then
			self.movement=movement.ready
			return
		end
		return '/tracking'
	end
end

local definition<const> = function(strip,play_pose)
	local waiting<const>,posing<const> = during_break(wait),during_break(play_pose)
	return {
		exiting_state=function(self) self.gesture=0 end,
		states={
			ready={
				data={stance=movement.ready,gesture='/stoppage/stretch'},
				entering_state=pause,update=waiting,
			},
			guarding={
				data={stance=movement.guarding,gesture='/stoppage/fold_arms'},
				entering_state=pause,update=waiting,
			},
			stretch={update=posing,timelines=strip(poses.stretch,gesture,'/stoppage/guarding')},
			fold_arms={update=posing,timelines=strip(poses.fold_arms,gesture,'/stoppage/ready')},
		},
	}
end

return {definition=definition}
