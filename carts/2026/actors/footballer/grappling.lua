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
	return self.state_machines:dispatch('throw',opponent)
end

local grip<const> = function(self,opponent)
	local match<const> = self.scene.members.match
	match.ball:drop(match.owner,opponent)
	reaction.interrupt(opponent,self)
	self.pursuing=false
	self.gripped,opponent.held_by=opponent,self
	self.pair_kit=opponent.kit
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
	if channel:value().can_grab then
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

-- B6EA/B822/B9D8 test the proposed step, not the current anchor.
-- Only the lift omits the vertical window. Refusal rejoins BB24.
local try_neutral<const> = function(match,self,x,y,bearing)
	local opponent<const> = self.mark
	if not opponents.available(opponent) then return false end
	local behind<const> = bearing==128
	local lift<const> = behind and (match.tick+match.field_clock)&1~=0
	local dx<const> = signed16(x-opponent.x)
	if not lift and ((y-opponent.y+192)&65535)>=384 then return false end
	if dx < -384 or dx >= 384 or (dx<=0)~=(self.facing==0) then return false end
	return self.state_machines:dispatch(lift and 'lift' or behind and 'wrench' or 'pin',opponent)
end

local release_wrench<const> = function(self)
	local opponent<const> = self.gripped
	release(self,contact.wrenched)
	opponent.y=self.y-128
	opponent.target=self.facing
end

local release_lift<const> = function(self)
	local opponent<const> = self.gripped
	release(self,contact.lifted)
	opponent.x=self.x+(self.facing==0 and 256 or -256)
	opponent.y=self.y+32
	opponent.target=self.facing~128
end

local release_pin<const> = function(self)
	local opponent<const> = self.gripped
	self.gripped,opponent.held_by=nil,nil
	opponent.x,opponent.y=self.x,self.y-1
	opponent.hit_flags=contact.pinned
	opponent.hit_direction=self.facing==0 and 1 or -1
end

local finish_wrench<const> = function(self)
	self.x=self.x+(self.facing==0 and -256 or 256)
	self.facing,self.target=192,192
	return '/ready'
end

local finish_lift<const> = function(self)
	self.x=self.x+(self.facing==0 and -128 or 128)
	self.facing,self.target=64,64
	return '/ready'
end

local solo<const> = function(self,graphic)
	self.kick_graphic,self.pair_graphic=graphic,nil
end

local release_throw<const> = function(self)
	sound.play(cues.grapple_impact)
	release(self,contact.thrown)
end

local paired_moves<const> = {
	throw={release=release_throw,finish='/ready',draw=publish_pair},
	wrench={release=release_wrench,finish=finish_wrench,draw=solo},
	lift={release=release_lift,finish=finish_lift,draw=publish_pair},
	pin={release=release_pin,finish='/ready',draw=publish_pair},
}

local states<const> = function(inputs)
	local recovery<const> = {{ hold = moves.lunge_recovery_ticks,
		value = { east = moves.east.lunge.recovery, west = moves.west.lunge.recovery } }}
	local actions<const> = {
		lunge_recovery = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(recovery, recover), on_finished = '/ready' } },
		},
	}
	for side, move in pairs({ east = moves.east, west = moves.west }) do
		for name, technique in pairs(paired_moves) do
			local key<const> = name .. '_' .. side
			local follow<const> = key .. '_finish'
			local next_state<const> = '/grapple/' .. follow
			actions[key] = {
				on = { cancel_grip = cancel }, update = pose.advance,
				timelines = { contact = {
					def = pose.definition(move[name].paired,publish_pair),
					on_finished = function(self)
						technique.release(self)
						return next_state
					end,
				} },
			}
			actions[follow] = {
				update = pose.advance,
				timelines = { contact = {
					def = pose.definition(move[name].follow_through,technique.draw),
					on_finished = technique.finish,
				} },
			}
		end
		actions['reach_' .. side] = {
			entering_state = begin_reach,
			on = { cancel_grip = cancel },
			update = reach_step,
			timelines = { contact = { def = pose.definition(move.lunge.reach, slide), on_finished = finish_reach } },
		}
		actions['carry_' .. side] = {
			on = { cancel_grip = cancel },
			update = pose.advance,
			timelines = { contact = { def = pose.definition(move.lunge.carry, slide), on_finished = finish_reach } },
		}
	end
	for name in pairs(paired_moves) do
		local east<const>,west<const> = '/grapple/'..name..'_east','/grapple/'..name..'_west'
		inputs[name]=function(self,_,opponent)
			grip(self,opponent)
			return self.facing==0 and east or west
		end
	end
	return actions
end

return { states = states, try_throw = try_throw, try_neutral = try_neutral }
