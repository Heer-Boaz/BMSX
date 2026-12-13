local fsm_library<const> = require('cartlib/fsm/library')
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local match<const> = require('game/match')
local cup<const> = require('game/cup')
local finish<const> = require('game/full_time')
local selection<const> = require('game/selection')
local switches<const> = require('game/credit')

-- The signed phase is the published screen code, not the state dispatcher.
local cabinet<const> = {title=-1, start=-2, choose=-3}
local credit_lead<const> = 9*28296*(apu.output_sample_rate_hz//25)//(1667875//25)

local sample_menu<const> = function(self)
	self.tick = self.tick+1
	self.clock = (self.clock+1)&65535
	return switches.sample(self,self.buttons)
end

local lobby<const> = {
	entering_state = function(self)
		self.current = self
		self.tick = 0
		self.redraw = true
		sound.use_slots(music.selection.voices,15)
		if self.credits~=0 then return '/start' end
		return '/title'
	end,
}

local title<const> = {
	entering_state = function(self)
		self.phase = cabinet.title
		cup.attract_draw(self)
	end,
	update = function(self)
		sample_menu(self)
		if self.credits~=0 then return '/start' end
		if self.tick==0xd3 then sound.play(0x34) end
	end,
}

local start<const> = {
	entering_state = function(self)
		self.phase = cabinet.start
		self.tick = 0
		music.band.start(music.selection,apu.sample_sequence()+credit_lead)
	end,
	update = function(self)
		local edge<const> = sample_menu(self)
		if self.tick>=3 and edge&0x8080~=0 then
			selection.begin(self,edge)
			return '/selection'
		end
	end,
}

local choose<const> = {
	entering_state = function(self)
		self.phase = cabinet.choose
	end,
	update = function(self)
		local edge<const> = sample_menu(self)
		if selection.advance(self,edge) then return '/playing' end
	end,
	exiting_state = function(self)
		music.band.stop()
		sound.use_slots(0,11)
	end,
}

local playing<const> = {
	entering_state = function(self)
		local season<const>,away<const> = selection.draw_field(self)
		local game<const> = match.new(season,away,1,3,0,self.rng,(self.clock+69)&65535)
		game.keys,game.credits = self.keys,self.credits
		self.ports,self.sparks,self.stage = nil,nil,nil
		self.current = game
	end,
	update = function(self)
		local game<const> = self.current
		local redraw<const>,next_game<const> = game:advance(self.buttons)
		self.redraw = redraw
		if next_game then
			self.current = next_game
		elseif game.result and game.result.scene==finish.attract then
			return '/lobby'
		end
	end,
	exiting_state = function(self)
		local game<const> = self.current
		self.credits,self.keys,self.rng = game.credits,game.keys,game.rng
		self.clock = (game.field_clock+game.tick)&65535
		game.scene:dispose()
	end,
}

function cabinet.register()
	match.register()
	fsm_library.register('cabinet', {
		initial = 'lobby',
		states = {lobby=lobby, title=title, start=start, selection=choose, playing=playing},
	})
end

return cabinet
