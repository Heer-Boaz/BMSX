local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local library<const> = require('cartlib/fsm/library')
local controls<const> = require('game/controls')
local sound<const> = require('game/sound')

local station<const> = {}
setmetatable(station, { __index = world_object })

local start<const>, confirm<const>, directions<const> = 128, 48, 15
local up_or_left<const>, down_or_right<const> = 5, 10
local selection_cue<const> = 0x2a

-- 1e50c / 1f5a2: charge once on entry, not again on team confirmation.
local begin_selection<const> = function(self)
	local match<const> = self.scene.members.match
	match.credits = match.credits - 1
	local score<const> = match.score
	local seconds<const> = score.seconds + 90
	score.minutes, score.seconds, score.fraction = score.minutes + seconds // 60, seconds % 60, 54
	self.pad.member = 0
	match.roster_revision = match.roster_revision + 1
	self.remaining = 481
end

-- 1e4ea..1e69c: expiry beats movement, movement beats confirmation.
local choose_member<const> = function(self)
	if self.remaining == 0 then return '/team' end
	local pad<const> = self.pad
	if self.pressed & up_or_left ~= 0 then
		pad.member = (pad.member + 1) & 7
	elseif self.pressed & down_or_right ~= 0 then
		pad.member = (pad.member - 1) & 7
	elseif self.pressed & confirm ~= 0 then
		return '/team'
	else
		return
	end
	local match<const> = self.scene.members.match
	match.roster_revision = match.roster_revision + 1
end

local picker<const> = {
	initial = 'idle',
	states = {
		idle = { on = { join = '/member' } },
		member = { entering_state = begin_selection, update = choose_member },
		team = {
			entering_state = function(self)
				self.choice, self.remaining = self.port, 480
				sound.play(selection_cue)
			end,
			update = function(self)
				if self.remaining == 0 then return '/attach' end
				if self.pressed & directions ~= 0 then
					self.choice = 1 - self.choice
				elseif self.pressed & confirm ~= 0 then
					return '/confirming'
				end
			end,
		},
		confirming = {
			entering_state = function(self)
				self.remaining = 30
				sound.play(selection_cue)
			end,
			update = function(self)
				if self.remaining == 0 then return '/attach' end
			end,
		},
		attach = { entering_state = function(self)
			controls.attach(self.scene.members.match, self.pad, self.choice)
			return '/idle'
		end },
	},
}

function station.register()
	library.register('join_station', picker)
	prefab.define({
		def_id = 'join_station', class = station,
		components = { fsm_component.factory({'join_station'}) },
	})
end

function station:initialize()
	local match<const> = self.scene.members.match
	match.stations[self.port] = self
	self.pad = match.cup.pads[self.port]
end

function station:bind()
	self.director = self.state_machines:get_machine('join_station')
end

function station:advance(pressed)
	if self.director.active_frame_work then
		self.pressed = pressed
		self.remaining = self.remaining - 1
		self.director:update()
	elseif pressed & start ~= 0 then
		local match<const> = self.scene.members.match
		if not match.shootout and match.credits > 0 then self.state_machines:dispatch('join') end
	end
end

return station
