import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { ValueTag } from '../../machine/ts/machine/cpu/value';
import { observedInteger, observedWord, observedKind } from '../../toolchain/ts/firmware/observed_value';
import { Blua32DebugValueKind } from '../../machine/ts/spec/blua32/debug_value';
import { executionDomainBit } from '../../machine/ts/spec/blua32/execution_domain';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { readInstructionWord, instructionOpcode } from '../../machine/ts/spec/blua32/instruction_format';
import { createBlua32SourceImage } from '../../ide/runtime/sources';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { BASE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { cartridgeSlots } from '../helpers/cartridge';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { blua32DebugValueAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import { ManagedRecords } from '../../toolchain/ts/firmware/stock_managed';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import { readSoftwareStack } from '../../ide/runtime/stack_trace';
import { readDebugRegisterValue } from '../../ide/runtime/debug_values';
import { RuntimeEventHistory } from '../../ide/runtime/event_history';
import { RuntimeInstructionObservers } from '../../ide/runtime/instruction_observers';
import { compileCartlibProgram } from '../helpers/cartlib_cpu';
import { eventHistoryRuntime } from '../helpers/event_history';
import { runCpuWithinBudget, runGuestToHalt } from '../helpers/cpu_execution';

const source = `record row
 x: i32
end
bss seed: i32[1]
seed[0] = -7
local count: i32 = seed[0]
local item<const> = row{x = 17}
local flag: bool = count < 0
local optional: row? = item
if flag then optional = nil end
local boxed: value = box(item)
local items<const> = array<row?> {item, nil}
local empty: array<row?>? = items
if flag then empty = nil end
local boxed_array: value = box(items)
halt_until_irq
test_case_results = table.pack(box(item), count, flag, box(optional), boxed, box(items), box(empty), boxed_array)
`;

for (const optLevel of [0, 3] as const) test(`suspended source locals use their compiler-proved word representations (O${optLevel})`, () => {
	const linked = linkManagedTestSystem("require('base')\n" + source, optLevel, [...BASE_FIRMWARE_MODULES, { path: 'tty/console', source: 'return {}' }]);
	const runtime = new Runtime({ systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: cartridgeSlots(), machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	const { cpu } = runtime.machine;
	const metadata = linked.symbols.metadata;
	const image = linked.layout;
	const media = { system: createBlua32SourceImage(image, linked.symbols, new Map(), 'system'), cartridgeSlots: [null, null] as const };
	let pc = -1;
	for (let index = 0; index < metadata.statementPointsByFunction.length; ++index) {
		const point = metadata.statementPointsByFunction[index].find(point => point.range.path === 'main' && instructionOpcode(readInstructionWord(image.textBytes, (image.functions[index].codeAddress - image.header.textAddress) / 4 + point.wordOffset)) === OpCode.HALT);
		if (point !== undefined) { pc = image.functions[index].codeAddress + point.wordOffset * 4; break; }
	}
	assert.notEqual(pc, -1, JSON.stringify(metadata.statementPointsByFunction.flat().filter(point => point.range.path.includes('main'))));
	runtime.boot();
	cpu.setExecutionHook((_domain, address) => address === pc, executionDomainBit(-1), 0);
	assert.equal(runCpuWithinBudget(cpu, 10_000_000), RunResult.ExecutionStopped);
	const guest = new SuspendedGuestSession(runtime), frames = readSoftwareStack(cpu.memory, media, cpu.activeCartridgeSlot(), cpu.pc, cpu.backingAddress, cpu.registerBase + cpu.registers.capacity(), cpu.registerBase), frame = frames.at(-1)!;
	assert.equal(frame.tracePc, pc);
	const fn = image.functions[frame.functionIndex];
	const values = new Map<string, ReturnType<typeof guest.frameValue>>();
	const kinds = new Map<string, Blua32DebugValueKind>();
	for (const slot of metadata.localSlotsByFunction[frame.functionIndex]) {
		const location = blua32DebugValueAtPc(slot.valueLocations, fn.codeAddress, pc);
		if (location === undefined) continue;
		const memoryValue = guest.frameValue(frame, location);
		assert.equal(memoryValue, readDebugRegisterValue(cpu.registers, location), slot.name);
		values.set(slot.name, memoryValue); kinds.set(slot.name, location.kind);
	}
	assert.equal(observedInteger(values.get('count')!), -7);
	assert.equal(observedKind(values.get('flag')!), ValueTag.True);
	assert.equal(observedKind(values.get('optional')!), ValueTag.Nil);
	assert.equal(observedKind(values.get('item')!), ValueTag.Record);
	assert.equal(observedKind(values.get('boxed')!), ValueTag.Record);
	assert.equal(observedWord(values.get('item')!), observedWord(values.get('boxed')!));
	assert.equal(guest.records.typeName(observedWord(values.get('item')!)), 'main.row');
	assert.equal(observedKind(values.get('items')!), ValueTag.Array);
	assert.equal(observedKind(values.get('boxed_array')!), ValueTag.Array);
	assert.equal(observedWord(values.get('items')!), observedWord(values.get('boxed_array')!));
	assert.equal(observedKind(values.get('empty')!), ValueTag.Nil);
	assert.equal(guest.records.typeName(observedWord(values.get('items')!)), 'array<main.row?>');
	assert.equal(guest.records.length(observedWord(values.get('items')!)), 2);
	assert.equal(guest.records.readPath(observedWord(values.get('items')!), ['[1]'], 0)!.value, values.get('item'));
	if (optLevel === 3) {
		assert.equal(kinds.get('item'), Blua32DebugValueKind.Scalar);
		assert.equal(kinds.get('items'), Blua32DebugValueKind.Scalar);
	}
	const fields: Array<[string, number]> = [];
	new ManagedRecords(cpu.memory).visitFields(observedWord(values.get('item')!), (name, value) => fields.push([name, observedInteger(value)]));
	assert.deepEqual(fields, [['x', 17]]);
	cpu.setExecutionHook(null, 0, 0);
});

test('event observers capture a true managed record before subsequent guest mutation', () => {
	const { images } = compileCartlibProgram(`local events<const> = require('cartlib/event_emitter')
record payload
 count: i32
end
local message<const> = payload{count = 17}
events:emit('record', nil, box(message), 'fixture')
message.count = 99
halt_until_irq`);
	const { cpu, runtime, sources } = eventHistoryRuntime(images);
	const baseline = eventHistoryRuntime(images);
	const history = new RuntimeEventHistory(runtime, sources, new RuntimeInstructionObservers(cpu));
	runGuestToHalt(cpu, 10_000_000);
	runGuestToHalt(baseline.cpu, 10_000_000);
	assert.deepEqual(cpu.captureRuntimeState(), baseline.cpu.captureRuntimeState());
	assert.deepEqual(cpu.memory.ramData(), baseline.cpu.memory.ramData());
	assert.equal(history.count, 1);
	const payload = history.at(0).payload;
	assert.equal(payload.kind, 'record');
	assert.ok(payload.kind === 'record');
	assert.equal(payload.typeName, 'entry.payload');
	assert.deepEqual(payload.fields, [{ name: 'count', value: { kind: 'integer', value: 17 } }]);
	assert.equal(cpu.memory.readRamRecordWord(payload.id + 16), 99);
	history.dispose();
});

test('event observers detach real array payloads without changing guest execution', () => {
	const { images } = compileCartlibProgram(`local events<const> = require('cartlib/event_emitter')
local message<const> = array<i32> {17, -3}
events:emit('array', nil, box(message), 'fixture')
message[1] = 99
halt_until_irq`);
	const { cpu, runtime, sources } = eventHistoryRuntime(images), baseline = eventHistoryRuntime(images);
	const history = new RuntimeEventHistory(runtime, sources, new RuntimeInstructionObservers(cpu));
	runGuestToHalt(cpu, 10_000_000); runGuestToHalt(baseline.cpu, 10_000_000);
	assert.deepEqual(cpu.captureRuntimeState(), baseline.cpu.captureRuntimeState());
	assert.deepEqual(cpu.memory.ramData(), baseline.cpu.memory.ramData());
	assert.equal(history.count, 1);
	const payload = history.at(0).payload;
	assert.ok(payload.kind === 'array');
	assert.equal(payload.typeName, 'array<i32>'); assert.equal(payload.length, 2);
	assert.deepEqual(payload.fields, [
		{ name: '[1]', value: { kind: 'integer', value: 17 } },
		{ name: '[2]', value: { kind: 'integer', value: -3 } },
	]);
	assert.equal(cpu.memory.readRamRecordWord(payload.id + 16), 99);
	history.dispose();
});

test('event observers retain unsigned Buffer payloads while resize replaces their live array', () => {
	const { images } = compileCartlibProgram(`local events<const> = require('cartlib/event_emitter')
local message<const> = buffer<u32>{4294967295,2147483648}
events:emit('unsigned', nil, box(message), 'fixture')
local previous<const> = message.data
buffer.resize(message,4,4294967295)
previous[1] = 0
halt_until_irq`);
	const { cpu, runtime, sources } = eventHistoryRuntime(images), baseline = eventHistoryRuntime(images);
	const history = new RuntimeEventHistory(runtime, sources, new RuntimeInstructionObservers(cpu));
	runGuestToHalt(cpu, 10_000_000); runGuestToHalt(baseline.cpu, 10_000_000);
	assert.deepEqual(cpu.captureRuntimeState(), baseline.cpu.captureRuntimeState());
	assert.deepEqual(cpu.memory.ramData(), baseline.cpu.memory.ramData());
	assert.equal(history.count, 1);
	const payload = history.at(0).payload;
	assert.ok(payload.kind === 'record'); assert.equal(payload.typeName, 'buffer<u32>');
	assert.deepEqual(payload.fields[1], { name: 'length', value: { kind: 'u32', value: 2 } });
	const array = payload.fields[0].value; assert.ok(array.kind === 'array');
	assert.equal(array.typeName, 'array<u32>'); assert.equal(array.length, 2);
	assert.deepEqual(array.fields, [
		{ name: '[1]', value: { kind: 'u32', value: 4294967295 } },
		{ name: '[2]', value: { kind: 'u32', value: 2147483648 } },
	]);
	assert.notEqual(cpu.memory.readRamRecordWord(payload.id + 16), array.id, 'the live Buffer has a replacement array');
	assert.equal(cpu.memory.readRamRecordWord(array.id + 16), 0, 'later writes affect the old alias, not the detached event');
	assert.deepEqual(JSON.parse(JSON.stringify(payload)), payload);
	history.dispose();
});
