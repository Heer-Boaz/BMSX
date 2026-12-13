local fsm_library<const> = require('cartlib/fsm/library')
local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')
local moves<const> = require('content/grapples')
local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local reaction<const> = require('actors/footballer/hit_reactions')

local opponents<const> = require('game/relations')

-- B490 checks the proposed foot position, before the move is committed.
local try_start<const> = function(thrower,proposed_x)
	local opponent<const> = thrower.mark
	if not opponents.available(opponent) then return false end
	local facing<const> = (thrower.target+64)&128
	thrower.target,thrower.facing=facing,facing
	if (proposed_x<=opponent.x)~=(facing==0) then return false end
	return thrower.state_machines:dispatch('standing_throw',opponent)
end

local take_hold<const> = function(self,_,opponent)
	local match<const> = self.scene.members.match
	match.ball:drop(match.owner,opponent)
	reaction.interrupt(opponent,self)
	self.pursuing = false
	self.gripped,opponent.held_by = opponent,self
	return self.facing==0 and '/hold_east' or '/hold_west'
end

-- Both layers share the holder's projection. The opponent's slot cannot
-- advance its own action until the paired timeline finishes.
local publish_pose<const> = function(self,pose)
	self.kick_graphic,self.pair_graphic = pose.holder,pose.opponent
end

local release<const> = function(self)
	local opponent<const> = self.gripped
	sound.play(cues.grapple_impact)
	self.gripped,opponent.held_by = nil,nil
	opponent.x,opponent.y,opponent.facing = self.x,self.y,self.facing
	opponent.hit_flags = contact.thrown
	-- Do not run the flight here. A lower-numbered slot has already
	-- played this tick, a higher-numbered one still gets its turn.
	opponent.duel = coroutine.wrap(reaction.fly_from_throw)
end

local ready<const> = {
	on = {standing_throw = take_hold},
	entering_state = function(self)
		self.duel,self.kick_graphic,self.pair_graphic = nil,0,nil
		-- Cancellation has no release, flight, referee call or impact cue.
		local opponent<const> = self.gripped
		if opponent then
			self.gripped,opponent.held_by = nil,nil
			opponent.reaction,opponent.attacker = false,nil
		end
	end,
}

-- Bind the manual clock to the ordered field turn, not the global animation
-- pass. Build once per strip; no closures or frame arrays per contact.
local strip_state<const> = function(id,sequence,finished)
	local advance<const> = function(_,actor)
		actor.timelines:advance(id)
	end
	return {
		entering_state = function(self)
			self.duel = advance
		end,
		on = {cancel_throw = '/ready'},
		timelines = {
			[id] = {
				def = {
					phase = 'physical',
					clock_source = clock_source.manual,
					playback_mode = 'once',
					frames = timeline.build_frame_sequence(sequence),
					apply = publish_pose,
				},
				on_finished = finished,
			},
		},
	}
end

local register<const> = function()
	local east<const>,west<const> = moves.east.throw,moves.west.throw
	fsm_library.register('standing_throw', {
		initial = 'ready',
		states = {
			ready = ready,
			hold_east = strip_state('hold_east',east.paired,function(self)
				release(self)
				return '/follow_east'
			end),
			hold_west = strip_state('hold_west',west.paired,function(self)
				release(self)
				return '/follow_west'
			end),
			follow_east = strip_state('follow_east',east.follow_through,'/ready'),
			follow_west = strip_state('follow_west',west.follow_through,'/ready'),
		},
	})
end

return {register=register, try_start=try_start}
