import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { valueBool, valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import { RamHistory } from '../../machine/ts/machine/runtime/history/ram_history';
import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { compiledEntryAt, publishedValue } from '../helpers/cpu_execution';

for (const alias of [true, false]) test(`rewind restores generated field writes through aliasing or distinct receivers (${alias})`, () => {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.SETFIELD, 0, 0, 1);
	writeAD(text, 1, Bc.MOV, 0, 3);
	writeABC(text, 2, Bc.SETFIELD, 0, 0, 2);
	writeAD(text, 3, Bc.HALT, 0, 0);
	writeAJ(text, 4, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, constants: ['sequence field'], functions: [{ firstWord: 0, wordCount: 5, maxStack: 4 }] });
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const f = cpu.rootThread.currentFrame!, pc = f.pc, fn = f.functionAddress;
	const tables = cpu.gc.tables, key = cpu.stringPool.intern('sequence field');
	const first = cpu.createTable(), second = alias ? first : cpu.createTable();
	f.registers.setInteger(1, 29); f.registers.setBoolean(2, false); f.registers.setTable(3, second);
	for (let visit = 0; visit < 24; ++visit) {
		cpu.clearHaltUntilIrq();
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, fn, pc);
		f.registers.setTable(0, first);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
	}
	assert.ok(compiledEntryAt(f, pc));
	cpu.clearHaltUntilIrq();
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, fn, pc);
	f.registers.setTable(0, first);
	tables.setStringKey(first, key, valueInteger(17));
	if (!alias) tables.setStringKey(second, key, valueInteger(42));
	const archive = new RamHistory(); archive.start(memory);
	const before = archive.capture(memory, null);
	assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
	const after = archive.capture(memory, before);
	const checkStored = () => {
		assert.equal(publishedValue(tables.getStringKey(first, key)), alias ? valueBool(false) : valueInteger(29));
		assert.equal(publishedValue(tables.getStringKey(second, key)), valueBool(false));
	};
	checkStored();
	archive.restore(memory, after, before);
	assert.equal(tables.getStringKey(first, key), valueInteger(17));
	assert.equal(tables.getStringKey(second, key), valueInteger(alias ? 17 : 42));
	archive.restore(memory, before, after);
	checkStored();
});

test('rewind restores a generated array overwrite and a subsequent store through a changed key', () => {
	const text = new Uint8Array(6 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.SETI, 0, 1, 1);
	writeABC(text, 1, Bc.SETT, 0, 3, 1);
	writeAD(text, 2, Bc.KSMI, 3, 2049);
	writeABC(text, 3, Bc.SETT, 0, 3, 1);
	writeAD(text, 4, Bc.HALT, 0, 0);
	writeAJ(text, 5, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 6, maxStack: 4 }] });
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const f = cpu.rootThread.currentFrame!, pc = f.pc, fn = f.functionAddress;
	const tables = cpu.gc.tables, table = cpu.createTable(4096);
	f.registers.setTable(0, table); f.registers.setInteger(1, 41);
	for (let visit = 0; visit < 24; ++visit) {
		cpu.clearHaltUntilIrq();
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, fn, pc);
		f.registers.setInteger(3, 2);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
	}
	assert.ok(compiledEntryAt(f, pc));
	cpu.clearHaltUntilIrq();
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, fn, pc);
	f.registers.setInteger(3, 2);
	tables.setInteger(table, 1, valueInteger(17));
	tables.setInteger(table, 2, valueNil());
	tables.setInteger(table, 2049, valueNil());
	const archive = new RamHistory(); archive.start(memory);
	const before = archive.capture(memory, null);
	assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
	const after = archive.capture(memory, before);
	for (const i of [1, 2, 2049]) assert.equal(tables.getInteger(table, i), valueInteger(41));
	archive.restore(memory, after, before);
	assert.equal(tables.getInteger(table, 1), valueInteger(17));
	for (const i of [2, 2049]) assert.equal(publishedValue(tables.getInteger(table, i)), valueNil());
	archive.restore(memory, before, after);
	for (const i of [1, 2, 2049]) assert.equal(tables.getInteger(table, i), valueInteger(41));
});
