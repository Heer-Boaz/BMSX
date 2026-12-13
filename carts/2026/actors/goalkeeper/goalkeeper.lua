local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local ball_flags<const> = require('rules/ball_flags')
local penalties<const> = require('actors/goalkeeper/penalties')
local possession<const> = require('services/possession')
local state<const> = require('actors/goalkeeper/states')
local kit<const> = require('content/goalkeeper_poses')
local match_phase<const> = require('rules/match_phase')
local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16
local rng<const> = require('game/random').advance
local distribution<const> = require('actors/goalkeeper/distribution')
local power_shots<const> = require('actors/goalkeeper/power_shots')
local saves<const> = require('actors/goalkeeper/saves')
local movement<const> = require('actors/goalkeeper/movement')
local cosine<const>: *u16 = geo.cosine

-- db22 / 110d4 / 1174a. A goalkeeper has his own live task: the field
-- player's role, dribble and nearest-player scans do not run in this slot.
local goalkeeper_actor<const> = {
	run_to_mark=movement.run_to_mark, face_restart=movement.face_restart,
	take_goal_kick=distribution.take_goal_kick,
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
	prefab.define({
		def_id = 'goalkeeper',
		class = goalkeeper_actor,
		defaults = {
			is_goalkeeper=true, visible=false, slot=10, goals=0, fouls=0, face=0, z=0, draw_z=0, fz=0,
			walking=false, closing=false, break_left=0, break_frame=0, break_cell=0, gait=0,
			graphic=kit.ready_outer_layer, layer2=0, layer3=0, layer4=0, has_ball=false,
			distribution_stage=state.distribution.none, distribution_ticks=0, plain=0, boost=0,
			command=63, last_command=63, distance=65535, seen_kick=0, flight=false,
			save_stage=state.save.tracking, movement=state.movement.action_pose, line_x=0, line_y=0,
		},
	})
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
	local base=kit.guarding+15*facing_octant+self.break_cell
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
	if self.distribution_stage==state.distribution.high_catch and self.flash>=0 then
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

-- 11360..113d6. The clip test reads the LAST PUBLISHED screen words:
-- 13374/12c54 only store those on a successful clip, and zero initially
-- lies inside the box. An off-camera keeper still rolls the idle choice.
rodata gesture_time: u8[] = {9,5,13,5,5,4,4,4}
rodata gesture_cell: u8[] = {0,1,2,1,0,0,3,4}
local stoppage<const> = function(match,goalkeeper)
	if goalkeeper.break_left==0 then
		local i=goalkeeper.break_frame
		if i==-1 then
			if rng(match)&3==0 then
				i=goalkeeper.folded and 5 or 0
				goalkeeper.folded=not goalkeeper.folded
			end
		elseif i==0 and not goalkeeper.waiting_out then
			goalkeeper.folded=(match.tick+match.field_clock)&0x8000~=0;goalkeeper.waiting_out=true;i=-1
		end
		if i<0 then
			goalkeeper.break_left=(rng(match)&31)+30;goalkeeper.break_cell=0;goalkeeper.break_frame=-1
			goalkeeper.break_motion=goalkeeper.folded and state.movement.guarding or state.movement.ready
		else
			goalkeeper.break_left=gesture_time[i];goalkeeper.break_cell=gesture_cell[i]
			goalkeeper.break_motion=state.movement.guarding
			if i==4 or i==7 then goalkeeper.break_frame=-2 else goalkeeper.break_frame=i+1 end
		end
	end
	goalkeeper.movement=goalkeeper.break_motion;goalkeeper.break_left=goalkeeper.break_left-1
end

function goalkeeper_actor:update(match)
	self.movement=state.movement.action_pose;self.layer2=0;self.layer3=0;self.layer4=0;self.plain=0
	if self.power_hit then
		power_shots.resolve_hit(match,self)
		if self.impact then return end
	end
	if self.parry and power_shots.advance_parry(self) then return end
	if self.distribution_stage~=state.distribution.none then
		if distribution.advance(self,match) then return end
	elseif self.save_stage~=state.save.tracking then
		if saves.advance(self,match) then return end
		if self.has_ball then
			self.distribution_stage=state.distribution.turn_upfield;self.distribution_ticks=0
			distribution.advance(self,match);return
		end
	end
	if match.phase==match_phase.foul or match.phase==match_phase.super_shot_cutaway then self.movement=state.movement.ready;return end
	if match.phase==match_phase.ball_out then stoppage(match,self);return end
	if self.waiting_out then self.waiting_out=false;self.break_frame=0;self.break_left=0;self.break_cell=0 end
	if match.phase==match_phase.keeper_possession then self.movement=state.movement.ready;return end
	if match.phase==match_phase.field_entry and match.tick>=58 then self.movement=state.movement.ready;return end
	local ball<const> = match.ball
	local ball_x<const>,ball_y<const> = ball.x//65536,ball.y//65536
	local goal_x<const> = self.side==0 and 0x1a00 or -0x1a00
	local issued<const> = self.seen_kick~=ball.kicks
	if issued then
		self.seen_kick=ball.kicks
		-- 11498..114a6: an issued powered shot clears the keeper's
		-- ordinary pass-flight flag. He holds his arc, not the lead line.
		self.flight=ball.flags&ball_flags.power_mask==0;saves.plan(self,match,ball)
		if self.save_stage~=state.save.tracking and saves.advance(self,match) then return end
	elseif ball.flags&ball_flags.held~=0 or ball.z>>16==0 then self.flight=false end
	local target_x,target_y,guard_heading
	local speed=self.walk
	local own_half<const> = (ball_x<0)==(self.side==1)
	-- 1157e / 11240: the two approach rectangles differ on entry and
	-- on continuation. Follow the actual carrier, not the ball's foot.
	if ball.flags&ball_flags.held~=0 and own_half and (ball.flags&1)~=self.side then
		local x<const> = math.abs(ball_x)
		if self.closing then self.closing=x>=0x1200 and x<0x1a00 and ball_y>=0x580 and ball_y<0x1580
		else self.closing=x>=0x1700 and x<0x1a00 and ball_y>=0x980 and ball_y<0x1280 end
	else self.closing=false end
	local cover_line=false
	if self.flight and own_half and ball.flags&ball_flags.held==0 then
		local y<const> = ball_y+(s16(cosine[(ball.heading+192)&255])*(16-self.lag)*ball.speed)//32768
		if y>=0xb80 and y<=0x1080 then
			target_x=self.side==0 and 0x1900 or -0x1900;target_y=y;cover_line=true;self.closing=false
		end
	end
	if self.closing then
		local carrier<const> = match.owner
		target_x=carrier.x+((carrier.x<0)~=(math.abs(carrier.x)>0x1900) and -128 or 128);target_y=carrier.y
		speed=speed*2
	elseif not cover_line then
		local arc_centre_y
		if ball_y>0xe00 then arc_centre_y=(math.min(ball_y,0x1100)+0xb00)//2
		else arc_centre_y=(math.min(ball_y,0xb00)+0x1100)//2 end
		guard_heading=(geo.polar(goal_x-ball_x,arc_centre_y-ball_y)+128)&255
		target_x,target_y=goal_x+(s16(cosine[guard_heading])*self.arc_x)//65536,arc_centre_y+(s16(cosine[(guard_heading+192)&255])*self.arc_y)//65536
	end
	local dx<const>,dy<const> = target_x-self.x,target_y-self.y
	local distance_squared<const> = dx*dx+dy*dy
	local radius<const> = speed*(self.walking and 2 or 4)
	self.walking=distance_squared>=radius*radius
	if not self.walking then self.facing=geo.turn_toward(self.facing,(self.closing or cover_line) and geo.polar(dx,dy) or guard_heading);self.movement=cover_line and state.movement.ready or state.movement.guarding;return end
	local move_heading<const> = geo.polar(dx,dy)
	local sideways<const> = not self.closing and not cover_line and distance_squared<=0x10000
	self.facing=geo.turn_toward(self.facing,sideways and guard_heading or move_heading)
	local vx<const>,vy<const> = geo.vector(move_heading,speed)
	movement.step(self,vx,vy);self.gait=(self.gait+8)&65535;self.movement=sideways and state.movement.shuffling or state.movement.running;self.move_heading=move_heading
end
-- 1324c: the conceding keeper has a different disappointment program
-- from the ten field players. The camera leaving him ends the last pose;
-- he is not part of the controller's formation-ready barrier at 1722a.
function goalkeeper_actor:react_to_conceding(match)
	local last_touched_ball<const> = match.owner==self
	if last_touched_ball then match.tracking.lock=self;match.tracking.locked=true end
	self.layer4=0;self.plain=0
	self:stand(true)
	for i=0,11+(rng(match)&31) do coroutine.yield() end
	local base<const> = kit.conceded+15*(self.facing>>5)
	self.layer2=0;self.layer3=0
	for i=15,0,-1 do self.graphic=base+(i>>3);coroutine.yield() end
	self.graphic=base-1-(((match.tick+match.field_clock)>>2)&1)
	if last_touched_ball then
		for i=1,360 do coroutine.yield() end
		match.restart.active=false
	else repeat coroutine.yield() until not self.visible end
	self.goal_task=nil;self.movement=state.movement.ready;self:stand(true)
end

-- Ball contact is posted after this keeper's slot. Do not park or advance
-- the ball again here: pickup starts on the keeper's next match tick.
function goalkeeper_actor:receive_ball(match)
	self.distribution_stage=state.distribution.collect
	match.phase=match_phase.keeper_possession
end

-- 7a8a -> 827e: a powered ball bypasses all outfield contacts. Only
-- the opposing keeper's actual half-open box can take the interrupt.
function goalkeeper_actor:receive_power_shot(ball)
	if self.impact or self.parry or self:committed_to_save() or self.distribution_stage~=state.distribution.none then return end
	if ((ball.x//65536-self.x+40)&65535)>=80 or ((ball.y//65536-self.y+32)&65535)>=64 or ((ball.z//65536-self.z)&65535)>=0x1c0 then return end
	self.power_hit=true
end
-- An approaching or waiting keeper can still intercept a loose ball.
function goalkeeper_actor:committed_to_save()
	return self.save_stage>=state.save.set and self.save_stage<=state.save.landing
end

-- 12FAC..13004. A crushed keeper retains the torn kit and shrinking
-- dust until the camera clips him. A conceding keeper finishes an existing
-- save before beginning his reaction. Only a still-active restart holds
-- up the scorer's transition here.
function goalkeeper_actor:update_after_goal(match)
	if self.after_impact and self.visible then
		-- 12fac..13004 keeps the flattened keeper, the loose cloth
		-- and the shrinking dust until the camera clips him.
		local zoom<const> = math.min(255,((256-math.min(256,(self.scale+1023)//1024))*self.after_impact)>>8)
		if zoom<192 then
			self.layer3=self.graphic-3+((self.after_impact>>4)%3);self.plain=6
			self.dust3=self.after_impact;self.after_impact=self.after_impact+4
		else self.layer3=0 end
	elseif self.after_impact then
		self.after_impact=nil;self.dust3=nil;self.layer2=0;self.layer3=0;self.plain=0
	elseif self.set_task then
		self.set_task()
		self:publish_pose()
		return self.set_task~=nil
	elseif self.goal_task then
		if self.goal_queued then
			if self.save_stage~=state.save.tracking and saves.advance(self,match) then self:publish_pose()
			else self.goal_queued=false;self.goal_task(self,match) end
		else self.goal_task() end
	elseif self.save_stage~=state.save.tracking then
		self.movement=state.movement.action_pose
		saves.advance(self,match)
		self:publish_pose()
	end
	return false
end

function goalkeeper_actor:concede_goal()
	if self.hyper_landed then return end -- the stripped keeper stays down
	self.goal_task=coroutine.wrap(self.react_to_conceding)
	self.goal_queued=true
end

function goalkeeper_actor:receive_missed_penalty(match)
	local ball<const> = match.ball
	self.x,self.y,self.z=self.side==0 and 0x1800 or -0x1800,0xe00,0
	self.fx,self.fy,self.fz=self.x<<16,self.y<<16,0
	ball.x,ball.y,ball.z=self.fx,self.fy,0xc0<<16
	ball.parked=true
	possession.claim_for_restart(match,self)
	self.save_stage=state.save.tracking
	self.distribution_stage=state.distribution.turn_upfield
	self.distribution_ticks=0
end

return goalkeeper_actor
