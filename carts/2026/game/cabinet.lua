local replay<const> = require('video/replay_buffer')
local cup<const> = require('game/cup')
local title<const> = require('game/title')
local fsm_library<const> = require('cartlib/fsm/library')
local match<const> = require('game/match')
local rules<const> = require('rules/tournament')
local first_round<const> = require('rules/cabinet').first_round
local selection<const> = require('game/selection')

local cabinet<const> = {}

-- Cabinet time includes the 69 pre-field turns. The fixture clock
-- instead names tick zero, when the players enter the field.
local open_field<const> = function(session, season, opponent, round, level, turf)
	local game<const> = match.new(season, opponent, round, level, turf, session.rng, (session.clock - match.entry_tick) & 65535)
	game.keys, game.credits = session.keys, session.credits
	game.pending_chimes, game.chime_wait = session.pending_chimes, session.chime_wait
	session.current, session.redraw = game, true
end

local replace_field<const> = function(session)
	open_field(session, session.season, session.opponent, session.round, session.level, session.turf)
	session.season=nil
end

local close_field<const> = function(session)
	local game<const> = session.current
	session.credits, session.keys, session.rng = game.credits, game.keys, game.rng
	session.pending_chimes, session.chime_wait = game.pending_chimes, game.chime_wait
	session.clock = (game.field_clock + game.tick) & 65535
	session.current=nil
	if session.season then game.scene:dispose(replace_field,session)
	else game.scene:dispose() end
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
				if self.credits ~= 0 then return '/paid_intro' end
				cup.attract_draw(self)
				-- 1a3a6: first loop and every fourth loop thereafter.
				self.attract_cycle=(self.attract_cycle+1)&3
				return self.attract_cycle==1 and '/publisher' or '/title'
			end,
		},
		publisher = title.publisher,
		title = title.title,
		visitor = title.visitor,
		secret = title.secret,
		paid_intro = title.paid_intro,
		paid_publisher = title.paid_publisher,
		start = {
			tags = {'await_start'},
			update = function(self)
				self:sample_menu()
				if self.pressed & 0x8080 ~= 0 then
					return '/opening'
				end
			end,
		},
		start_cup = {
			entering_state = function(self)
				local season<const>, opponent<const> = selection.draw_field(self)
				self.selection:dispose()
				self.selection, self.ports, self.sparks = nil, nil, nil
				open_field(self, season, opponent, first_round, rules.field_level(first_round,false), 0)
				return '/playing'
			end,
		},
		playing = {
			update = function(self)
				local game<const> = self.current
				self.redraw = game:advance(self.buttons)
				if game.order_time==0 then replay.record(game) end
				if not game.result then return end
				local outcome<const> = game.result.director.current_id
				if outcome == 'attract' then return '/lobby' end
				local schedule<const> = fixtures[outcome]
				if schedule then
					-- Resolve the result while the old scene still owns its
					-- teams and RNG. Only the cabinet replaces a fixture.
					self.season=game.cup
					self.opponent,self.round,self.level,self.turf=schedule(game)
					close_field(self)
				end
			end,
			exiting_state = close_field,
		},
	}

	selection.register_states(states)
	fsm_library.register('cabinet', {
		initial = 'lobby',
		states = states,
	})
end

return cabinet
