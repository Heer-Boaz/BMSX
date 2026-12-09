import { test } from 'node:test';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { runGuestToHalt } from '../helpers/cpu_test_harness';

test('FSM autostart requires an explicit initial; concurrent regions do not require a main child', () => {
	const { cpu } = createCartlibProgramHarness(`
local fsm<const> = require('cartlib/fsm/fsm')
local owner<const> = { id='explicit_initial', entries=0, ticks=0, events=0, tags={} }
function owner:_retain_tag(tag) self.tags[tag] = true end
function owner:_release_tag(tag) self.tags[tag] = nil end
local enter<const> = function(self) self.entries = self.entries + 1 end
local tick<const> = function(self) self.ticks = self.ticks + 1 end
local definition<const> = fsm.state_definition.new('explicit_initial', {
	update=tick,
	states={
		_implicit={entering_state=enter, update=tick},
		['#implicit']={entering_state=enter},
		parallel={is_concurrent=true, initial='awake', states={
			awake={entering_state=enter, update=tick, tags={'listening'}, on={
				ping=function(self) self.events = self.events + 1 end,
			}},
		}},
	},
})
local machine<const> = fsm.state.new(definition, owner, nil, nil, function() end)
machine:start()
assert(definition.initial == nil and machine.current_state == nil and machine.current_id == nil)
assert(owner.entries == 1, 'a state name or hash traversal selected a main child')
machine:update()
assert(owner.ticks == 2, 'missing main child suppressed local or concurrent frame work')
assert(machine:dispatch_event('ping', nil, nil, owner.id) and owner.events == 1)
assert(owner.tags.listening and machine:matches_state_tag('listening'))
local collected<const> = {}
machine:collect_active_state_tags(collected)
assert(collected.listening)
machine:transition_to('/_implicit')
assert(owner.entries == 2 and machine.current_id == '_implicit')
assert(#machine:get_history_snapshot() == 0, 'first explicit selection invented history')
machine:reset()
assert(machine.current_state == nil and owner.tags.listening)
`, { optLevel: 3 });
	runGuestToHalt(cpu, 10_000_000);
});

test('An explicit descendant path skips default sibling lifecycle, tags and history, including a refused guard', () => {
	const { cpu } = createCartlibProgramHarness(`
local fsm<const> = require('cartlib/fsm/fsm')
local owner<const> = { id='path_entry', allowed=false, parent_entries=0, selected_entries=0, parallel_entries=0, tags={} }
function owner:_retain_tag(tag) self.tags[tag] = true end
function owner:_release_tag(tag) self.tags[tag] = nil end
local unexpected<const> = function() error('explicit path entered or exited its default sibling') end
local definition<const> = fsm.state_definition.new('path_entry', {
	initial='idle', states={
		idle={},
		branch={initial='default', data={entered=false}, entering_state=function(self, state)
			self.parent_entries = self.parent_entries + 1
			state.data.entered = true
		end, states={
			default={entering_state=unexpected, exiting_state=unexpected, tags={'wrong'}},
			selected={initial='leaf', transition_guards={can_enter=function(self) return self.allowed end}, states={
				leaf={entering_state=function(self) self.selected_entries = self.selected_entries + 1 end, tags={'selected'}},
			}},
			parallel={is_concurrent=true, entering_state=function(self) self.parallel_entries = self.parallel_entries + 1 end, tags={'parallel'}},
		}},
	},
})
local machine<const> = fsm.state.new(definition, owner)
machine:start()
machine:transition_to('/branch/selected')
local branch<const> = machine.states.branch
assert(machine.current_state == branch and branch.current_state == nil)
assert(owner.parent_entries == 1 and owner.parallel_entries == 1 and owner.selected_entries == 0)
assert(branch.data.entered and #branch:get_history_snapshot() == 0)
assert(not owner.tags.wrong and not owner.tags.selected and owner.tags.parallel)
owner.allowed = true
machine:transition_to('/branch/selected')
assert(branch.current_id == 'selected' and branch.current_state.current_id == 'leaf')
assert(owner.selected_entries == 1 and owner.parent_entries == 1 and owner.parallel_entries == 1)
assert(#branch:get_history_snapshot() == 0 and owner.tags.selected and not owner.tags.wrong)
machine:transition_to('/idle')
assert(not owner.tags.selected and not owner.tags.parallel)
machine:transition_to('/branch/selected')
assert(owner.parent_entries == 2 and owner.parallel_entries == 2 and owner.selected_entries == 2)
assert(#branch:get_history_snapshot() == 0)
`, { optLevel: 3 });
	runGuestToHalt(cpu, 10_000_000);
});

test('An explicit concurrent descendant starts its selected child once while the main region follows its initial', () => {
	const { cpu } = createCartlibProgramHarness(`
local fsm<const> = require('cartlib/fsm/fsm')
local owner<const> = { id='parallel_path', main_entries=0, parallel_entries=0, selected_entries=0 }
local definition<const> = fsm.state_definition.new('parallel_path', {
	initial='idle', states={idle={}, branch={initial='main', states={
		main={entering_state=function(self) self.main_entries = self.main_entries + 1 end},
		parallel={is_concurrent=true, initial='default', entering_state=function(self)
			self.parallel_entries = self.parallel_entries + 1
		end, states={
			default={entering_state=function() error('entered parallel default') end},
			selected={entering_state=function(self) self.selected_entries = self.selected_entries + 1 end},
		}},
	}}},
})
local machine<const> = fsm.state.new(definition, owner)
machine:start()
machine:transition_to('/branch/parallel/selected')
local branch<const> = machine.current_state
assert(branch.current_id == 'main' and branch.states.parallel.current_id == 'selected')
assert(owner.main_entries == 1 and owner.parallel_entries == 1 and owner.selected_entries == 1)
assert(#branch.states.parallel:get_history_snapshot() == 0)
machine:transition_to('/branch/parallel/selected')
assert(owner.main_entries == 1 and owner.parallel_entries == 1 and owner.selected_entries == 1)
`, { optLevel: 3 });
	runGuestToHalt(cpu, 10_000_000);
});

test('FSM entry constructs timeline targets before autoplay, including compound and concurrent entry', () => {
	const { cpu } = createCartlibProgramHarness(`
local events<const> = require('cartlib/event_emitter')
local library<const> = require('cartlib/fsm/library')
local fsm<const> = require('cartlib/fsm/fsm_component')
local timeline<const> = require('cartlib/timeline/timeline_component')
local target<const> = { id = 'entry_order', active = true }
function target:_retain_tag() end
function target:_release_tag() end
target.on, target.emit = events.on_as, events.emit_as
local transport<const> = timeline.new(target,{clock_mode='manual'})
transport:on_attach()
local order<const> = {}
local record<const> = function(value) order[#order + 1] = value end
local animation<const> = {
	phase = 'presentation',
	frames = { 1, 2 }, frame_duration = 1, playback_mode = 'once',
	apply = function(self, value)
		self.visual.value = value
		record('sample')
	end,
}
library.register('entry_order', {
	initial = 'idle',
	states = {
		idle = {
			entering_state = function(self)
				self.visual = { value = 0 }
				record('entry')
			end,
			timelines = { idle = { def = animation } },
		},
		manual = {
			entering_state = function(self)
				self.visual = { value = 0 }
				self.timelines:play('manual')
			end,
			timelines = { manual = { def = animation, autoplay = false, on_finished = '/nested' } },
		},
		nested = {
			initial = 'child',
			entering_state = function(self)
				self.visual = { value = 0 }
				record('parent')
			end,
			timelines = { parent = { def = animation } },
			states = {
				child = {
					entering_state = function(self)
						assert(self.visual.value == 1, 'parent autoplay precedes child entry')
						record('child')
					end,
					timelines = { child = { def = animation } },
				},
				parallel = {
					is_concurrent = true,
					entering_state = function() record('parallel') end,
					timelines = { parallel = { def = animation } },
				},
			},
		},
	},
})
local machine<const> = fsm.factory({ 'entry_order' })(target)
machine:on_attach()
machine:_bind()
machine:start()
assert(order[1] == 'entry' and order[2] == 'sample', 'initial entry sampled an unconstructed target')
machine:transition_to('/manual')
assert(not transport:get('idle').playing, 'exit retained the previous timeline')
transport:tick_gameplay(2)
assert(machine:get_machine('entry_order').current_id == 'nested', 'manual play lost its state-owned completion binding')
local n<const> = #order
assert(order[n - 5] == 'parent' and order[n - 4] == 'sample'
	and order[n - 3] == 'child' and order[n - 2] == 'sample'
	and order[n - 1] == 'parallel' and order[n] == 'sample', 'nested entry order differs from initial entry')
machine:transition_to('/idle')
assert(order[#order - 1] == 'entry' and order[#order] == 'sample', 'reentry sampled the previous target')
assert(not transport:get('parent').playing and not transport:get('child').playing
	and not transport:get('parallel').playing, 'compound exit retained child playback')
`);
	runGuestToHalt(cpu, 10_000_000);
});

test('Declared data is instance-owned and structural replacement adds missing child storage', () => {
	const { cpu } = createCartlibProgramHarness(`
local fsm<const> = require('cartlib/fsm/fsm')
local events = 0
local handler<const> = function()
	events = events + 1
	return 'no_op'
end
local authored<const> = { ping = handler }
local blueprint<const> = { initial = 'idle', states = { idle = { data = {} }, awake = { on = authored } } }
local compiled<const> = fsm.state_definition.new('sparse', blueprint)
local second_definition<const> = fsm.state_definition.new('sparse', blueprint)
local left<const> = fsm.state.new(compiled, { id = 'left' })
local right<const> = fsm.state.new(second_definition, { id = 'right' })
assert(left.data == nil and left.states.idle.states == nil and left.states.awake.data == nil)
left.states.idle.data.note = 12
assert(right.states.idle.data.note == nil and not left:dispatch_event('ping', nil, nil, 'left'))
local replacement<const> = fsm.state_definition.new('sparse', {
	initial = 'idle',
	states = { idle = { data = {}, states = { child = { on = authored } } }, awake = { on = authored } },
})
fsm.assert_rebind_compatible(compiled, replacement)
left:rebind_definition(replacement)
assert(left.states.idle.data.note == 12 and left.states.idle.states.child ~= nil)
assert(right.states.idle.states == nil and authored.ping == handler)
fsm.transition_state_path(left, fsm.bind_state_path(replacement, '/idle/child'))
left:dispatch_event('ping', nil, nil, 'left')
assert(events == 1, 'added child did not own its compiled handler')
left:reset()
assert(left.states.idle.data.note == nil and right.states.idle.data.note == nil)
`, { optLevel: 3 });
	runGuestToHalt(cpu, 10_000_000);
});

test('A retained active leaf enters an added child through its guard without a phantom exit or history entry', () => {
	const { cpu } = createCartlibProgramHarness(`
local fsm<const> = require('cartlib/fsm/fsm')
local target<const> = {id='live', allowed=false, parent_entries=0, child_entries=0, child_exits=0}
local enter_parent<const> = function(owner) owner.parent_entries = owner.parent_entries + 1 end
local initial<const> = fsm.state_definition.new('live', {
	initial='idle', states={idle={entering_state=enter_parent}},
})
local machine<const> = fsm.state.new(initial, target)
machine:start()
local retained<const> = machine.current_state
local replacement<const> = fsm.state_definition.new('live', {
	initial='idle', states={idle={entering_state=enter_parent, states={
		first={
			transition_guards={can_enter=function(owner) return owner.allowed end},
			entering_state=function(owner) owner.child_entries = owner.child_entries + 1 end,
			exiting_state=function(owner) owner.child_exits = owner.child_exits + 1 end,
		},
		second={},
	}}},
})
fsm.assert_rebind_compatible(initial, replacement)
machine:rebind_definition(replacement)
assert(machine.current_state == retained and retained.current_state == nil)
local first<const> = fsm.bind_state_path(replacement, '/idle/first')
fsm.transition_state_path(machine, first)
assert(retained.current_state == nil and target.child_entries == 0)
target.allowed = true
fsm.transition_state_path(machine, first)
assert(retained.current_state == retained.states.first and target.child_entries == 1)
assert(target.parent_entries == 1 and target.child_exits == 0)
assert(#retained:get_history_snapshot() == 0, 'first child invented a previous state')
fsm.transition_state_path(machine, fsm.bind_state_path(replacement, '/idle/second'))
assert(retained.current_state == retained.states.second and target.child_exits == 1)
local history<const> = retained:get_history_snapshot()
assert(#history == 1 and history[1] == 'first')
`, { optLevel: 3 });
	runGuestToHalt(cpu, 10_000_000);
});

test('Definition replacement owns creation and retirement of optional mutable state', () => {
	const { cpu } = createCartlibProgramHarness(`
local fsm<const> = require('cartlib/fsm/fsm')
local empty<const> = fsm.state_definition.new('replacement', {})
local first<const> = fsm.state.new(empty, {id='first'})
local second<const> = fsm.state.new(empty, {id='second'})
assert(first.data == nil and first.states == nil and second.data == nil and second.states == nil)
first:reset()
local replacement<const> = fsm.state_definition.new('replacement', {
 data={count=4,enabled=false}, initial='idle', states={idle={}},
})
fsm.assert_rebind_compatible(empty, replacement)
first:rebind_definition(replacement)
assert(first.data.count == 4 and first.data.enabled == false and first.states.idle.parent == first)
assert(first.states.idle.data == nil and first.states.idle.states == nil)
assert(second.data == nil and second.states == nil)
first.data.count = 8
first:reset()
assert(first.current_state == first.states.idle and first.data.count == 4)
local without_data<const> = fsm.state_definition.new('replacement', {initial='idle',states={idle={}}})
fsm.assert_rebind_compatible(replacement, without_data)
first:rebind_definition(without_data)
assert(first.data == nil and first.current_state == first.states.idle)
first:reset()
first:dispose()
second:dispose()
`, { optLevel: 3 });
	runGuestToHalt(cpu, 10_000_000);
});

test('Fresh nested machines publish the selected subtree before use; runtime history is instance-local', () => {
	const { cpu } = createCartlibProgramHarness(`
local fsm<const> = require('cartlib/fsm/fsm')
local def<const> = fsm.state_definition.new('nested', {
	initial = 'branch',
	states = { branch = { initial = 'leaf', states = {
		leaf = { update = function() end, data = { ready = false } },
	} } },
})
local publications = 0
local changed<const> = function(owner, machine, active)
	assert(owner == machine.target and active)
	assert(machine.current_state.current_state == machine.states.branch.states.leaf)
	assert(machine.current_state.current_state.data.ready == false)
	publications = publications + 1
end
local first_owner<const> = { id = 'one' }
local second_owner<const> = { id = 'two' }
local first<const> = fsm.state.new(def, first_owner, nil, first_owner, changed)
local second<const> = fsm.state.new(def, second_owner, nil, second_owner, changed)
assert(publications == 2)
local branch<const> = first.current_state
for i = 1, 12 do branch:push_history(i) end
local history<const> = branch:get_history_snapshot()
assert(#history == 10 and history[1] == 3 and history[10] == 12)
assert(#second.current_state:get_history_snapshot() == 0)
first.current_state.current_state.data.ready = true
assert(second.current_state.current_state.data.ready == false)
first:reset()
assert(#branch:get_history_snapshot() == 0 and not branch.current_state.data.ready)
branch:push_history(13)
assert(branch:get_history_snapshot()[1] == 13)
`, { optLevel: 3 });
	runGuestToHalt(cpu, 10_000_000);
});
