local work<const> = require('cartlib/world/component_work')
local world<const> = require('cartlib/world/world')
local prefab<const> = require('cartlib/world/prefab')
local base<const> = require('cartlib/component/base_component')
local clock<const> = require('cartlib/clock')

return { kind = 'unit', tests = {
	machine_execution = function()
		local fsm<const> = require('cartlib/fsm/fsm')
		local execution<const> = require('cartlib/fsm/execution')
		local source<const> = {
			initial = 'idle',
			tag_derivations = { busy = { 'working' } },
			states = {
				idle = {
					entering_state = function(owner, state)
						owner.idle = state
					end,
				},
				job = {
					initial = 'default',
					transition_guards = {
						can_enter = function(owner, state)
							owner.candidate = state
							return owner.ready
						end,
					},
					states = {
						default = { entering_state = function() error('entered an intermediate default') end },
						run = {
							tags = { 'working' },
							entering_state = function(owner)
								owner.order = 'main'
								return '../done'
							end,
						},
						done = { entering_state = function(owner) owner.order = owner.order .. ',done' end },
						watch = {
							is_concurrent = true, tags = { 'working' },
							entering_state = function(owner) owner.order = owner.order .. ',watch' end,
							on = { finish = function(owner) owner.finished = true end },
						},
					},
					on = { finish = function() error('handled event bubbled') end },
				},
			},
		}
		local def<const> = fsm.state_definition.new('shared', source)
		local a<const> = {
			id = 'a',
			_retain_tag = function(self, tag) assert(not self[tag]); self[tag] = true end,
			_release_tag = function(self, tag) assert(self[tag]); self[tag] = nil end,
		}
		local b<const> = { id = 'b' }
		local x<const>, y<const> = execution.new(def, a), execution.new(def, b)
		x:start()
		y:start()
		assert(a.idle == def.states.idle and b.idle == a.idle)
		x:transition_to('/job/run')
		assert(x.current_id == 'idle' and a.candidate == def.states.job and not a.order)
		a.ready = true
		x:transition_to('/job/run')
		assert(a.order == 'main,watch,done' and a.working and a.busy)
		assert(y.current_id == 'idle' and b.idle == a.idle)
		x:dispatch_event('finish', nil, a, a.id)
		assert(a.finished)
		source.states.extra = { initial = 'new', states = { new = {} } }
		local replacement<const> = fsm.state_definition.new('shared', source)
		x:rebind_definition(replacement)
		assert(x.current_id == 'job' and a.order == 'main,watch,done')
		x:transition_to('/idle')
		assert(x.current_id == 'idle' and not a.working and not a.busy)
		assert(a.idle == replacement.states.idle and b.idle == def.states.idle)
		x:dispose()
		y:dispose()
	end,
	event_and_rebind = function()
		local fsm<const> = require('cartlib/fsm/fsm')
		local execution<const> = require('cartlib/fsm/execution')
		local actor<const> = { id = 'a', watches = 0 }
		local source<const> = {
			initial = 'job',
			states = {
				job = { initial = 'main', states = {
					main = { on = { finish = '/idle', step = '../next' } },
					next = { entering_state = function(o) o.advanced = true end, on = { finish = '/idle' } },
					watch = { is_concurrent = true, initial = 'a', states = {
						a = {
							entering_state = function(o) o.watches = o.watches + 1 end,
							exiting_state = function(o) o.watches = o.watches - 1 end,
							on = { finish = function(o)
								assert(o.watches == 1)
								o.seen = true
								return '../b'
							end, step = '../b' },
						},
						b = { entering_state = function(o) o.changed = true end },
					} },
				} },
				idle = {},
			},
		}
		local def<const> = fsm.state_definition.new('shared', source)
		local m<const> = execution.new(def, actor)
		m:start()
		m:dispatch_event('finish', nil, actor, actor.id)
		assert(m.current_id == 'idle' and actor.seen and actor.watches == 0 and not actor.changed)
		source.states.idle = { initial = 'new', states = { new = {
			entering_state = function(o) o.entered = true end,
			on = { ping = function(o) assert(o.entered) end },
		} } }
		local replacement<const> = fsm.state_definition.new('shared', source)
		fsm.assert_rebind_compatible(def, replacement)
		m:rebind_definition(replacement)
		assert(not actor.entered and not m:dispatch_event('ping', nil, actor, actor.id))
		m:transition_to('/job')
		m:dispatch_event('step', nil, actor, actor.id)
		assert(actor.advanced and actor.changed and actor.watches == 0)
		m:dispatch_event('finish', nil, actor, actor.id)
		assert(actor.entered and m:dispatch_event('ping', nil, actor, actor.id))
		m:dispose()
	end,
	component_membership = function()
		local class<const> = setmetatable({}, { __index = base })
		class.__index = class
		local all<const> = work.active_view(base)
		require('cartlib/gx/display').reset_320x240()
		world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1,
			frame_interval_vblanks = 1, ticks = {}, spaces = { 'first', 'second' } })
		prefab.define({ def_id = 'body', components = { function(owner)
			return setmetatable(base.new(owner), class)
		end } })
		local a<const>, b<const> = world.spawn('body', {}), world.spawn('body', {})
		world.start()
		local x<const>, y<const> = a:get_component(class), b:get_component(class)
		assert(all.components[1] == x and all.components[2] == y)
		x:set_tick_clock_enabled(clock.gameplay, true)
		y:set_tick_clock_enabled(clock.gameplay, true)
		local lane<const> = work.active_view(base, clock.gameplay, getmetatable)
		assert(#lane.components == 2 and lane.program_ends[1] == 2)
		x:set_enabled(false)
		assert(all.components[1] == y and lane.components[1] == y and lane.program_ends[1] == 1)
		world.set_space('second')
		assert(#all.components == 0 and #lane.components == 0)
		b:set_space('second')
		assert(all.components[1] == y and lane.components[1] == y and lane.programs[1] == class)
		y:set_tick_clock_enabled(clock.gameplay, false)
		assert(#lane.components == 0 and #all.components == 1)
		x:set_enabled(true)
		world.set_space('first')
		assert(all.components[1] == x and lane.components[1] == x)
		world.clear()
	end,
} }
