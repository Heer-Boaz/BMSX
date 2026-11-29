import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { nativeHeapReference } from '../helpers/native_heap/reference';
import { collectReferenceHeapBytes, createReferenceTable } from '../helpers/cpu_heap_reference';
import { setReferenceGlobal } from '../helpers/global_bank_reference';
import { logicalThreadBytes } from '../helpers/guest_kernel';
import { ValueTag, valueBuiltinFunction, valueInteger, valueNil, valueTable } from '../../machine/ts/machine/cpu/value';
import { test } from 'node:test';
import { GLOBAL_BANK_OFFSET } from '../../machine/ts/spec/blua32/execution_domain';
import { readNamespaceBank } from '../helpers/cpu_execution';
import assert from 'node:assert/strict';
import { compileHeapServiceSystem } from '../helpers/heap_service_system';

import { CPU } from '../../machine/ts/machine/cpu/cpu';
import { closureRecordBytes } from '../../toolchain/ts/firmware/stock_closure';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import {
	createTestSystemCpu,
	linkRawTestSystemBlua32,
	linkTestSystemBlua32,
} from '../helpers/blua32';
import { compileLuaSource, materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

const emptyCode = new Uint8Array(INSTRUCTION_BYTES);
writeInstruction(emptyCode, 0, OpCode.RET, 0, 0, 0);
const EMPTY_TEST_IMAGE = linkRawTestSystemBlua32({
	text: emptyCode,
	functions: [{ firstWord: 0, wordCount: 1 }],
});

function createCpuWithProgram(source: string): CPU {
	const compiled = compileHeapServiceSystem(source, 0, [], 'ram_accounting.lua');
	const finalized = linkTestSystemBlua32(compiled);
	return createTestSystemCpu(finalized).cpu;
}

function collectHeapDeltaAfterRun(source: string): { before: number; after: number } {
	const cpu = createCpuWithProgram(source);
	runGuestToHalt(cpu, 100000);
	const after = collectReferenceHeapBytes(cpu);
	setReferenceGlobal(cpu, nativeHeapReference(cpu).stringPool.find('saved')!, valueNil());
	return { before: collectReferenceHeapBytes(cpu), after };
}

test('tracked heap bytes include rooted tables', () => {
	const { cpu } = createTestSystemCpu(EMPTY_TEST_IMAGE);
	const key = nativeHeapReference(cpu).stringPool.intern('state');
	setReferenceGlobal(cpu, key, valueNil());

	const before = collectReferenceHeapBytes(cpu);

	const table = createReferenceTable(cpu, 2, 2);
	nativeHeapReference(cpu).gc.tables.setInteger(table, 1, valueInteger(11));
	nativeHeapReference(cpu).gc.tables.setStringKey(table, key, valueInteger(7));
	setReferenceGlobal(cpu, key, valueTable(table));

	const afterTable = collectReferenceHeapBytes(cpu);
	assert.ok(afterTable > before, `expected table bytes to increase heap usage (${afterTable} <= ${before})`);

	setReferenceGlobal(cpu, key, valueNil());

	const afterCleanup = collectReferenceHeapBytes(cpu);
	assert.ok(afterCleanup < afterTable, `expected cleanup to drop rooted heap usage (${afterCleanup} >= ${afterTable})`);
	assert.ok(afterCleanup >= before, `expected registered name to remain tracked (${afterCleanup} < ${before})`);
});

test('builtin primitives are static VM slots outside Lua heap accounting', () => {
	const { cpu } = createTestSystemCpu(EMPTY_TEST_IMAGE);
	const next = valueBuiltinFunction(BuiltinFunctionId.Next);
	const before = collectReferenceHeapBytes(cpu);

	assert.equal(valueBuiltinFunction(BuiltinFunctionId.Next), next);
	assert.equal(collectReferenceHeapBytes(cpu), before);
});

test('builtin primitive save-state uses VM id instead of stable global path', () => {
	const { cpu } = createTestSystemCpu(EMPTY_TEST_IMAGE);
	setReferenceGlobal(cpu, nativeHeapReference(cpu).stringPool.intern('foo'), valueBuiltinFunction(BuiltinFunctionId.Next));

	const state = cpu.captureRuntimeState();
	const bank = readNamespaceBank(cpu.memory, nativeHeapReference(cpu).heapAllocator.managementOffset() + GLOBAL_BANK_OFFSET);
	const words = bank.base + 12 * bank.capacity;
	assert.equal(bank.count, 1);
	assert.equal(cpu.memory.readRamRecordWord(words), BuiltinFunctionId.Next);
	assert.equal(cpu.memory.readRamRecordByte(words + 4 * bank.capacity), ValueTag.BuiltinFunction);

	const restoredCpu = createTestSystemCpu(EMPTY_TEST_IMAGE).cpu;
	restoredCpu.memory.restoreSaveState(cpu.memory.captureSaveState());
	restoredCpu.restoreRuntimeState(state);
	assert.equal(
		readStockGlobalValue(restoredCpu.memory, nativeHeapReference(restoredCpu).stringPool.intern('foo')),
		valueBuiltinFunction(BuiltinFunctionId.Next),
	);
});

test('ROM text length does not change decoded constants or global bank allocation', () => {
	const bootBytes = (part: string) => {
		const source = [
			`local local_${part} = "literal ${part}"`,
			`global_${part} = "second ${part}"`,
			`return local_${part}`,
		].join('\n');
		const compiled = compileLuaSource(source, `debug_${part}.lua`);
		return collectReferenceHeapBytes(createTestSystemCpu(linkTestSystemBlua32(compiled)).cpu);
	};
	assert.equal(bootBytes('a'), bootBytes('long_text_'.repeat(48)));
});

test('runtime interning reuses a matching ROM record without allocating RAM', () => {
	const cpu = createCpuWithProgram('return "rom literal"');
	const before = nativeHeapReference(cpu).luaHeap.usedBytes();
	const literal = nativeHeapReference(cpu).stringPool.find('rom literal');
	assert.notEqual(literal, undefined);
	assert.equal(nativeHeapReference(cpu).stringPool.intern('rom literal'), literal);
	assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), before);
});

test('unreachable runtime strings are reclaimed by the heap collector', () => {
	const { cpu } = createTestSystemCpu(EMPTY_TEST_IMAGE);
	const before = collectReferenceHeapBytes(cpu);

	// No VM value owns this text. Collection must free the intern entry as
	// well as its RAM debit; stale text must not accumulate in save states.
	nativeHeapReference(cpu).stringPool.intern('transient garbage string');

	assert.equal(collectReferenceHeapBytes(cpu), before);
	assert.equal(nativeHeapReference(cpu).stringPool.find('transient garbage string'), undefined);
	assert.notEqual(nativeHeapReference(cpu).stringPool.intern('new runtime string'), 0);
});

test('non-capturing const functions materialize as static proto references', () => {
	const cpu = createCpuWithProgram([
		'local f<const> = function()',
		'	return 7',
		'end',
		'return f',
	].join('\n'));
	const before = collectReferenceHeapBytes(cpu);
	const backingBefore = logicalThreadBytes(cpu);

	runGuestToHalt(cpu, 100000);

	assert.equal(collectReferenceHeapBytes(cpu) - before,
		logicalThreadBytes(cpu) - backingBefore + closureRecordBytes(0),
		'the returned captureless function is one real Closure, independently of the reset activation');
});

test('restored static closures reuse the static proto cache', () => {
	const cpu = createCpuWithProgram([
		'local f<const> = function()',
		'	return 7',
		'end',
		'return f',
	].join('\n'));
	runGuestToHalt(cpu, 100000);
	const closure = materializeCpuCompletionValues(cpu)[0];
	const before = collectReferenceHeapBytes(cpu);

	cpu.restoreRuntimeState(cpu.captureRuntimeState());

	assert.equal(materializeCpuCompletionValues(cpu)[0], closure);
	assert.equal(collectReferenceHeapBytes(cpu), before);
});

test('non-const function materialization allocates a runtime closure', () => {
	const heap = collectHeapDeltaAfterRun([
		'local f = function()',
		'	return 7',
		'end',
		'saved = f',
	].join('\n'));

	assert.ok(heap.after > heap.before);
});

test('captured closures allocate tracked closure and upvalue state', () => {
	const heap = collectHeapDeltaAfterRun([
		'local x = 7',
		'local f = function()',
		'	return x',
		'end',
		'saved = f',
	].join('\n'));

	assert.ok(heap.after > heap.before);
});
