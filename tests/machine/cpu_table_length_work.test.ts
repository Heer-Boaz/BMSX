import { MODE_KEY } from '../../machine/ts/spec/blua32/machine_strings';
import { frameOnStack } from '../helpers/frame_view';
import { textToByteString } from '../../machine/ts/common/byte_string';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { RunResult, type CPU } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { valueBool, valueInteger, valueNil, valueString, valueTable } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { CPU_CAUSE_CODE_TRAP } from '../../machine/ts/spec/blua32/cop0';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ, writeASD } from '../helpers/blua32';
import { publishedValue, compiledEntryAt } from '../helpers/cpu_execution';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
const cases = [
	['empty', 0], ['ascending', 64], ['descending', 4096],
	['stale', 0], ['sparse', 2], ['terminal', 2],
] as const;

function program() {
	const text = new Uint8Array(6 * INSTRUCTION_BYTES);
	writeASD(text, 0, Bc.KSMI, 9, 37);
	writeAD(text, 1, Bc.MOV, 6, 0);
	writeAD(text, 2, Bc.LEN, 6, 6);
	writeABC(text, 3, Bc.SETI, 10, 1, 6);
	writeAD(text, 4, Bc.MOV, 8, 9);
	writeAJ(text, 5, Bc.JMP, 0, -6);
	return linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 6, maxStack: 12 }] });
}

function makeTable(cpu: CPU, kind: typeof cases[number][0]): number {
	const table = cpu.createTable(kind === 'sparse' || kind === 'terminal' ? 0 : 4096, 128);
	if (kind === 'ascending') for (let k = 1; k <= 64; k++) cpu.gc.tables.setInteger(table, k, valueBool(false));
	if (kind === 'descending' || kind === 'stale') {
		const value = kind === 'stale' ? valueTable(cpu.createTable()) : valueBool(false);
		for (let k = 4096; k >= 1; k--) cpu.gc.tables.setInteger(table, k, value);
	}
	if (kind === 'stale') {
		const meta = cpu.createTable(0, 1);
		cpu.gc.tables.setStringKey(meta, MODE_KEY, valueString(cpu.stringPool.intern('v')));
		cpu.gc.tables.setMetatableAddress(table, meta);
		cpu.gc.collect(valueTable(table));
	}
	if (kind === 'sparse' || kind === 'terminal') for (let bit = 30; bit >= 0; bit--) cpu.gc.tables.setInteger(table, 2 ** bit, valueBool(false));
	if (kind === 'terminal') cpu.gc.tables.setInteger(table, 0x7fffffff, valueBool(false));
	return table;
}
test('Table length reads a stable boundary without changing mappings', () => {
	for (const [kind, boundary] of cases) {
		const image = program(), { cpu } = createTestSystemCpu(image);
		const table = makeTable(cpu, kind); cpu.rootThread.currentFrame!.registers.setTable(0, table);
		const before = cpu.captureRuntimeState();
		for (let repeat = 0; repeat < 3; ++repeat) {
			assert.equal(cpu.gc.tables.length(table), boundary, 'raw host query preserves its Number-returning contract');
		}
		assert.ok(isDeepStrictEqual(cpu.captureRuntimeState(), before), 'a length read does not change CPU control state');
	}
	const image = program(), { cpu } = createTestSystemCpu(image), table = makeTable(cpu, 'descending');
	for (let k = 0; k < 300; ++k) cpu.gc.tables.setStringKey(table, cpu.stringPool.intern(`key${k}`), valueBool(true));
	assert.equal(cpu.gc.tables.length(table), 4096);
	cpu.gc.tables.setInteger(table, 4097, valueBool(false)); assert.equal(cpu.gc.tables.length(table), 4097, 'adjacent append extends the sequence');
	cpu.gc.tables.setInteger(table, 4097, valueNil()); assert.equal(cpu.gc.tables.length(table), 4096);
	cpu.gc.tables.clear(table); assert.equal(cpu.gc.tables.length(table), 0);
	const hash = cpu.createTable(0, 16); cpu.gc.tables.setInteger(hash, 1, valueBool(false)); assert.equal(cpu.gc.tables.length(hash), 1);
	cpu.gc.tables.setInteger(hash, 2, valueBool(false)); assert.equal(cpu.gc.tables.length(hash), 2, 'eligible keys in preallocated hash storage extend the sequence');
});

