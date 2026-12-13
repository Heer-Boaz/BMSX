local random<const> = require('game/random')
local rules<const> = require('rules/penalty_kick')
local kit<const> = require('content/goalkeeper_poses')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local cpu_directions<const>: *u8 = rules.cpu_directions

-- 18d1a/28/36. The behind-goal view has its own coordinates; a dive here
-- does not teleport the goalkeeper on the regular pitch.
rodata lateral_speed: word[] = {0x2bc51c,0,0x276499}
rodata lift: word[] = {0x23c71c,0x396666,0x3e6666}
local low<const>,high_centre<const>,high_corner<const> = 0,1,2
local prepare<const> = function(goalkeeper,controller)
	local stance=goalkeeper.penalty
	if not stance then stance={};goalkeeper.penalty=stance end
	stance.controller=controller
	stance.x,stance.z=0x200<<16,0
	stance.sprite=kit.penalty_ready
	stance.dive_direction=-1
	stance.landed_at,stance.saved,stance.wrong_side=false,false,false
end

local defend<const> = function(goalkeeper,match,kick,keys,tick)
	local stance<const> = goalkeeper.penalty
	if kick.flight_age<0 then
		if kick.wind<=0 then
			local sway<const> = kick.age%48
			stance.sprite=kit.penalty_ready+((sway<24 and sway or 47-sway)>>3)
		end
		return
	end
	local ball<const> = match.ball
	local trajectory<const> = kick.target==rules.high_centre and high_centre or (kick.target>rules.high_centre and high_corner or low)
	local reaction_ticks<const> = trajectory==low and 6 or (trajectory==high_centre and 2 or 4)
	if stance.dive_direction<0 then
		if kick.flight_age<reaction_ticks then return end
		local direction
		if stance.controller then
			direction=(~(keys>>(stance.controller.shift+2)))&3
			if (direction==rules.stand_centre or direction==0) and kick.target&3~=0 then return end
		else
			local random_word<const> = random.advance(match)
			local choice=tick%6
			-- 188ce: LSR.B #8 clears the byte; the stock French catch
			-- skill passes this comparison. Otherwise use the cabinet tick.
			if random_word&255<40 then choice=kick.target-(kick.target>=4 and 1 or 0) end
			direction=cpu_directions[choice]>>2
		end
		stance.dive_direction,stance.dive_ticks=direction,0
		stance.velocity_x,stance.vertical_speed=lateral_speed[trajectory],lift[trajectory]
		if direction==rules.stand_centre then stance.wrong_side=kick.target&3~=0
		else
			if ball.vx==0 then stance.wrong_side=true;stance.velocity_x=0x1c0000 end
			if direction&2==0 then stance.velocity_x=-stance.velocity_x;stance.wrong_side=true end
			if ball.vx~=0 and kick.power~=rules.full_power and kick.flight_age<=reaction_ticks+1 then
				stance.wrong_side=(stance.velocity_x<0)~=(ball.vx<0)
			end
		end
	else stance.dive_ticks=stance.dive_ticks+1 end

	local dive_ticks<const> = stance.dive_ticks
	if stance.dive_direction==rules.stand_centre then
		if kick.target~=rules.high_centre then
			stance.sprite=stance.saved and (dive_ticks-stance.caught_at<8 and kit.penalty_catch or kit.penalty_catch_hold) or kit.penalty_ready
			return
		end
		stance.sprite=kit.penalty_jump_start+math.min(1,dive_ticks>>2)
	elseif trajectory==high_corner then
		stance.sprite=kit.penalty_high_dive+(stance.velocity_x>=0 and 8 or 0)+math.min(1,dive_ticks>>2)
	else
		stance.sprite=kit.penalty_low_dive+(stance.velocity_x>=0 and 9 or 0)+math.min(1,dive_ticks>>3)
	end
	local takeoff<const> = (stance.dive_direction==rules.stand_centre or trajectory==high_corner) and 8 or 16
	if dive_ticks<takeoff then return end
	if not stance.landed_at then
		stance.x=stance.x+stance.velocity_x
		stance.z=stance.z+stance.vertical_speed
		stance.vertical_speed=stance.vertical_speed-(trajectory==low and 0x20000 or 0x40000)
		if stance.z<=0 then stance.z=0;stance.landed_at=dive_ticks end
	end
	if stance.dive_direction==rules.stand_centre then stance.sprite=stance.landed_at and kit.penalty_landed or kit.penalty_jump
	else
		local base<const> = (trajectory==high_corner and kit.penalty_high_dive or kit.penalty_low_dive)
			+(stance.velocity_x>=0 and (trajectory==high_corner and 8 or 9) or 0)
		stance.sprite=base+(stance.landed_at and (dive_ticks-stance.landed_at<16 and 4 or 5) or (stance.vertical_speed>0 and 2 or 3))
	end
end

-- 18b30: resolve the catch only after the ball's step and only before the
-- goal-line verdict. A low central shot can be held without leaving the ground.
local try_save<const> = function(goalkeeper,kick,ball)
	local stance<const> = goalkeeper.penalty
	if stance.dive_direction<0 or stance.wrong_side or kick.power==rules.full_power or ball.y//65536>0x500 then return false end
	local central<const> = stance.dive_direction==rules.stand_centre
	if not (central and kick.target~=rules.high_centre) then
		local takeoff<const> = (kick.target>rules.high_centre or central) and 8 or 16
		if stance.landed_at or stance.dive_ticks<takeoff then return false end
	end
	stance.saved,stance.caught_at=true,stance.dive_ticks
	sound.play(cues.keeper_catch)
	return true
end
return {prepare=prepare,defend=defend,try_save=try_save}
