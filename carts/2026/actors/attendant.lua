local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local library<const> = require('cartlib/fsm/library')
local flags<const> = require('rules/ball_flags')
local rng<const> = require('game/random').advance
local clips<const> = require('content/sideline')

local attendant<const> = {}
setmetatable(attendant, { __index = world_object })

-- 22bcc / 22cb0. The reflection belongs to this field turn. Both
-- watching and gesturing allow contact; the hit poses do not.
local contact<const> = function(self, ball)
	if ((self.dx + 128) & 65535) >= 256 or ((self.dy + 64) & 65535) >= 192 or (ball.z >> 16) >= 200 then return end
	self:emit('attendant_struck')
	ball.flags = ball.flags | flags.reflected
	ball.heading = ball.heading ~ 128
	ball.speed = ball.speed - (ball.speed >> 3)
	return self.animated and '/stagger' or '/deflect'
end

-- 22d5a: a wedge about the ball, not the current striker. The
-- zero-width centre belongs to direction 1.
local watch<const> = function(self)
	local match<const> = self.scene.members.match
	-- The delay draw precedes even a first-turn hit. A gesture due on
	-- this turn, by contrast, yields to contact before its first sample.
	if self.animated and not self.delay then self.delay = (rng(match) & 63) + 4 end
	local ball<const> = match.ball
	if ball.flags & flags.past_goal_line ~= 0 then
		local hit<const> = contact(self, ball)
		if hit then return hit end
	end
	if self.hold < 0 then
		if self.animated and self.delay < 0 then return '/gesture' end
		local half<const> = math.abs(self.dx) >> 1
		self.cell = (self.animated and 0 or 18) + (self.dy >= half and 1 or (self.dy < -half and 2 or 0))
		self.hold = self.period
	end
	self.hold = self.hold - 1
	if self.hold < 0 and self.animated then self.delay = self.delay - 1 end
end

local gesture<const> = function(self)
	local ball<const> = self.scene.members.match.ball
	if ball.flags & flags.past_goal_line ~= 0 then
		local hit<const> = contact(self, ball)
		if hit then return hit end
	end
	self.timelines:advance('body')
end

local advance<const> = function(self)
	self.timelines:advance('body')
end

function attendant.register()
	library.register('attendant', {
		initial = 'offscreen',
		on = { leave_view = '/offscreen' },
		states = {
			offscreen = {
				entering_state = function(self) self.double = false end,
				on = { enter_view = '/watch' },
			},
			watch = {
				entering_state = function(self) self.hold, self.delay = -1, nil end,
				update = watch,
			},
			gesture = {
				timelines = { body = { def = clips.gesture, on_finished = '/watch' } },
				update = gesture,
			},
			deflect = {
				timelines = { body = { def = clips.deflect, on_finished = '/hold' } },
				update = advance,
			},
			stagger = {
				entering_state = function(self)
					self.double, self.shift = true, self.sx < 0 and -4 or 4
				end,
				timelines = { body = { def = clips.stagger, on_finished = '/hold' } },
				update = advance,
			},
			hold = {},
		},
	})
	prefab.define({
		def_id = 'attendant', class = attendant,
		components = { timeline_component.new, fsm_component.factory({'attendant'}) },
	})
end

function attendant:initialize()
	self.scene.members.match.goal_line[self.slot] = self
end

function attendant:bind()
	self.director = self.state_machines:get_machine('attendant')
end

return attendant
