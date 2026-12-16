local referee<const> = require('content/continue_referee')
local rules<const> = require('rules/tournament')
local teams<const> = require('game/teams')
local controls<const> = require('game/controls')
local cup<const> = require('game/cup')
local stands<const> = require('game/stands')
local scoreboard<const> = require('game/score')
local actions<const> = require('game/switches').actions
local start<const>, up_or_down<const> = 0x80, 0x03
-- The watch counts ten-thousandths. A button edge spends a whole second.
local initial_watch<const>, watch_step<const>, second<const> = 200066, 167, 10000

-- The two ports can pay independently up to the end of the acceptance
-- animation. Only paying players can operate the drawn-match menu.
local read_ports<const> = function(match, paid_only)
	local offer<const> = match.result
	local confirm, move = false, false
	for port = 0, 1 do
		local pad<const> = match.cup.pads[port]
		if pad.side >= 0 then
			local edge<const> = (offer.pressed >> pad.shift) & 255
			local seat<const> = 1 << port
			if edge & start ~= 0 and offer.paid & seat == 0 and match.credits ~= 0 then
				match.credits = match.credits - 1
				offer.paid = offer.paid | seat
				controls.admit(pad)
				match.score.fraction = scoreboard.paid_entry
			end
			if not paid_only or offer.paid & seat ~= 0 then
				confirm = confirm or edge & start ~= 0 or offer.pressed & actions[port] ~= 0
				move = move or edge & up_or_down ~= 0
			end
		end
	end
	return confirm, move
end

local resume<const> = function(match)
	local offer<const> = match.result
	local pads<const> = match.cup.pads
	-- 3D2E: recompute before the unpaid side receives its CPU row.
	if offer.versus then
		match.difficulty=rules.field_level(match.round,offer.paid==3)
		teams.renew(match,offer.paid)
	end
	for port=0,1 do
		local pad<const> = pads[port]
		if offer.paid&(1<<port)==0 then
			if offer.versus and offer.choice~=0 then
				match.stations[port].director:transition_to('/reserved')
			else
				controls.leave(match,pad)
			end
		end
	end
	local first<const> = offer.paid&1~=0 and pads[0] or pads[1]
	cup.represent(match,first.side)
	if offer.choice==0 then return '/penalties' end
	if not offer.versus then return '/retry' end

	scoreboard.start_period(match.score,pads)
	-- 3D78 → 3C48: only a new period advances the automatic Super
	-- lockout (FE → FF → 00). A late join merely adds time.
	if match.super_wait_periods>0 then match.super_wait_periods=match.super_wait_periods-1 end
	match.flow:transition_to(offer.field_state)
	match.result=nil
	stands.opening()
	return '/idle'
end

local advance_referee<const> = function(match)
	match.result.age = match.result.age + 1
	scoreboard.flags(match.score)
	match.timelines:advance('offer_referee')
end

-- A second seat can still join while the labels move, but the menu
-- only accepts a choice between the two animations.
local animate_menu<const> = function(match)
	read_ports(match, true)
	match.timelines:advance('offer_menu')
end

local register_states<const> = function(states)
	states.offer = {
		initial = 'approach',
		entering_state = function(self)
			self:emit('continue_offered')
			local offer<const> = self.result
			offer.age, offer.portrait, offer.paid = 0, -1, 0
			offer.choice = nil
			offer.watch, offer.watch_on, offer.sign = initial_watch, false, false
			-- A second offer after a shootout buys a new match, not extra time.
			if self.shootout then offer.versus = false end
		end,
		exiting_state = function(self) self:emit('continue_decided') end,
		update = advance_referee,
		states = {
			approach = {
				timelines = {
					offer_referee = { def = referee.approach, on_finished = '/offer/waiting' },
				},
			},
			-- The same loop continues across payment, PK selection and confirmation.
			waiting = {
				initial = 'show_watch',
				timelines = { offer_referee = { def = referee.wait } },
				states = {
					show_watch = {
						entering_state = function(self)
							-- E688 -> D8BC: even the renewing player loses the old action.
							for port=0,1 do
								local pad<const> = self.cup.pads[port]
								if pad.actor then
									controls.end_order(self,pad)
									self.stations[port].director:transition_to('/idle')
								end
							end
							self.order_time = 0
							self.result.watch_on = true
							self.result.sign = self.credits == 0
						end,
						timelines = {
							offer_menu = { def = referee.show_watch, on_finished = '/offer/waiting/countdown' },
						},
						update = function(self) self.timelines:advance('offer_menu') end,
					},
					countdown = {
						entering_state = function(self)
							if self.credits ~= 0 then self.result.sign = false end
						end,
						update = function(self)
							local offer<const> = self.result
							if self.credits ~= 0 then offer.sign = false end
							-- e716: payment still consumes the current watch tick.
							local paid<const> = offer.paid
							local confirm<const> = read_ports(self, false)
							if paid == 0 then
								offer.watch = offer.watch - (confirm and second or watch_step)
								if offer.watch >= 0 then return end
								offer.watch = 0
								if offer.paid == 0 then return '/refused' end
							end
							offer.sign = false
							local goals<const> = self.score.goals
							if goals[0] ~= goals[1] or self.shootout or self.is_final then return '/accepted' end
							return '/offer/waiting/unfold'
						end,
					},
					unfold = {
						entering_state = function(self)
							self.result.watch_on, self.result.choice = false, 0
						end,
						timelines = {
							offer_menu = { def = referee.unfold, on_finished = '/offer/waiting/choice' },
						},
						update = animate_menu,
					},
					choice = {
						entering_state = function(self)
							self.result.open_scale, self.result.other_scale = nil, 256
						end,
						timelines = { offer_menu = { def = referee.choose } },
						update = function(self)
							local confirm<const>, move<const> = read_ports(self, true)
							if confirm or self.timelines:advance('offer_menu').ended then
								return '/offer/waiting/confirm'
							end
							if move then self.result.choice = 1 - self.result.choice end
						end,
					},
					confirm = {
						timelines = {
							offer_menu = { def = referee.fold, on_finished = '/accepted' },
						},
						update = animate_menu,
					},
				},
			},
		},
	}
	local close_offer<const> = function(self) self:emit('continue_closed') end
	states.accepted = {
		exiting_state = close_offer,
		entering_state = function(self)
			self.result.other_scale = 0
		end,
		timelines = {
			offer_referee = {
				def = referee.accepted,
				play_options = function(self)
					local offer<const> = self.result
					if offer.versus and offer.choice~=0 then return referee.extend end
				end,
				on_finished = resume,
			},
		},
		update = function(self)
			read_ports(self, false)
			advance_referee(self)
		end,
	}
	states.refused = {
		exiting_state = close_offer,
		timelines = {
			offer_referee = { def = referee.refused, on_finished = '/game_over' },
		},
		update = advance_referee,
	}
end

return { register_states = register_states }
