local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local library<const> = require('cartlib/fsm/library')
local rng<const> = require('game/random').advance
local reactions<const> = require('content/coach_reactions')
local clips<const> = require('content/sideline')

local member<const> = {}
setmetatable(member, { __index = world_object })

local advance<const> = function(self)
	self.timelines:advance('body')
end
local motion<const> = function(def, finished, enter)
	return {
		entering_state = enter,
		timelines = { body = { def = def, on_finished = finished } },
		update = advance,
	}
end

-- A coach may receive several instructions offscreen. Consume only the
-- latest one, on his next projected turn, including a repeated reaction.
local response<const> = {
	[reactions.concede] = '/concede',
	[reactions.two_down] = '/disappointed',
	[reactions.disappointed] = '/disappointed',
	[reactions.goal] = '/goal',
	[reactions.celebrate] = '/celebrate',
	[reactions.kickoff] = '/watch',
	[reactions.summon] = '/goal',
	[reactions.protest] = '/concede',
}

local watch<const> = function(self)
	self.cell = self.kit * 28
	self.wait = 90 + (rng(self.scene.members.match) & 255)
end

local gesture<const> = function(self)
	self.wait = self.wait - 1
	if self.wait == 0 then
		self.repeats = 3 + (rng(self.scene.members.match) & 3)
		return self.kit == 0 and '/home' or '/away'
	end
end

local coach<const> = {
	initial = 'ready',
	on = { react = '/respond' },
	states = {
		ready = { update = function() return '/watch' end },
		watch = { entering_state = watch, update = gesture },
		respond = { entering_state = function(self)
			local state<const> = response[self.reaction]
			self.reaction = nil
			return state
		end },
		concede = motion(clips.concede),
		disappointed = motion(clips.disappointed),
		celebrate = motion(clips.celebrate),
		goal = motion(clips.goal, '/hold'),
		hold = {},
	},
}

-- 23328: a single random word supplies both the number of repetitions
-- and the rest before the next exercise. Recovery consumes the first rest turn.
local exercise<const> = function(self)
	local draw<const> = (rng(self.scene.members.match) & 0x77f) + 0x310
	self.repeats, self.wait = draw >> 8, (draw & 255) - 1
end

local rest<const> = function(next_exercise)
	return {
		entering_state = function(self) self.cell = 0 end,
		update = function(self)
			self.wait = self.wait - 1
			if self.wait == 0 then return next_exercise end
		end,
	}
end

local substitute<const> = {
	initial = 'ready',
	states = {
		ready = { update = function() return '/first' end },
		rest_first = rest('/second'),
		rest_second = rest('/first'),
	},
}

-- Count only completed strips. The decision state can select the same
-- pair again without relying on an FSM self-transition to restart playback.
local sequence<const> = function(states, name, program, after, enter)
	local decide<const> = '/' .. name .. '_decide'
	local repeat_pair<const> = '/' .. name .. '_pair'
	local recover<const> = '/' .. name .. '_finish'
	states[name] = motion(program.start, decide, enter)
	states[name .. '_pair'] = motion(program.repeat_pair, decide)
	states[name .. '_decide'] = { entering_state = function(self)
		self.repeats = self.repeats - 1
		return self.repeats > 0 and repeat_pair or recover
	end }
	states[name .. '_finish'] = motion(program.finish, after)
end

function member.register()
	sequence(coach.states, 'home', clips.home, '/watch')
	sequence(coach.states, 'away', clips.away, '/watch')
	sequence(substitute.states, 'first', clips.first, '/rest_first', exercise)
	sequence(substitute.states, 'second', clips.second, '/rest_second', exercise)
	library.register('coach', coach)
	library.register('substitute', substitute)
	for _, role in ipairs({'coach', 'substitute'}) do
		prefab.define({
			def_id = role, class = member,
			components = { timeline_component.new, fsm_component.factory({role}) },
			defaults = { visible = false, pose = 0, cell = 0, coach = role == 'coach' },
		})
	end
end

function member:initialize()
	local bench<const> = self.scene.members.match.bench
	bench[self.seat] = self
	if self.coach then bench.coaches[self.kit] = self end
end

function member:bind()
	self.director = self.state_machines:get_machine(self.coach and 'coach' or 'substitute')
end

function member:perform(far)
	if self.reaction then
		self.state_machines:dispatch('react')
	elseif self.director.active_frame_work then
		self.director:update()
	end
	if self.coach then self.pose = 0x13a3 + self.cell + (far and (14 + self.kit) or 0)
	else self.pose = 0x140f + self.cell + (far and 6 or 0) end
end

return member
