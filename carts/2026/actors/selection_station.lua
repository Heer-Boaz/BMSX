local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local scene_library<const> = require('cartlib/world/scene_library')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local library<const> = require('cartlib/fsm/library')
local motion<const> = require('content/selection_cursor')
local countries<const>: *u8 = motion.countries
local actions<const> = require('game/switches').actions

local station<const> = { countdown = 703, input_delay = 15 }
setmetatable(station, { __index = world_object })

local choose_member<const> = function(self)
	local cabinet<const> = self.cabinet
	if cabinet.tick < self.unlock_at then return end
	local edge<const> = cabinet.pressed >> self.shift
	if cabinet.timer >= 0 and edge & 12 ~= 0 then
		self.dx = edge & 8 ~= 0 and 1 or -1
		self.cursor = (self.cursor + self.dx) & 7
		return '/member_step'
	end
	if cabinet.pressed & actions[self.port] ~= 0 or cabinet.timer < 0 then
		self.member = self.cursor
		local other<const> = cabinet.ports[1 - self.port]
		self.dye = other.member == self.member and 1 - other.dye or 0
		return '/confirm_member'
	end
end

-- Two alternating slots cover all overlapping 39-turn bursts.
local burst<const> = function(self, state, point)
	local spark<const> = self.bursts[self.next_burst]
	self.next_burst = self.next_burst ~ 1
	spark.x = self.port == 0 and 64 - point.x or 256 + point.x
	spark.y, spark.until_tick = point.y, self.cabinet.tick + 39
end

local ready<const> = function(self)
	local cabinet<const> = self.cabinet
	if cabinet.timer >= 0 and cabinet.pressed & actions[self.port] ~= 0 then
		cabinet.timer = cabinet.timer & ~63
	end
end

local choose_country<const> = function(self)
	local cabinet<const> = self.cabinet
	if cabinet.tick < self.unlock_at then return end
	local edge<const> = cabinet.pressed >> self.shift
	if cabinet.timer >= 0 and edge & 15 ~= 0 then
		local dx, dy = 0, 0
		if edge & 8 ~= 0 then dx = 1
		elseif edge & 4 ~= 0 then dx = -1
		elseif edge & 1 ~= 0 then dy = -1
		else dy = 1 end
		local column<const> = self.cursor % 6 + dx
		local row<const> = self.cursor // 6 + dy
		if column >= 0 and column < 6 and row >= 0 and row < 5 then
			self.cursor, self.dx, self.dy = column + row * 6, dx, dy
			return '/flag_step'
		end
	elseif cabinet.pressed & actions[self.port] ~= 0 or cabinet.timer < 0 then
		self.country = countries[self.cursor]
		self:emit('country_selected')
		return '/flash'
	end
end

local advance_cursor<const> = function(self)
	self.timelines:advance('cursor')
end

-- 1BE44–1BF60: changing the invitation takes the place of a blink
-- step. A newly credited seat only reads Start on the following turn.
local blink<const> = function(self)
	self.blink = (self.blink - 1) & 127
	if self.blink == 127 then self.show_credit = true
	elseif self.blink == 48 then self.show_credit = false end
end

local admit<const> = function(self)
	self.cabinet.credits = self.cabinet.credits - 1
	self.paid = true
	return '/member'
end

local picker<const> = {
	initial = 'vacant',
	states = {
		vacant = {
			on = { admit = admit },
			update = function(self)
				local cabinet<const> = self.cabinet
				if cabinet.credits == 0 then return blink(self) end
				self.show_credit = false
				return cabinet.timer >= 0 and cabinet.director.current_id == 'members' and '/invited' or '/waiting'
			end,
		},
		invited = {
			update = function(self)
				local cabinet<const> = self.cabinet
				-- 1BC54 closes admission even while a timed-out pick is animating.
				if cabinet.timer < 0 then
					self.show_credit = false
					return '/waiting'
				end
				if (cabinet.pressed >> self.shift) & 128 ~= 0 then
					cabinet.timer = station.countdown
					self.unlock_at = cabinet.tick + station.input_delay
					return admit(self)
				end
				blink(self)
			end,
		},
		waiting = { update = blink },
		member = {
			entering_state = function(self) self.cursor_x = 48 + 32 * self.cursor end,
			update = choose_member,
		},
		member_step = {
			timelines = { cursor = { def = motion.member_step, on_finished = '/member' } },
			update = advance_cursor,
		},
		confirm_member = {
			listen = { member_burst = burst },
			entering_state = function(self)
				self.timelines:play('cursor', motion.confirmations[self.member])
			end,
			update = function(self)
				if self.timelines:advance('cursor').ended then return '/chosen' end
			end,
		},
		chosen = {
			entering_state = ready, update = ready,
			on = {
				show_flags = function(self)
					-- The board enters between turns. Ignore the next 16 samples.
					self.cursor, self.unlock_at = self.port * 5, self.cabinet.tick + 17
					self.cursor_x, self.cursor_y = 80 + 32 * self.cursor, 68
					return '/country'
				end,
			},
		},
		country = { update = choose_country },
		flag_step = {
			timelines = { cursor = { def = motion.flag_step, on_finished = '/country' } },
			update = advance_cursor,
		},
		flash = {
			timelines = { cursor = { def = motion.flag_flash, on_finished = '/locked' } },
			update = advance_cursor,
		},
		locked = {},
	},
}

function station.register()
	library.register('selection_station', picker)
	prefab.define({
		def_id = 'selection_station', class = station,
		components = { timeline_component.new, fsm_component.factory({'selection_station'}) },
		defaults = { paid=false, member=-1, country=-1, dye=0, blink=127, show_credit=true, next_burst=0 },
	})
	scene_library.register('selection', { objects = {
		{member_id=0, definition_id='selection_station', options={port=0, shift=0, cursor=0}},
		{member_id=1, definition_id='selection_station', options={port=1, shift=8, cursor=7}},
	} })
end

function station:initialize()
	self.bursts = { [0] = { until_tick = 0 }, { until_tick = 0 } }
end

function station:bind()
	self.director = self.state_machines:get_machine('selection_station')
	for member = 0, 7 do
		self.timelines:register('cursor', motion.confirmations[member].def)
	end
end

return station
