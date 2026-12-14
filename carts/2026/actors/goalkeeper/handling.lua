local actioneffects<const> = require('cartlib/actioneffects')
local possession<const> = require('services/possession')
local fsm_library<const> = require('cartlib/fsm/library')
local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')
local goal_kick<const> = require('actors/goalkeeper/goal_kick')
local saves<const> = require('actors/goalkeeper/saves')
local distribution<const> = require('actors/goalkeeper/distribution')
local power_shots<const> = require('actors/goalkeeper/power_shots')

local conceding<const> = require('actors/goalkeeper/conceding')
local stoppage<const> = require('actors/goalkeeper/stoppage')
local state<const> = require('actors/goalkeeper/states')
local phase<const> = require('rules/match_phase')
local flags<const> = require('rules/ball_flags')

-- Entry consumes the unused part of the current turn after an action.
-- A newly spawned keeper and a completed goal kick start on the next turn.
local track<const> = function(self)
	local match<const> = self.scene.members.match
	local current<const> = match.phase
	if current==phase.goal_celebration then
		if self.side~=match.score.side and not match:has_tag('goal_pending') then return '/conceding/pause' end
		return '/spectator'
	end
	if current==phase.ball_out then
		return (match.tick+match.field_clock)&0x8000~=0 and '/stoppage/guarding' or '/stoppage/ready'
	end
	if current==phase.foul or current==phase.super_shot_cutaway or current==phase.keeper_possession
		or (current==phase.field_entry and match.tick>=58) then
		self.movement=state.movement.ready
		return
	end
	local ball<const> = match.ball
	if self.seen_kick~=ball.kicks then
		self.seen_kick=ball.kicks
		self.flight=ball.flags&flags.power_mask==0
		local intercept<const> = saves.plan(self,match,ball)
		if intercept then return intercept end
	elseif ball.flags&flags.held~=0 or ball.z>>16==0 then self.flight=false end
	local defence<const> = self.defence
	defence.evaluate(self,defence,defence.operand)
end

local play_pose<const> = function(self)
	self.timelines:advance('handling')
end

local sample<const> = function(self,tick,clip)
	clip.apply(self,clip.frames[tick+1],tick)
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

	-- One physical pose channel per keeper. The FSM owns completion;
	-- the field slot, not the global animation group, owns advancement.
	local duration=0
	local strip<const> = function(poses,apply,finished)
		local frames<const> = timeline.build_frame_sequence(poses)
		duration=math.max(duration,#frames)
		return {
			handling={
				play_options={frame_count=#frames,params={frames=frames,apply=apply}},
				on_finished=finished,
			},
		}
	end
	local states<const> = {
		spectator={},
		ready={update=function() return '/tracking' end},
		tracking={entering_state=track,update=track},
		stoppage=stoppage.definition(strip,play_pose),
		conceding=conceding.definition(strip,play_pose),
		saving={tags={'saving'},on={goal='no_op',conceded='no_op'},states=saves.states(strip,play_pose)},
		goal_kick={tags={'taking_goal_kick'},on={goal='no_op',conceded='no_op'},states=goal_kick.states(strip,play_pose)},
		service={tags={'serving'},states=distribution.states(strip,play_pose)},
		power={tags={'power_contact'},on={goal='no_op'},states=power_shots.states(strip,play_pose)},
	}
	fsm_library.register('goalkeeping',{
		initial='ready',
		tag_derivations={
			finishing_action={'saving','taking_goal_kick'},
		},
		on={
			goal='/spectator',
			conceded='/conceding/appointed',
			kickoff='/ready',
			penalty_missed='/service/after_penalty',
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
			handling={autoplay=false,def={
				phase='physical', clock_source=clock_source.manual, playback_mode='once',
				frames=timeline.range(duration), apply=sample,
			}},
		},
		states=states,
	})
end

return {register=register}
