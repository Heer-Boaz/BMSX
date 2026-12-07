local sound<const> = require('game/sound')
local geometry<const> = require('game/geometry')
local s16<const> = require('game/words').signed16

-- Word deltas and quarter-speed diagonals at bcf4. Indexed by the F3's
-- active-low UDLR nibble; incompatible opposite pairs dispatch to bd64.
rodata directions: u16[] = {65535,65535,65535,65535,65535,160,96,128,65535,224,32,0,65535,192,64,65534}
-- be50: the CPU writes the simulated joystick before it yields.
rodata cpu_keys: u8[] = {59,58,62,54,55,53,61,57}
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

local new<const> = function(team,side,slot)
	local rows<const>: *u16 = team.formation
	local idx<const> = slot*3
	-- dc54 selects the ROM starting eleven, mirroring the X word for team 2.
	local x<const> = s16(side==0 and rows[idx+1] or -rows[idx+1])
	local footballer<const> = {slot=slot,last_port=0,goals=0,fouls=0,face=0,role=rows[idx],lanes=team.lanes+12*rows[idx],receivers=team.receivers+8*rows[idx],
		attack_bonus=team.attack,defend_bonus=team.defend,side=side,x=x,y=rows[idx+2],z=0,home_x=x,home_y=rows[idx+2],
		facing=0,target=0,walk=team.walk,dribble=team.dribble,challenge_skill=team.challenge,boost=0,has_ball=false,held_ticks=0,new_turn=true,receiver=nil,last_receiver=-1,play=0,aerial=0,place=0,pose_stride=8,kick_graphic=0,
		plain=0,gait=0,side_gait=0,idle=0,stride=0,overlay=0,graphic=0x633,layer2=0,layer3=0,moving=false,action=0,pose_pc=0,pose_wait=0,kit=side,approach=false,
		bearing=0,distance=0,scan_left=1,work_dist=0xff000000,mark_dist=0xff000000,
		work_mark=nil,mark=nil,lane=0,aim_x=0,aim_y=0,turn_sign=0,last_face=0,
		command=63,last_command=63,turn_graphic=0,turn_hold=0,pivot_left=0,pivot_frames=0,pivot_base=0,pivot_face=0,turn_command=0,task=0,remaining=0,switch_wait=0,pursuing=false,defending=false,slide_speed=0,sliding=false,reaction=false,hit_step=0,hit_flags=0,hit_speed=0,hit_dz=0,hit_heading=0,draw_z=0,attacker=nil}
	-- 9d2c..9d7e: the players nearest the spot walk in, not a loaded frame.
	if x>=0 and x<0x600 then footballer.x=x+0x600;footballer.target=128;footballer.approach=true
	elseif x<0 and x > -0x600 then footballer.x=x-0x600;footballer.target=0;footballer.approach=true end
	return footballer
end

-- bc60: seven entry frames aim at the ball before the ready stance.
-- Movement and the sidestep keep distinct ROM animation cursors.
local ready<const> = function(footballer)
	if footballer.gait~=0 then footballer.gait=0;footballer.side_gait=0 end
	if footballer.side_gait<7 then footballer.side_gait=footballer.side_gait+1;footballer.idle=0x62b
	else footballer.idle=0x633 end
end

local approach<const> = function(footballer,ball)
	if footballer.approach then
		local dx<const>,dy<const> = geometry.vector(footballer.target,footballer.walk)
		footballer.x,footballer.y=s16(footballer.x+dx//65536),s16(footballer.y+dy//65536)
		turn(footballer,footballer.target)
		footballer.moving=true
		if ((footballer.home_x-footballer.x+0x30)&65535)<0x60 then footballer.approach=false end
	else
		footballer.x=footballer.home_x
		footballer.target=geometry.polar((ball.x//65536)-footballer.x,(ball.y//65536)-footballer.y)
		turn(footballer,footballer.target)
		footballer.moving=false;ready(footballer)
	end
end

-- bdfe returns candidate coordinates; an action can still discard them.
local run<const> = function(footballer)
	local dx<const>,dy<const> = geometry.vector(footballer.target,(footballer.has_ball and footballer.dribble or footballer.walk)+footballer.boost)
	footballer.command=cpu_keys[footballer.target>>5];turn(footballer,footballer.target)
	return s16(footballer.x+dx//65536),s16(footballer.y+dy//65536)
end

local animate<const> = function(match,footballer)
	if footballer.action~=0 or footballer.idle~=0 then return end
	if footballer.stride==0x633 then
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
		if footballer.gait>=((footballer.stride==0x281 or footballer.stride==0x259) and 0x28 or 0x50) then footballer.gait=0 end
		if footballer.has_ball then
			local phase<const> = footballer.gait&0x78 -- c794..c7be, one shared alternating latch
			if (phase==0 or phase==0x28) and phase~=match.foot_sound_phase then
				match.foot_sound_phase=phase;sound.play(phase==0 and 0x16 or 0x17)
			end
		end
	else footballer.gait=1 end
end
-- c6ce publishes three composites for a stationary field player.
local stand<const> = function(footballer,oct)
	footballer.graphic=0xb1+oct;footballer.layer2=0xa9+oct;footballer.layer3=0xa1+oct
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
		local base<const> = footballer.stride~=0 and footballer.stride or (footballer.has_ball and 0x109 or 0xb9)
		local gait<const> = base==0x633 and footballer.side_gait or footballer.gait
		footballer.graphic=base+(gait&0x78)+oct
		if footballer.overlay~=0 then footballer.layer2=footballer.overlay+oct end
	elseif footballer.idle~=0 then footballer.graphic=footballer.idle+oct
	else stand(footballer,oct) end
end
return {new=new,directions=directions,approach=approach,move=move,run=run,turn=turn,animate=animate,publish=publish,ready=ready,stand=stand}
