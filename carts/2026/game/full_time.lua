local library<const> = require('cartlib/fsm/library')
local stands<const> = require('game/stands')
local flags<const> = require('game/score').flags
local shootout<const> = require('game/penalties')
local staff<const> = require('game/staff_roll')
local retain_winner<const> = require('game/controls').retain_winner
local cup<const> = require('game/cup')
local card<const> = require('game/result_card')
local draw<const> = require('game/opponent_draw')
local offer<const> = require('game/continue_offer')
local clips<const> = require('content/full_time')

-- 3c76: freeze the field, not the presentation or cabinet switches.
local begin<const> = function(match)
	match.result={
		director=match.state_machines:get_machine('full_time'),
		versus=match.teams[0].count>0 and match.teams[1].count>0,
		field_state=match.flow.current_id,age=0,portrait=-1,redraw=true,
	}
	match.flow:transition_to('/full_time')
	match.state_machines:dispatch('time_expired')
end

-- 3CC2–3D18: a tie always goes to the watch. With winner-stays
-- enabled both scorecards are shown, but only the winner keeps a seat.
local verdict<const> = function(match)
	local season<const>,goals<const> = match.cup,match.score.goals
	if match.result.versus then
		if not season.winner_stays or goals[0]==goals[1] then return '/offer' end
		local winner<const> = goals[0]>goals[1] and 0 or 1
		retain_winner(match,winner)
		cup.represent(match,winner)
	elseif goals[season.side]<=goals[1-season.side] then
		return '/offer'
	end
	return '/qualified'
end

-- The boards between the whistle and the return to play or attract
-- mode are mutually exclusive. Credits, portraits and performers have
-- their own playheads: they can keep running over a board transition.
local register<const> = function()
	local states<const> = {
		idle = { on = { time_expired = '/time_up' } },
		time_up = {
			listen = {
				silence_stands = stands.silence,
			},
			timelines = {
				post_match = {
					def = clips.time_up,
					on_finished = verdict,
				},
			},
			update = function(self)
				flags(self.score)
				self.timelines:advance('post_match')
			end,
			exiting_state = function(self) self.score.caption = 0 end,
		},
		penalties = {
			entering_state = function(self)
				self.result.age, self.result.portrait = 0, -1
				shootout.begin(self)
			end,
			update = function(self)
				self.result.age = self.result.age + 1
				flags(self.score)
				if not shootout.advance(self) then return end
				local side<const> = self.shootout.winning_side
				if not side or not self.teams[side].first then return '/offer' end
				cup.represent(self, side)
				return '/qualified'
			end,
		},
		opponent_select = draw,
		credits_roll = staff,
		game_over = {
			initial = 'hold',
			states = {
				hold = {
					timelines = {
						post_match = {
							def = clips.stadium_delay,
							play_options = function(self) return not self.result.ending and clips.from_field or nil end,
							on_finished = '/game_over/stadium',
						},
					},
					update = function(self)
						self.result.redraw = false
						self.timelines:advance('post_match')
					end,
				},
				stadium = {
					timelines = {
						post_match = { def = clips.game_over, on_finished = '/attract' },
					},
					update = function(self) self.timelines:advance('post_match') end,
				},
			},
		},
		attract = {},
		retry = {},
		next_game = {},
	}
	offer.register_states(states)
	card.register_states(states)
	library.register('full_time', { initial = 'idle', states = states })
end

-- The director owns this turn. During PK it advances the penalty machine
-- before inspecting its verdict; the frozen pitch does not get a turn.
local advance<const> = function(match,pressed)
	local result<const> = match.result
	local director<const> = result.director
	if director.active_frame_work then
		result.pressed=pressed
		director:update()
	end
	return result.redraw
end
return {register=register,begin=begin,advance=advance}
