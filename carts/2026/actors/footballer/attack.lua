local library<const> = require('cartlib/fsm/library')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local challenge<const> = require('actors/footballer/challenges')
local scan<const> = require('game/relations').scan
local kick<const> = require('game/kick')

-- A pivot can finish on the turn that issues the kick.
local pivot<const> = function(self)
	self.command = 63
	challenge.pivot(self, self.facing, false)
end

local aim<const> = function(self)
	scan(self.scene.members.match, self, self.x, self.y)
	self:turn_toward(self.target)
	self.last_face = self.facing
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
					local match<const> = self.scene.members.match
					if match.owner == self then
						kick.pass(match, self, self.x, self.y, self.pass_speed, self.pass_reach)
					end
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
		},
	})
end

return { register = register }
