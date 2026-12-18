local field_kit<const> = require('content/footballer_poses')
local sound<const> = require('game/sound')
local geometry<const> = require('game/geometry')
local s16<const> = require('game/words').signed16

local field_input<const> = require('rules/field_input')
local directions<const>: *u16 = field_input.directions
local cpu_keys<const>: *u8 = field_input.cpu_keys
local turn<const> = function(footballer,heading)
	local target<const> = heading & 0xf8
	local old<const> = footballer.facing
	if target==old then return end
	local d<const> = (target-old)&65535
	if (target<old and s16(d) < -128) or (target>=old and d<128) then footballer.facing=(old+8)&0xf8
	else footballer.facing=(old-8)&0xf8 end
end

-- bcf4 operates on D2/D3. The caller either stores that position or
-- dispatches a kick using the still-uncommitted words.
local move<const> = function(footballer,nibble)
	local h<const> = s16(directions[nibble])
	local x,y=footballer.x,footballer.y
	if h == -1 then return x,y,false end
	if h == -2 then
		if footballer.target~=footballer.facing then
			y=math.max(0,math.min(0x1c00,y));turn(footballer,footballer.target)
		end
		return x,y,false
	end
	local speed=(footballer.has_ball and footballer.dribble or footballer.walk)+footballer.boost
	if h&32~=0 then speed=speed-((speed & 65535)>>2) end
	if h>64 and h<192 then x=s16(x-speed) elseif h<64 or h>192 then x=s16(x+speed) end
	if h>0 and h<128 then y=s16(y+speed) elseif h>128 then y=s16(y-speed) end
	footballer.target=h;turn(footballer,h)
	return x,math.max(0,math.min(0x1c00,y)),true
end

-- bc60: seven entry frames aim at the ball before the ready stance.
-- Movement and the sidestep keep distinct ROM animation cursors.
local ready<const> = function(footballer)
	if footballer.gait~=0 then footballer.gait=0;footballer.side_gait=0 end
	if footballer.side_gait<7 then footballer.side_gait=footballer.side_gait+1;footballer.idle=field_kit.face_ball
	else footballer.idle=field_kit.ready end
end

local approach<const> = function(footballer,ball)
	if footballer.approach then
		local dx<const>,dy<const> = geometry.vector(footballer.target,footballer.walk)
		footballer.x,footballer.y=s16(footballer.x+(dx >>> 16)),s16(footballer.y+(dy >>> 16))
		turn(footballer,footballer.target)
		footballer.moving=true
		if ((footballer.home_x-footballer.x+0x30)&65535)<0x60 then footballer.approach=false end
	else
		footballer.x=footballer.home_x
		footballer.target=geometry.polar((ball.x >>> 16)-footballer.x,(ball.y >>> 16)-footballer.y)
		turn(footballer,footballer.target)
		footballer.moving=false;ready(footballer)
	end
end

-- bdfe returns candidate coordinates; an action can still discard them.
local run<const> = function(footballer)
	local dx<const>,dy<const> = geometry.vector(footballer.target,(footballer.has_ball and footballer.dribble or footballer.walk)+footballer.boost)
	footballer.command=cpu_keys[footballer.target>>5];turn(footballer,footballer.target)
	return s16(footballer.x+(dx >>> 16)),s16(footballer.y+(dy >>> 16))
end

local animate<const> = function(footballer,match)
	if footballer.action~=0 or footballer.idle~=0 then return end
	if footballer.stride==field_kit.ready then
		if footballer.visible then
			footballer.side_gait=footballer.side_gait+((footballer.walk+footballer.boost)>>3)
			if footballer.side_gait>=0x30 then footballer.side_gait=0 end
		end
		footballer.gait=0
		return
	end
	if footballer.moving then
		if not footballer.visible then return end
		footballer.gait=footballer.gait+((footballer.walk+footballer.boost)>>3)
		if footballer.gait>=((footballer.stride==field_kit.shadow_forward or footballer.stride==field_kit.shadow_backward) and 0x28 or 0x50) then footballer.gait=0 end
		if footballer.has_ball then
			local phase<const> = footballer.gait&0x78 -- c794..c7be, one shared alternating latch
			if (phase==0 or phase==0x28) and phase~=match.foot_sound_phase then
				match.foot_sound_phase=phase;sound.play(phase==0 and 0x16 or 0x17)
			end
		end
	else
		footballer.gait=1
		-- BC00: resting depends on position and the field clock; no RNG draw.
		if footballer.stamina<=48 and not footballer.footwork.active_frame_work and match:has_tag('live_play') then
			local phase<const> = (((match.field_clock+match.tick)<<4)+footballer.y)~footballer.x
			if (footballer.control or footballer.distance>=0x500) and phase&0x1ff0==0 then
				footballer.state_machines:dispatch('catch_breath')
			elseif footballer.stamina==0 then
				footballer.idle=phase&0x200==0 and field_kit.exhausted or field_kit.exhausted_alt
			end
		end
	end
end
local stand<const> = function(footballer,oct)
	footballer.graphic=field_kit.standing+oct
	footballer.layer2,footballer.layer3=0,0
end

-- The F3 actor submits its composites before the next task can change
-- possession or facing. Keep that draw, not a reconstruction after the hit.
local publish<const> = function(footballer)
	local oct<const> = ((footballer.facing+16)&255)>>5
	footballer.layer2=0;footballer.layer3=0
	if footballer.kick_graphic~=0 then footballer.graphic=footballer.kick_graphic
	elseif footballer.turn_graphic~=0 then footballer.graphic=footballer.turn_graphic
	elseif footballer.action~=0 then footballer.graphic=footballer.action+(footballer.pose_stride==8 and oct or (footballer.pose_stride==4 and oct>>1 or 0))
	elseif footballer.moving then
		local base<const> = footballer.stride~=0 and footballer.stride or (footballer.has_ball and field_kit.dribble or field_kit.run)
		local gait<const> = base==field_kit.ready and footballer.side_gait or footballer.gait
		footballer.graphic=base+(gait&0x78)+oct
		if footballer.overlay~=0 then footballer.layer2=footballer.overlay+oct end
	elseif footballer.idle~=0 then footballer.graphic=footballer.idle+oct
	else stand(footballer,oct) end
end
-- Set-piece runs keep fractional positions; open-play input moves in words.
local run_to_mark<const> = function(footballer,x,y,speed)
	if not geometry.approach_mark(footballer,x,y,speed) then return false end
	footballer.moving=true
	footballer.stride=field_kit.run
	return true
end
local face_restart<const> = function(footballer,heading)
	local facing<const> = geometry.turn_toward(footballer.facing,heading)
	if facing==footballer.facing then footballer.facing=heading;return false end
	footballer.facing=facing
	stand(footballer,((facing+16)&255)>>5)
	return true
end
return {
	run_to_mark=run_to_mark,face_restart=face_restart,
	turn=turn,move=move,run=run,ready=ready,approach=approach,
	animate=animate,publish=publish,stand=stand,
}
