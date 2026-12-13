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
		x:transition_to('/idle')
		assert(x.current_id == 'idle' and not a.working and not a.busy)
		assert(a.idle == b.idle)
		x:dispose()
		y:dispose()
	end,
	concurrent_events = function()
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
		m:transition_to('/job')
		m:dispatch_event('step', nil, actor, actor.id)
		assert(actor.advanced and actor.changed and actor.watches == 0)
		m:dispatch_event('finish', nil, actor, actor.id)
		assert(m.current_id == 'idle')
		m:dispose()
	end,
	registration_preserves_running_behaviour = function()
		local trees<const> = require('cartlib/behaviour_tree/library')
		local tree<const> = require('cartlib/behaviour_tree/bt_component')
		local board<const> = require('cartlib/behaviour_tree/blackboard')
		local result<const> = require('cartlib/behaviour_tree/result')
		local effects<const> = require('cartlib/actioneffects')
		local effect<const> = require('cartlib/actioneffects/actioneffect_component')
		require('cartlib/gx/display').reset_320x240()
		world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1,
			frame_interval_vblanks = 1, ticks = {}, spaces = { 'stage' } })
		local count<const>, flag<const> = board.key('count', 0), board.key('flag', false)
		trees.register('work', { blackboard = { count, flag }, root = { type = 'sequence', children = {
			{ type = 'wait', duration_ticks = 1, decorators = {
				{ type = 'blackboard', key = flag, operation = 'equal', value = false, observer_aborts = 'self' },
			} },
			{ type = 'add_blackboard', key = count, value = 1 },
		} } })
		effects.register_effect('use', { cooldown_ms = 100, period_ms = 1, handler = function(o) o.used = 'old' end })
		prefab.define({ def_id = 'worker', components = { tree.factory('work'), effect.factory({ 'use' }) } })
		local a<const> = world.spawn('worker', {})
		world.start()
		local first<const> = a:get_component(tree)
		first.blackboard:set(count, 7)
		assert(first.evaluate(a, first, first.operand) == result.running)
		local granted<const> = a.actioneffects
		assert(granted:trigger('use') and a.used == 'old')
		granted:activate('use')

		trees.register('work', { blackboard = { flag, count }, root = { type = 'set_blackboard', key = count, value = 42 } })
		effects.register_effect('use', { handler = function(o) o.used = 'new' end })
		local b<const> = world.spawn('worker', {})
		local second<const> = b:get_component(tree)
		assert(first.evaluate(a, first, first.operand) == result.success)
		assert(first.blackboard:get(count) == 8 and first.blackboard:get(flag) == false)
		assert(second.evaluate(b, second, second.operand) == result.success)
		assert(second.blackboard:get(count) == 42 and second.blackboard:get(flag) == false)
		assert(first.evaluate(a, first, first.operand) == result.running)
		first.blackboard:set(flag, true)
		assert(first.evaluate(a, first, first.operand) == result.failure and not second.blackboard:get(flag))
		a:remove_component(granted)
		a:add_component(granted)
		assert(not granted:trigger('use'))
		a.used = nil
		world.update()
		granted:tick_periodic()
		assert(a.used == 'old')
		granted:deactivate('use')
		assert(b.actioneffects:trigger('use') and b.used == 'new')
		granted:revoke_effect('use')
		granted:grant_effect('use')
		assert(granted:trigger('use') and a.used == 'new')
		world.clear()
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
