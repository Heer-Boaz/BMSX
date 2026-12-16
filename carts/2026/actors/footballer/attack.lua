local library<const> = require('cartlib/fsm/library')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local challenge<const> = require('actors/footballer/challenges')
local scan<const> = require('game/relations').scan
local kick<const> = require('game/kick')
local sound<const> = require('game/sound')
local stands<const> = require('game/stands')
local cues<const> = require('audio/field_cues')
local ball_flags<const> = require('rules/ball_flags')

-- The CPU gets a turn only after the current physical move releases
-- the player. A pivot or backheel can therefore finish on the very
-- turn that issues the kick, without a second countdown here.
local pivot<const> = function(self)
	self.command = 63
	challenge.pivot(self, self.facing, false)
end

local aim<const> = function(self)
	scan(self.scene.members.match, self, self.x, self.y)
	self:turn_toward(self.target)
	self.last_face = self.facing
end

local deliver<const> = function(self)
	local match<const> = self.scene.members.match
	if match.owner == self then
		kick.pass(match, self, self.x, self.y, self.pass_speed, self.pass_reach)
	end
end

local register<const> = function()
	library.register('attack', {
		initial = 'ready',
		on = { interrupted = '/ready', abandon_attack = '/ready' },
		states = {
			ready = {
				on = {
					aim_pass = '/aim',
					turn_to_pass = '/pass_pivot',
					turn_to_shoot = '/shot_pivot',
					backheel = '/backheel',
				},
			},
			aim = {
				timelines = {
					attack_pose = {
						def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(5), apply = aim },
						on_finished = '/pass',
					},
				},
				update = function(self) self.timelines:advance('attack_pose') end,
			},
			pass_pivot = {
				entering_state = pivot,
				update = function() return '/pass' end,
			},
			shot_pivot = {
				entering_state = pivot,
				update = function() return '/shot' end,
			},
			pass = {
				entering_state = function(self)
					deliver(self)
					self.state_machines:dispatch('pass_follow')
					return '/ready'
				end,
			},
			shot = {
				entering_state = function(self)
					kick.shoot(self.scene.members.match,self,self.target,false)
					return '/ready'
				end,
			},
			backheel = {
				entering_state = function(self)
					-- A6A8 locks the ball to the boot before the windup.
					if stands.boot_lock then self:emit('crowd_boot_lock') end
					local ball<const> = self.scene.members.match.ball
					ball.flags = ball.flags | ball_flags.stopped
					ball.x, ball.y = (self.x << 16) | (ball.x & 65535), (self.y << 16) | (ball.y & 65535)
					ball.vx, ball.vy = 0, 0
					self.state_machines:dispatch('heel_windup')
				end,
				update = function(self)
					local facing<const> = self.facing
					deliver(self)
					sound.play(cues.super_tech)
					sound.play(cues.fine_play)
					self.facing = facing
					self.state_machines:dispatch('heel_follow')
					return '/ready'
				end,
			},
		},
	})
end

return { register = register }
