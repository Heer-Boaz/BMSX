local timeline_component<const> = require('cartlib/timeline/timeline_component')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local contact_action<const> = require('actors/footballer/contact_action')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local field_restart<const> = require('actors/footballer/field_restart')
local discipline<const> = require('actors/footballer/discipline')
local attack<const> = require('actors/footballer/attack')
local ball_flags<const> = require('rules/ball_flags')
local field_kit<const> = require('content/footballer_poses')
local match_phase<const> = require('rules/match_phase')
local regroup<const> = require('game/formation').regroup
local geometry<const> = require('game/geometry')
local kick<const> = require('game/kick')
local relations<const> = require('game/relations')
local positioning<const> = require('actors/footballer/positioning')
local outfield<const> = require('actors/footballer/off_ball_ai')
local footwork<const> = require('actors/footballer/footwork')
local challenge<const> = require('actors/footballer/challenges')
local combat<const> = require('actors/footballer/duels')
local movement<const> = require('actors/footballer/movement')
local s16<const> = require('game/words').signed16

-- The twenty outfield slots share these methods, not mutable actor state.
local footballer_actor<const> = {
	receive_card=discipline.receive_card, protest_card=discipline.protest_card,
	turn_toward=movement.turn, step_for_input=movement.move, step_for_ai=movement.run,
	run_to_mark=movement.run_to_mark, face_restart=movement.face_restart,
	enter_formation=movement.approach, set_ready_stance=movement.ready,
	animate=movement.animate, publish_pose=movement.publish, stand=movement.stand,
}
setmetatable(footballer_actor, { __index = world_object })

function footballer_actor.register()
	combat.register()
	footwork.register()
	attack.register()
	positioning.register()
	field_restart.register()
	prefab.define({
		def_id = 'footballer',
		class = footballer_actor,
		components = {
			timeline_component.new,
			fsm_component.factory({'duel','field_restart','celebration','footwork','attack','positioning'}),
		},
		defaults = {
			is_goalkeeper=false, visible=false, last_port=0, goals=0, fouls=0, face='idle',
			z=0, draw_z=0, facing=0, target=0, boost=0, has_ball=false, held_ticks=0,
			new_turn=true, last_receiver=-1, place=0, pose_stride=8, kick_graphic=0,
			plain=0, gait=0, side_gait=0, idle=0, stride=0, overlay=0, graphic=field_kit.ready,
			layer2=0, layer3=0, moving=false, action=0, approach=false,
			bearing=0, distance=0, scan_left=1, work_dist=0xff000000, mark_dist=0xff000000,
			lane=0, aim_x=0, aim_y=0, turn_sign=0, last_face=0, command=63, last_command=63,
			turn_graphic=0,
			turn_command=0, run_left=0, switch_wait=0, pursuing=false, defending=false,
			slide_speed=0, reaction=false, hit_flags=0, hit_speed=0,
			hit_heading=0,
		},
	})
end

function footballer_actor:bind()
	self.positioning = self.state_machines:get_machine('positioning')
	self.attack = self.state_machines:get_machine('attack')
	self.footwork = self.state_machines:get_machine('footwork')
	self.restart_director = self.state_machines:get_machine('field_restart')
end

function footballer_actor:initialize()
	self.route={}
	local team<const> = self.scene.members.match.teams[self.side]
	local rows<const>: *u16 = team.formation
	local idx<const> = self.slot*3
	local x<const> = s16(self.side==0 and rows[idx+1] or -rows[idx+1])
	self.role = rows[idx]
	self.lanes = team.lanes+12*self.role
	self.receivers = team.receivers+8*self.role
	self.attack_bonus,self.defend_bonus = team.attack,team.defend
	self.walk,self.dribble,self.challenge_skill = team.walk,team.dribble,team.challenge
	self.kit = self.side
	self.home_x,self.home_y = x,rows[idx+2]
	self.x,self.y = x,self.home_y
	-- The two players nearest the spot walk in from outside the circle.
	if x>=0 and x<0x600 then
		self.x=x+0x600;self.target=128;self.approach=true
	elseif x<0 and x > -0x600 then
		self.x=x-0x600;self.approach=true
	end
end

function footballer_actor:ondespawn()
	if self.gripped then self.state_machines:dispatch('cancel_grip') end
end

-- Actions already in flight still own the actor at a stoppage.
function footballer_actor:resume_action(match)
	if self.held_by then return true
	elseif self.duel then return contact_action.advance(self,match)
	elseif self.reaction then return self.state_machines:dispatch('react')
	elseif self.footwork.active_frame_work then
		self.footwork:update()
		return self.footwork.active_frame_work
	end
	return false
end

-- A human and the CPU drive the same player. Only the choice of a new
-- action differs; contact, continuing actions and the published pose do not.
local play_controlled_turn<const> = function(footballer,match,field_clock)
	local ball<const> = match.ball
	local keys<const>,stick<const> = ~footballer.command,footballer.command&15
	footballer.boost=0
	local previous_facing<const> = footballer.facing
	local x<const>,y<const>,moving<const> = footballer:step_for_input(stick)
	footballer.moving=moving
	if footballer.has_ball then
		relations.scan(match,footballer,x,y)
		if keys&16~=0 and stick~=15 then
			kick.shoot(match,footballer,field_clock)
			footballer.state_machines:dispatch('shot_follow')
		elseif keys&32~=0 then
			kick.pass(match,footballer,x,y,stick==15 and 32 or 35,stick==15 and 0x800 or 0x1500)
			footballer.state_machines:dispatch('pass_follow')
		elseif moving then challenge.carry(match,footballer,x,y,previous_facing)
		else relations.scan(match,footballer,x,y);footballer.x,footballer.y=x,y;ball.radius,ball.inner=0xe0,0x58 end
	else
		relations.scan(match,footballer,x,y)
		if keys&32~=0 and footballer.last_command&32~=0 and combat.try_duel(match,footballer,x,y,stick) then return true
		elseif keys&16~=0 and footballer.last_command&16~=0
			and (ball.flags&ball_flags.held~=0 or ball.z//65536<0x100 or (footballer.distance>=0x200 and footballer.mark_dist<0xc4000)) then
			if footballer.mark_dist>=0x14400 then footballer.state_machines:dispatch('slide')
			else combat.close_range_strike(footballer,x,y);return true end
		elseif moving then challenge.shadow(footballer,x,y)
		else
			footballer.x,footballer.y=x,y
			if footballer.mark_dist<0xc4000 and footballer.mark.has_ball then
				footballer.target=geometry.polar(footballer.mark.x-x,footballer.mark.y-y)
				footballer:turn_toward(footballer.target);footballer:set_ready_stance()
			end
		end
	end
	return false
end

-- One original field-player task resumes exactly once in slot order.
-- The CPU and human controller share the same ongoing move and animation.
-- The assignment survives the whistle. A quick goal can move the match
-- to celebration while the taker still has a follow-through to finish.
function footballer_actor:advance_assignment(match)
	if self.card_task then self.card_task(self,match,self.assignment)
	else self.restart_director:update() end
end

function footballer_actor:update(match,field_clock)
	local ball<const> = match.ball
	self.idle=0;self.stride=0;self.overlay=0;self.moving=false
	if self:resume_action(match) then return true end
	if self.place~=0 and match.phase~=match_phase.keeper_possession and match.phase~=match_phase.ball_out and match.phase~=match_phase.foul then
		self.place, self.target = 0, self.facing
		self.state_machines:dispatch('leave_position')
	end
	if match.phase==match_phase.foul and not match.set_piece.restart then
		self.target=geometry.polar(match.stop_x-self.x,match.stop_y-self.y);self:turn_toward(self.target);self:set_ready_stance()
	elseif (match.phase==match_phase.keeper_possession or match.phase==match_phase.ball_out or match.phase==match_phase.foul) and (self.place==1 or self.place==2 or match.phase==match_phase.keeper_possession and self.place==3) then regroup(match,self)
	elseif match.phase==match_phase.ball_out or match.phase==match_phase.foul then
		if self.control then self.target=geometry.polar(ball.x//65536-self.x,ball.y//65536-self.y)
		else
			-- 2e752: before task 08 arrives, 2924 is still the
			-- previous formation anchor, not the rolling ball.
			relations.scan(match,self,self.x,self.y)
			self.target=(geometry.polar(match.stop_x-self.x,match.stop_y-self.y)+16)&0xe0
		end
		self:turn_toward(self.target);self.last_face=self.facing;self:set_ready_stance()
	elseif match.phase==match_phase.field_entry then self:enter_formation(ball)
	elseif self.control then return play_controlled_turn(self,match,field_clock)
	else outfield.advance(match,self,field_clock) end
	return false
end
return footballer_actor
