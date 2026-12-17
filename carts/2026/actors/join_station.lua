local paid_entry<const> = require('game/score').paid_entry
local menu<const> = require('rules/special_menu')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local library<const> = require('cartlib/fsm/library')
local controls<const> = require('game/controls')
local sound<const> = require('game/sound')

local station<const> = {}
setmetatable(station, { __index = world_object })

local actions<const> = require('game/switches').actions
local start<const>, directions<const> = 128, 15
local up_or_left<const>, down_or_right<const> = 5, 10
local selection_cue<const> = 0x2a

-- 1e4ea..1e69c: expiry beats movement, movement beats confirmation.
local choose_member<const> = function(self)
	if self.remaining == 0 then return '/team' end
	local pad<const> = self.pad
	if (self.pressed >> self.pad.shift) & up_or_left ~= 0 then
		pad.member = (pad.member + 1) & 7
	elseif (self.pressed >> self.pad.shift) & down_or_right ~= 0 then
		pad.member = (pad.member - 1) & 7
	elseif self.pressed & actions[self.port] ~= 0 then
		return '/team'
	else
		return
	end
	local match<const> = self.scene.members.match
	match.roster_revision = match.roster_revision + 1
end

-- 2dca8: cycle past unaffordable rows, always allowing EXIT.
local select_order<const> = function(self)
	local match<const> = self.scene.members.match
	local pad<const> = self.pad
	if match.order_time==0 then return '/idle' end
	local direction<const> = (match.keys>>pad.shift)&3
	-- 2DCF0 accepts an affordable choice unsigned, but 2DCF4 skips
	-- movement on signed LE. With bit 15 set, C can still move a priced row.
	if direction~=0 and (not pad.special_held or (self.choice~=menu.exit and pad.points>=0x8000)) then
		local step<const> = direction==1 and -1 or 1
		repeat self.choice=(self.choice+step)&7 until menu.cost[self.choice]<=pad.points
	end
	if pad.special_held then
		if self.choice~=menu.exit then pad.order=self.choice end
		pad.special_pressed,pad.special_held=false,false
		self:emit('order_confirmed')
		return '/idle'
	end
end

-- 1E866: adding $5555 at entry first carries three turns later, then
-- every third turn throughout the choice and its confirmation.
local advance_cursor<const> = function(self)
	self.cursor_age = self.cursor_age + 1
	if self.cursor_age % 3 == 0 then self.cursor = (self.cursor_age // 3) & 1 end
end

local picker<const> = {
	initial = 'idle',
	states = {
		idle = { on = { join = '/member', order = '/ordering' } },
		ordering = {
			tags={'choosing_order'},
			entering_state=function(self)
				self.choice=menu.exit
				-- 2D9B4–2D9BE: only a new seat writes 21 to the seconds
				-- byte. The shared subsecond count keeps running across EXIT.
				local match<const> = self.scene.members.match
				local seat<const> = 1<<self.port
				if match.order_time==0 then
					match.order_ports,match.order_time=seat,1201
				elseif match.order_ports&seat==0 then
					match.order_ports=match.order_ports|seat
					match.order_time=1201+(match.order_time-1)%60
				end
				match.prompt_ticks=60
			end,
			update=select_order,
		},
		-- 1E544 / 1E770: a seat sitting out this extension already has
		-- a member and country. D8DC waits one turn before reattachment.
		reserved = {
			entering_state = function(self)
				self.choice = self.pad.side
				controls.detach(self.scene.members.match,self.pad)
				self.pad.side = -1
			end,
			on = { join = '/returning' },
		},
		returning = {
			entering_state = function(self) self.remaining = 1 end,
			update = function(self)
				controls.attach(self.scene.members.match,self.pad,self.choice,true)
				return '/idle'
			end,
		},
		member = {
			entering_state = function(self)
				self.pad.member = 0
				local match<const> = self.scene.members.match
				match.roster_revision = match.roster_revision + 1
				self.remaining = 481
			end,
			update = choose_member,
		},
		team = {
			entering_state = function(self)
				self.choice, self.remaining = self.port, 480
				self.cursor_age, self.cursor = 0, nil
				sound.play(selection_cue)
			end,
			update = function(self)
				if self.remaining == 0 then return '/attach' end
				if (self.pressed >> self.pad.shift) & directions ~= 0 then
					self.choice = 1 - self.choice
					self.cursor = nil -- 1E648 clears the old frame, not the clock.
				elseif self.pressed & actions[self.port] ~= 0 then
					return '/confirming'
				end
				advance_cursor(self)
			end,
		},
		confirming = {
			entering_state = function(self)
				self.remaining = 30
				advance_cursor(self)
				sound.play(selection_cue)
			end,
			update = function(self)
				if self.remaining == 0 then return '/attach' end
				advance_cursor(self)
			end,
		},
		attach = { entering_state = function(self)
			local match<const> = self.scene.members.match
			controls.attach(match, self.pad, self.choice)
			-- 2DA1C: a new opposing team resets the cursor, not the deadline.
			local other<const> = match.stations[1-self.port]
			if other:has_tag('choosing_order') and other.pad.side~=self.choice then
				other.choice=menu.exit
			end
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

function station:advance(pressed, had_credit)
	if self.director.active_frame_work then
		self.pressed = pressed
		self.remaining = self.remaining - 1
		self.director:update()
	elseif had_credit and (pressed >> self.pad.shift) & start ~= 0 then
		local match<const> = self.scene.members.match
		-- D694 starts the vacant station at field turn zero. 1E38E waits
		-- one turn for credit, then 1E46A samples Start. The first
		-- credit changes the prompt but cannot pay until the next turn.
		if match.tick >= 2 and not match.shootout and match.credits > 0 then
			-- 1E50C / 1F5A2: charge before either selection or return.
			match.credits = match.credits - 1
			match.score.fraction = paid_entry
			self.state_machines:dispatch('join')
		end
	end
end

function station:order(window,changed)
	local match<const>,pad<const> = self.scene.members.match,self.pad
	if self:has_tag('choosing_order') then
		-- 2DCA8 samples held U/D/C on either edge, including releases.
		if changed or match.order_time==0 then self.director:update() end
	elseif window and not pad.order and pad.points>0 then
		if pad.special_pressed then
			self.state_machines:dispatch('order')
		elseif match.order_time==0 then
			-- 2DB70: each eligible seat advances the shared invitation blink.
			match.prompt_ticks=match.prompt_ticks<=1 and 60 or match.prompt_ticks-1
			match.order_prompt=match.prompt_ticks>20
		end
	end
end

return station
