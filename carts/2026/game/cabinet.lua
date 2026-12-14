local fsm_library<const> = require('cartlib/fsm/library')
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local match<const> = require('game/match')
local cup<const> = require('game/cup')
local selection<const> = require('game/selection')

-- The signed phase is the published screen code, not the state dispatcher.
local cabinet<const> = {title=-1, start=-2, choose=-3}
local credit_lead<const> = 9*28296*(apu.output_sample_rate_hz//25)//(1667875//25)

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
		playing = {
			entering_state = function(self)
				local season<const>, away<const> = selection.draw_field(self)
				local game<const> = match.new(season, away, 1, 3, 0, self.rng, (self.clock + 69) & 65535)
				game.keys, game.credits = self.keys, self.credits
				self.ports, self.sparks = nil, nil
				self.current = game
			end,
			update = function(self)
				local game<const> = self.current
				local redraw<const>, next_game<const> = game:advance(self.buttons)
				self.redraw = redraw
				if next_game then
					self.current = next_game
				elseif game.result and game.result.director.current_id == 'attract' then
					return '/lobby'
				end
			end,
			exiting_state = function(self)
				local game<const> = self.current
				self.credits, self.keys, self.rng = game.credits, game.keys, game.rng
				self.clock = (game.field_clock + game.tick) & 65535
				game.scene:dispose()
			end,
		},
	}

	selection.register_states(states, cabinet.choose)
	fsm_library.register('cabinet', {
		initial = 'lobby',
		states = states,
	})
end

return cabinet
