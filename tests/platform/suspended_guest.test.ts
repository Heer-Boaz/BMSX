import * as ClosureRecord from '../../machine/ts/machine/cpu/closure';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SuspendedGuestSession, SuspendedGuestValueKind } from '../../ide/runtime/suspended_guest';
import { InspectionValues } from '../../ide/runtime/inspection_values';
import * as v from '../../machine/ts/machine/cpu/value';
import { ValueTag, type Value, valueFromTag, valueTag } from '../../machine/ts/spec/blua32/value';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { linkRawTestSystemBlua32, writeABC, writeAD } from '../helpers/blua32';
import { createTestRuntime } from '../helpers/runtime_sources';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
test('suspended member reads consume lookup results without executing or charging guest work', () => {
	const text = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.CALL, 0, 2, 1);
	writeAD(text, 1, Bc.HALT, 0, 0);
	writeAD(text, 2, Bc.RET, 0, 1);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 4 }] });
	const runtime = createTestRuntime(image.romBytes), cpu = runtime.machine.cpu;
	cpu.reset();
	const guest = new SuspendedGuestSession(runtime), key = cpu.stringPool.intern('member');
	const index = cpu.stringPool.find('__index')!;
	const parent = cpu.createTable(0, 1), child = cpu.createTable(0, 1), meta = cpu.createTable(0, 1);
	const parentValue = v.valueTable(parent), childValue = v.valueTable(child);
	cpu.gc.tables.setStringKey(parent, key, v.valueInteger(41));
	cpu.gc.tables.setStringKey(meta, index, v.valueString(cpu.stringPool.intern('prototype'))); cpu.gc.tables.setMetatableAddress(child, meta);
	const loop = cpu.createTable(0, 1), loopMeta = cpu.createTable(0, 1);
	const loopValue = v.valueTable(loop);
	cpu.gc.tables.setStringKey(loopMeta, index, loopValue); cpu.gc.tables.setMetatableAddress(loop, loopMeta);
	cpu.setGlobalByKey(cpu.stringPool.intern('child'), childValue);
	cpu.setGlobalByKey(cpu.stringPool.intern('loop'), loopValue);
	const frame = cpu.rootThread.currentFrame!;
	frame.registers.setBuiltinFunction(0, BuiltinFunctionId.SetStringIndex);
	frame.registers.set(1, parentValue); frame.top = 2;
	cpu.run(100);
	cpu.instructionBudgetRemaining = 123;
	const before = cpu.captureRuntimeState(), cycle = runtime.machine.scheduler.nowCycles;
	for (let repeat = 0; repeat < 3; ++repeat) {
		assert.equal(guest.readStringMember(childValue, 'member'), v.valueInteger(41));
		assert.equal(valueTag(guest.readStringMember(childValue, '__index')), ValueTag.Nil);
		assert.throws(() => guest.readStringMember(loopValue, 'member'));
		assert.equal(guest.readStringMember(parentValue, 'member'), v.valueInteger(41), 'a failed chain does not poison later scratch results');
	}
	const members = new Map<string, Value>();
	guest.visitTableStringMembers(childValue, (name, value) => members.set(name, value));
	assert.deepEqual(members, new Map([['member', v.valueInteger(41)]]));
	assert.throws(() => guest.visitTableStringMembers(loopValue, () => {}));
	assert.equal(cpu.instructionBudgetRemaining, 123);
	assert.equal(runtime.machine.scheduler.nowCycles, cycle);
	assert.deepEqual(cpu.captureRuntimeState(), before, 'inspection preserves the guest graph, PC, seed and allocation state');
	cpu.gc.tables.setStringKey(child, key, valueFromTag(ValueTag.False, 93));
	assert.equal(valueTag(guest.readStringMember(childValue, 'member')), ValueTag.False, 'an own false value still wins over inherited data');
	members.clear();
	guest.visitTableStringMembers(childValue, (name, value) => members.set(name, value));
	assert.deepEqual(Array.from(members, ([key, value]) => [key, valueTag(value)]), [['member', ValueTag.False]]);
});

test('suspended classification and inspection distinguish machine numeric subtypes without executing', () => {
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.HALT, 0, 0);
	writeAD(text, 1, Bc.RET, 0, 1);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 4 }] });
	const runtime = createTestRuntime(image.romBytes), cpu = runtime.machine.cpu;
	cpu.reset();
	const guest = new SuspendedGuestSession(runtime), inspection = new InspectionValues('numeric', guest);
	const before = cpu.captureRuntimeState();
	assert.equal(guest.kind(v.valueInteger(16777217)), SuspendedGuestValueKind.Integer);
	assert.equal(guest.kind(v.valueFloat(16777216)), SuspendedGuestValueKind.Float);
	assert.equal(inspection.describe(v.valueInteger(2)).kind, 'integer');
	assert.equal(inspection.describe(v.valueFloat(2)).kind, 'float');
	for (const value of [v.valueInteger(0), v.valueFloatBits(0x80000000), v.valueFloatBits(0xffa12345), valueFromTag(ValueTag.True, 99)]) {
		assert.equal(guest.isTruthy(value), true);
	}
	assert.equal(guest.isTruthy(v.valueNil()), false);
	assert.equal(guest.isTruthy(v.valueBool(false)), false);
	const frame = cpu.activeThread.currentFrame!;
	assert.deepEqual(guest.functionLocation(v.valueClosure(frame.closure)),
		{ domain: ClosureRecord.domain(cpu.memory, frame.closure), address: ClosureRecord.prototypeAddress(cpu.memory, frame.closure) });
	assert.deepEqual(cpu.captureRuntimeState(), before);
	inspection.dispose();
});
