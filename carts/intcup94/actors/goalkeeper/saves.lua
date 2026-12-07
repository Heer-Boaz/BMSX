local ball_flags<const> = require('rules/ball_flags')
local possession<const> = require('services/possession')
local state<const> = require('actors/goalkeeper/states')
local kit<const> = require('content/goalkeeper_poses')
local geo<const> = require('game/geometry')
local word<const> = require('game/words')
local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local sound<const> = require('game/sound')
local rng<const> = require('game/random').advance
local pose<const> = require('actors/goalkeeper/catch_pose')
local motion<const> = require('actors/goalkeeper/movement')
local s16<const>,divs<const> = word.signed16,word.divs
local cosine<const>: *u16 = geo.cosine

-- 7466..7500: same signed perpendicular intersection as PG 4ef4.
-- 2.2O consumes the whole live ball position and the keeper's word X/Y.
local crossing<const> = function(goalkeeper,ball,ball_x,ball_y,cos_heading,sin_heading)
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
	return x,y,((geo.polar(x-ball_x,y-ball_y)-ball.heading+16)&255)<33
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
	local shot_heading<const> = ball.heading
	local cos_heading<const>,sin_heading<const> = s16(cosine[shot_heading]),s16(cosine[(shot_heading+192)&255])
	local ball_x<const>,ball_y<const> = ball.x//65536,ball.y//65536
	local goal_x<const> = goalkeeper.side==0 and 0x1a00 or -0x1a00
	local goal=false
	if cos_heading~=0 and ((cos_heading<0)==(goalkeeper.side==1)) then
		local slope=divs(sin_heading*256,cos_heading)
		if slope< -32768 or slope>32767 then slope=0 end -- DIVS.V at 116f8
		local y<const> = s16(ball_y-(slope*ball_x)//256+(slope*goal_x)//256)
		goalkeeper.line_x,goalkeeper.line_y=goal_x+(-256*cos_heading)//65536,y+(-256*sin_heading)//65536
		goal=y>=0xa80 and y<0x1180
	end
	if not goal then
		-- 114b0: a fast ball crossing the end line within the mouth.
		local dx<const>,dy<const> = geo.vector(shot_heading,ball.speed*32)
		goal=math.abs(s16(ball_x+dx//131072))>0x1880 and ((s16(ball_y*2+dy//131072)//2-0xb00)&65535)<0x600
	end
	if not goal or ball.speed==0 or ball.flags&ball_flags.power_mask~=0 then return end
	local x,y,ahead_of_ball<const> =crossing(goalkeeper,ball,ball_x,ball_y,cos_heading,sin_heading)
	if not ahead_of_ball then return end
	if math.abs(x)>0x1980 then x,y=goalkeeper.line_x,goalkeeper.line_y end
	local arrival_ticks,intercept_height=arrival(ball,x,y,ball_x,ball_y)
	if intercept_height<=0 then return end
	intercept_height=math.max(0,intercept_height-0x170)
	if intercept_height>0x1b0 then
		x,y=goalkeeper.line_x,goalkeeper.line_y;arrival_ticks,intercept_height=arrival(ball,x,y,ball_x,ball_y);intercept_height=math.min(0x1b0,intercept_height-0x170)
	end
	local dive_heading<const>,distance<const> = geo.polar(x-goalkeeper.x,y-goalkeeper.y)
	local low<const> = intercept_height>0 and intercept_height<=0xef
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
	local near_axis<const> = ((shot_heading+32)&127)<64
	if not near_axis then goalkeeper.save_style=(dive_in_motion or low) and state.style.reaching_catch or state.style.upright_catch
	elseif ((match.field_clock+match.tick)&1)==0 then goalkeeper.save_style=dive_in_motion and (low and state.style.low_diving_catch or state.style.high_diving_catch) or state.style.upright_catch
	else goalkeeper.save_style=dive_in_motion and low and state.style.low_parry or state.style.high_parry end
	goalkeeper.save_stage=state.save.approach
end

local skill<const>: *u8 = geo.keeper_skill

-- 11fba / 12044. A touch is conditional on the ball's live box and
-- vertical difference, not on completion of a jump or predicted arrival.
local contact<const> = function(match,goalkeeper,parry_only)
	if goalkeeper.touched or match.phase==match_phase.keeper_possession or match.phase==match_phase.goal_celebration or match.phase==match_phase.super_shot_cutaway or match.ball.flags&ball_flags.powered~=0 then return end
	local ball<const> = match.ball
	if (((ball.x//65536-goalkeeper.x)+64)&65535)>128 or (((ball.y//65536-goalkeeper.y)+48)&65535)>96 or
		((ball.z//65536-goalkeeper.z)&65535)>=(goalkeeper.low_jump and 0x1c0 or 0x218) then return end
	goalkeeper.touched=true
	goalkeeper.vx,goalkeeper.vy=goalkeeper.vx//2,goalkeeper.vy//2
	if not parry_only then
		local catch_roll<const> = rng(match)&15
		if catch_roll~=15 and catch_roll<=skill[match.round-1] then
			sound.play(cues.keeper_catch) -- 1200a
			-- 12002 starts the keeper-possession stoppage (1ac50 #4).
			-- The held-ball service is a separate match restart task.
			possession.catch_save(match,goalkeeper)
			return
		end
	end
	ball.vz=math.max(0,ball.vz);ball.speed=ball.speed//2
	ball.heading=((goalkeeper.side==0 and 128 or 0)+(rng(match)&63)-32)&255
end


-- 11af0..12160. Separate run-to-intercept, set, airborne and recovery
-- counters. Neither camera visibility nor a missing opponent changes time.
local advance_save<const> = function(goalkeeper,match)
	local ball<const> = match.ball
	local style<const> = goalkeeper.save_style
	goalkeeper.layer2=0;goalkeeper.layer3=0
	if goalkeeper.save_stage==state.save.approach then
		if ball.flags&ball_flags.held~=0 or (ball.vz<=0 and ball.z>>16==0) then goalkeeper.save_stage=state.save.tracking;return false end
		if goalkeeper.run_ticks>0 then
			goalkeeper.run_ticks=goalkeeper.run_ticks-1
			motion.step(goalkeeper,goalkeeper.vx,goalkeeper.vy);goalkeeper.gait=(goalkeeper.gait+8)&65535
			if ((ball.heading+32)&127)<64 then
				goalkeeper.move_heading=geo.polar(ball.x//65536-goalkeeper.x,ball.y//65536-goalkeeper.y)
				goalkeeper.facing=geo.turn_toward(goalkeeper.facing,goalkeeper.move_heading);goalkeeper.movement=state.movement.shuffling
			else goalkeeper.movement=state.movement.running end
			return true
		end
		if goalkeeper.jump_ticks==0 and not goalkeeper.diving then
			goalkeeper.facing=(ball.heading+128)&255
			if goalkeeper.wait_ticks<=0 then goalkeeper.save_stage=state.save.tracking;return false end
			goalkeeper.save_stage=state.save.wait_on_line
		end
		if goalkeeper.diving then goalkeeper.vx,goalkeeper.vy=geo.vector(goalkeeper.jump_heading,goalkeeper.jump_stride) end
		if style==state.style.low_diving_catch then goalkeeper.base=kit.low_diving_catch+(goalkeeper.jump_heading>=128 and 6 or 0)+(goalkeeper.side==0 and 12 or 0)
		elseif style==state.style.high_diving_catch then goalkeeper.base=kit.high_diving_catch+(goalkeeper.jump_heading>=128 and 8 or 0)+(goalkeeper.side==0 and 16 or 0)
		elseif style==state.style.reaching_catch then goalkeeper.base=kit.reaching_catch+15*(((goalkeeper.facing+16)&255)>>5)
		elseif style==state.style.upright_catch then goalkeeper.base=kit.upright_catch+8*(((goalkeeper.facing+16)&255)>>5)
		else goalkeeper.base=(style==state.style.low_parry and kit.low_parry or kit.high_parry)+(goalkeeper.jump_heading>=128 and 6 or 0)+(goalkeeper.side==0 and 12 or 0) end
		if goalkeeper.save_stage~=state.save.wait_on_line then goalkeeper.save_stage=state.save.set end
	end
	if goalkeeper.save_stage==state.save.wait_on_line then
		if goalkeeper.wait_ticks==0 or ball.flags&ball_flags.held~=0 or (ball.vz<=0 and ball.z>>16==0) then goalkeeper.save_stage=state.save.tracking;return false end
		goalkeeper.wait_ticks=goalkeeper.wait_ticks-1
		goalkeeper.movement=state.movement.guarding
		return true
	end
	if goalkeeper.save_stage==state.save.set then
		if goalkeeper.wait_ticks>0 and match.phase==match_phase.super_shot_cutaway then goalkeeper.save_stage=state.save.tracking;return false end -- 11cd0
		if goalkeeper.wait_ticks>0 then
			goalkeeper.wait_ticks=goalkeeper.wait_ticks-1;goalkeeper.graphic=goalkeeper.base+(style==state.style.reaching_catch and 0 or 1)
			return true
		end
		goalkeeper.base=goalkeeper.base+(style==state.style.reaching_catch and 1 or 2);goalkeeper.apex=false;goalkeeper.save_stage=state.save.airborne
	end
	if goalkeeper.save_stage==state.save.airborne then
		if goalkeeper.diving then motion.step(goalkeeper,goalkeeper.vx,goalkeeper.vy);motion.stay_in_penalty_area(goalkeeper) end
		goalkeeper.jump_vz=goalkeeper.jump_vz+goalkeeper.gravity;goalkeeper.fz=goalkeeper.fz+goalkeeper.jump_vz
		-- 11da2 and 11dc4 both step on the transition into descent.
		if style==state.style.reaching_catch and not goalkeeper.apex and goalkeeper.jump_vz<0 and goalkeeper.fz>0 then
			goalkeeper.apex=true
			if goalkeeper.diving then motion.step(goalkeeper,goalkeeper.vx,goalkeeper.vy);motion.stay_in_penalty_area(goalkeeper) end
			goalkeeper.jump_vz=goalkeeper.jump_vz+goalkeeper.gravity;goalkeeper.fz=goalkeeper.fz+goalkeeper.jump_vz
		end
		goalkeeper.z=goalkeeper.fz//65536;goalkeeper.draw_z=goalkeeper.z
		if goalkeeper.z>0 then
			contact(match,goalkeeper,style==state.style.high_parry or style==state.style.low_parry)
			goalkeeper.graphic=goalkeeper.base
			if style==state.style.high_parry and math.abs(goalkeeper.jump_vz)<=65536 then goalkeeper.graphic=goalkeeper.base+1 end
			if style==state.style.reaching_catch and goalkeeper.jump_vz<0 then goalkeeper.graphic=goalkeeper.base+1 end
			if goalkeeper.has_ball then pose.airborne(goalkeeper,style==state.style.reaching_catch and goalkeeper.apex and 1 or 0) end
			return true
		end
		goalkeeper.z=0;goalkeeper.fz=0;goalkeeper.draw_z=0;goalkeeper.save_stage=state.save.landing;goalkeeper.landing_ticks=0
	end
	local landing_tick<const> = goalkeeper.landing_ticks
	local facing_octant<const> = (goalkeeper.facing>>5)&7
	if style==state.style.low_diving_catch or style==state.style.reaching_catch then
		if landing_tick<8 then goalkeeper.graphic=goalkeeper.base+(style==state.style.low_diving_catch and 1 or 2)
		elseif landing_tick<24 then
			local base<const> = style==state.style.low_diving_catch and kit.dive_recovery+15*facing_octant or goalkeeper.base+3
			goalkeeper.graphic=base+((landing_tick-8)>>2)
		else goalkeeper.save_stage=state.save.tracking;return false end
	elseif style==state.style.high_diving_catch then
		if landing_tick>=16 then goalkeeper.save_stage=state.save.tracking;return false end
		goalkeeper.graphic=goalkeeper.base+1+(landing_tick>>3)
	elseif style==state.style.low_parry then
		if landing_tick>=24 then goalkeeper.save_stage=state.save.tracking;return false end
		goalkeeper.graphic=goalkeeper.base+1+(landing_tick>>3)
	else
		if landing_tick>=12 then goalkeeper.save_stage=state.save.tracking;return false end
		goalkeeper.graphic=goalkeeper.base+(style==state.style.high_parry and 2 or 1)+(style==state.style.upright_catch and landing_tick>=6 and 1 or 0)
	end
	if style<=state.style.low_diving_catch then contact(match,goalkeeper,false) end
	if goalkeeper.has_ball then
		local stage
		if style==state.style.low_diving_catch then stage=landing_tick<8 and 1 or 2+((landing_tick-8)>>2)
		elseif style==state.style.reaching_catch then stage=landing_tick<8 and 2 or 3+((landing_tick-8)>>2)
		elseif style==state.style.high_diving_catch then stage=1+(landing_tick>>3)
		else stage=landing_tick<6 and 1 or 2 end
		pose.airborne(goalkeeper,stage)
	end
	goalkeeper.landing_ticks=landing_tick+1
	return true
end
return {plan=plan_save,advance=advance_save}
