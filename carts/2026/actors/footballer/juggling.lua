local challenge<const> = require('actors/footballer/challenges')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local kit<const> = require('content/footballer_poses')
local flags<const> = require('rules/ball_flags')
local geo<const> = require('game/geometry')

-- A5F2: lift in place, draw the ball back, then send it forwards.
-- The next contact follows the falling ball, not the end of the pose.
local touches<const> = {
	{ pose = kit.trap_low, speed = 0, turn = 128, height = 0x94 },
	{ pose = kit.trap_mid, speed = 2, turn = 128, height = 0xec },
	{ pose = kit.trap_high, speed = 2, turn = 0, height = 0x50 },
}

local begin<const> = function(self)
	self.carry_steps, self.juggle_grace, self.juggle_touch = 0, 6, 1
	if self.scene.members.match.ball.z >= 0x500000 then return '/juggling/settle' end
	return '/juggling/lift'
end

local lift<const> = function(self)
	local ball<const> = self.scene.members.match.ball
	if self.juggle_touch == 1 then
		local dx<const>, dy<const> = geo.vector(self.facing, 0x50)
		ball.flags = ball.flags | flags.stopped
		ball.x = ((self.x + dx // 65536) << 16) | (ball.x & 65535)
		ball.y = ((self.y + dy // 65536) << 16) | (ball.y & 65535)
	end
	local touch<const> = touches[self.juggle_touch]
	ball.speed, ball.heading, ball.vz = touch.speed, (self.facing + touch.turn) & 255, 0x200000
	self.action = touch.pose
end

-- A57A / A5C0: releasing the button during the drawing is allowed.
-- Moving the stick spends the same grace period in either phase.
-- A500 and A5DA check control only while waiting for the ball, not during the 18-tick pose.
local released<const> = function(self, neutral)
	if neutral then self.juggle_grace = 6 else self.juggle_grace = self.juggle_grace - 1 end
	return self.juggle_grace < 0 or not self.has_ball
end

local state<const> = {
	exiting_state = function(self)
		self.held_ticks = 0
		if self.has_ball then
			local ball<const> = self.scene.members.match.ball
			ball.flags, ball.heading = ball.flags & ~flags.stopped, self.facing
		end
	end,
	states = {
		settle = {
			entering_state = function(self) challenge.stationary(self.scene.members.match,self) end,
			update = function(self)
				if released(self, self.command & 63 == 47) or not self.control then return '/ready' end
				local match<const> = self.scene.members.match
				if match.ball.z < 0x500000 then return '/juggling/lift' end
				challenge.stationary(match,self)
			end,
		},
		lift = {
			entering_state = lift,
			timelines = { kick_pose = {
				def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(18) },
				on_finished = '/juggling/fall',
			} },
			update = function(self)
				if released(self, self.command & 15 == 15) then return '/ready' end
				self.timelines:advance('kick_pose')
			end,
			exiting_state = function(self) self.action = 0 end,
		},
		fall = {
			update = function(self)
				local ball<const> = self.scene.members.match.ball
				if self.has_ball and ball.vz < 0 and ball.z // 65536 < touches[self.juggle_touch].height then
					self.juggle_touch = self.juggle_touch % #touches + 1
					return '/juggling/lift'
				end
				if released(self, self.command & 63 == 47) or not self.control then return '/ready' end
			end,
		},
	},
}

return { begin = begin, state = state }
