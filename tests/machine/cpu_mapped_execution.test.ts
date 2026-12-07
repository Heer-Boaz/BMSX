import * as ClosureRecord from '../../machine/ts/machine/cpu/closure';
import { valueTag, ValueTag } from '../../machine/ts/machine/cpu/value';
import { allocatedObjectRecords } from '../helpers/cpu_execution';
import { CLOSURE_PROTOTYPE_ADDRESS } from '../../machine/ts/machine/cpu/closure';
import { integerConstant } from '../../toolchain/ts/lua/number';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asClosure, valueInteger, valueString, valueTable } from '../../machine/ts/machine/cpu/value';

import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import {
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET,
	BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET,
} from '../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { encodeFixedValueCount } from '../../machine/ts/spec/blua32/opcode';
import { DYNAMIC_RAM_BASE, IO_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, linkRawTestSystemBlua32, linkRamFunctionHostImage, writeRamFunction, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
const RAM_FUNCTION_ADDRESS = DYNAMIC_RAM_BASE + 0x1000;
const RAM_CODE_ADDRESS = RAM_FUNCTION_ADDRESS + 0x100;

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`ROM and RAM CLOSUREREG use the named function record (${backend})`, () => {
		const systemCode = new Uint8Array(6 * INSTRUCTION_BYTES);
		writeAD(systemCode, 0, Bc.CLOSURE, 0, 0);
		writeAD(systemCode, 1, Bc.LOADK, 1, 0);
		writeAD(systemCode, 2, Bc.CLOSUREREG, 1, 1);
		writeAD(systemCode, 3, Bc.RET, 0, 3);
		writeAD(systemCode, 4, Bc.KSMI, 0, 41);
		writeAD(systemCode, 5, Bc.RET, 0, 2);
		const image = linkRawTestSystemBlua32({
			text: systemCode,
			functions: [{ firstWord: 0, wordCount: 4, maxStack: 2 }, { firstWord: 4, wordCount: 2 }],
			constants: [integerConstant(RAM_FUNCTION_ADDRESS)],
			closureRelocations: [{ wordIndex: 0, functionAddress: RAM_FUNCTION_ADDRESS }],
		}, RAM_CODE_FIXTURE_BYTES);
		const { cpu, memory } = createTestSystemCpu(image, backend);
		const ramCode = new Uint8Array(3 * INSTRUCTION_BYTES);
		writeAD(ramCode, 0, Bc.CLOSUREREG, 0, 0);
		writeABC(ramCode, 1, Bc.CALL, 0, encodeFixedValueCount(0), 2);
		writeAD(ramCode, 2, Bc.RET, 0, 2);
		writeRamFunction(memory, RAM_FUNCTION_ADDRESS, RAM_CODE_ADDRESS, ramCode, { numParams: 1 });
		runGuestToHalt(cpu, 100);
		const closures = materializeCpuCompletionValues(cpu).map(value => asClosure(value, cpu.gc));
		assert.equal(cpu.captureClosureBinding(closures[0]).functionAddress, RAM_FUNCTION_ADDRESS);
		assert.equal(closures[0], closures[1], 'both forms resolve the same static RAM closure');

		for (let call = 0; call < 16; ++call) {
			cpu.beginCompletionCall(closures[1]);
			cpu.rootThread.currentFrame!.registers.setInteger(0, image.symbols.functionAddresses[1]);
			runGuestToHalt(cpu, 100);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(41)]);
		}

		const replacement = new Uint8Array(INSTRUCTION_BYTES);
		writeAD(replacement, 0, Bc.KSMI, 0, 73);
		memory.writeBytes(RAM_CODE_ADDRESS + INSTRUCTION_BYTES, replacement);
		cpu.beginCompletionCall(closures[1]);
		cpu.rootThread.currentFrame!.registers.setInteger(0, image.symbols.functionAddresses[1]);
		runGuestToHalt(cpu, 100);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(73)]);
	});
}


for (const backend of [CpuExecutionBackend.Interpreter]) test(`canonical RAM closure versions are guest-GC weak and direct entry retains the raw record count (${backend})`, () => {
	const systemCode = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeAD(systemCode, 0, Bc.CLOSUREREG, 0, 1);
	writeAJ(systemCode, 1, Bc.JMP, 0, -1);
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
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setInteger(1, RAM_FUNCTION_ADDRESS);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
		cpu.runUntilDepth(0, 2);
		return frame.registers.get(0);
	};
	const retained = instantiate(4);
	cpu.rootThread.frameAtDepth(0).registers.set(2, retained);
	for (let maxStack = 5; maxStack < 35; ++maxStack) instantiate(maxStack);
	const latest = instantiate(35);
	cpu.rootThread.frameAtDepth(0).top = 3;
	const countVersions = (): number => {
		let count = 0;
		for (const closure of allocatedObjectRecords(cpu)) {
			if (memory.readRamRecordByte(closure) === ValueTag.Closure
				&& memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS) === RAM_FUNCTION_ADDRESS) ++count;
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
	cpu.gc.tables.setStringKey(metatable, cpu.stringPool.intern('__mode'), valueString(cpu.stringPool.intern('v')));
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
	assert.equal(cpu.captureClosureBinding(active.closure).recordUpvalueCount, 3);
	assert.equal(ClosureRecord.captureCount(cpu.memory, active.closure), 0, 'direct entry has no captured slots');
	const state = cpu.captureRuntimeState();
	cpu.restoreRuntimeState(state);
	assert.equal(cpu.captureClosureBinding(cpu.rootThread.currentFrame!.closure).recordUpvalueCount, 3);
	assert.equal(ClosureRecord.captureCount(cpu.memory, cpu.rootThread.currentFrame!.closure), 0);
	cpu.runUntilDepth(1, 100);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(1)]);
});


test('RAM function admission refuses device-backed code and a nonzero constant count', () => {
	const image = linkRamFunctionHostImage();
	const { cpu, memory } = createTestSystemCpu(image);
	const code = new Uint8Array(INSTRUCTION_BYTES);
	writeAD(code, 0, Bc.RET, 0, 1);
	writeRamFunction(memory, RAM_FUNCTION_ADDRESS, RAM_CODE_ADDRESS, code);
	memory.writeMappedU32LE(RAM_FUNCTION_ADDRESS + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET, 1);
	assert.throws(() => cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, RAM_FUNCTION_ADDRESS, RAM_CODE_ADDRESS));

	memory.writeMappedU32LE(RAM_FUNCTION_ADDRESS + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET, 0);
	memory.writeMappedU32LE(RAM_FUNCTION_ADDRESS + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, IO_BASE);
	let reads = 0;
	memory.mapIoRead(IO_BASE, memory, () => { ++reads; return 0; });
	assert.throws(() => cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, RAM_FUNCTION_ADDRESS, IO_BASE));
	assert.equal(reads, 0);
});
