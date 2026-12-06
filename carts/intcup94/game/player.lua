local sound<const> = require('game/sound')
local geometry<const> = require('game/geometry')
local s16<const> = require('game/words').signed16

-- Word deltas and quarter-speed diagonals at bcf4. Indexed by the F3's
-- active-low UDLR nibble; incompatible opposite pairs dispatch to bd64.
rodata directions: u16[] = {65535,65535,65535,65535,65535,160,96,128,65535,224,32,0,65535,192,64,65534}
-- be50: the CPU writes the simulated joystick before it yields.
rodata cpu_keys: u8[] = {59,58,62,54,55,53,61,57}
local turn<const> = function(a,heading)
	local target<const> = heading & 0xf8
	local old<const> = a.facing
	if target==old then return end
	local d<const> = (target-old)&65535
	if (target<old and s16(d) < -128) or (target>=old and d<128) then a.facing=(old+8)&0xf8
	else a.facing=(old-8)&0xf8 end
end

-- bcf4 operates on D2/D3. The caller either stores that position or
-- dispatches a kick using the still-uncommitted words.
local move<const> = function(a,nibble)
	local h<const> = s16(directions[nibble])
	local x,y=a.x,a.y
	if h == -1 then return x,y,false end
	if h == -2 then
		if a.target~=a.facing then
			y=math.max(0,math.min(0x1c00,y));turn(a,a.target)
		end
		return x,y,false
	end
	local speed=(a.has_ball and a.dribble or a.walk)+a.boost
	if h&32~=0 then speed=speed-((speed & 65535)>>2) end
	if h>64 and h<192 then x=s16(x-speed) elseif h<64 or h>192 then x=s16(x+speed) end
	if h>0 and h<128 then y=s16(y+speed) elseif h>128 then y=s16(y-speed) end
	a.target=h;turn(a,h)
	return x,math.max(0,math.min(0x1c00,y)),true
end

local new<const> = function(team,side,slot)
	local rows<const>: *u16 = team.formation
	local idx<const> = slot*3
	-- dc54 selects the ROM starting eleven, mirroring the X word for team 2.
	local x<const> = s16(side==0 and rows[idx+1] or -rows[idx+1])
	local a<const> = {slot=slot,goals=0,fouls=0,face=0,role=rows[idx],lanes=team.lanes+12*rows[idx],receivers=team.receivers+8*rows[idx],
		attack_bonus=team.attack,defend_bonus=team.defend,side=side,x=x,y=rows[idx+2],z=0,home_x=x,home_y=rows[idx+2],
		facing=0,target=0,walk=team.walk,dribble=team.dribble,challenge_skill=team.challenge,captain=side==0 and slot==0,boost=0,has_ball=false,held_ticks=0,new_turn=true,receiver=nil,last_receiver=-1,play=0,aerial=0,place=0,pose_stride=8,kick_graphic=0,
		plain=0,gait=0,side_gait=0,idle=0,stride=0,overlay=0,graphic=0x633,layer2=0,layer3=0,moving=false,action=0,pose_pc=0,pose_wait=0,kit=side,approach=false,
		bearing=0,distance=0,scan_left=1,work_dist=0xff000000,mark_dist=0xff000000,
		work_mark=nil,mark=nil,lane=0,aim_x=0,aim_y=0,turn_sign=0,last_face=0,
		command=63,last_command=63,turn_graphic=0,turn_hold=0,pivot_left=0,pivot_frames=0,pivot_base=0,pivot_face=0,turn_command=0,task=0,remaining=0,switch_wait=0,pursuing=false,defending=false,slide_speed=0,sliding=false,reaction=false,hit_step=0,hit_flags=0,hit_speed=0,hit_dz=0,hit_heading=0,draw_z=0,attacker=nil}
	-- 9d2c..9d7e: the players nearest the spot walk in, not a loaded frame.
	if x>=0 and x<0x600 then a.x=x+0x600;a.target=128;a.approach=true
	elseif x<0 and x > -0x600 then a.x=x-0x600;a.target=0;a.approach=true end
	return a
end

-- bc60: seven entry frames aim at the ball before the ready stance.
-- Movement and the sidestep keep distinct ROM animation cursors.
local ready<const> = function(a)
	if a.gait~=0 then a.gait=0;a.side_gait=0 end
	if a.side_gait<7 then a.side_gait=a.side_gait+1;a.idle=0x62b
	else a.idle=0x633 end
end

local approach<const> = function(a,b)
	if a.approach then
		local dx<const>,dy<const> = geometry.vector(a.target,a.walk)
		a.x,a.y=s16(a.x+dx//65536),s16(a.y+dy//65536)
		turn(a,a.target)
		a.moving=true
		if ((a.home_x-a.x+0x30)&65535)<0x60 then a.approach=false end
	else
		a.x=a.home_x
		a.target=geometry.polar((b.x//65536)-a.x,(b.y//65536)-a.y)
		turn(a,a.target)
		a.moving=false;ready(a)
	end
end

-- bdfe returns candidate coordinates; an action can still discard them.
local run<const> = function(a)
	local dx<const>,dy<const> = geometry.vector(a.target,(a.has_ball and a.dribble or a.walk)+a.boost)
	a.command=cpu_keys[a.target>>5];turn(a,a.target)
	return s16(a.x+dx//65536),s16(a.y+dy//65536)
end

local animate<const> = function(m,a)
	if a.action~=0 or a.idle~=0 then return end
	if a.stride==0x633 then
		if a.visible then
			a.side_gait=a.side_gait+((a.walk+a.boost)>>3)
			if a.side_gait>=0x30 then a.side_gait=0 end
		end
		a.gait=0
		return
	end
	if a.moving then
		if not a.visible then return end
		a.gait=a.gait+((a.walk+a.boost)>>3)
		if a.gait>=((a.stride==0x281 or a.stride==0x259) and 0x28 or 0x50) then a.gait=0 end
		if a.has_ball then
			local phase<const> = a.gait&0x78 -- c794..c7be, one shared alternating latch
			if (phase==0 or phase==0x28) and phase~=m.foot_sound_phase then
				m.foot_sound_phase=phase;sound.play(phase==0 and 0x16 or 0x17)
			end
		end
	else a.gait=1 end
end
-- c6ce publishes three composites for a stationary field player.
local stand<const> = function(a,oct)
	a.graphic=0xb1+oct;a.layer2=0xa9+oct;a.layer3=0xa1+oct
end

-- The F3 actor submits its composites before the next task can change
-- possession or facing. Keep that draw, not a reconstruction after the hit.
local publish<const> = function(a)
	local oct<const> = ((a.facing+16)&255)>>5
	a.layer2=0;a.layer3=0
	if a.kick_graphic~=0 then a.graphic=a.kick_graphic
	elseif a.turn_graphic~=0 then a.graphic=a.turn_graphic
	elseif a.action~=0 then a.graphic=a.action+(a.pose_stride==8 and oct or (a.pose_stride==4 and oct>>1 or 0))
	elseif a.moving then
		local base<const> = a.stride~=0 and a.stride or (a.has_ball and 0x109 or 0xb9)
		local gait<const> = base==0x633 and a.side_gait or a.gait
		a.graphic=base+(gait&0x78)+oct
		if a.overlay~=0 then a.layer2=a.overlay+oct end
	elseif a.idle~=0 then a.graphic=a.idle+oct
	else stand(a,oct) end
end
return {new=new,directions=directions,approach=approach,move=move,run=run,turn=turn,animate=animate,publish=publish,ready=ready,stand=stand}
