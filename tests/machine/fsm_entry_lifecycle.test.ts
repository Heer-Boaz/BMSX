import { test } from 'node:test';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { runGuestToHalt } from '../helpers/cpu_test_harness';

test('FSM entry constructs timeline targets before autoplay, including compound and concurrent entry', () => {
	const { cpu } = createCartlibProgramHarness(`
local events<const> = require('cartlib/event_emitter')
local library<const> = require('cartlib/fsm/library')
local fsm<const> = require('cartlib/fsm/fsm_component')
local timeline<const> = require('cartlib/timeline/timeline_component')
local target<const> = { id = 'entry_order', active = true }
function target:_retain_tag() end
function target:_release_tag() end
target.events = events.events_of(target)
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
