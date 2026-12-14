local pose<const> = require('actors/footballer/contact_pose')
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
	return self.facing==0 and '/grapple/hold_east' or '/grapple/hold_west'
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

local slide<const> = function(self, frame)
	publish_pair(self, frame)
	local speed<const> = self.grip_speed
	self.air_x=signed16(self.air_x+(self.facing==0 and speed or -speed))
	self.grip_speed=math.max(0,speed-moves.lunge_braking)
end

-- B566 samples contact AFTER showing the reach, including its final frame.
local reach_step<const> = function(self)
	local channel<const> = self.timelines:get('contact')
	if channel.params.frames[channel:value() + 1].can_grab then
		local reach<const> = self.facing == 0 and moves.grab_reach or -moves.grab_reach
		local opponent<const> = opponents.opponent_at(self.scene.members.match, self, self.air_x + reach, self.y)
		if opponent then
			self.x = self.air_x
			grip(self, opponent)
			self.grip_speed = opponent.command & 15 == 15 and 0 or moves.lunge_speed
			return self.facing == 0 and '/grapple/carry_east' or '/grapple/carry_west'
		end
	end
	self.timelines:advance('contact')
end

local begin_reach<const> = function(self)
	self.air_x,self.grip_speed=self.x,moves.lunge_speed
end

local finish_reach<const> = function(self)
	self.x,self.air_x=self.air_x,nil
	if self.gripped then release(self,contact.shoved) end
	return '/grapple/lunge_recovery'
end

local cancel<const> = function(self)
	local opponent<const> = self.gripped
	if opponent then
		self.gripped,opponent.held_by=nil,nil
		opponent.attacker = nil
		opponent.duel:transition_to('/ready')
	end
	self.air_x=nil
	return '/ready'
end

local recover<const> = function(self, frame)
	self.kick_graphic = self.facing == 0 and frame.east or frame.west
	self.pair_graphic = nil
end

local states<const> = function(clip)
	local recovery<const> = {{ hold = moves.lunge_recovery_ticks,
		value = { east = moves.east.lunge.recovery, west = moves.west.lunge.recovery } }}
	local actions<const> = {
		lunge_recovery = {
			update = pose.advance,
			timelines = { contact = { play_options = clip(recovery, recover), on_finished = '/ready' } },
		},
	}
	for side, move in pairs({ east = moves.east, west = moves.west }) do
		local follow<const> = '/grapple/follow_' .. side
		actions['hold_' .. side] = {
			on = { cancel_grip = cancel },
			update = pose.advance,
			timelines = {
				contact = {
					play_options = clip(move.throw.paired, publish_pair),
					on_finished = function(self)
						sound.play(cues.grapple_impact)
						release(self, contact.thrown)
						return follow
					end,
				},
			},
		}
		actions['follow_' .. side] = {
			update = pose.advance,
			timelines = { contact = { play_options = clip(move.throw.follow_through, publish_pair), on_finished = '/ready' } },
		}
		actions['reach_' .. side] = {
			entering_state = begin_reach,
			on = { cancel_grip = cancel },
			update = reach_step,
			timelines = { contact = { play_options = clip(move.lunge.reach, slide), on_finished = finish_reach } },
		}
		actions['carry_' .. side] = {
			on = { cancel_grip = cancel },
			update = pose.advance,
			timelines = { contact = { play_options = clip(move.lunge.carry, slide), on_finished = finish_reach } },
		}
	end
	return actions
end

return { states = states, try_throw = try_throw, take_hold = take_hold }
