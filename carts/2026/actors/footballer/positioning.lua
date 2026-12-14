local library<const> = require('cartlib/fsm/library')
local flags<const> = require('rules/ball_flags')
local kit<const> = require('content/footballer_poses')
local geo<const> = require('game/geometry')
local scan<const> = require('game/relations').scan
local challenge<const> = require('actors/footballer/challenges')
local intercept<const>: *u8 = geo.intercept

local stand<const> = function(self)
	scan(self.scene.members.match, self, self.x, self.y)
	self.target = (self.bearing + 16) & 0xe0
	self:turn_toward(self.target)
	self.last_face = self.facing
	if self.distance <= 0x400 then self:set_ready_stance() end
end

-- Receiving the ball changes how the next stride is resolved, even
-- before the player is free to choose a new run.
local stride<const> = function(self)
	local match<const> = self.scene.members.match
	local before<const> = self.facing
	local x<const>, y<const> = self:step_for_ai()
	self.moving = true
	scan(match, self, x, y)
	if self.has_ball then
		self.held_ticks = self.held_ticks + 1
		challenge.carry(match, self, x, y, before)
	else
		challenge.shadow(self, x, y)
	end
end

-- 2ee44: screen the goal halfway to the live ball, not the position
-- where the defender started waiting.
local screen_goal<const> = function(self)
	if not self.defending then return '/shape' end
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	local bx<const>, by<const> = ball.x // 65536, ball.y // 65536
	local heading<const>, distance<const> = geo.polar(
		bx + (0x1900 - bx) // 2 - self.x, by + (0xe80 - by) // 2 - self.y)
	if distance <= 64 then return '/shape' end
	self.target = heading
	local x<const>, y<const> = self:step_for_ai()
	self.moving = true
	if distance > 512 then
		scan(match, self, x, y)
		challenge.shadow(self, x, y)
	else
		self.x, self.y = x, y
		local facing<const> = geo.polar(bx - x, by - y)
		if ((facing - self.target + 32) & 0xc0) ~= 128 then
			self.facing, self.target, self.stride = facing, facing, kit.ready
		elseif self.facing ~= self.target then
			self.state_machines:dispatch('look_back')
		end
	end
end

local press<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const>, owner<const> = match.ball, match.owner
	local speed = ball.speed
	if ball.flags & flags.held ~= 0 and (not owner.control or owner.command & 15 ~= 15) then
		speed = owner.walk + owner.boost
	end
	self.target = speed > 16 and (self.bearing + 16) & 0xe0 or self.bearing
	self.pursuing = true
	local phase<const> = (match.field_clock + match.tick) & 7
	self.run_left = math.max(4, 22 + (match.round <= 1 and 3 or 0)
		- ((phase + match.difficulty) >> 2) - match.skill - match.round)
	stride(self)
end

-- A human team's support defender leads a fast ball instead of
-- committing to the CPU opponent's delayed tackle.
local intercept_pass<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	local speed<const> = ball.flags & flags.held ~= 0 and match.owner.walk + match.owner.boost or ball.speed
	if speed <= 16 then
		self.target = self.bearing
	else
		local sector<const> = ((self.bearing - ball.heading + 8) & 0xf0) >> 4
		self.target = (ball.heading + intercept[sector]) & 0xe0
	end
	self.run_left = 7 - (match.skill >> 1)
	stride(self)
end

local pursue<const> = function(self)
	if not self.defending then return '/recover' end
	if self.run_left == 0 then return '/shape' end
	self.run_left = self.run_left - 1
	stride(self)
end

-- Entry consumes the first turn. Only admitted CPU turns count down;
-- a duel, pivot or human controller can own the intervening frames.
local register<const> = function()
	library.register('positioning', {
		initial = 'shape',
		on = { interrupted = '/shape', leave_position = '/shape' },
		states = {
			shape = {},
			watch = {
				entering_state = function(self)
					local match<const> = self.scene.members.match
					local offscreen<const> = self.screen_x < -240 or self.screen_x >= 240
					self.run_left = math.max(5, 20 + (match.round <= 1 and 3 or 0)
						- (match.difficulty >> 2) - match.skill - match.round
						+ (offscreen and 8 or 0) + (math.abs(self.x) >= 0x1200 and 1 or 0))
					stand(self)
				end,
				update = function(self)
					-- The reaction delay survives a turnover (2e7c2).
					if self.run_left == 0 then
						if self.defending and not self.has_ball then return '/press' end
						return '/shape'
					end
					self.run_left = self.run_left - 1
					stand(self)
				end,
			},
			press = { entering_state = press, update = pursue },
			intercept = { entering_state = intercept_pass, update = pursue },
			cover_delay = {
				entering_state = function(self)
					self.run_left = 15
					stand(self)
				end,
				update = function(self)
					if not self.defending then return '/shape' end
					if self.run_left == 0 then
						if not self.has_ball and self.distance >= 0x300 then return '/cover' end
						return '/shape'
					end
					self.run_left = self.run_left - 1
					stand(self)
				end,
			},
			cover = { entering_state = screen_goal, update = screen_goal },
			carry = {
				entering_state = stride,
				update = function(self)
					if self.defending or self.run_left == 0 then return '/shape' end
					self.run_left = self.run_left - 1
					stride(self)
				end,
			},
			recover = {
				entering_state = function(self)
					self.run_left = 11 - (self.scene.members.match.difficulty >> 3)
					self.pursuing = false
					stand(self)
				end,
				update = function(self)
					if self.run_left == 0 then return '/shape' end
					self.run_left = self.run_left - 1
					stand(self)
				end,
			},
			hold_space = {
				entering_state = function(self)
					self.run_left = 12
					stand(self)
				end,
				update = function(self)
					if self.run_left == 0 then return '/shape' end
					self.run_left = self.run_left - 1
					stand(self)
				end,
			},
		},
	})
end

return { register = register, stand = stand }
