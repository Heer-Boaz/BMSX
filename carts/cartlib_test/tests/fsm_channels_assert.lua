local world<const> = require('cartlib/world/world')
local prefab<const> = require('cartlib/world/prefab')
local machines<const> = require('cartlib/fsm/library')
local component<const> = require('cartlib/fsm/fsm_component')
local emitter<const> = require('cartlib/event_emitter')

return { kind = 'unit', tests = {
	input_routes = function()
		require('cartlib/gx/display').reset_320x240()
		world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1,
			frame_interval_vblanks = 1, ticks = {}, spaces = { 'stage' } })
		machines.register('mixed', {
			initial = 'waiting',
			on = {
				advance = '/done',
				change = function() error('direct input escaped the child') end,
			},
			listen = {
				change = function() error('owner event escaped the child') end,
				signal = { emitter = 'source', go = function(self, _, payload, sender)
					assert(sender.id == 'source')
					self.filtered = self.filtered + payload
				end },
			},
			states = {
				waiting = {
					on = { change = function(self, _, amount) self.direct = self.direct + amount end },
					listen = {
						change = function(self, _, amount) self.local_event = self.local_event + amount end,
						finish = '/done',
					},
				},
				done = {
					transition_guards = { can_enter = function(self) return self.allowed end },
					entering_state = function(self) self.completed = true end,
				},
			},
		})
		machines.register('monitor', {
			listen = { signal = { emitter = false, go = function(self, _, amount)
				self.observed = self.observed + amount
			end } },
		})
		prefab.define({ def_id = 'listener', components = { component.factory({ 'mixed', 'monitor' }) } })
		prefab.define({ def_id = 'sender' })
		local actor<const> = world.spawn('listener', { id = 'actor', direct = 0, local_event = 0, filtered = 0, observed = 0 })
		local source<const> = world.spawn('sender', { id = 'source' })
		world.start()
		assert(not emitter._scoped_listeners.advance and not emitter._global_listeners.advance)
		local controller<const> = actor.state_machines
		assert(controller:dispatch('change', 2))
		actor:emit('change', 3)
		source:emit('change', 7)
		assert(actor.direct == 2 and actor.local_event == 3)
		source:emit('signal', 5)
		actor:emit('signal', 11)
		assert(actor.filtered == 5 and actor.observed == 16)
		actor:emit('finish')
		assert(controller:dispatch('advance') and not actor.completed)
		actor.allowed = true
		actor:emit('advance')
		assert(not controller:dispatch('finish') and not actor.completed)
		actor:emit('finish')
		assert(actor.completed)
		world.clear()
		assert(not emitter._scoped_listeners.change and not emitter._global_listeners.signal)
	end,
} }
