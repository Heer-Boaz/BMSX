local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local rules<const> = require('rules/officiating')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local officiating<const> = require('actors/referee/officiating')
local referee_actor<const> = {}
setmetatable(referee_actor, { __index = world_object })

function referee_actor.register()
	officiating.register()
	prefab.define({
		def_id='referee',
		class=referee_actor,
		components={timeline_component.new,fsm_component.factory({'officiating'})},
		defaults={pose=0,cycle=0},
	})
end

local plant_foot<const> = function(self)
	-- 211DA uses MOVEQ ($88 = -120), unlike MOVE.W at 210E4.
	-- Both steps pass through 2125E with the remaining sideways speed.
	local step<const> = self.backward and -120 or 144
	self.x=self.x+((self.vx+(self.facing==0 and step or -step))<<16)
end

function referee_actor:bind()
	self:on({event='plant_foot',handler=plant_foot})
end

function referee_actor:judge_contact(challenger,opponent)
	if self.busy then return end
	local match<const> = self.scene.members.match
	local heading<const> = rules.visible_foul(match, self, challenger)
	if not heading then return end
	self.busy=true
	self.state_machines:dispatch('foul_seen')
	match:award_foul(challenger,opponent,heading)
	return rules.injury_due(match,opponent)
end

return referee_actor
