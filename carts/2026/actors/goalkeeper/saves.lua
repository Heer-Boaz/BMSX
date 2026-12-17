local pitch<const> = require('rules/pitch')
local animation<const> = require('actors/goalkeeper/animation')
local ball_flags<const> = require('rules/ball_flags')
local possession<const> = require('services/possession')
local state<const> = require('actors/goalkeeper/states')
local kit<const> = require('content/goalkeeper_poses')
local geo<const> = require('game/geometry')
local word<const> = require('game/words')
local cues<const> = require('audio/field_cues')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local random<const> = require('game/random')
local power_shots<const> = require('actors/goalkeeper/power_shots')
local pose<const> = require('actors/goalkeeper/catch_pose')
local motion<const> = require('actors/goalkeeper/movement')
local s16<const>,divs<const> = word.signed16,word.divs
local cosine<const>: *u16 = geo.cosine

-- 7466..7500: same signed perpendicular intersection as PG 4ef4.
-- 2.2O consumes the whole live ball position and the keeper's word X/Y.
local crossing<const> = function(goalkeeper,ball_x,ball_y,cos_heading,sin_heading)
	local x,y
	if sin_heading==0 then x,y=goalkeeper.x,ball_y
	elseif cos_heading==0 then x,y=ball_x,goalkeeper.y
	else
		local slope<const> = divs(sin_heading*256,cos_heading)
		if slope< -32768 or slope>32767 then x,y=goalkeeper.x,ball_y
		elseif slope==0 then x,y=ball_x,goalkeeper.y
		else
			local intercept<const> = ball_y*256-ball_x*slope
			x=s16(divs(divs(goalkeeper.x<<16,slope)+goalkeeper.y*256-intercept,s16(slope-divs(-65536,slope))))
			y=s16((x*slope+intercept)//256)
		end
	end
	return x,y
end
local arrival<const> = function(ball,x,y,ball_x,ball_y)
	local _<const>,distance<const> = geo.polar(x-ball_x,y-ball_y)
	local arrival_ticks<const> = distance//ball.speed
	return arrival_ticks,s16((ball.z>>16)+((ball.vz*arrival_ticks-(ball.flags&0x2000~=0 and 0xd000 or 0xf000)*arrival_ticks*arrival_ticks)//65536))
end

-- 116d0 predicts the goal-plane crossing; 11882 first tries the nearer
-- perpendicular instead. The arc, endpoints, jump tables and gravity
-- are NOT Power Goal's. No ball trajectory is stepped or allocated here.
local plan_save<const> = function(goalkeeper,match,ball)
	local shot_heading<const> = ball.heading & 255
	local cos_heading<const>,sin_heading<const> = s16(cosine[shot_heading]),s16(cosine[(shot_heading+192)&255])
	local ball_x<const>,ball_y<const> = ball.x//65536,ball.y//65536
	local goal_x<const> = goalkeeper.side==0 and pitch.goal_line or -pitch.goal_line
	local goal=false
	if cos_heading~=0 and ((cos_heading<0)==(goalkeeper.side==1)) then
		local slope=divs(sin_heading*256,cos_heading)
		if slope< -32768 or slope>32767 then slope=0 end -- DIVS.V at 116f8
		local y<const> = s16(ball_y-(slope*ball_x)//256+(slope*goal_x)//256)
		goalkeeper.line_x,goalkeeper.line_y=goal_x+(-256*cos_heading)//65536,y+(-256*sin_heading)//65536
		goal=y>=0xa80 and y<0x1180
	end
	-- 11486 / 11524: an on-target shot stays excluded from pass coverage
	-- even after the intercept ends. The short-range save test is separate.
	goalkeeper.on_target=goal
	goalkeeper.tracking_flight=ball.flags&ball_flags.power_mask==0
	if not goal then
		-- 114B0: 75A6 doubles the Q15 products, as geo.vector does.
		-- Test the full projected depth but only the midpoint across goal.
		local dx<const>,dy<const> = geo.vector(shot_heading,ball.speed*32)
		goal=math.abs(s16(ball_x+dx//65536))>0x1880 and ((s16(ball_y*2+dy//65536)//2-0xb00)&65535)<0x600
	end
	if not goal or ball.speed==0 or ball.flags&ball_flags.power_mask~=0 then return end
	local x,y=crossing(goalkeeper,ball_x,ball_y,cos_heading,sin_heading)
	if ((geo.polar(x-ball_x,y-ball_y)-shot_heading+16)&255)>=33 then return end
	if math.abs(x)>0x1980 then x,y=goalkeeper.line_x,goalkeeper.line_y end
	local arrival_ticks,intercept_height=arrival(ball,x,y,ball_x,ball_y)
	if intercept_height<=0 then return end
	intercept_height=math.max(0,intercept_height-0x170)
	if intercept_height>0x1b0 then
		x,y=goalkeeper.line_x,goalkeeper.line_y
		arrival_ticks,intercept_height=arrival(ball,x,y,ball_x,ball_y)
		-- 118FC: unlike the first estimate, the line prediction keeps
		-- negative clearance as the lob drops back within reach.
		intercept_height=math.min(0x1b0,s16(intercept_height-0x170))
	end
	local dive_heading<const>,distance<const> = geo.polar(x-goalkeeper.x,y-goalkeeper.y)
	-- 1193C / 11948: only zero skips the jump, then signed BGT.
	local low<const> = intercept_height~=0 and intercept_height<=0xef
	local data<const> = low and geo.low_dive or geo.high_dive
	local jump_profile<const>: *word = data
	local height_steps<const>: *u16 = data+8
	local jump_ticks=0
	if intercept_height~=0 then
		repeat jump_ticks=jump_ticks+1 until intercept_height<=height_steps[jump_ticks] or jump_ticks>height_steps[0]
	end
	local speed<const> = goalkeeper.walk
	local stride=speed+(speed>>1)
	local run_ticks=distance//speed
	local wait_ticks=arrival_ticks-run_ticks-jump_ticks
	local dive_in_motion,sprint=false,false
	if wait_ticks<0 then
		dive_in_motion=true
		local rest<const> = distance-stride*jump_ticks
		if rest<0 then run_ticks=0;stride=distance//jump_ticks;wait_ticks=arrival_ticks-jump_ticks
		else
			run_ticks=rest//speed;wait_ticks=arrival_ticks-run_ticks-jump_ticks
			if wait_ticks<0 then
				sprint=true;run_ticks=distance//stride-jump_ticks;wait_ticks=arrival_ticks-run_ticks-jump_ticks
				if run_ticks<0 or wait_ticks<0 then run_ticks=math.max(0,arrival_ticks-jump_ticks);wait_ticks=0 end
			end
		end
	end
	goalkeeper.facing=dive_heading;goalkeeper.jump_heading=dive_heading;goalkeeper.run_ticks=run_ticks;goalkeeper.wait_ticks=wait_ticks;goalkeeper.jump_ticks=jump_ticks;goalkeeper.jump_stride=stride
	goalkeeper.diving=dive_in_motion;goalkeeper.touched=false;goalkeeper.low_jump=low;goalkeeper.jump_vz=jump_profile[0];goalkeeper.gravity=jump_profile[1]
	goalkeeper.vx,goalkeeper.vy=geo.vector(dive_heading,sprint and stride or speed)
	-- 11A86–11AD4 choose the approach once, even if the shot curves.
	goalkeeper.shuffle_save=((shot_heading+32)&127)<64
	if not goalkeeper.shuffle_save then goalkeeper.save_style=(dive_in_motion or low) and state.style.reaching_catch or state.style.upright_catch
	elseif ((match.field_clock+match.tick)&1)==0 then goalkeeper.save_style=dive_in_motion and (low and state.style.low_diving_catch or state.style.high_diving_catch) or state.style.upright_catch
	else goalkeeper.save_style=dive_in_motion and low and state.style.low_parry or state.style.high_parry end
	return '/saving/approach'
end

-- 11FCA forbids a catch after the whistle. A committed punch (12044)
-- goes straight to the contact box and can still deflect the dead ball.
local contact<const> = function(match,goalkeeper,parry_only)
	if goalkeeper.touched then return end
	if not parry_only and not match:has_tag('live_play') then return end
	local ball<const> = match.ball
	if (((ball.x//65536-goalkeeper.x)+64)&65535)>128 or (((ball.y//65536-goalkeeper.y)+48)&65535)>96 or
		((ball.z//65536-goalkeeper.z)&65535)>=(goalkeeper.low_jump and 0x1c0 or 0x218) then return end
	-- 11FDC / 12058: a new kick can arrive during an earlier save.
	-- Hyper bypasses the power check. Failure re-enters 1101A immediately,
	-- not via the ball task's pending contact on the next field turn.
	if ball.flags&ball_flags.power_mask~=0 then
		if ball.flags&ball_flags.hyper~=0 or not random.succeeds(match,match.teams[goalkeeper.side].catch) then
			return power_shots.resolve(goalkeeper)
		end
		ball.flags=ball.flags&ball_flags.clear_power
	end
	goalkeeper.touched=true
	goalkeeper.vx,goalkeeper.vy=goalkeeper.vx//2,goalkeeper.vy//2
	if not parry_only and random.succeeds(match,goalkeeper.catch_skill) then
		match.flow:transition_to('/keeper_possession')
		sound.play(cues.keeper_catch)
		stands.start(stands.reaction) -- 12030: at contact, not on landing.
		possession.claim(match,goalkeeper)
		ball.parked=true
		return
	end
	sound.play(cues.keeper_parry) -- 1207A
	ball.vz=math.max(0,ball.vz);ball.speed=ball.speed//2
	-- 120A2–120C0: a punch redirects the low byte. D9C0 still
	-- steers from the full turn accumulated before contact.
	local angle<const> = (goalkeeper.side==0 and 128 or 0)+(random.advance(match)&63)-32
	ball.heading=(ball.heading&0xff00)|(angle&255)
end


-- 11B76 / 11BCC: a line crossing ends the run or wait even while
-- the ball is still airborne. A dive already in flight finishes.
local interrupted<const> = function(ball)
	return ball.flags&(ball_flags.held|ball_flags.boundary_mask)~=0 or (ball.vz<=0 and ball.z>>16==0)
end

-- 11AF0: until take-off the prediction can be overtaken by play. Both
-- approaching and standing on the line still allow an ordinary pickup.
local approach<const> = function(self)
	local ball<const> = self.scene.members.match.ball
	if interrupted(ball) then return '/tracking' end
	if self.run_ticks>0 then
		self.run_ticks=self.run_ticks-1
		motion.step(self,self.vx,self.vy)
		self.gait=(self.gait+8)&65535
		if self.shuffle_save then
			self.move_heading=geo.polar(ball.x//65536-self.x,ball.y//65536-self.y)
			self.facing=geo.turn_toward(self.facing,self.move_heading)
			self.movement=state.movement.shuffling
		else
			-- 11b1e: for an upright catch, turn into the incoming shot
			-- only when the remaining strides are needed for the turn.
			if self.save_style==state.style.upright_catch then
				local incoming<const> = (ball.heading+128)&255
				if math.abs(((incoming-self.facing+128)&255)-128)>>3>=self.run_ticks then
					self.facing=geo.turn_toward(self.facing,incoming)
				end
			end
			self.movement=state.movement.running
		end
		return
	end
	if self.jump_ticks==0 and not self.diving then
		self.facing=(ball.heading+128)&255
		if self.wait_ticks<=0 then return '/tracking' end
		return '/saving/on_line'
	end
	return '/saving/committed/set'
end

local wait_on_line<const> = function(self)
	local ball<const> = self.scene.members.match.ball
	if self.wait_ticks==0 or interrupted(ball) then return '/tracking' end
	self.wait_ticks=self.wait_ticks-1
	self.movement=state.movement.guarding
end

local hold_set<const> = function(self)
	if self.wait_ticks<=0 then return '/saving/committed/airborne' end
	local match<const> = self.scene.members.match
	if not match:has_tag('live_play') or interrupted(match.ball) then return '/tracking' end
	self.wait_ticks=self.wait_ticks-1
	self.graphic=self.base+(self.save_style==state.style.reaching_catch and 0 or 1)
end

local prepare_jump<const> = function(self)
	self.movement=state.movement.action_pose
	self.layer2,self.layer3=0,0
	local style<const> = self.save_style
	if self.diving then self.vx,self.vy=geo.vector(self.jump_heading,self.jump_stride) end
	if style==state.style.low_diving_catch then
		self.base=kit.low_diving_catch+(self.jump_heading>=128 and 6 or 0)+(self.side==0 and 12 or 0)
	elseif style==state.style.high_diving_catch then
		self.base=kit.high_diving_catch+(self.jump_heading>=128 and 8 or 0)+(self.side==0 and 16 or 0)
	elseif style==state.style.reaching_catch then self.base=kit.reaching_catch+15*(((self.facing+16)&255)>>5)
	elseif style==state.style.upright_catch then self.base=kit.upright_catch+8*(((self.facing+16)&255)>>5)
	else self.base=(style==state.style.low_parry and kit.low_parry or kit.high_parry)+(self.jump_heading>=128 and 6 or 0)+(self.side==0 and 12 or 0) end
	return hold_set(self)
end

local flight_step<const> = function(self)
	if self.diving then
		motion.step(self,self.vx,self.vy)
	end
	motion.stay_in_penalty_area(self)
	self.jump_vz=self.jump_vz+self.gravity
	self.fz=self.fz+self.jump_vz
end

local landing<const> = {
	[state.style.upright_catch]='/saving/committed/upright',
	[state.style.reaching_catch]='/saving/committed/reaching',
	[state.style.high_diving_catch]='/saving/committed/high_dive',
	[state.style.low_diving_catch]='/saving/committed/low_dive',
	[state.style.high_parry]='/saving/committed/high_parry',
	[state.style.low_parry]='/saving/committed/low_parry',
}

local airborne<const> = function(self)
	local style<const> = self.save_style
	flight_step(self)
	-- 11DA2 and 11DC4 both step on the transition into descent.
	if style==state.style.reaching_catch and not self.apex and (self.jump_vz<0 or self.fz//65536<=0) then
		self.apex=true
		flight_step(self)
	end
	self.z=self.fz//65536
	if self.z<=0 then
		self.z,self.fz,self.draw_z=0,0,0
		return landing[style]
	end
	self.draw_z=self.z
	local impact<const> = contact(self.scene.members.match,self,style==state.style.high_parry or style==state.style.low_parry)
	if impact then return impact end
	self.graphic=self.base
	if style==state.style.high_parry and math.abs(self.jump_vz)<=65536 then self.graphic=self.base+1 end
	if style==state.style.reaching_catch and self.jump_vz<0 then self.graphic=self.base+1 end
	if self.has_ball then pose.airborne(self,style==state.style.reaching_catch and self.apex and 1 or 0) end
end

local take_off<const> = function(self)
	self.base=self.base+(self.save_style==state.style.reaching_catch and 1 or 2)
	self.apex=false
	return airborne(self)
end

local landing_pose<const> = function(self,stage)
	if self.save_style==state.style.low_diving_catch and stage>=2 then
		self.graphic=kit.dive_recovery+15*((self.facing>>5)&7)+stage-2
	else
		self.graphic=self.base+stage
	end
	if self.has_ball then pose.airborne(self,stage) end
end

local finish_save<const> = function(self)
	if self.has_ball and self.scene.members.match:has_tag('keeper_service') then return '/service/turn' end
	return '/tracking'
end

-- A catch remains possible on every landing sample, but not on the
-- completion boundary. The last displayed frame still owns a field turn.
local try_catch<const> = function(self)
	return contact(self.scene.members.match,self,false)
end
local landing_turn<const> = function(self)
	local playback<const> = self.timelines:get('handling')
	if playback.head<playback.last_frame then
		local impact<const> = try_catch(self)
		if impact then return impact end
	end
	self.timelines:advance('handling')
end

local strips<const> = require('content/goalkeeper_actions')
local states<const> = function()
	local committed<const> = {
		set={entering_state=prepare_jump,update=function(self)
			-- 11CEC: check after each set pose, before the first flight step.
			local impact<const> = try_catch(self)
			if impact then return impact end
			if self.has_ball then
				possession.claim(self.scene.members.match,self) -- 12154: secured before take-off.
				return '/service/collect'
			end
			return hold_set(self)
		end},
		airborne={entering_state=take_off,update=airborne},
	}
	for _,name in ipairs({'upright','reaching','low_dive','high_dive'}) do
		committed[name]={
			entering_state=try_catch,update=landing_turn,
			timelines=animation.strip(strips[name],landing_pose,finish_save),
		}
	end
	for _,name in ipairs({'high_parry','low_parry'}) do
		committed[name]={update=animation.advance,timelines=animation.strip(strips[name],landing_pose,finish_save)}
	end
	return {
		approach={entering_state=approach,update=approach},
		on_line={entering_state=wait_on_line,update=wait_on_line},
		committed={tags={state.tags.save_committed},states=committed},
	}
end

return {plan=plan_save,states=states,crossing=crossing}
