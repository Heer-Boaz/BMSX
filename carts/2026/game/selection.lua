local rom<const> = require('bmsx/assets')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local random<const> = require('game/random').advance
local cup<const> = require('game/cup')
local sound<const> = require('game/sound')
local cells<const>: *u8 = rom.bin_ic_select_addr
local offsets<const>: *u8 = cells+30
local flares<const>: *u8 = cells+38
local motion<const> = require('content/selection_motion')

local join<const> = function(cabinet)
	for port = 0, 1 do
		local player<const> = cabinet.ports[port]
		if not player.paid and cabinet.credits > 0 and cabinet.pressed & (128 << (8 * port)) ~= 0 then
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

-- 1c1e6..1c21e. Two alternating slots cover all overlapping 39-tick bursts.
local animate_member<const> = function(cabinet, player, port)
	local index<const> = player.sequence
	local burst<const> = player.bursts[player.next_burst]
	player.next_burst = player.next_burst ~ 1
	burst.x = port == 0 and 64 - flares[index] or 256 + flares[index]
	burst.y = 224 - flares[index + 1]
	burst.until_tick = cabinet.tick + 39
	player.wait = flares[index + 2] + 1
	player.remain = player.remain - 1
	player.sequence = index + 3
	sound.play(0x2a)
end

local members<const> = function(cabinet)
	sparks(cabinet)
	local done, active = 0, 0
	for port = 0, 1 do
		local player<const> = cabinet.ports[port]
		local edge<const> = (cabinet.pressed >> (8 * port)) & 255
		if not player.paid then
			player.blink = (player.blink - 1) & 127
			if cabinet.timer < 0 or cabinet.credits == 0 or edge & 128 == 0 then goto next_pad end
			player.paid = true
			cabinet.credits = cabinet.credits - 1
			cabinet.timer = 703
			player.wait = 15
		end
		active = active + 1
		if player.wait > 0 then
			player.wait = player.wait - 1
		elseif player.member >= 0 then
			if player.remain > 0 then
				animate_member(cabinet, player, port)
			else
				done = done + 1
				if edge & 48 ~= 0 and cabinet.timer >= 0 then cabinet.timer = cabinet.timer & ~63 end
			end
		elseif cabinet.timer >= 0 and edge & 12 ~= 0 then
			player.dx = edge & 8 ~= 0 and 1 or -1
			player.cursor = (player.cursor + player.dx) & 7
			player.wait = 6
		elseif edge & 48 ~= 0 or cabinet.timer < 0 then
			player.member = player.cursor
			local other<const> = cabinet.ports[1 - port]
			if other.member == player.member then player.dye = 1 - other.dye end
			local index<const> = offsets[player.member]
			player.sequence, player.remain = index + 1, flares[index] + 1
		end
		::next_pad::
	end
	if cabinet.timer >= 0 then cabinet.timer = cabinet.timer - 1 end
	return done == active and (active == 2 or cabinet.timer < 0)
end

local move_flag<const> = function(player, edge)
	local x, y = 0, 0
	if edge & 8 ~= 0 then x = 1
	elseif edge & 4 ~= 0 then x = -1
	elseif edge & 1 ~= 0 then y = -1
	else y = 1 end
	local column<const> = player.cursor % 6 + x
	local row<const> = player.cursor // 6 + y
	if column >= 0 and column < 6 and row >= 0 and row < 5 then
		player.cursor = column + row * 6
		player.dx, player.dy, player.wait = x, y, 9
	end
end

local countries<const> = function(cabinet)
	sparks(cabinet)
	local done, flashing = true, false
	for port = 0, 1 do
		local player<const> = cabinet.ports[port]
		if not player.paid then
			player.blink = (player.blink - 1) & 127
		elseif player.wait > 0 then
			player.wait = player.wait - 1
			done = false
		elseif player.country < 0 then
			done = false
			local edge<const> = (cabinet.pressed >> (8 * port)) & 255
			if cabinet.timer >= 0 and edge & 15 ~= 0 then
				move_flag(player, edge)
			elseif edge & 48 ~= 0 or cabinet.timer < 0 then
				player.country = cells[player.cursor]
				player.flash = 22
				sound.play(0x2a)
			end
		end
		if player.flash > 0 then
			player.flash = player.flash - 1
			flashing = true
		end
	end
	if done then
		return not flashing or cabinet.timer < 0
	elseif cabinet.timer >= 0 then
		cabinet.timer = cabinet.timer - 1
	end
end

local register_states<const> = function(states, phase)
	states.opening = {
		entering_state = function(self)
			self.phase = phase
			self.timer, self.scroll = -1, 0
			self.ports = {}
			self.sparks = { [0] = {}, {} }
			for port = 0, 1 do
				self.ports[port] = {
					paid = false, member = -1, country = -1, cursor = port * 7,
					wait = 0, dx = 0, dy = 0, dye = 0, sequence = -1, remain = 0,
					flash = 0, blink = 127, next_burst = 0,
					bursts = { [0] = { until_tick = 0 }, { until_tick = 0 } },
				}
			end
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
			self.timer = 703
			for port = 0, 1 do
				self.sparks[port].due = self.tick
				self.ports[port].wait = 15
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
			self.timer, self.scroll = 703, 512 << 16
			for port = 0, 1 do
				local player<const> = self.ports[port]
				player.cursor, player.wait = port * 5, 16
				player.dx, player.dy = 0, 0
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

return { register_states = register_states, draw_field = draw_field, world = cells }
