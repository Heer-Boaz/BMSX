local sound<const> = require('game/sound')
local player<const> = require('game/player')
local geo<const> = require('game/geometry')
local poses<const> = require('game/poses')
local slide_program<const>: *u16 = poses.program+38
local s16<const> = require('game/words').signed16

-- a2a8, a722, a9d2, acbc: a close opponent changes the *boot* as
-- well as the pose. Use the proposed step before committing it.
-- a780 is the four-cell heel turn. a7a0 is also called directly by CPU
-- passes/shots, including a half-turn, with the joystick released.
local pivot<const> = function(a,before,heel)
	a.pivot_face=a.target;a.facing=a.target
	if heel then a.pivot_base=0x251;a.pivot_frames=4;a.pivot_hold=1
	else a.pivot_base=((before-a.target)&255)<128 and 0x219 or 0x229;a.pivot_frames=1;a.pivot_hold=4 end
	a.pivot_left=a.pivot_hold+1
	a.turn_graphic=a.pivot_base-8*a.pivot_frames+(((a.facing+16)&255)>>5)
end
local carry<const> = function(m,a,x,y,before)
	local mark<const> = a.mark
	a.x,a.y=x,y
	local delta<const> = (before-a.target+16)&0xe0
	if a.mark_dist>=0x40000 and delta>32 and delta<224 then
		-- a780/a7a0: the new stick octant is published immediately,
		-- but the dribble task has not returned during the pivot.
		pivot(a,before,delta==128)
		return
	end
	if a.mark_dist<0x40000 and (x>mark.x)==(a.side==0) then
		local aim<const> = geo.polar(mark.x-x,mark.y-y)
		if a.mark_dist<0x9000 then
			a.stride=0x1c1
			a.side_gait=a.side_gait+1
			if a.side_gait>=24 then a.side_gait=0 end
			a.overlay=(((aim-a.facing)&128)==0 and 0x191 or 0x1a9)+(a.side_gait&0x18)
			return
		elseif ((aim-a.target+16)&0xe0)~=128 then
			m.ball.radius,m.ball.inner=12,8
			a.facing=aim;a.stride=((aim-a.target)&128)==0 and 0x281 or 0x259
			return
		end
	end
	m.ball.radius,m.ball.inner=0xe0,0x58
end

local pivot_step<const> = function(a)
	a.pivot_left=a.pivot_left-1
	if a.command&48~=48 then a.pivot_left=0;a.turn_graphic=0;return false end
	local x<const>,y<const> = player.move(a,a.command&15)
	a.facing=a.pivot_face
	if a.target~=a.pivot_face then a.pivot_left=0;a.turn_graphic=0;return false end
	if a.pivot_left==0 then
		if a.pivot_frames==0 then a.turn_graphic=0;return false end
		a.pivot_frames=a.pivot_frames-1;a.pivot_left=a.pivot_hold+1
		a.turn_graphic=a.pivot_base-8*a.pivot_frames+(((a.facing+16)&255)>>5)
	end
	a.x,a.y=x,y
	return true
end

-- a494 / aa2c: the chaser continues his old step, then turns directly
-- towards the marked carrier. This new heading steers the *next* step.
local shadow<const> = function(a,x,y)
	a.x,a.y=x,y
	if a.mark_dist>=0x40000 or not a.mark.has_ball then return end
	local other<const> = a.mark
	if ((other.facing+16)~(a.facing+16))&0xe0==0 then return end
	local h<const> = geo.polar(other.x-x,other.y-y)
	if ((h-a.target+32)&0xc0)~=128 then
		a.facing,a.target=h,h;a.stride=0x633
	elseif a.facing~=a.target then
		a.turn_graphic=0x663+(((a.facing+16)&255)>>5)
		a.facing=a.target;a.turn_command=a.command;a.turn_hold=4
	end
end

-- aa92..aaec: slide the feet while looking back. Read the joystick
-- on *resume*; the final changed input moves first, then exits the pose.
local turn_step<const> = function(a)
	a.x,a.y=player.move(a,a.command&15)
	if a.command~=a.turn_command then a.turn_graphic=0;return false end
	if a.turn_hold==0 then
		a.turn_graphic=a.turn_graphic+8
		if a.turn_graphic>=0x68b then a.turn_graphic=0;return false end
		a.turn_hold=4
	else a.turn_hold=a.turn_hold-1 end
	return true
end

-- b352/cd46: a pose containing bit 15 probes *after* yielding. In
-- particular there is no hit on the first frame of the sliding pose.
local slide<const> = function(a)
	sound.play(0x18) -- b360, at the beginning of the slide, not its hit
	a.sliding=true;a.z=1;a.facing=a.target;a.remaining=0;a.pursuing=false
	a.slide_speed=a.captain and 124 or 94
	a.pose_pc=0;a.pose_wait=slide_program[0];a.action=slide_program[1]&0x7fff
end
local drift<const> = function(a)
	local dx<const>,dy<const> = geo.vector(a.facing,a.slide_speed)
	a.x=s16(a.x+dx//0x20000);a.y=s16(a.y+dy//0x20000)
	a.slide_speed=math.max(0,a.slide_speed-4)
end
local resume<const> = function(m,a)
	local pc=a.pose_pc
	if slide_program[pc+1]&0x8000~=0 then
		-- 7692/770e scans positive opposing records holding the ball.
		-- Exactly one actor can satisfy that invariant.
		local other<const> = m.owner
		if other and other.has_ball and other.side~=a.side and other.slot~=10 and not other.reaction and not other.duel then
			local dx<const>,dy<const> = geo.vector(a.facing,64)
			if ((a.x+dx//0x20000-other.x+128)&65535)<256 and ((a.y+dy//0x20000-other.y+128)&65535)<256 then
				if not a.captain then other.facing=(a.facing+128)&255;other.target=other.facing end
				other.hit_flags=a.captain and 5 or 8;other.hit_step=0;other.attacker=a
				other.reaction=true;other.action=0;other.turn_graphic=0;other.task=0;other.remaining=0
				other.has_ball=false;a.has_ball=true;m.owner=a
				m.history=((m.history<<1)|1)&65535;a.new_turn=true
				local b<const> = m.ball
				b.flags=(b.flags&0x37fe)|0x8000|(a.side<<14)|a.side
			end
		end
	end
	if a.pose_wait==0 then
		pc=pc+2
		if slide_program[pc]==65535 then
			if pc~=6 then
				a.sliding=false;a.z=0;a.action=0;a.task=0
				return false
			end
			pc=a.has_ball and 9 or 7
		end
		a.pose_pc=pc;a.action=slide_program[pc+1]&0x7fff;a.pose_wait=slide_program[pc]
	else a.pose_wait=a.pose_wait-1 end
	drift(a)
	return true
end

return {pivot=pivot,pivot_step=pivot_step,carry=carry,shadow=shadow,turn_step=turn_step,slide=slide,drift=drift,resume=resume}
