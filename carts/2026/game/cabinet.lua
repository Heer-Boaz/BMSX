local fsm_library<const> = require('cartlib/fsm/library')
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local match<const> = require('game/match')
local rules<const> = require('rules/tournament')
local cup<const> = require('game/cup')
local selection<const> = require('game/selection')

-- The signed phase is the published screen code, not the state dispatcher.
local cabinet<const> = {title=-1, start=-2, choose=-3}
local credit_lead<const> = 9*28296*(apu.output_sample_rate_hz//25)//(1667875//25)

-- Cabinet time includes the 69 pre-field turns. The fixture clock
-- instead names tick zero, when the players enter the field.
local open_field<const> = function(session, season, opponent, round, level, turf)
	local game<const> = match.new(season, opponent, round, level, turf, session.rng, (session.clock - match.entry_tick) & 65535)
	game.keys, game.credits = session.keys, session.credits
	session.current, session.redraw = game, true
end

local close_field<const> = function(session)
	local game<const> = session.current
	session.credits, session.keys, session.rng = game.credits, game.keys, game.rng
	session.clock = (game.field_clock + game.tick) & 65535
	game.scene:dispose()
end

local fixtures<const> = { retry = rules.retry, next_game = rules.advance }

function cabinet.register()
	match.register()
	local states<const> = {
		lobby = {
			entering_state = function(self)
				self.current = self
				self.director = self.state_machines:get_machine('cabinet')
				self.tick = 0
				self.redraw = true
				if self.credits ~= 0 then return '/start' end
				return '/title'
			end,
		},
		title = {
			entering_state = function(self)
				self.phase = cabinet.title
				cup.attract_draw(self)
			end,
			update = function(self)
				self:sample_menu()
				if self.credits ~= 0 then return '/start' end
				if self.tick == 0xd3 then sound.play(0x34) end
			end,
		},
		start = {
			entering_state = function(self)
				self.phase = cabinet.start
				self.tick = 0
				music.band.start(music.selection, *sample_sequence + credit_lead)
			end,
			update = function(self)
				self:sample_menu()
				if self.tick >= 3 and self.pressed & 0x8080 ~= 0 then
					return '/opening'
				end
			end,
		},
		start_cup = {
			entering_state = function(self)
				local season<const>, opponent<const> = selection.draw_field(self)
				self.selection:dispose()
				self.selection, self.ports, self.sparks = nil, nil, nil
				open_field(self, season, opponent, 1, rules.opening_level, 0)
				return '/playing'
			end,
		},
		playing = {
			update = function(self)
				local game<const> = self.current
				self.redraw = game:advance(self.buttons)
				if not game.result then return end
				local outcome<const> = game.result.director.current_id
				if outcome == 'attract' then return '/lobby' end
				local schedule<const> = fixtures[outcome]
				if schedule then
					-- Resolve the result while the old scene still owns its
					-- teams and RNG. Only the cabinet replaces a fixture.
					local season<const> = game.cup
					local opponent<const>, round<const>, level<const>, turf<const> = schedule(game)
					close_field(self)
					open_field(self, season, opponent, round, level, turf)
				end
			end,
			exiting_state = close_field,
		},
	}

	selection.register_states(states, cabinet.choose)
	fsm_library.register('cabinet', {
		initial = 'lobby',
		states = states,
	})
end

return cabinet
