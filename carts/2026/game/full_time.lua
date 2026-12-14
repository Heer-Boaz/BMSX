local cues<const> = require('audio/field_cues')
local library<const> = require('cartlib/fsm/library')
local match_phase<const> = require('rules/match_phase')
local sample_sequence<const>: *word = require('cartlib/apu').sample_sequence
local music<const> = require('game/music')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local flags<const> = require('game/score').flags
local shootout<const> = require('game/penalties')
local staff<const> = require('game/staff_roll')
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
		field_phase=match.phase,age=0,portrait=-1,redraw=true,
	}
	match.phase=match_phase.full_time
	match.state_machines:dispatch('time_expired')
end

local register<const> = function()
	local states<const> = {
		idle = { on = { time_expired = '/time_up' } },
		time_up = {
			listen = {
				silence_stands = function()
					for sequence = 0x2c, 0x2f do stands.stop(sequence) end
				end,
				time_up_voice = function() sound.play(cues.time_up) end,
			},
			timelines = {
				time_up = {
					def = clips.time_up,
					on_finished = function(self)
						local side<const>, goals<const> = self.cup.side, self.score.goals
						if not self.result.versus and goals[side] > goals[1 - side] then return '/qualified' end
						return '/offer'
					end,
				},
			},
			update = function(self)
				flags(self.score)
				self.timelines:advance('time_up')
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
		credits_roll = staff.state,
		game_over = {
			initial = 'hold',
			states = {
				hold = {
					timelines = {
						stadium_delay = {
							def = clips.stadium_delay, autoplay = false, on_finished = '/game_over/stadium',
						},
					},
					entering_state = function(self)
						self.timelines:play('stadium_delay', not self.result.ending and clips.from_field or nil)
					end,
					update = function(self)
						self.result.redraw = false
						self.timelines:advance('stadium_delay')
					end,
				},
				stadium = {
					entering_state = function()
						music.band.start(music.game_over, *sample_sequence)
					end,
					listen = { game_over_voice = function() sound.play(cues.game_over) end },
					timelines = {
						game_over = { def = clips.game_over, on_finished = '/attract' },
					},
					update = function(self) self.timelines:advance('game_over') end,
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
