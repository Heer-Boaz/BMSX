local random<const> = require('game/random')
local rules<const> = require('rules/penalty_kick')
local kit<const> = require('content/goalkeeper_poses')
local motion<const> = require('content/penalty_kick')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local reaction<const>: *u8 = rules.reaction_ticks
local cpu_directions<const>: *u8 = rules.cpu_directions

-- 18d1a/28/36. The behind-goal view has its own coordinates; a dive here
-- does not teleport the goalkeeper on the regular pitch.
rodata lateral_speed: word[] = {0x2bc51c,0,0x276499}
rodata lift: word[] = {0x23c71c,0x396666,0x3e6666}
local low<const>,high_centre<const>,high_corner<const> = 0,1,2
local low_takeoff<const> = 16
local prepare<const> = function(goalkeeper,controller)
	local stance=goalkeeper.penalty
	if not stance then stance={};goalkeeper.penalty=stance end
	stance.controller=controller
	stance.x,stance.z=0x200<<16,0
	stance.dive_direction,stance.takeoff=-1,0
	stance.landed_at,stance.saved,stance.can_reach=false,false,false
end

-- Commit to one movement when the keeper reacts. A keeper who stays
-- central can catch at ground level immediately, except on a high centre shot.
local commit<const> = function(stance,kick,ball,direction,trajectory,reaction_ticks)
	stance.dive_direction,stance.dive_ticks=direction,0
	stance.velocity_x,stance.vertical_speed=lateral_speed[trajectory],lift[trajectory]
	stance.gravity=trajectory==low and 0x20000 or 0x40000
	if direction==rules.stand_centre then
		stance.can_reach=kick.target&3==0
		stance.takeoff=trajectory==high_centre and 8 or 0
		stance.strip=kit.penalty_jump_start
		return
	end

	if ball.vx==0 then stance.velocity_x=0x1c0000 end
	if direction&2==0 then stance.velocity_x=-stance.velocity_x end
	-- 18976–18992: both directions can reach the shot only on countdown
	-- 0 or -1. A later dive still plays, even in the correct corner.
	stance.can_reach=ball.vx~=0 and kick.flight_age<=reaction_ticks+1
		and (stance.velocity_x<0)==(ball.vx<0)
	-- The shootout projects X as 160 - sx: positive travel is screen left.
	if trajectory==high_corner then
		stance.takeoff=8
		stance.strip=stance.velocity_x<0 and kit.penalty_high_right or kit.penalty_high_left
	else
		stance.takeoff=low_takeoff
		stance.strip=stance.velocity_x<0 and kit.penalty_low_right or kit.penalty_low_left
	end
end

local defend<const> = function(goalkeeper,match,kick,tick)
	local stance<const> = goalkeeper.penalty
	if stance.dive_direction<0 then
		-- 1887e: the keeper sways independently of the end of the run.
		stance.sprite=motion.keeper_pose(motion.contact+kick.flight_age)
		local trajectory<const> = kick.target==rules.high_centre and high_centre or (kick.target>rules.high_centre and high_corner or low)
		local reaction_ticks<const> = reaction[kick.target]
		if kick.flight_age<reaction_ticks then return end
		local direction
		if stance.controller then
			direction=(~(match.keys>>(stance.controller.shift+2)))&3
			if (direction==rules.stand_centre or direction==0) and kick.target&3~=0 then return end
		else
			local random_word<const> = random.advance(match)
			local choice=tick%6
			-- 188ce: LSR.B #8 clears the byte; the stock French catch
			-- skill passes this comparison. Otherwise use the cabinet tick.
			if random_word&255<40 then choice=kick.target-(kick.target>=4 and 1 or 0) end
			direction=cpu_directions[choice]>>2
		end
		commit(stance,kick,match.ball,direction,trajectory,reaction_ticks)
	else stance.dive_ticks=stance.dive_ticks+1 end

	local age<const> = stance.dive_ticks
	if stance.takeoff==0 then
		if stance.saved then
			stance.sprite=age-stance.caught_at<8 and kit.penalty_catch or kit.penalty_catch_hold
		else stance.sprite=kit.penalty_ready end
		return
	end
	if age<stance.takeoff then
		stance.sprite=stance.strip+(age*2>=stance.takeoff and 1 or 0)
		return
	end
	-- 18ab0 / 18bac / 18c5e: all three strips advance at turn 16.
	-- Low dives also roll at 8, standing jumps recover at 32.
	if stance.landed_at then
		local elapsed<const> = age-stance.landed_at
		if elapsed==16 or (elapsed==8 and stance.takeoff==low_takeoff)
			or (elapsed==32 and stance.dive_direction==rules.stand_centre) then
			stance.sprite=stance.sprite+1
		end
		return
	end
	local rising<const> = stance.vertical_speed>0
	stance.x=stance.x+stance.velocity_x
	stance.z=stance.z+stance.vertical_speed
	stance.vertical_speed=stance.vertical_speed-stance.gravity
	-- 18a6a: only the low strip halves lateral travel after the
	-- final rising sample. 18e44 tests the integer height word.
	if stance.takeoff==low_takeoff and rising and stance.vertical_speed<=0 then
		stance.velocity_x=stance.velocity_x >>> 1
	end
	if stance.z<0x10000 then
		stance.z,stance.landed_at=0,age
		stance.sprite=stance.strip+(stance.dive_direction==rules.stand_centre and 3 or 4)
	elseif stance.dive_direction==rules.stand_centre then
		stance.sprite=kit.penalty_jump
	else
		stance.sprite=stance.strip+(rising and 2 or 3)
	end
end

-- 18b30: resolve the catch after the ball's step and before the goal-line verdict.
local try_save<const> = function(goalkeeper,kick)
	local stance<const> = goalkeeper.penalty
	if not stance.can_reach or kick.power==rules.full_power or kick.y >>> 16>0x500 then return false end
	if stance.landed_at or stance.dive_ticks<stance.takeoff then return false end
	kick.y=0x501<<16 -- 18B16: stop just beyond the catch plane.
	stance.saved,stance.caught_at=true,stance.dive_ticks
	sound.play(cues.keeper_catch)
	return true
end
return {prepare=prepare,defend=defend,try_save=try_save}
