local flags<const> = require('rules/ball_flags')
local bt_component<const> = require('cartlib/behaviour_tree/bt_component')
local bt_library<const> = require('cartlib/behaviour_tree/library')
local result<const> = require('cartlib/behaviour_tree/result')
local guard_arc<const> = require('actors/goalkeeper/positioning').guard_arc
local tactics<const> = require('content/goalkeeper_tactics')
local clock<const> = require('cartlib/clock')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local penalties<const> = require('actors/goalkeeper/penalties')
local possession<const> = require('services/possession')
local state<const> = require('actors/goalkeeper/states')
local kit<const> = require('content/goalkeeper_poses')
local actioneffect_component<const> = require('cartlib/actioneffects/actioneffect_component')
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

-- 110FC saves the opening pace once. 1110A replaces the catch
-- threshold only at field entry, not after a goal or a paid extension.
local skill<const>: *u8 = require('game/geometry').keeper_skill
function goalkeeper_actor:open_field()
	self.opening_walk=self.walk
	self:apply_team_skills()
	self.catch_skill=skill[self.scene.members.match.round-1]
end

-- 1174a uses the high score bytes for reach; 117a6 uses the full
-- goal difference for pace and pass anticipation. Always start from
-- the keeper's opening speed, never the previous kickoff's adjusted pace.
function goalkeeper_actor:apply_team_skills()
	local match<const> = self.scene.members.match
	local team<const> = match.teams[self.side]
	local goals<const> = match.score.goals
	local own<const>,other<const> = goals[self.side],goals[1-self.side]
	local lead<const> = s16(own-other)
	-- 11760 and 11778 test the sign bit after byte subtraction.
	local deficit<const> = (((other>>8)-(own>>8)+128)&255)-128
	local catch_gap<const> = ((15-team.catch+128)&255)-128
	local reach<const> = math.min(4,math.max(0,deficit))*16
		+math.max(0,catch_gap)+32-match.difficulty
	self.arc_x,self.arc_y=0x340+reach*8,0x600+reach*4
	self.walk=self.opening_walk-math.min(4,math.max(-4,lead))
	local lag<const> = math.min(8,math.max(0,lead*2))
	if team.count>0 then self.lag=lag+math.min(7,match.difficulty>>2)
	elseif match.round==1 then self.lag=math.min(15,lag+12)
	else self.lag=lag+7-match.round end
end

function goalkeeper_actor.register()
	handling.register()
	bt_library.register('goal_defence',tactics)
	prefab.define({
		def_id = 'goalkeeper',
		class = goalkeeper_actor,
		components = {
			bt_component.factory('goal_defence'),
			timeline_component.new,
			fsm_component.factory({'goalkeeping','celebration'}),
			actioneffect_component.factory({state.effects.pickup,state.effects.power_contact}),
		},
		defaults = {
			is_goalkeeper=true, visible=false, slot=10, goals=0, fouls=0, face='idle', z=0, draw_z=0, fz=0,
			walking=false, gesture=0, gait=0,
			graphic=kit.ready, layer2=0, layer3=0, layer4=0, has_ball=false,
			plain=0, boost=0,
			command=63, last_command=63, distance=65535, seen_kick=0, rushing=false, tracking_flight=false, on_target=false,
			movement=state.movement.action_pose, line_x=0, line_y=0,
		},
	})
end

function goalkeeper_actor:ctor()
	self.defence=self:get_component(bt_component)
end

function goalkeeper_actor:initialize()
	self.route={}
	local match<const> = self.scene.members.match
	local team<const> = match.teams[self.side]
	local rows<const>: *u16 = team.formation+60
	local x<const>,y<const> = s16(self.side==0 and rows[1] or -rows[1]),rows[2]
	self.role = rows[0]
	self.x,self.y = x,y
	self.fx,self.fy = (x<<16)|(x<0 and 65535 or 0),y<<16
	self.facing = self.side==0 and 128 or 0
	self.kit = self.side
	self.walk,self.catch_skill,self.lag=team.walk-5,team.evasion,team.duel_level
end

function goalkeeper_actor:stand(ready)
	local facing_octant<const> = ((self.facing+16)&255)>>5
	self.graphic=ready and kit.ready+facing_octant or kit.guarding+5*facing_octant+self.gesture
	self.layer2,self.layer3=0,0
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
		-- 13488 branches on the sign of the word difference, not borrow.
		if self.gait>=160 then self.gait=s16(self.gait-320)<0 and self.gait-160 or 0 end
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

-- 191BA / DC90 / 13558: both keepers reload the integer coordinates
-- from the field records, retaining the fractional halves of D2-D4.
function goalkeeper_actor:place_for_restart(x,y)
	self.x,self.y,self.z,self.draw_z=x,y,0,0
	self.fx,self.fy,self.fz=(x<<16)|(self.fx&65535),(y<<16)|(self.fy&65535),self.fz&65535
	self.tracking_flight,self.rushing=false,false
	self.defence:abort()
	-- 1133A gets one loose-ball step before the restart takes over.
	if self.scene.members.match.ball.flags&flags.held==0 then
		local defence<const> = self.defence
		local decision<const> = defence.evaluate(self,defence,defence.operand)
		if decision==result.failure then guard_arc(self) end
		if decision==result.running then defence:abort() end
	end
end

function goalkeeper_actor:receive_restart(match)
	local ball<const> = match.ball
	self:place_for_restart(ball.x//65536,ball.y//65536)
	ball.parked=true
	possession.claim(match,self)
	self.state_machines:dispatch('restart_in_hand')
end

return goalkeeper_actor
