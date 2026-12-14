local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local ball_flags<const> = require('rules/ball_flags')
local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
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
		defaults={x=0,y=0x1000<<16,facing=192,busy=true,appearance='standing',pose=0,cycle=0},
	})
end

local blow_whistle<const> = function()
	sound.play(cues.whistle)
end

local plant_foot<const> = function(self)
	self.x=self.x+((self.facing==0 and 0x90 or -0x90)<<16)
end

function referee_actor:bind()
	self:on({event='blow_whistle',handler=blow_whistle})
	self:on({event='plant_foot',handler=plant_foot})
end

-- 2071a: only a foul-producing contact asks the official. His view
-- is a world-space box and a forward half-plane, not a random roll.
function referee_actor:judge_contact(challenger,opponent)
	local match<const> = self.scene.members.match
	if match.phase~=match_phase.open_play or match.ball.flags&ball_flags.powered~=0 or self.busy or challenger.is_goalkeeper then return end
	if ((challenger.screen_x+176)&65535)>=352 or ((challenger.screen_y+32)&65535)>=480 then return end
	local dx<const>,dy<const> = challenger.x-self.x//65536,challenger.y-self.y//65536
	if ((dx+0x4c0)&65535)>=0x980 or ((dy+0x4c0)&65535)>=0x980 then return end
	-- dbb0 adds the selected member's challenge bonus to +32. +93
	-- belongs to the two SUPER GUARD escorts (302e2), not ordinary AI pursuit.
	if match.teams[challenger.side].ref_exempt then return end
	local heading<const> = geo.polar(dx,dy)
	if ((heading-self.facing+64)&255)>=128 then return end
	self.busy=true
	self.state_machines:dispatch('foul_seen')
	match:award_foul(challenger,opponent,heading)
end

return referee_actor
