local motion<const> = require('game/celebration_motion')
local geo<const> = require('game/geometry')
local relations<const> = require('game/relations')
local pose<const> = require('actors/footballer/contact_pose')
local moves<const> = require('content/contact_poses')

-- D14E rejects pending contact after ranking, without trying another player.
local summon<const> = function(fallen)
	local nearest<const>, found<const> = relations.nearest(fallen.scene.members.match,fallen.side,fallen.x,fallen.y)
	if found and not nearest:has_tag('first_touch') then
		nearest.assisting=fallen
		nearest.state_machines:dispatch('interrupted')
		nearest.duel:transition_to('/assist')
	end
end

-- D174: take the first step on the helper's own field turn.
local approach<const> = function(self)
	if motion.advance(self,self.scene.members.match) then
		self.kick_graphic=self.graphic
		return
	end
	local fallen<const> = self.assisting
	self.facing=(geo.polar(fallen.x-self.x,fallen.y-self.y)+64)&128
	self.target=self.facing
	return '/assist/kneel'
end

local begin<const> = function(self)
	local match<const>,fallen<const> = self.scene.members.match,self.assisting
	match.ball:drop(match.owner,self)
	self.scene_step,self.scene_frac=0,0
	motion.travel(self,fallen.x+(fallen.facing==0 and 192 or -192),fallen.y,24)
	return '/assist/approach'
end

local support<const> = function(self,graphic)
	self.kick_graphic=graphic+(self.facing==0 and 0 or 3)
end

local states<const> = function()
	return {
		initial='called',
		exiting_state=function(self) self.assisting=nil end,
		states={
			called={update=begin},
			approach={entering_state=approach,update=approach},
			kneel={
				update=pose.advance,
				timelines={contact={def=pose.definition(moves.assist,support),on_finished='/assist/wait'}},
			},
			wait={
				update=function(self)
					if not self.assisting.duel.active_frame_work then return '/ready' end
					pose.advance(self)
				end,
				timelines={contact={def=pose.definition(moves.assist_wait,support),on_finished='/ready'}},
			},
		},
	}
end

return {summon=summon,states=states}
