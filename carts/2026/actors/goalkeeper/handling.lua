local actioneffects<const> = require('cartlib/actioneffects')
local possession<const> = require('services/possession')
local fsm_library<const> = require('cartlib/fsm/library')
local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')
local goal_kick<const> = require('actors/goalkeeper/goal_kick')
local saves<const> = require('actors/goalkeeper/saves')
local distribution<const> = require('actors/goalkeeper/distribution')
local power_shots<const> = require('actors/goalkeeper/power_shots')

local challenge<const> = require('actors/goalkeeper/challenge')
local conceding<const> = require('actors/goalkeeper/conceding')
local stoppage<const> = require('actors/goalkeeper/stoppage')
local state<const> = require('actors/goalkeeper/states')
local result<const> = require('cartlib/behaviour_tree/result')
local guard_arc<const> = require('actors/goalkeeper/positioning').guard_arc
local flags<const> = require('rules/ball_flags')

-- Entry consumes the unused part of the current turn after an action.
-- A newly spawned keeper and a completed goal kick start on the next turn.
local track<const> = function(self)
	local match<const> = self.scene.members.match
	if match:has_tag('goal_break') then
		if match.restart.keeper==self then return '/conceding/pause' end
		return '/spectator'
	end
	if match:has_tag('boundary_restart') then
		return (match.tick+match.field_clock)&0x8000~=0 and '/stoppage/guarding' or '/stoppage/ready'
	end
	if match:has_tag('keeper_service') then return '/await_delivery' end
	if match:has_tag('hold_defence')
		or (match:has_tag('await_kickoff') and match.tick>=58) then
		self.movement=state.movement.ready
		return
	end
	local ball<const> = match.ball
	local defence<const> = self.defence
	local held<const> = ball.flags&flags.held~=0
	-- 1131C / 1134E: keep chasing a loose ball before reading a
	-- new kick. Losing the pursuit returns to 113E4 in this turn.
	if self.rushing then
		if defence.evaluate(self,defence,defence.operand)==result.running then return end
		self.rushing=false
		if not held and self.seen_kick==ball.kicks then return guard_arc(self) end
	end
	if self.seen_kick~=ball.kicks then
		self.seen_kick=ball.kicks
		local intercept<const> = saves.plan(self,match,ball)
		if intercept then return intercept end
	elseif held or ball.z>>16==0 then self.tracking_flight=false end
	local decision<const> = defence.evaluate(self,defence,defence.operand)
	if decision==result.failure then return guard_arc(self) end
	self.rushing=decision==result.running and not held
	if self.challenge_target then return '/challenge' end
end

local register<const> = function()
	-- Contact arrives after the keeper's turn. The effect grants possession
	-- before announcing receipt; the FSM parks the ball on the next turn.
	actioneffects.register_effect(state.effects.pickup,{
		blocked_tags={state.tags.save_committed,'parrying','taking_goal_kick'},
		handler=possession.take_contact,
		event='collect',
	})
	actioneffects.register_effect(state.effects.power_contact,{
		blocked_tags={state.tags.save_committed,'power_contact','serving'},
		event='power_contact',
	})

	local states<const> = {
		spectator={entering_state=function(self) self:stand(true) end},
		ready={update=function() return '/tracking' end},
		tracking={
			entering_state=track,update=track,
			exiting_state=function(self)
				self.rushing=false
				self.defence:abort()
			end,
		},
		challenge=challenge,
		-- 113A0 waits for play to resume. When a distribution goes out,
		-- only the delivering keeper enters the gesture loop at 1136E.
		await_delivery={
			entering_state=function(self) self.movement=state.movement.ready end,
			update=function(self)
				local match<const> = self.scene.members.match
				if not match:has_tag('keeper_service') and not match:has_tag('boundary_restart') then
					self:apply_team_skills()
					return '/tracking'
				end
				self.movement=state.movement.ready
			end,
		},
		stoppage=stoppage.definition(),
		conceding=conceding.definition(),
		saving={tags={'saving'},on={goal='no_op',conceded='no_op'},states=saves.states()},
		goal_kick={tags={'taking_goal_kick'},on={goal='no_op',conceded='no_op'},states=goal_kick.states()},
		service={tags={'serving'},states=distribution.states()},
		power={tags={'power_contact'},on={goal='no_op'},states=power_shots.states()},
	}
	fsm_library.register('goalkeeping',{
		initial='ready',
		tag_derivations={
			finishing_action={'saving','taking_goal_kick'},
		},
		on={
			goal='/spectator',
			conceded='/conceding/appointed',
			kickoff=function(self)
				self:apply_team_skills()
				self.seen_kick=self.scene.members.match.ball.kicks
				self.tracking_flight=false
				return '/ready'
			end,
			restart_in_hand='/service/restart_in_hand',
			goal_kick='/goal_kick/assigned',
		},
		listen={
			collect='/service/receipt',
			power_contact='/power/pending',
		},
		timelines={
			-- A keeper can only wait for one restart or reaction at a time.
			-- Shorter waits choose a prefix on their own playhead.
			pause={autoplay=false,def={
				phase='physical', clock_source=clock_source.manual, playback_mode='once',
				frames=timeline.range(360),
			}},
		},
		states=states,
	})
end

return {register=register}
