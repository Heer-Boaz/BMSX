local starting_stamina<const> = require('game/teams').starting_stamina
local orders<const> = require('game/orders')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local field_restart<const> = require('actors/footballer/field_restart')
local attack<const> = require('actors/footballer/attack')
local ball_flags<const> = require('rules/ball_flags')
local opening<const> = require('content/match_opening')
local field_kit<const> = require('content/footballer_poses')
local regroup<const> = require('game/formation').regroup
local geometry<const> = require('game/geometry')
local kick<const> = require('game/kick')
local relations<const> = require('game/relations')
local positioning<const> = require('actors/footballer/positioning')
local outfield<const> = require('actors/footballer/off_ball_ai')
local aerial<const> = require('actors/footballer/aerial')
local footwork<const> = require('actors/footballer/footwork')
local challenge<const> = require('actors/footballer/challenges')
local combat<const> = require('actors/footballer/duels')
local movement<const> = require('actors/footballer/movement')
local s16<const> = require('game/words').signed16

-- The twenty outfield slots share these methods, not mutable actor state.
local footballer_actor<const> = {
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
			stamina=starting_stamina, z=0, draw_z=0, facing=0, target=0, boost=0, has_ball=false, held_ticks=0, carry_steps=0, slide_threat=0,
			new_turn=true, last_receiver=-1, place=0, pose_stride=8, kick_graphic=0,
			plain=0, gait=0, side_gait=0, idle=0, stride=0, overlay=0, graphic=field_kit.ready,
			layer2=0, layer3=0, moving=false, action=0, approach=false,
			bearing=0, distance=0, scan_left=1, work_dist=0xff000000, mark_dist=0xff000000,
			lane=0, aim_x=0, aim_y=0, turn_sign=0, last_face=0, command=63, last_command=63,
			turn_graphic=0,guard_heading=0,
			turn_command=0, run_left=0, pursuit_heading=0, switch_wait=0, pursuing=false, primary_run=false, defending=false,
			slide_speed=0, hit_flags=0, hit_speed=0,
			hit_heading=0,
		},
	})
end

function footballer_actor:bind()
	self.duel = self.state_machines:get_machine('duel')
	self.positioning = self.state_machines:get_machine('positioning')
	self.attack = self.state_machines:get_machine('attack')
	self.footwork = self.state_machines:get_machine('footwork')
	self.restart_director = self.state_machines:get_machine('field_restart')
end

function footballer_actor:unbind()
	self.duel,self.positioning,self.attack,self.footwork,self.restart_director=nil,nil,nil,nil,nil
end

function footballer_actor:initialize()
	self.route={}
	local team<const> = self.scene.members.match.teams[self.side]
	local rows<const>: *u16 = team.formation
	local idx<const> = self.slot*3
	local x<const> = s16(self.side==0 and rows[idx+1] or -rows[idx+1])
	self.role = rows[idx]
	-- 2E276: AI tables use the fixed field slot, not the shirt at +14.
	self.lanes = team.lanes+12*self.slot
	self.receivers = team.receivers+8*self.slot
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

-- 2e252: turn correction starts from the actual pose. The intended
-- heading remains independent, including its low three bits.
function footballer_actor:reset_turn()
	self.turn_sign,self.last_face=0,self.facing
end

-- C69C: the resting portrait changes when the running reserve runs out.
-- CE98: side-on actions commit both the pose and the next movement heading.
function footballer_actor:face_sideways()
	local heading<const> = (self.target+64)&128
	self.facing,self.target=heading,heading
end

function footballer_actor:reset_face()
	self.face = self.stamina == 0 and 'exhausted' or 'idle'
end

-- BCBE: ordinary field turns and getting back up spend the same reserve.
-- Exhaustion slows both running and dribbling once, not on every debit.
function footballer_actor:spend_stamina(cost)
	local match<const> = self.scene.members.match
	if self.stamina==0 or (match.tick>=opening.lineup_tick and not match:has_tag('live_play')) then return end
	self.stamina=math.max(0,self.stamina-cost)
	if self.stamina==0 then
		self.walk,self.dribble=self.walk-2,self.dribble-2
	end
	self:reset_face()
end

-- Actions already in flight still own the actor at a stoppage.
function footballer_actor:resume_action()
	if self.duel.active_frame_work then
		-- C1E2 runs before the interrupted duel. A handoff can end both
		-- actions and let the incoming joystick play the ball this turn.
		if self.footwork.active_frame_work and self:has_tag('first_touch') then
			self.footwork:update()
			if not self.duel.active_frame_work then return self.footwork.active_frame_work end
		end
		self.duel:update()
		if self.duel.active_frame_work then return true end
	end
	-- A4E0 resumes the wait for the first juggling touch on landing.
	if self.footwork.active_frame_work then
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
	if orders.activate(match,footballer,field_clock,stick) then return true end
	local previous_facing<const> = footballer.facing
	local x<const>,y<const>,moving<const> = footballer:step_for_input(stick)
	footballer.moving=moving
	-- A1EC / A488: opposing keys cancel the step, but only 15 is neutral.
	if footballer.has_ball then
		relations.scan(match,footballer,x,y)
		footballer.held_ticks=(footballer.held_ticks+1)&65535
		-- A1B4: both buttons redirect the very first touch, before a
		-- normal shot or pass. The angle is measured before the stick turn.
		if footballer.held_ticks<2 and stick~=15 and keys&48~=0 then
			aerial.redirect(match,footballer,field_clock,previous_facing)
			return true
		elseif keys&16~=0 then
			if stick==15 then return footballer.state_machines:dispatch('juggle') end
			-- A1DE: count dribble steps (+64), not time in possession (+44).
			kick.shoot(match,footballer,kick.aim(footballer,field_clock),footballer.carry_steps>=15)
		elseif keys&32~=0 then
			footwork.pass(footballer,match,x,y,stick,previous_facing)
		elseif stick~=15 then
			challenge.carry(match,footballer,x,y,previous_facing)
		else
			relations.scan(match,footballer,x,y) -- A484 advances the scan again after A1B0.
			footballer.x,footballer.y=x,y
			return challenge.stationary(match,footballer)
		end
	else
		-- A2E0: an off-ball turn rules out a first-touch volley.
		-- Only a moving pickup posts C1E2 to clear the possession word.
		footballer.held_ticks=footballer.held_ticks|0x8000
		relations.scan(match,footballer,x,y)
		if keys&32~=0 and footballer.last_command&32~=0 and combat.try_duel(match,footballer,x,y,stick) then return true
		elseif keys&16~=0 and footballer.last_command&16~=0 then
			if ball.flags&ball_flags.held==0 and ball.z >>> 16>=0x100
				and (footballer.distance<0x200 or (footballer.mark_dist~0x80000000)>=(0xc4000~0x80000000)) then
				return footballer.state_machines:dispatch('contest_header')
			end
			return combat.tackle(footballer,x,y)
		elseif stick~=15 then challenge.shadow(footballer,x,y)
		else
			footballer.x,footballer.y=x,y
			return challenge.stationary(match,footballer)
		end
	end
	return false
end

-- One original field-player task resumes exactly once in slot order.
-- The CPU and human controller share the same ongoing move and animation.
function footballer_actor:update(match,field_clock)
	local ball<const> = match.ball
	-- BCB0 runs on waking from a normal step or stance, not while
	-- waiting for kickoff, during stoppages or inside a move.
	if field_clock&31==0 and self.stride==0 and not self.duel.active_frame_work
		and not self.footwork.active_frame_work then
		self:spend_stamina(1)
	end
	self.idle=0;self.stride=0;self.overlay=0;self.moving=false
	-- 17500: a regroup interrupts ordinary footwork immediately. A
	-- committed duel (e.g. a knockdown) must finish before the run.
	if (self.place~=1 or relations.committed(self)) and self:resume_action() then return true end
	local restart<const> = match.set_piece
	-- 17E96 clears the field hold while task 3A is still pending.
	local released<const> = restart and match:has_tag('release_formation')
	if self.place~=0 and (released or not match:has_tag('regroup')) then
		-- 2E6A0 compares the next run to the full aim, not the pose octant.
		self.place = 0
		self:reset_turn()
		self.state_machines:dispatch('leave_position')
	end
	if restart and restart.patient==self then return true end
	if self.place~=0 then
		regroup(match,self)
	elseif restart and not released then
		if self.control then self.target=geometry.polar((ball.x >>> 16)-self.x,(ball.y >>> 16)-self.y)
		else
			-- 2e752: before task 08 arrives, 2924 is still the
			-- previous formation anchor, not the rolling ball.
			relations.scan(match,self,self.x,self.y)
			self.target=(geometry.polar(match.stop_x-self.x,match.stop_y-self.y)+16)&0xe0
		end
		self:turn_toward(self.target);self.last_face=self.facing
		-- 2E794: CPU players rest during the invasion except while
		-- the sign replaces message 64 (1AD04 / 1AD42).
		if self.control or not match:has_tag('pitch_invasion') or match:has_tag('invasion_sign') then
			self:set_ready_stance()
		end
	elseif match:has_tag('await_kickoff') then self:enter_formation(ball)
	elseif self.control then return play_controlled_turn(self,match,field_clock)
	else outfield.advance(match,self,field_clock) end
	return false
end
return footballer_actor
