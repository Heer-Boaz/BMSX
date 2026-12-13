local bt_component<const> = require('cartlib/behaviour_tree/bt_component')
local bt_library<const> = require('cartlib/behaviour_tree/library')
local tactics<const> = require('content/goalkeeper_tactics')
local clock<const> = require('cartlib/clock')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local penalties<const> = require('actors/goalkeeper/penalties')
local possession<const> = require('services/possession')
local state<const> = require('actors/goalkeeper/states')
local kit<const> = require('content/goalkeeper_poses')
local match_phase<const> = require('rules/match_phase')
local s16<const> = require('game/words').signed16
local handling<const> = require('actors/goalkeeper/handling')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local movement<const> = require('actors/goalkeeper/movement')

-- db22 / 110d4 / 1174a. A goalkeeper has his own live task: the field
-- player's role, dribble and nearest-player scans do not run in this slot.
local goalkeeper_actor<const> = {
	run_to_mark=movement.run_to_mark, face_restart=movement.face_restart,
	prepare_penalty=penalties.prepare, defend_penalty=penalties.defend, try_save_penalty=penalties.try_save,
}
setmetatable(goalkeeper_actor, { __index = world_object })

-- A captain entering or leaving changes the team stats, not the actor.
function goalkeeper_actor:apply_team_skills(team,difficulty,has_controller)
	local reach<const> = math.max(0,15-team.catch)+32-difficulty
	self.walk=team.keeper_walk
	self.lag=has_controller and difficulty>>2 or 12
	self.arc_x,self.arc_y=0x340+reach*8,0x600+reach*4
end

function goalkeeper_actor.register()
	handling.register()
	bt_library.register('goal_defence',tactics)
	prefab.define({
		def_id = 'goalkeeper',
		class = goalkeeper_actor,
		components = {bt_component.factory('goal_defence'),timeline_component.new,fsm_component.factory({'goalkeeping'})},
		defaults = {
			is_goalkeeper=true, visible=false, slot=10, goals=0, fouls=0, face=0, z=0, draw_z=0, fz=0,
			walking=false, gesture=0, gait=0,
			graphic=kit.ready_outer_layer, layer2=0, layer3=0, layer4=0, has_ball=false,
			plain=0, boost=0,
			command=63, last_command=63, distance=65535, seen_kick=0, flight=false,
			movement=state.movement.action_pose, line_x=0, line_y=0,
		},
	})
end

function goalkeeper_actor:ctor()
	self.defence=self:get_component(bt_component)
end

function goalkeeper_actor:initialize()
	local match<const> = self.scene.members.match
	local team<const> = match.teams[self.side]
	local rows<const>: *u16 = team.formation+60
	local x<const>,y<const> = s16(self.side==0 and rows[1] or -rows[1]),rows[2]
	self.role = rows[0]
	self.x,self.y = x,y
	self.fx,self.fy = (x<<16)|(x<0 and 65535 or 0),y<<16
	self.facing = self.side==0 and 128 or 0
	self.kit = self.side
	self:apply_team_skills(team,match.difficulty,false)
end

-- 13368 / 12c34: the ready pose and the keeper on his arc both submit
-- three layers. The painter order changes with the facing byte.
function goalkeeper_actor:stand(ready)
	local facing_octant<const> = ((self.facing+16)&255)>>5
	local base=kit.guarding+15*facing_octant+self.gesture
	local step=5
	if ready then base=kit.ready_layers+facing_octant;step=8 end
	self.graphic=base+2*step
	if ((self.facing-16)&255)<96 then self.layer2,self.layer3=base,base+step
	else self.layer2,self.layer3=base+step,base end
end

-- d2/d3 keep their fractional halves across task yields, including while
-- standing. These are stored on the goalkeeper, not on the render packet.
function goalkeeper_actor:publish_pose()
	if not self.visible then return end
	if self:has_tag('high_catch') and self.flash>=0 then
		local g<const> = self.base+((23-self.flash)>>2)
		if self.layer2==0 then self.layer2=g else self.layer3=g end
		self.flash=self.flash-1
	end
	if self.movement==state.movement.action_pose then return end
	if self.movement>=state.movement.guarding then self:stand(self.movement==state.movement.ready);return end
	local facing_octant<const> = ((self.facing+16)&255)>>5
	self.layer2,self.layer3=0,0
	if self.movement==state.movement.shuffling then
		if self.gait>=160 then self.gait=self.gait>=320 and 0 or self.gait-160 end
		self.graphic=kit.shuffle+facing_octant+((self.gait>>2)&0x38)+(((self.facing-self.move_heading)&128)~=0 and 40 or 0)
	else
		if self.gait>=320 then self.gait=self.gait>640 and 0 or self.gait-320 end
		self.graphic=kit.run+facing_octant+((self.gait>>2)&0x78)
	end
end

function goalkeeper_actor:update()
	self.movement=state.movement.action_pose
	self.layer2,self.layer3,self.layer4,self.plain=0,0,0,0
	self.state_machines:update_clock(clock.gameplay)
end

-- Ball contact is posted after this keeper's slot. Do not park or advance
-- the ball again here: pickup starts on the keeper's next match tick.
function goalkeeper_actor:receive_ball(match)
	self.state_machines:dispatch('collect')
	match.phase=match_phase.keeper_possession
end

-- 7a8a -> 827e: a powered ball bypasses all outfield contacts. Only
-- the opposing keeper's actual half-open box can take the interrupt.
function goalkeeper_actor:receive_power_shot(ball)
	if self:has_tag('power_hit_locked') then return end
	if ((ball.x//65536-self.x+40)&65535)>=80 or ((ball.y//65536-self.y+32)&65535)>=64 or ((ball.z//65536-self.z)&65535)>=0x1c0 then return end
	self.state_machines:dispatch('power_contact')
end

function goalkeeper_actor:receive_missed_penalty(match)
	local ball<const> = match.ball
	self.x,self.y,self.z=self.side==0 and 0x1800 or -0x1800,0xe00,0
	self.fx,self.fy,self.fz=self.x<<16,self.y<<16,0
	ball.x,ball.y,ball.z=self.fx,self.fy,0xc0<<16
	ball.parked=true
	possession.claim_for_restart(match,self)
	self.state_machines:dispatch('penalty_missed')
end

return goalkeeper_actor
