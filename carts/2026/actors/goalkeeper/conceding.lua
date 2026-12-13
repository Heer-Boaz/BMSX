local rng<const> = require('game/random').advance
local movement<const> = require('actors/goalkeeper/states').movement
local poses<const> = require('content/goalkeeper_actions')
local kit<const> = require('content/goalkeeper_poses')

-- The scorer's restart waits for an own goal. Otherwise the keeper only
-- reacts while in shot and never joins the outfield formation barrier.
local begin<const> = function(self,active)
	local match<const> = self.scene.members.match
	if match.owner==self then match.tracking.lock,match.tracking.locked=self,true end
	self.layer4,self.plain=0,0
	self:stand(true)
	active.data.delay=12+(rng(match)&31)
end

local hesitate<const> = function(self,active)
	active.data.delay=active.data.delay-1
	if active.data.delay==0 then return '/conceding/reaction' end
end

local sink<const> = function(self,offset)
	self.graphic=self.base+offset
end

local hold<const> = function(self)
	local match<const> = self.scene.members.match
	self.graphic=self.base-1-(((match.tick+match.field_clock)>>2)&1)
	if match.owner==self then return '/conceding/own_goal' end
	return '/conceding/watching'
end

local definition<const> = function(strip,play_pose)
	return {
		states={
			appointed={update=function() return '/conceding/pause' end},
			pause={data={},entering_state=begin,update=hesitate},
			reaction={
				entering_state=function(self)
					self.base=kit.conceded+15*(self.facing>>5)
					self.layer2,self.layer3=0,0
				end,
				update=play_pose,timelines=strip(poses.disappointment,sink,hold),
			},
			watching={update=function(self)
				if not self.visible then return '/conceding/done' end
			end},
			own_goal={
				data={},
				entering_state=function(_,active) active.data.remaining=360 end,
				update=function(self,active)
					active.data.remaining=active.data.remaining-1
					if active.data.remaining==0 then
						self.scene.members.match.restart.active=false
						return '/conceding/done'
					end
				end,
			},
			done={entering_state=function(self)
				self.movement=movement.ready
				self:stand(true)
				return '/spectator'
			end},
		},
	}
end

return {definition=definition}
