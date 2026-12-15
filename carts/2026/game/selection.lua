local scene_library<const> = require('cartlib/world/scene_library')
local station<const> = require('actors/selection_station')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local random<const> = require('game/random').advance
local cup<const> = require('game/cup')
local motion<const> = require('content/selection_motion')

local countdown<const>, input_delay<const> = 703, 15

local join<const> = function(cabinet)
	for port = 0, 1 do
		local player<const> = cabinet.ports[port]
		if not player.paid and cabinet.credits > 0 and (cabinet.pressed >> player.shift) & 128 ~= 0 then
			player.paid = true
			cabinet.credits = cabinet.credits - 1
		end
	end
end

-- 1d46e and 1d450 share their random stream with the opponent draw.
local sparks<const> = function(cabinet)
	for i = 0, 1 do
		local spark<const> = cabinet.sparks[i]
		if cabinet.tick == spark.due then
			local roll<const> = random(cabinet)
			spark.x = 240 - roll % 176
			spark.y = 48 - (roll >> 12)
			spark.born = cabinet.tick
			local wait<const> = i == 0 and (random(cabinet) & 63) or (roll >> 4) & 31
			spark.due = cabinet.tick + 32 + wait
		end
	end
end

-- Both seats share one countdown. Resolve in port order: simultaneous
-- confirmations of the same member give the second seat the other kit.
local members<const> = function(cabinet)
	sparks(cabinet)
	local done, active = 0, 0
	for port = 0, 1 do
		local player<const> = cabinet.ports[port]
		if not player.paid then
			player.blink = (player.blink - 1) & 127
			if cabinet.timer < 0 or cabinet.credits == 0 or (cabinet.pressed >> player.shift) & 128 == 0 then goto next_pad end
			player.paid = true
			cabinet.credits = cabinet.credits - 1
			cabinet.timer = countdown
			player.unlock_at = cabinet.tick + input_delay
		end
		active = active + 1
		player.director:update()
		if player.director.current_id == 'chosen' then done = done + 1 end
		::next_pad::
	end
	if cabinet.timer >= 0 then cabinet.timer = cabinet.timer - 1 end
	return done == active and (active == 2 or cabinet.timer < 0)
end

local countries<const> = function(cabinet)
	sparks(cabinet)
	local done, flashing = true, false
	for port = 0, 1 do
		local player<const> = cabinet.ports[port]
		if not player.paid then
			player.blink = (player.blink - 1) & 127
		elseif player.director.active_frame_work then
			-- A confirmation consumes its own turn. An expired countdown
			-- can skip the rest of the flash only on the following turn.
			if player.country < 0 then done = false end
			player.director:update()
			if player.director.current_id == 'flash' then flashing = true end
		end
	end
	if done then return not flashing or cabinet.timer < 0 end
	if cabinet.timer >= 0 then cabinet.timer = cabinet.timer - 1 end
end

local register_states<const> = function(states, phase)
	station.register()
	states.opening = {
		entering_state = function(self)
			self.phase = phase
			self.timer, self.scroll = -1, 0
			local options<const> = {cabinet = self}
			self.selection = scene_library.instantiate('selection', {[0]=options, options})
			self.ports = self.selection.members
			self.sparks = { [0] = {}, {} }
			join(self)
		end,
		timelines = {
			member_zoom = { def = motion.opening, on_finished = '/members' },
		},
		update = function(self)
			self:sample_menu()
			join(self) -- 1d8ce: the second seat can still join during the zoom.
			self.timelines:advance('member_zoom')
		end,
	}
	states.members = {
		entering_state = function(self)
			self.timer = countdown
			for port = 0, 1 do
				self.sparks[port].due = self.tick
				self.ports[port].unlock_at = self.tick + input_delay
			end
			-- The last opening turn is also the first member turn.
			members(self)
		end,
		update = function(self)
			self:sample_menu()
			if members(self) then return '/change_board' end
		end,
	}
	states.change_board = {
		timelines = {
			team_slide = { def = motion.change_board, on_finished = '/countries' },
		},
		update = function(self)
			self:sample_menu()
			sparks(self)
			self.timelines:advance('team_slide')
		end,
	}
	states.countries = {
		entering_state = function(self)
			self.timer, self.scroll = countdown, 512 << 16
			for port = 0, 1 do
				local player<const> = self.ports[port]
				if player.paid then player.state_machines:dispatch('show_flags') end
			end
		end,
		update = function(self)
			self:sample_menu()
			if countries(self) then return '/hold_teams' end
		end,
	}
	states.hold_teams = {
		timelines = {
			team_hold = { def = motion.hold, on_finished = '/exit_zoom' },
		},
		update = function(self)
			self:sample_menu()
			sparks(self)
			self.timelines:advance('team_hold')
		end,
	}
	states.exit_zoom = {
		entering_state = function()
			music.band.fade(*sample_sequence)
		end,
		timelines = {
			team_zoom = { def = motion.exit_zoom, on_finished = '/start_cup' },
		},
		update = function(self)
			self:sample_menu()
			self.timelines:advance('team_zoom')
		end,
		exiting_state = music.band.stop,
	}
end

local draw_field<const> = function(cabinet)
	local left<const>, right<const> = cabinet.ports[0], cabinet.ports[1]
	local port<const> = left.paid and 0 or 1
	local lead<const> = cabinet.ports[port]
	local season<const> = cup.new(lead.country, lead.member, port)
	local away
	if left.paid and right.paid then
		local second<const> = season.pads[1]
		second.member = right.member
		second.side = right.country == left.country and 0 or 1
		if second.side == 1 then away = right.country end
	end
	for seat = 0, 1 do season.pads[seat].dye = cabinet.ports[seat].dye end
	if not away then away = cup.first_opponent(cabinet, lead.country) end
	return season, away
end

return { register_states = register_states, draw_field = draw_field }
