local ball_flags<const> = require('rules/ball_flags')
local field_kit<const> = require('content/footballer_poses')
local committed<const> = require('game/relations').committed
local contact<const> = require('rules/contact')
local sound<const> = require('game/sound')
local reaction<const> = require('actors/footballer/hit_reactions')
local geo<const> = require('game/geometry')
local moves<const> = require('content/contact_poses')
local s16<const> = require('game/words').signed16

-- a2a8, a722, a9d2, acbc: a close opponent changes the *boot* as
-- well as the pose. Use the proposed step before committing it.
-- a780 is the four-cell heel turn. a7a0 is also called directly by CPU
-- passes/shots, including a half-turn, with the joystick released.
local pivot<const> = function(challenger,before,heel)
	challenger.pivot_face=challenger.target;challenger.facing=challenger.target
	if heel then challenger.pivot_base=0x251;challenger.pivot_frames=4;challenger.pivot_hold=1
	else challenger.pivot_base=((before-challenger.target)&255)<128 and 0x219 or 0x229;challenger.pivot_frames=1;challenger.pivot_hold=4 end
	challenger.pivot_left=challenger.pivot_hold+1
	challenger.turn_graphic=challenger.pivot_base-8*challenger.pivot_frames+(((challenger.facing+16)&255)>>5)
end
local carry<const> = function(match,challenger,x,y,before)
	local mark<const> = challenger.mark
	challenger.x,challenger.y=x,y
	local delta<const> = (before-challenger.target+16)&0xe0
	if challenger.mark_dist>=0x40000 and delta>32 and delta<224 then
		-- a780/a7a0: the new stick octant is published immediately,
		-- but the dribble task has not returned during the pivot.
		pivot(challenger,before,delta==128)
		return
	end
	if challenger.mark_dist<0x40000 and (x>mark.x)==(challenger.side==0) then
		local aim<const> = geo.polar(mark.x-x,mark.y-y)
		if challenger.mark_dist<0x9000 then
			challenger.stride=0x1c1
			challenger.side_gait=challenger.side_gait+1
			if challenger.side_gait>=24 then challenger.side_gait=0 end
			challenger.overlay=(((aim-challenger.facing)&128)==0 and 0x191 or 0x1a9)+(challenger.side_gait&0x18)
			return
		elseif ((aim-challenger.target+16)&0xe0)~=128 then
			match.ball.radius,match.ball.inner=12,8
			challenger.facing=aim;challenger.stride=((aim-challenger.target)&128)==0 and field_kit.shadow_forward or field_kit.shadow_backward
			return
		end
	end
	match.ball.radius,match.ball.inner=0xe0,0x58
end

local pivot_step<const> = function(challenger)
	challenger.pivot_left=challenger.pivot_left-1
	if challenger.command&48~=48 then challenger.pivot_left=0;challenger.turn_graphic=0;return false end
	local x<const>,y<const> = challenger:step_for_input(challenger.command&15)
	challenger.facing=challenger.pivot_face
	if challenger.target~=challenger.pivot_face then challenger.pivot_left=0;challenger.turn_graphic=0;return false end
	if challenger.pivot_left==0 then
		if challenger.pivot_frames==0 then challenger.turn_graphic=0;return false end
		challenger.pivot_frames=challenger.pivot_frames-1;challenger.pivot_left=challenger.pivot_hold+1
		challenger.turn_graphic=challenger.pivot_base-8*challenger.pivot_frames+(((challenger.facing+16)&255)>>5)
	end
	challenger.x,challenger.y=x,y
	return true
end

-- a494 / aa2c: the chaser continues his old step, then turns directly
-- towards the marked carrier. This new heading steers the *next* step.
local shadow<const> = function(challenger,x,y)
	challenger.x,challenger.y=x,y
	if challenger.mark_dist>=0x40000 or not challenger.mark.has_ball then return end
	local other<const> = challenger.mark
	if ((other.facing+16)~(challenger.facing+16))&0xe0==0 then return end
	local h<const> = geo.polar(other.x-x,other.y-y)
	if ((h-challenger.target+32)&0xc0)~=128 then
		challenger.facing,challenger.target=h,h;challenger.stride=field_kit.ready
	elseif challenger.facing~=challenger.target then
		challenger.turn_graphic=0x663+(((challenger.facing+16)&255)>>5)
		challenger.facing=challenger.target;challenger.turn_command=challenger.command;challenger.turn_hold=4
	end
end

-- aa92..aaec: slide the feet while looking back. Read the joystick
-- on *resume*; the final changed input moves first, then exits the pose.
local turn_step<const> = function(challenger)
	challenger.x,challenger.y=challenger:step_for_input(challenger.command&15)
	if challenger.command~=challenger.turn_command then challenger.turn_graphic=0;return false end
	if challenger.turn_hold==0 then
		challenger.turn_graphic=challenger.turn_graphic+8
		if challenger.turn_graphic>=0x68b then challenger.turn_graphic=0;return false end
		challenger.turn_hold=4
	else challenger.turn_hold=challenger.turn_hold-1 end
	return true
end

-- B352 issues the first slide sample and moves the feet immediately.
local begin_slide<const> = function(self)
	sound.play(0x18)
	self.z,self.facing=1,self.target
	self.remaining,self.pursuing=0,false
	self.slide_speed=self.captain and 124 or 94
end

local drift<const> = function(self)
	local dx<const>,dy<const> = geo.vector(self.facing,self.slide_speed)
	self.x=s16(self.x+dx//0x20000)
	self.y=s16(self.y+dy//0x20000)
	self.slide_speed=math.max(0,self.slide_speed-4)
end

-- CD46 checks the previous sample, including the last one. Only the
-- carrier can lose possession, even if another player is closer.
local tackle<const> = function(self,match)
	local other<const> = match.owner
	if not other or not other.has_ball or other.side==self.side or other.is_goalkeeper or committed(other) then return end
	local dx<const>,dy<const> = geo.vector(self.facing,64)
	if ((self.x+dx//0x20000-other.x+128)&65535)>=256 or ((self.y+dy//0x20000-other.y+128)&65535)>=256 then return end
	reaction.hit(other,self,self.captain and (contact.keep_facing|contact.captain_sweep) or contact.knockdown)
	other.has_ball,self.has_ball,match.owner=false,true,self
	match.history=((match.history<<1)|1)&65535
	self.new_turn=true
	local ball<const> = match.ball
	ball.flags=(ball.flags&0x37fe)|ball_flags.held|(self.side<<14)|self.side
	sound.play(0x3a)
end

local add_states<const> = function(states)
	states.slide={
		poses=moves.slide, enter=begin_slide, before=tackle, motion=drift, interruptible=true,
		finished=function(self) return self.has_ball and '/slide_rise' or '/slide_miss' end,
	}
	states.slide_miss={
		poses=moves.slide_miss, motion=drift, interruptible=true, finished='/slide_rise',
	}
	states.slide_rise={
		poses=moves.slide_rise, motion=drift, interruptible=true,
		finished=function(self)
			self.z,self.action,self.task=0,0,0
			return '/ready'
		end,
	}
end

return {pivot=pivot,pivot_step=pivot_step,carry=carry,shadow=shadow,turn_step=turn_step,add_states=add_states}
