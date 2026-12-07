local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local pose<const> = require('game/keeper_pose')
local skill<const>: *u8 = geo.keeper_skill

-- 11fba / 12044. A touch is conditional on the ball's live box and
-- vertical difference, not on completion of a jump or predicted arrival.
local contact<const> = function(match,goalkeeper,parry_only)
	if goalkeeper.touched or match.phase==match_phase.keeper_possession or match.phase==match_phase.goal_celebration or match.phase==match_phase.super_shot_cutaway or match.ball.flags&0x100~=0 then return end
	local ball<const> = match.ball
	if (((ball.x//65536-goalkeeper.x)+64)&65535)>128 or (((ball.y//65536-goalkeeper.y)+48)&65535)>96 or
		((ball.z//65536-goalkeeper.z)&65535)>=(goalkeeper.low_jump and 0x1c0 or 0x218) then return end
	goalkeeper.touched=true
	goalkeeper.vx,goalkeeper.vy=goalkeeper.vx//2,goalkeeper.vy//2
	if not parry_only then
		local r<const> = rng(match)&15
		if r~=15 and r<=skill[match.round-1] then
			sound.play(cues.keeper_catch) -- 1200a
			-- 12002 starts the keeper-possession stoppage (1ac50 #4).
			-- The held-ball service is a separate match restart task.
			if match.owner then match.owner.has_ball=false end
			match.history=(match.history<<1)&65535;match.owner=goalkeeper;goalkeeper.has_ball=true;match.phase=match_phase.keeper_possession;ball.parked=true
			ball.flags=(ball.flags&0x37fe)|0x8000|(goalkeeper.side<<14)|goalkeeper.side
			return
		end
	end
	ball.vz=math.max(0,ball.vz);ball.speed=ball.speed//2
	ball.heading=((goalkeeper.side==0 and 128 or 0)+(rng(match)&63)-32)&255
end

local motion<const> = require('game/keeper_motion')

-- 11af0..12160. Separate run-to-intercept, set, airborne and recovery
-- counters. Neither camera visibility nor a missing opponent changes time.
local advance<const> = function(match,goalkeeper)
	local ball<const> = match.ball
	local seq<const> = goalkeeper.sequence
	goalkeeper.layer2=0;goalkeeper.layer3=0
	if goalkeeper.mode==1 then
		if ball.flags&0x8000~=0 or (ball.vz<=0 and ball.z>>16==0) then goalkeeper.mode=0;return false end
		if goalkeeper.run_ticks>0 then
			goalkeeper.run_ticks=goalkeeper.run_ticks-1
			motion.move(goalkeeper,goalkeeper.vx,goalkeeper.vy);goalkeeper.gait=(goalkeeper.gait+8)&65535
			if ((ball.heading+32)&127)<64 then
				goalkeeper.move_heading=geo.polar(ball.x//65536-goalkeeper.x,ball.y//65536-goalkeeper.y)
				goalkeeper.facing=geo.turn_toward(goalkeeper.facing,goalkeeper.move_heading);goalkeeper.motion=2
			else goalkeeper.motion=1 end
			return true
		end
		if goalkeeper.jump_ticks==0 and not goalkeeper.diving then
			goalkeeper.facing=(ball.heading+128)&255
			if goalkeeper.wait_ticks<=0 then goalkeeper.mode=0;return false end
			goalkeeper.mode=5
		end
		if goalkeeper.diving then goalkeeper.vx,goalkeeper.vy=geo.vector(goalkeeper.jump_heading,goalkeeper.jump_stride) end
		if seq==4 then goalkeeper.base=0x104d+(goalkeeper.jump_heading>=128 and 6 or 0)+(goalkeeper.side==0 and 12 or 0)
		elseif seq==3 then goalkeeper.base=0x1065+(goalkeeper.jump_heading>=128 and 8 or 0)+(goalkeeper.side==0 and 16 or 0)
		elseif seq==2 then goalkeeper.base=0x1085+15*(((goalkeeper.facing+16)&255)>>5)
		elseif seq==1 then goalkeeper.base=0xff5+8*(((goalkeeper.facing+16)&255)>>5)
		else goalkeeper.base=(seq==6 and 0x1035 or 0xfdd)+(goalkeeper.jump_heading>=128 and 6 or 0)+(goalkeeper.side==0 and 12 or 0) end
		if goalkeeper.mode~=5 then goalkeeper.mode=2 end
	end
	if goalkeeper.mode==5 then
		if goalkeeper.wait_ticks==0 or ball.flags&0x8000~=0 or (ball.vz<=0 and ball.z>>16==0) then goalkeeper.mode=0;return false end
		goalkeeper.wait_ticks=goalkeeper.wait_ticks-1
		goalkeeper.motion=3
		return true
	end
	if goalkeeper.mode==2 then
		if goalkeeper.wait_ticks>0 and match.phase==match_phase.super_shot_cutaway then goalkeeper.mode=0;return false end -- 11cd0
		if goalkeeper.wait_ticks>0 then
			goalkeeper.wait_ticks=goalkeeper.wait_ticks-1;goalkeeper.graphic=goalkeeper.base+(seq==2 and 0 or 1)
			return true
		end
		goalkeeper.base=goalkeeper.base+(seq==2 and 1 or 2);goalkeeper.apex=false;goalkeeper.mode=3
	end
	if goalkeeper.mode==3 then
		if goalkeeper.diving then motion.move(goalkeeper,goalkeeper.vx,goalkeeper.vy);motion.clamp(goalkeeper) end
		goalkeeper.jump_vz=goalkeeper.jump_vz+goalkeeper.gravity;goalkeeper.fz=goalkeeper.fz+goalkeeper.jump_vz
		-- 11da2 and 11dc4 both step on the transition into descent.
		if seq==2 and not goalkeeper.apex and goalkeeper.jump_vz<0 and goalkeeper.fz>0 then
			goalkeeper.apex=true
			if goalkeeper.diving then motion.move(goalkeeper,goalkeeper.vx,goalkeeper.vy);motion.clamp(goalkeeper) end
			goalkeeper.jump_vz=goalkeeper.jump_vz+goalkeeper.gravity;goalkeeper.fz=goalkeeper.fz+goalkeeper.jump_vz
		end
		goalkeeper.z=goalkeeper.fz//65536;goalkeeper.draw_z=goalkeeper.z
		if goalkeeper.z>0 then
			contact(match,goalkeeper,seq==5 or seq==6)
			goalkeeper.graphic=goalkeeper.base
			if seq==5 and math.abs(goalkeeper.jump_vz)<=65536 then goalkeeper.graphic=goalkeeper.base+1 end
			if seq==2 and goalkeeper.jump_vz<0 then goalkeeper.graphic=goalkeeper.base+1 end
			if goalkeeper.has_ball then pose.airborne(goalkeeper,seq==2 and goalkeeper.apex and 1 or 0) end
			return true
		end
		goalkeeper.z=0;goalkeeper.fz=0;goalkeeper.draw_z=0;goalkeeper.mode=4;goalkeeper.recover=0
	end
	local n<const> = goalkeeper.recover
	local oct<const> = (goalkeeper.facing>>5)&7
	if seq==4 or seq==2 then
		if n<8 then goalkeeper.graphic=goalkeeper.base+(seq==4 and 1 or 2)
		elseif n<24 then
			local base<const> = seq==4 and 0x1089+15*oct or goalkeeper.base+3
			goalkeeper.graphic=base+((n-8)>>2)
		else goalkeeper.mode=0;return false end
	elseif seq==3 then
		if n>=16 then goalkeeper.mode=0;return false end
		goalkeeper.graphic=goalkeeper.base+1+(n>>3)
	elseif seq==6 then
		if n>=24 then goalkeeper.mode=0;return false end
		goalkeeper.graphic=goalkeeper.base+1+(n>>3)
	else
		if n>=12 then goalkeeper.mode=0;return false end
		goalkeeper.graphic=goalkeeper.base+(seq==5 and 2 or 1)+(seq==1 and n>=6 and 1 or 0)
	end
	if seq<=4 then contact(match,goalkeeper,false) end
	if goalkeeper.has_ball then
		local stage
		if seq==4 then stage=n<8 and 1 or 2+((n-8)>>2)
		elseif seq==2 then stage=n<8 and 2 or 3+((n-8)>>2)
		elseif seq==3 then stage=1+(n>>3)
		else stage=n<6 and 1 or 2 end
		pose.airborne(goalkeeper,stage)
	end
	goalkeeper.recover=n+1
	return true
end
return {advance=advance}
