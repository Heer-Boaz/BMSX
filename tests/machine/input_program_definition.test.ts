import { valueTag, ValueTag, valuePayload } from '../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { asClosure, valueBool, valueInteger } from '../../machine/ts/machine/cpu/value';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { materializeCpuCompletionValues, runCompletionClosure, runGuestToHalt } from '../helpers/cpu_test_harness';
import { profileWarmGuestKernel } from '../helpers/guest_kernel';
import { IO_INP_KEYS } from '../../machine/ts/spec/bmsx/io';

const modules = [
	...['input', 'action_parser', 'action_syntax', 'action_program_syntax', 'action_state_program',
		'action_state_program_syntax', 'icu', 'keys', 'actioneffect/compiler', 'actioneffect/evaluation_program',
		'actioneffect/evaluation_program_syntax', 'actioneffect/actioneffect_component'].map(name => ({
		path: `cartlib/input/${name}`, source: readFileSync(`cartlib/input/${name}.lua`, 'utf8'),
	})),
	{ path: 'cartlib/actioneffects/actioneffect_component', source: readFileSync('cartlib/actioneffects/actioneffect_component.lua', 'utf8') },
];

test('immutable input definitions retain shared code/operands and bind selectors only at admission', () => {
	const { cpu } = createCartlibProgramHarness(`
local input<const> = require('cartlib/input/input')
local component<const> = require('cartlib/input/actioneffect/actioneffect_component')
local clock<const> = require('cartlib/clock')
input.add_player(1); input.add_player(2)
local calls=0
local source<const> = {bindings={{
 on={hold=function(owner,params) calls=calls+1; return params.pattern end},
 go={hold={['input.consume']='a'}},
}}}
local first<const>, second<const> = {player_index=1}, {player_index=2}
local a<const> = component.new(first,{program=source,params={pattern='a[p]'}})
local b<const> = component.new(second,{program=source,params={pattern='b[p]'}})
a:on_activate(); b:on_activate()
assert(calls==2 and a.program.definition==b.program.definition
 and a.program.evaluate==b.program.evaluate and a.program.operands==b.program.operands)
assert(a.program.bindings~=b.program.bindings
 and a.program.bindings[1].hold==input.bind(1,clock.gameplay,'a[p]')
 and b.program.bindings[1].hold==input.bind(2,clock.gameplay,'b[p]'))
a.params.pattern='x[p]'
a:on_activate()
assert(calls==2 and a.program.bindings[1].hold==input.bind(1,clock.gameplay,'a[p]'),
 'reactivation must retain admitted bindings, not inspect mutable instance parameters')
a:on_detach(); a:on_activate()
assert(calls==3 and a.program.definition==b.program.definition
 and a.program.bindings[1].hold==input.bind(1,clock.gameplay,'x[p]'),
 'retire/readmit must bind instance parameters without processing the immutable definition again')
`, { modules });
	runGuestToHalt(cpu, 25_000_000);
});

test('cached input admission allocates only instance bindings, independently of static effect count', t => {
	const evaluation = modules.find(module => module.path === 'cartlib/input/actioneffect/evaluation_program')!;
	const instrumented = evaluation.source.replace('function evaluation_program.compile(program, effects)',
		'function evaluation_program.compile(program, effects) input_admissions=input_admissions+1');
	const { cpu } = createCartlibProgramHarness(`
input_admissions=0
local input<const> = require('cartlib/input/input')
local compiler<const> = require('cartlib/input/actioneffect/compiler')
local clock<const> = require('cartlib/clock')
input.add_player(1)
local owner<const> = {player_index=1}
local small<const> = {bindings={{on={hold='a[p]'},go={}}}}
local effects<const> = {}
for i=1,64 do effects[i]={['input.consume']='a'} end
local large<const> = {bindings={{on={hold='a[p]'},go={hold={commands=effects}}}}}
admitted_small=compiler.compile_program(owner,small,clock.gameplay)
admitted_large=compiler.compile_program(owner,large,clock.gameplay)
function bind_small(count)
 for i=1,count do last_instance=compiler.compile_program(owner,small,clock.gameplay) end
end
function bind_large(count)
 for i=1,count do last_instance=compiler.compile_program(owner,large,clock.gameplay) end
end
`, { modules: [...modules, { path: evaluation.path, source: instrumented }] });
	runGuestToHalt(cpu, 35_000_000);
	const closure = (name: string) => asClosure(cpu.getGlobalByKey(cpu.stringPool.find(name)!));
	const small = profileWarmGuestKernel(cpu, closure('bind_small'), 64);
	const large = profileWarmGuestKernel(cpu, closure('bind_large'), 64);
	assert.equal(cpu.getGlobalByKey(cpu.stringPool.find('input_admissions')!), valueInteger(2));
	assert.equal(large.reservations, small.reservations, 'static effect descriptors must not be rebuilt per instance');
	assert.equal(large.requestedBytes, small.requestedBytes, 'instance storage must not copy immutable operands');
	assert.ok(small.reservations > 0, 'the measurement includes real per-instance binding records');
	t.diagnostic(`64 admissions: empty effects ${small.reservations} reservations / ${small.requestedBytes} requested bytes / ${small.reservedBytes} physical bytes / ${small.cycles} cycles; 64 static effects ${large.reservations} reservations / ${large.requestedBytes} requested bytes / ${large.reservedBytes} physical bytes / ${large.cycles} cycles; two definition compilations total`);
});

test('shared keyboard prefix data keeps per-instance progress and parameter bindings independent', () => {
	const { cpu } = createCartlibProgramHarness(`
local input<const> = require('cartlib/input/input')
local clock<const> = require('cartlib/clock')
input.add_player(1)
local source<const> = {keyboard=function(owner,params) return params.command end}
local params<const> = {command='abab'}
local a<const>, reset<const> = input.bind_keyboard_sequence(1,clock.frame,source,{},params)
local b<const> = input.bind_keyboard_sequence(1,clock.frame,source,{},params)
reset_first=reset
function sample_keys()
 input.advance_frame()
 return a(),b()
end
`, { modules });
	runGuestToHalt(cpu, 20_000_000);
	const sample = asClosure(cpu.getGlobalByKey(cpu.stringPool.find('sample_keys')!));
	const press = (mask: number, first: boolean, second: boolean) => {
		cpu.memory.writeIoU32(IO_INP_KEYS, mask);
		runCompletionClosure(cpu, sample, []);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(first), valueBool(second)]);
		cpu.memory.writeIoU32(IO_INP_KEYS, 0);
		runCompletionClosure(cpu, sample, []);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(false), valueBool(false)]);
	};
	press(1 << 4, false, false); press(1 << 5, false, false);
	runCompletionClosure(cpu, asClosure(cpu.getGlobalByKey(cpu.stringPool.find('reset_first')!)), []);
	press(1 << 4, false, false); press(1 << 5, false, true);
	press(1 << 4, false, false); press(1 << 5, true, true);
});

test('an abandoned input definition and its captured selector can be collected together', () => {
	const { cpu } = createCartlibProgramHarness(`
local compiler<const> = require('cartlib/input/actioneffect/compiler')
local input<const> = require('cartlib/input/input')
local clock<const> = require('cartlib/clock')
input.add_player(1)
probe=setmetatable({}, {__mode='v'})
local function admit()
 local source<const> = {pattern='a[p]'}
 source.bindings={{on={hold=function() return source.pattern end},go={}}}
 local instance<const> = compiler.compile_program({player_index=1},source,clock.gameplay)
 probe[1],probe[2]=source,instance.definition
end
admit()
`, { modules });
	runGuestToHalt(cpu, 20_000_000);
	const probe = valuePayload(cpu.getGlobalByKey(cpu.stringPool.find('probe')!));
	assert.notEqual(valueTag(cpu.gc.tables.getInteger(probe, 1)), ValueTag.Nil);
	cpu.collectTrackedHeapBytes();
	assert.equal(valueTag(cpu.gc.tables.getInteger(probe, 1)), ValueTag.Nil);
	assert.equal(valueTag(cpu.gc.tables.getInteger(probe, 2)), ValueTag.Nil);
});
