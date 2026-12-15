local cues<const> = require('audio/field_cues')
local referee<const> = require('content/continue_referee')
local controls<const> = require('game/controls')
local cup<const> = require('game/cup')
local sound<const> = require('game/sound')
local stands<const> = require('game/stands')
local flags<const> = require('game/score').flags

-- The two ports can pay independently up to the end of the acceptance
-- animation. Only paying players can operate the drawn-match menu.
local read_ports<const> = function(match,offer,paid_only)
	local keys=0
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.side>=0 then
			local edge<const> = (offer.pressed>>pad.shift)&255
			local seat<const> = 1<<port
			if edge&128~=0 and offer.paid&seat==0 and match.credits~=0 then
				match.credits=match.credits-1
				offer.paid=offer.paid|seat
				match.score.fraction=255
			end
			if not paid_only or offer.paid&seat~=0 then keys=keys|edge end
		end
	end
	return keys
end

local resume<const> = function(match)
	local offer<const> = match.result
	local pads<const> = match.cup.pads
	for port=0,1 do
		local pad<const> = pads[port]
		if pad.side>=0 and offer.paid&(1<<port)==0 then controls.leave(match,pad) end
	end
	local first<const> = offer.paid&1~=0 and pads[0] or pads[1]
	cup.represent(match,first.side)
	if offer.choice==0 then return '/penalties' end
	if not offer.versus then return '/retry' end

	-- 3d18..3d78: extend this field with its score and ball. Only the
	-- paying ports return; two players buy three minutes rather than 90s.
	local score<const> = match.score
	score.minutes=pads[0].actor and pads[1].actor and 3 or 1
	score.seconds=score.minutes==3 and 0 or 30
	score.fraction=54
	match.flow:transition_to(offer.field_state)
	match.result=nil
	stands.start(0x3c);stands.start(0x6b)
	return '/idle'
end

local register_states<const> = function(states)
	states.offer = {
		initial = 'approach',
		entering_state = function(self)
			local offer<const> = self.result
			offer.age, offer.portrait, offer.paid = 0, -1, 0
			offer.choice, offer.fold_scale = nil, nil
			offer.watch, offer.watch_on, offer.sign = 200066, false, false
			-- A second offer after a shootout buys a new match, not extra time.
			if self.shootout then offer.versus = false end
		end,
		states = {
			approach = {
				timelines = {
					referee_approach = { def = referee.approach, on_finished = '/offer/waiting' },
				},
				update = function(self)
					flags(self.score)
					self.timelines:advance('referee_approach')
				end,
			},
			-- The same loop continues across payment, PK selection and confirmation.
			waiting = {
				initial = 'countdown',
				timelines = { referee_wait = { def = referee.wait } },
				update = function(self)
					flags(self.score)
					self.timelines:advance('referee_wait')
				end,
				states = {
					countdown = {
						entering_state = function(self)
							self.result.watch_on = true
							self.result.sign = self.credits == 0
						end,
						update = function(self)
							local offer<const> = self.result
							offer.age = offer.age + 1
							if offer.age == 1 then return end
							if self.credits ~= 0 then offer.sign = false end
							if offer.age == 2 then return end
							-- e716: payment still consumes the current watch tick.
							local paid<const> = offer.paid
							local keys<const> = read_ports(self, offer, false)
							if paid == 0 then
								offer.watch = offer.watch - (keys & 0xb0 ~= 0 and 10000 or 167)
								if offer.watch >= 0 then return end
								offer.watch = 0
								if offer.paid == 0 then return '/refused' end
							end
							offer.sign = false
							local goals<const> = self.score.goals
							if goals[0] ~= goals[1] or self.shootout or self.is_final then return '/accepted' end
							return '/offer/waiting/choice'
						end,
					},
					choice = {
						entering_state = function(self)
							self.result.watch_on = false
							self.result.choice, self.result.age = 0, 0
						end,
						update = function(self)
							local offer<const> = self.result
							local keys<const> = read_ports(self, offer, true)
							offer.age = offer.age + 1
							if offer.age <= 16 then return end
							if offer.age >= 616 or keys & 0xb0 ~= 0 then return '/offer/waiting/confirm' end
							if keys & 3 ~= 0 then offer.choice = 1 - offer.choice end
						end,
					},
					confirm = {
						timelines = {
							fold_choice = { def = referee.fold, on_finished = '/accepted' },
						},
						update = function(self)
							read_ports(self, self.result, true)
							self.timelines:advance('fold_choice')
						end,
					},
				},
			},
		},
	}
	states.accepted = {
		entering_state = function(self)
			self.result.age = 0
			sound.play(cues.continue_accepted)
		end,
		listen = {
			continue_whistle = function() sound.play(cues.whistle) end,
		},
		timelines = {
			referee_accept = { def = referee.accepted, on_finished = resume },
		},
		update = function(self)
			read_ports(self, self.result, false)
			flags(self.score)
			self.timelines:advance('referee_accept')
		end,
	}
	states.refused = {
		timelines = {
			referee_refuse = { def = referee.refused, on_finished = '/game_over' },
		},
		update = function(self)
			flags(self.score)
			self.timelines:advance('referee_refuse')
		end,
	}
end

return { register_states = register_states }
