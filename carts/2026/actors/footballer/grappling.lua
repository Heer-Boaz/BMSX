local reaction<const> = require('actors/footballer/hit_reactions')
local moves<const> = require('content/grapples')
local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
local opponents<const> = require('game/relations')
local signed16<const> = require('game/words').signed16
local sound<const> = require('game/sound')

-- B490 checks the proposed foot position before the move is committed.
local try_throw<const> = function(self,proposed_x)
	local opponent<const> = self.mark
	if not opponents.available(opponent) then return false end
	local facing<const> = (self.target+64)&128
	self.target,self.facing=facing,facing
	if (proposed_x<=opponent.x)~=(facing==0) then return false end
	return self.state_machines:dispatch('standing_throw',opponent)
end

local grip<const> = function(self,opponent)
	local match<const> = self.scene.members.match
	match.ball:drop(match.owner,opponent)
	reaction.interrupt(opponent,self)
	self.pursuing=false
	self.gripped,opponent.held_by=opponent,self
end

local take_hold<const> = function(self,_,opponent)
	grip(self,opponent)
	return self.facing==0 and '/hold_east' or '/hold_west'
end

local release<const> = function(self,effect)
	local opponent<const> = self.gripped
	self.gripped,opponent.held_by=nil,nil
	opponent.x,opponent.y,opponent.facing=self.x,self.y,self.facing
	-- A lower slot has already played; a higher slot can react this tick.
	opponent.hit_flags=effect
end

local publish_pair<const> = function(self,pose)
	self.kick_graphic,self.pair_graphic=pose.holder,pose.opponent
end

local slide<const> = function(self)
	local speed<const> = self.grip_speed
	self.air_x=signed16(self.air_x+(self.facing==0 and speed or -speed))
	self.grip_speed=math.max(0,speed-moves.lunge_braking)
end

-- B566 samples contact AFTER showing the reach, including its final frame.
local catch_opponent<const> = function(self,match)
	local tick<const> = self.timelines:get('contact'):value()
	if not self.duel.frames[tick+1].can_grab then return false end
	local reach<const> = self.facing==0 and moves.grab_reach or -moves.grab_reach
	local opponent<const> = opponents.opponent_at(match,self,self.air_x+reach,self.y)
	if not opponent then return false end
	return self.state_machines:dispatch('grip',opponent)
end

local carry<const> = function(self,_,opponent)
	self.x=self.air_x
	grip(self,opponent)
	self.grip_speed=opponent.command&15==15 and 0 or moves.lunge_speed
	return self.facing==0 and '/carry_east' or '/carry_west'
end

local begin_reach<const> = function(self)
	self.air_x,self.grip_speed=self.x,moves.lunge_speed
end

local finish_reach<const> = function(self)
	self.x,self.air_x=self.air_x,nil
	if self.gripped then release(self,contact.shoved) end
	return '/lunge_recovery'
end

local cancel<const> = function(self)
	local opponent<const> = self.gripped
	if opponent then
		self.gripped,opponent.held_by=nil,nil
		opponent.reaction,opponent.attacker=false,nil
	end
	self.air_x=nil
	return '/ready'
end

local add_states<const> = function(states)
	for side,move in pairs({east=moves.east,west=moves.west}) do
		local hold<const>,follow<const> = 'hold_'..side,'follow_'..side
		local follow_path<const> = '/'..follow
		local reach<const>,carrying<const> = 'reach_'..side,'carry_'..side
		states[hold]={
			poses=move.throw.paired, apply=publish_pair, on={cancel_grip=cancel},
			finished=function(self)
				sound.play(cues.grapple_impact)
				release(self,contact.thrown)
				return follow_path
			end,
		}
		states[follow]={
			poses=move.throw.follow_through, apply=publish_pair, finished='/ready',
		}
		states[reach]={
			poses=move.lunge.reach, apply=publish_pair, enter=begin_reach, motion=slide,
			before=catch_opponent, on={grip=carry,cancel_grip=cancel}, finished=finish_reach,
		}
		states[carrying]={
			poses=move.lunge.carry, apply=publish_pair, motion=slide,
			on={cancel_grip=cancel}, finished=finish_reach,
		}
	end
	states.lunge_recovery={
		poses={{hold=moves.lunge_recovery_ticks,value={east=moves.east.lunge.recovery,west=moves.west.lunge.recovery}}},
		apply=function(self,pose)
			self.kick_graphic=self.facing==0 and pose.east or pose.west
			self.pair_graphic=nil
		end,
		finished='/ready',
	}
end

return {add_states=add_states,try_throw=try_throw,take_hold=take_hold}
