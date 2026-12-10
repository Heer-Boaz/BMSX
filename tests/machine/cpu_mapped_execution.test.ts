import { MODE_KEY } from '../../machine/ts/spec/blua32/machine_strings';
import { valueTag, ValueTag } from '../../machine/ts/spec/blua32/value';
import * as ClosureRecord from '../../machine/ts/machine/cpu/closure';
import { allocatedObjectRecords, closureBinding, runToFrameCount } from '../helpers/cpu_execution';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valueInteger, valueString, valueTable } from '../../machine/ts/machine/cpu/value';

import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import {
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET,
	BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET,
} from '../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { DYNAMIC_RAM_BASE, IO_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, linkRawTestSystemBlua32, writeRamFunction, writeAD, writeAJ } from '../helpers/blua32';
import { materializeCpuCompletionValues } from '../helpers/cpu_test_harness';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
const RAM_FUNCTION_ADDRESS = DYNAMIC_RAM_BASE + 0x1000;
const RAM_CODE_ADDRESS = RAM_FUNCTION_ADDRESS + 0x100;

for (const backend of [CpuExecutionBackend.Interpreter]) test(`canonical RAM closure versions are guest-GC weak and direct entry retains the raw record count (${backend})`, () => {
	const systemCode = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeAD(systemCode, 0, Bc.CLOSUREREG, 0, 1);
	writeAJ(systemCode, 1, Bc.JMP, 0, -2);
	writeAD(systemCode, 2, Bc.HALT, 0, 0);
	writeAJ(systemCode, 3, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text: systemCode, functions: [
		{ firstWord: 0, wordCount: 2, maxStack: 4 }, { firstWord: 2, wordCount: 2 },
	], exceptionFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
	const { cpu, memory } = createTestSystemCpu(image, backend);
	const code = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeAD(code, 0, Bc.KSMI, 0, 1);
	writeAD(code, 1, Bc.RET, 0, 2);
	writeRamFunction(memory, RAM_FUNCTION_ADDRESS, RAM_CODE_ADDRESS, code, { maxStack: 4 });
	const instantiate = (maxStack: number) => {
		memory.writeMappedU32LE(RAM_FUNCTION_ADDRESS + BLUA32_FUNCTION_MAX_STACK_OFFSET, maxStack);
		const frame = cpu.rootThread.currentFrame!;
		frame.registers.setInteger(1, RAM_FUNCTION_ADDRESS);
		// CLOSUREREG, then the JMP back to it.
		cpu.run(1);
		const closure = frame.registers.get(0);
		cpu.run(1);
		return closure;
	};
	const retained = instantiate(4);
	cpu.rootThread.currentFrame!.registers.set(2, retained);
	for (let maxStack = 5; maxStack < 35; ++maxStack) instantiate(maxStack);
	const latest = instantiate(35);
	cpu.rootThread.currentFrame!.top = 3;
	const countVersions = (): number => {
		let count = 0;
		for (const closure of allocatedObjectRecords(cpu)) {
			if (memory.readRamRecordByte(closure) === ValueTag.Closure
				&& ClosureRecord.prototypeAddress(memory, closure) === RAM_FUNCTION_ADDRESS) ++count;
		}
		return count;
	};
	const beforeSweep = cpu.captureRuntimeState();
	assert.equal(countVersions(), 32, 'uncleared weak cache is captured before guest collection');
	cpu.restoreRuntimeState(beforeSweep);
	cpu.collectTrackedHeapBytes();
	assert.equal(countVersions(), 2, 'guest GC prunes unreferenced record versions');
	assert.equal(instantiate(4), retained, 'the first retained version remains canonical after reindex and sweep');
	assert.equal(instantiate(35), latest, 'the retained tail still matches its original identity');
	assert.equal(countVersions(), 2, 'not even an unrooted duplicate was allocated');
	const weak = cpu.createTable(1, 0);
	const metatable = cpu.createTable(0, 1);
	cpu.gc.tables.setStringKey(metatable, MODE_KEY, valueString(cpu.stringPool.intern('v')));
	cpu.gc.tables.setMetatableAddress(weak, metatable);
	cpu.gc.tables.setInteger(weak, 1, latest);
	cpu.setGlobalByKey(cpu.stringPool.intern('weak_closure'), valueTable(weak));
	cpu.collectTrackedHeapBytes();
	assert.equal(cpu.gc.tables.getInteger(weak, 1), latest, 'a strong guest root preserves the weak referent identity');
	assert.equal(instantiate(4), retained, 'overwriting the result drops the last strong reference to the tail');
	cpu.collectTrackedHeapBytes();
	assert.equal(valueTag(cpu.gc.tables.getInteger(weak, 1)), ValueTag.Nil, 'a canonical closure is collectible when reachable only through a weak table');
	assert.equal(countVersions(), 1, 'weak cache and weak value are pruned in the same collection');
	assert.equal(instantiate(4), retained, 'retiring the moved entry leaves the remaining singleton reusable');
	memory.writeMappedU32LE(RAM_FUNCTION_ADDRESS + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, 3);
	memory.writeMappedU32LE(RAM_FUNCTION_ADDRESS + BLUA32_FUNCTION_MAX_STACK_OFFSET, 1024);
	const heap = [cpu.luaHeap.usedBytes(), cpu.luaHeap.collectionTarget()];
	cpu.luaHeap.setCollectionTarget(heap[0] + 16);
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, RAM_FUNCTION_ADDRESS);
	assert.equal(countVersions(), 2, 'a new direct-entry closure remains indexed when stack growth collects');
	const active = cpu.rootThread.currentFrame!;
	assert.equal(closureBinding(cpu, active.closure, active.executionImage).recordUpvalueCount, 3);
	assert.equal(ClosureRecord.captureCount(cpu.memory, active.closure), 0, 'direct entry has no captured slots');
	const state = cpu.captureRuntimeState();
	cpu.restoreRuntimeState(state);
	const restored = cpu.rootThread.currentFrame!;
	assert.equal(closureBinding(cpu, restored.closure, restored.executionImage).recordUpvalueCount, 3);
	assert.equal(ClosureRecord.captureCount(cpu.memory, restored.closure), 0);
	runToFrameCount(cpu, 1, 100);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(1)]);
});

test('RAM function admission refuses device-backed code and a nonzero constant count', () => {
	const systemCode = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeAD(systemCode, 0, Bc.CLOSUREREG, 0, 1);
	writeAD(systemCode, 1, Bc.RET, 0, 1);
	const image = linkRawTestSystemBlua32({ text: systemCode, functions: [{ firstWord: 0, wordCount: 2, maxStack: 2 }] }, RAM_CODE_FIXTURE_BYTES);
	const code = new Uint8Array(INSTRUCTION_BYTES);
	writeAD(code, 0, Bc.RET, 0, 1);
	const machine = () => {
		const fixture = createTestSystemCpu(image);
		writeRamFunction(fixture.memory, RAM_FUNCTION_ADDRESS, RAM_CODE_ADDRESS, code);
		fixture.cpu.rootThread.currentFrame!.registers.setInteger(1, RAM_FUNCTION_ADDRESS);
		return fixture;
	};
	const assertRefused = (cpu: CPU) => {
		assert.equal(cpu.run(1000), RunResult.Halted);
		assert.ok(cpu.captureRuntimeState().hardHalted, 'closure creation refuses the record');
		assert.equal(cpu.getFrameDepth(), 1, 'the startup function does not reach its return');
	};
	const constants = machine();
	constants.memory.writeMappedU32LE(RAM_FUNCTION_ADDRESS + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET, 1);
	assertRefused(constants.cpu);

	const device = machine();
	device.memory.writeMappedU32LE(RAM_FUNCTION_ADDRESS + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, IO_BASE);
	let reads = 0;
	device.memory.mapIoRead(IO_BASE, device.memory, () => { ++reads; return 0; });
	assertRefused(device.cpu);
	assert.equal(reads, 0);
});
