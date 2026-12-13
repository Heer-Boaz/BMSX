local grapples<const> = require('content/grapples')
local moves<const> = require('content/contact_poses')
local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16

-- A counter-tackle can interrupt the slide that just won possession.
-- That action never resumes, even when it had not issued its first pose.
local interrupt<const> = function(self,challenger)
	self.attacker,self.reaction=challenger,true
	if self.duel then self.state_machines:dispatch('interrupted') end
	self.aerial=0;self.pivot_left=0;self.turn_graphic=0
	self.play=0;self.task=0;self.remaining=0;self.action=0
	self.kick_graphic=0;self.pose_stride=8;self.draw_z=0
end

local hit<const> = function(self,challenger,effect)
	interrupt(self,challenger)
	if effect&contact.keep_facing==0 then
		self.facing=(challenger.facing+128)&255
		self.target=self.facing
	end
	self.hit_flags=effect&contact.kind_mask
end

-- The effect is pending until the victim's own slot. In particular a
-- captain's sweep compares headings here, not on the attacker's turn.
local react<const> = function(self)
	local match<const> = self.scene.members.match
	local effect<const> = self.hit_flags
	if effect==contact.captain_sweep then
		sound.play(cues.sweep)
		self.face='hit'
		local heading<const> = self.attacker.facing
		self.hit_heading=heading
		if (self.facing-heading+64)&128~=0 then
			self.facing,self.hit_speed=(heading+128)&255,48
			return '/sweep_air'
		end
		self.facing,self.hit_speed=heading,112
		return '/sweep_skid'
	end
	if effect==contact.knockdown then
		match.ball:drop(match.owner,self)
		sound.play(cues.body_hit)
		self.face='knockdown'
		return '/knockdown'
	end
	sound.play(cues.body_hit)
	self.face='hit'
	if effect==contact.knock_back then
		match.ball:drop(match.owner,self)
		self.facing=(self.target+64)&128
		self.target=self.facing
		self.hit_direction=self.facing==0 and -1 or 1
		return '/knocked_back'
	end

	-- Both releases are judged before the first displacement.
	match.referee:judge_contact(match,self.attacker,self)
	local direction<const> = self.facing==0 and 1 or -1
	self.hit_direction=direction
	if effect==contact.shoved then
		self.x=s16(self.x+direction*96)
		return '/stagger'
	end
	self.release_y=self.y
	return direction>0 and '/thrown_east' or '/thrown_west'
end

local recover<const> = function(self)
	if self.hit_flags==contact.shoved then
		self.hit_flags=0
	else
		self.pursuing=false
	end
	self.action,self.reaction,self.face=0,false,'idle'
	self.target,self.z=self.facing,0
	return '/ready'
end

local sweep_step<const> = function(self)
	local dx<const>,dy<const> = geo.vector(self.hit_heading,self.hit_speed)
	self.x=s16(self.x+dx//0x20000)
	self.y=s16(self.y+dy//0x20000)
end

local skid<const> = function(self)
	sweep_step(self)
	self.hit_speed=math.max(0,self.hit_speed-4)
end

-- Only the projection moves before landing. The last horizontal increment
-- belongs to the landing turn, which has no flight sample of its own.
local thrown<const> = function(self,pose,tick)
	self.air_x=self.x+self.hit_direction*(128+8*(tick+1))
	self.kick_graphic=pose
end

local knocked_back<const> = function(self,pose,tick)
	local sign<const> = self.hit_direction
	self.air_x=s16(self.x+sign*32*(tick+1))
	self.kick_graphic=pose+(sign<0 and 8 or 0)
end

local land<const> = function(self)
	local match<const> = self.scene.members.match
	if self.hit_flags==contact.thrown then
		sound.play(cues.body_lands) -- CA78 precedes the separate C51A cue
		self.x=self.air_x+self.hit_direction*(8+128)
		self.y,self.facing=self.release_y,self.facing~128
	else
		self.x=s16(self.air_x+self.hit_direction*32)
	end
	sound.play(cues.body_lands)
	self.air_x,self.draw_z=nil,0
	match.referee:judge_contact(match,self.attacker,self)
	return '/prone'
end

local add_states<const> = function(states)
	states.knockdown={
		poses=moves.knockdown, finished='/get_up',
	}
	states.get_up={
		poses=moves.get_up, finished=recover,
	}
	states.sweep_air={
		poses=moves.sweep_air, arc=moves.leap_arc, motion=sweep_step,
		finished='/sweep_landed',
	}
	states.sweep_landed={
		poses=moves.sweep_landed, motion=skid,
		enter=function(self) self.draw_z=0 end, finished='/skid_recovery',
	}
	states.sweep_skid={
		poses=moves.sweep_skid, motion=skid, finished='/skid_recovery',
	}
	states.skid_recovery={
		poses=moves.skid_recovery, finished=recover,
	}
	states.stagger={
		poses={{hold=grapples.shove_stagger_ticks,value={east=grapples.east.lunge.shoved,west=grapples.west.lunge.shoved}}},
		apply=function(self,pose) self.kick_graphic=self.hit_direction>0 and pose.east or pose.west end,
		finished=function(self)
			self.x=s16(self.x+self.hit_direction*128)
			self.kick_graphic=0
			return '/get_up'
		end,
	}
	states.thrown_east={
		poses=grapples.east.throw.airborne, arc=moves.throw_arc, apply=thrown, finished=land,
	}
	states.thrown_west={
		poses=grapples.west.throw.airborne, arc=moves.throw_arc, apply=thrown, finished=land,
	}
	states.knocked_back={
		poses=moves.knocked_back, arc=moves.knock_arc, apply=knocked_back, finished=land,
	}
	local rise<const> = {{hold=moves.prone_ticks,value=0}}
	for i=1,moves.rise_frames do rise[i+1]={hold=moves.rise_ticks,value=i} end
	states.prone={
		poses=rise,
		apply=function(self,offset)
			self.kick_graphic=(self.hit_direction>0 and moves.knocked_down_east or moves.knocked_down_west)+offset
		end,
		finished=function(self)
			self.reaction,self.target=false,self.facing
			self.task,self.play,self.remaining=0,0,0
			self.face,self.z,self.hit_flags='idle',0,0
			return '/ready'
		end,
	}
end

return {interrupt=interrupt,hit=hit,react=react,add_states=add_states}
