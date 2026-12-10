import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ALL_EXECUTION_DOMAINS_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { asClosure, valueInteger } from '../../machine/ts/machine/cpu/value';
import { createCartlibCaseRom, createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { runCompletionClosure, runGuestToHalt } from '../helpers/cpu_test_harness';
import { closureCodeAddress } from '../helpers/cpu_execution';
import * as ClosureRecord from '../../machine/ts/machine/cpu/closure';
import { WORLD_CPU_SETUP } from '../helpers/world_cpu';
import { profileWarmGuestKernel } from '../helpers/guest_kernel';

const modules = [
	...['cartlib/input/actioneffect/actioneffect_component', 'cartlib/input/actioneffect/compiler',
		'cartlib/input/actioneffect/evaluation_program', 'cartlib/input/actioneffect/evaluation_program_syntax',
		'cartlib/input/actioneffect/system', 'cartlib/actioneffects/actioneffect_component'].map(path => ({ path, source: readFileSync(`${path}.lua`, 'utf8') })),
	// Only the physical input source is controlled here. Binding, generated
	// firmware code, component lifecycle, execution lanes and effect delivery are real.
	{ path: 'cartlib/input/input', source: `
local input<const> = {states={},consumed={},calls=0,consumptions={}}
function input.bind(player, clock, pattern, owner, params)
 if type(pattern)=='function' then pattern=pattern(owner,params) end
 return function()
  input.calls=input.calls+1
  return not input.consumed[player] and input.states[player][pattern]
 end
end
function input.bind_combo(player, clock, pattern)
 local progress=0
 return function() progress=progress+1; return progress==2 end, function() progress=0 end
end
input.bind_keyboard_sequence=input.bind_combo
function input.consume(player, clock, action)
 input.consumed[player]=true
 input.consumptions[#input.consumptions+1]=player*100+clock*10+action
end
return input
` },
	{ path: 'cartlib/input/input_system', source: 'return {gameplay_tick={},frame_tick={}}' },
];

const batches = createCartlibCaseRom(`
local batch_set<const> = require('cartlib/util/program_batch_set')
`, { modules });

batches.test('program runs preserve dense lane order through splits, merges and swap removals', `
local programs<const> = {}
for p=1,4 do
 programs[p]=function(items,first,last,result)
  for i=first,last do result[#result+1]=items[i].id*10+p end
 end
end
local serial=0
local key<const> = function(item) return item.program end
local check<const> = function(set)
 local result<const> = {}
 local first=1
 local runs=0
 local previous
 while first<=#set.items do
  local last<const> = set.program_ends[first]
  local program<const> = set.programs[first]
  assert(last>=first and last<=#set.items and program~=previous)
  program(set.items,first,last,result)
  previous=program
  first=last+1
  runs=runs+1
 end
 local expected_runs=0
 previous=nil
 for i=1,#set.items do
  local item<const> = set.items[i]
  assert(result[i]==item.id*10+item.kind and set.indices[item]==i)
  if previous~=item.program then expected_runs=expected_runs+1 end
  previous=item.program
 end
 assert(#result==#set.items and runs==expected_runs)
end
for pattern=1,4 do
 local set<const> = batch_set.new(key)
 for i=1,48 do
  serial=serial+1
  local p<const> = pattern==1 and 1 or (i//pattern)%4+1
  batch_set.add(set,{id=serial,kind=p,program=programs[p]})
  check(set)
 end
 for step=1,96 do
  if #set.items>0 then
   local index<const> = (step*13)%#set.items+1
   batch_set.remove(set,set.items[index])
   check(set)
  end
  if step%3==0 then
   serial=serial+1
   local p<const> = step%4+1
   batch_set.add(set,{id=serial,kind=p,program=programs[p]})
   check(set)
  end
 end
 while #set.items>0 do batch_set.remove(set,set.items[#set.items]); check(set) end
end
`, 30_000_000);

const prelude = WORLD_CPU_SETUP + `
local component<const> = require('cartlib/input/actioneffect/actioneffect_component')
local system<const> = require('cartlib/input/actioneffect/system')
-- The class's gameplay lane: the same active members, in admission order.
local gameplay_lane<const> = require('cartlib/world/component_work').active_view(component, require('cartlib/clock').gameplay)
local input<const> = require('cartlib/input/input')
local clock<const> = require('cartlib/clock')
local output<const> = {}
local make_owner<const> = function(id,player,source,clock_source)
 local owner<const> = world.spawn('batch.owner',{id=id,player_index=player})
 owner.state_machines={
  dispatch=function(_,command) output[#output+1]=id..':'..command end,
  bind_state_path=function(_,path) return id..':'..path end,
  matches_state=function(_,path) return path==id..':ready' end,
 }
 owner:on({event='fire',handler=function(_,_,_,payload) output[#output+1]=id..':'..payload end})
 local attached<const> = component.new(owner,{program=source,clock_source=clock_source})
 owner:add_component(attached)
 return owner,attached
end
prefab.define({def_id='batch.owner',class=world_object})
world.start()
`;
const inputs = createCartlibCaseRom(prelude, { modules });

inputs.test('input batches share code and preserve per-owner modes, latches, players, commands and events', `
local source<const> = {eval='all',bindings={{
 when={mode={path='ready'}},
 on={press='press',release='release',custom={{name='custom',pattern='custom'}}},
 go={press={commands={{['dispatch.command']={event='command'}},{['emit.event']={event='fire',payload='press'}}}},
  release={['emit.event']={event='fire',payload='release'}},
  custom={['emit.event']={event='fire',payload='custom'}}},
}}}
input.states[1]={press=true,release=false,custom=true}
input.states[2]={press=false,release=true,custom=false}
local a<const>, ca<const> = make_owner('a',1,source)
local b<const>, cb<const> = make_owner('b',2,source)
assert(ca.program.evaluate==cb.program.evaluate and ca.program.bindings~=cb.program.bindings)
system.update()
assert(#output==3 and output[1]=='a:command' and output[2]=='a:press' and output[3]=='a:custom')
assert(ca.binding_latch[1] and not cb.binding_latch[1])
input.states[1]={press=false,release=true,custom=false}
input.states[2]={press=true,release=false,custom=false}
system.update()
assert(output[4]=='a:release' and output[5]=='b:command' and output[6]=='b:press')
assert(not ca.binding_latch[1] and cb.binding_latch[1])
assert(ca.queued_command_count==0 and cb.queued_event_count==0)
ca:set_enabled(false)
system.update()
ca:set_enabled(true)
input.states[1]={press=false,release=true,custom=false}
local before<const> = #output
system.update()
assert(#output==before+2 and output[before+1]=='b:command' and output[before+2]=='b:press',
 'reactivation replayed an old release or changed the dense lane order')
a:remove_component(ca)
assert(ca.program==nil and ca._tick_clocks==0)
a:add_component(ca)
assert(ca.program~=nil and ca.program.evaluate==cb.program.evaluate)
system.update()
world.clear()
`, 30_000_000);

inputs.test('input batches retain consume order, separate clocks and explicitly replaced definitions', `
input.states[1]={hold=true}
input.states[2]={hold=true}
local source<const> = {bindings={{on={hold='hold'},go={hold={commands={
 {['input.consume']=3},{['emit.event']={event='fire',payload='first'}},
}}}}}}
local a<const>, ca<const> = make_owner('a',1,source)
local b<const>, cb<const> = make_owner('b',1,source)
local f<const>, cf<const> = make_owner('f',2,source,clock.frame)
assert(ca.program.evaluate==cb.program.evaluate and ca.program.evaluate==cf.program.evaluate)
system.update()
assert(#output==1 and output[1]=='a:first' and input.consumptions[1]==113)
system.update_frame()
assert(#output==2 and output[2]=='f:first' and input.consumptions[2]==223)
local edited<const> = {bindings={{on={hold='hold'},go={hold={['dispatch.command']={event='edited'}}}}}}
local c<const>, cc<const> = make_owner('c',1,edited)
assert(cc.program.evaluate~=ca.program.evaluate)
local changed<const> = {bindings={{on={hold='hold'},go={hold={['dispatch.command']={event='changed-value'}}}}}}
local d<const>, cd<const> = make_owner('d',2,changed)
assert(cc.program.definition~=cd.program.definition and cc.program.operands~=cd.program.operands)
a:mark_for_disposal()
b:mark_for_disposal()
input.consumed[1]=false
input.consumed[2]=false
system.update()
assert(output[3]=='d:changed-value' and output[4]=='c:edited')
world.set_space('other')
system.update()
assert(#output==4)
world.set_space('main')
system.update()
assert(output[5]=='d:changed-value' and output[6]=='c:edited')
world.clear()
`, 30_000_000);

inputs.test('scheduled input batches keep their current group stable and commit membership before the next group', `
input.states[1]={hold=true}
local source<const> = {bindings={{on={hold='hold'},go={hold={['emit.event']={event='fire',payload='tick'}}}}}}
local a<const>, ca<const> = make_owner('a',1,source)
local b<const>, cb<const> = make_owner('b',1,source)
local c<const>, cc<const> = make_owner('c',1,source)
local d<const>, cd<const> = make_owner('d',1,source)
d:set_space('other')
local view<const> = gameplay_lane
local phase=1
local changed=false
local receipt
a:on({event='fire',handler=function()
 if changed then return end
 changed=true
 b:remove_component(cb)
 cc:set_enabled(false)
 world.set_space('other')
 assert(#view.components==3 and view.components[1]==ca and view.components[2]==cb
  and view.components[3]==cc and cb.program~=nil and not receipt.reached,
  'an input effect changed the executing batch before the group committed')
end})
local same_group<const> = function()
 if phase==1 then
  assert(table.concat(output,',')=='a:tick,b:tick,c:tick'
   and #view.components==3 and cb.program~=nil and world.active_space().id=='main',
   'the current input group skipped a requested removal or switched partitions early')
 elseif phase==2 then
  assert(table.concat(output,',')=='a:tick,b:tick,c:tick,d:tick'
   and #view.components==1 and view.components[1]==cd,
   'the next update did not execute exactly the newly selected partition')
 else
  assert(table.concat(output,',')=='a:tick,b:tick,c:tick,d:tick,a:tick'
   and #view.components==1 and view.components[1]==ca,
   'returning to the original partition retained disabled or detached work')
 end
 assert(not receipt.reached, 'the update published before its remaining groups')
end
local next_group<const> = function()
 assert(cb.program==nil and not cc.enabled and #view.components==1,
  'the structural commit did not withdraw work before later systems')
 assert(view.components[1]==(phase==3 and ca or cd),
  'later systems observed a stale selected partition')
 assert(not receipt.reached, 'the update published inside a later group')
end
configure_world({
 system.gameplay_tick,system.frame_tick,
 {group=10,clock_source=clock.gameplay,update=same_group},
 {group=20,clock_source=clock.gameplay,update=next_group},
})
for step=1,3 do
 phase=step
 if step==3 then world.set_space('main') end
 receipt=world.request_mutation_boundary()
 world.update()
 assert(receipt.reached and barrier_closed() and world.executing_tick_group()==nil)
end
world.clear()
`, 30_000_000);

inputs.test('helper replacement takes effect only at a new immutable definition admission', `
input.states[1]={hold=true}
input.states[2]={hold=true}
input.states[3]={hold=true}
local source<const> = {bindings={{on={hold='hold'},go={hold={['input.consume']=3}}}}}
local a<const>, ca<const> = make_owner('a',1,source)
input.consume=function(player,clock_source,action)
 input.consumed[player]=true
 input.consumptions[#input.consumptions+1]=1000+player*100+clock_source*10+action
end
local b<const>, cb<const> = make_owner('b',2,source)
assert(ca.program.evaluate==cb.program.evaluate and ca.program.operands==cb.program.operands)
local replacement<const> = {bindings={{on={hold='hold'},go={hold={['input.consume']=3}}}}}
local c<const>, cc<const> = make_owner('c',3,replacement)
assert(ca.program.evaluate~=cc.program.evaluate)
system.update()
assert(#input.consumptions==3 and input.consumptions[1]==113
 and input.consumptions[2]==213 and input.consumptions[3]==1313)
a:remove_component(ca)
ca.source_program=replacement
a:add_component(ca)
assert(ca.program.evaluate==cc.program.evaluate and cb.program.evaluate~=cc.program.evaluate,
 'retire/rebind/readmit must replace just the selected instance')
world.clear()
`, 30_000_000);

test('one generated input evaluator handles 64 instances without per-instance evaluator calls or steady allocation', t => {
	const { cpu } = createCartlibProgramHarness(prelude + `
input.states[1]={hold=false}
local source<const> = {bindings={{on={hold='hold'},go={}}}}
for i=1,64 do make_owner('actor'..i,1,source) end
local view<const> = gameplay_lane
batch_evaluator=view.components[1].program.evaluate
function run_batched(count) for i=1,count do system.update() end end
local individual_frame = 0
function run_individual(count)
 for n=1,count do
  local frame<const> = individual_frame+1
  individual_frame=frame
  local components<const> = view.components
  for i=1,#components do components[i].program.evaluate(components,i,i,frame) end
 end
end
`, { modules });
	runGuestToHalt(cpu, 40_000_000);
	const closure = (name: string) => asClosure(cpu.getGlobalByKey(cpu.stringPool.find(name)!));
	const batched = closure('run_batched'), individual = closure('run_individual');
	const evaluator = closure('batch_evaluator');
	const evaluatorDomain = ClosureRecord.domain(cpu.memory, evaluator), evaluatorPc = closureCodeAddress(cpu, evaluator);
	runCompletionClosure(cpu, batched, [valueInteger(2)]);
	runCompletionClosure(cpu, individual, [valueInteger(2)]);
	const heapBefore = cpu.collectTrackedHeapBytes();
	let calls = 0;
	cpu.setExecutionHook((domain, pc) => {
		if (domain === evaluatorDomain && pc === evaluatorPc) calls++;
		return false;
	}, ALL_EXECUTION_DOMAINS_MASK, 0);
	runCompletionClosure(cpu, batched, [valueInteger(1)]);
	assert.equal(calls, 1);
	calls = 0;
	runCompletionClosure(cpu, individual, [valueInteger(1)]);
	assert.equal(calls, 64);
	cpu.setExecutionHook(null, 0, 0);
	const batchCycles = runCompletionClosure(cpu, batched, [valueInteger(16)]);
	const individualCycles = runCompletionClosure(cpu, individual, [valueInteger(16)]);
	assert.ok(batchCycles < individualCycles, `${batchCycles} batch cycles versus ${individualCycles} individual cycles`);
	assert.equal(cpu.luaHeap.usedBytes(), heapBefore, 'steady evaluation allocated guest heap memory');
	const allocations = profileWarmGuestKernel(cpu, batched, 16);
	assert.equal(allocations.reservations, 0, 'net retained bytes must not conceal allocate/collect churn');
	t.diagnostic(`64 instances × 16 updates: ${batchCycles} batched cycles, ${individualCycles} individual cycles; evaluator entries 1 versus 64 per update; ${allocations.reservations} reservations / ${allocations.reservedBytes} bytes`);
});
