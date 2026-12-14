local animation<const> = require('actors/goalkeeper/animation')
local rng<const> = require('game/random').advance
local movement<const> = require('actors/goalkeeper/states').movement
local poses<const> = require('content/goalkeeper_actions')
local kit<const> = require('content/goalkeeper_poses')

-- The scorer's restart waits for an own goal. Otherwise the keeper only
-- reacts while in shot and never joins the outfield formation barrier.
local reaction_wait<const> = {}
for i = 0, 31 do reaction_wait[i] = { frame_count = 12 + i } end
local begin<const> = function(self)
	local match<const> = self.scene.members.match
	if match.owner==self then match.tracking.lock,match.tracking.locked=self,true end
	self.layer4,self.plain=0,0
	self:stand(true)
	return reaction_wait[rng(match)&31]
end

local wait<const> = function(self)
	self.timelines:advance('pause')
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

local definition<const> = function()
	return {
		states={
			appointed={update=function() return '/conceding/pause' end},
			pause={
				update=wait,
				timelines={pause={play_options=begin,on_finished='/conceding/reaction'}},
			},
			reaction={
				entering_state=function(self)
					self.base=kit.conceded+15*(self.facing>>5)
					self.layer2,self.layer3=0,0
				end,
				update=animation.advance,timelines=animation.strip(poses.disappointment,sink,hold),
			},
			watching={update=function(self)
				if not self.visible then return '/conceding/done' end
			end},
			own_goal={
				update=wait,
				timelines={pause={on_finished=function(self)
					self.scene.members.match.restart.active=false
					return '/conceding/done'
				end}},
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
