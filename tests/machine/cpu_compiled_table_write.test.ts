import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { CpuRunKind, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueTag, ValueTag, valueBool, valueFloat, valueFloatBits, valueInteger, valueNil, valueString, valueTable } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { BUS_FAULT_UNMAPPED, IO_SYS_BUS_FAULT_CODE } from '../../machine/ts/spec/bmsx/io';
import { TableHeader, TableRecords } from '../../machine/ts/machine/cpu/table';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { publishedValue, captureCpuCheckpoint, restoreCpuCheckpoint, runFixedOffer, runFixtureSchedule, compiledEntryAt } from '../helpers/cpu_execution';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
for (const pressure of ['fragmented', 'exhausted']) test(`SETFIELD under ${pressure} pressure`, () => {
	const code = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeABC(code, 0, Bc.SETFIELD, 0, 0, 1);
	writeAD(code, 1, Bc.HALT, 0, 0);
	writeAJ(code, 2, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text: code, constants: ['field'], functions: [{ firstWord: 0, wordCount: 3, maxStack: 2 }] }, 0x10000);
	const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const tables = cpu.gc.tables, arena = cpu.heapAllocator, budget = cpu.luaHeap;
	// Two keys fill the smallest hash part; the written field must grow it.
	const table = cpu.createTable(512, 2), beforeKey = cpu.stringPool.intern('before'), field = cpu.stringPool.find('field')!;
	tables.setStringKey(table, beforeKey, valueInteger(9));
	tables.setStringKey(table, cpu.stringPool.intern('beside'), valueInteger(10));
	const regs = cpu.rootThread.currentFrame!.registers;
	regs.setTable(0, table); regs.setInteger(1, 73);
	budget.setCollectionTarget(budget.capacity());
	const backing = TableRecords.storageBytes(0, 64);
	cpu.createTable(1024, 0); // Reclaimable when rehash cannot allocate its backing.
	// The grown hash part (three keys) is the only allocation the store needs.
	const grown = TableRecords.storageBytes(0, TableRecords.hashCapacity(3));
	const hole = arena.allocate(grown, true);
	while (arena.allocate(backing, true) !== 0) {}
	while (arena.allocate(grown, true) !== 0) {}
	if (pressure === 'fragmented') arena.free(hole);
	const pc = cpu.readFramePc(0);
	const result = cpu.run(1, CpuRunKind.Scheduled);
	if (pressure !== 'exhausted') {
		assert.equal(result, RunResult.Yielded);
		assert.equal(cpu.readFramePc(0), pc + INSTRUCTION_BYTES);
		assert.equal(tables.getStringKey(table, beforeKey), valueInteger(9));
		assert.equal(tables.getStringKey(table, field), valueInteger(73));
		return;
	}
	assert.equal(result, RunResult.ParkedAllocation);
	assert.equal(valueTag(tables.getStringKey(table, field)), ValueTag.Nil);
	const checkpoint = captureCpuCheckpoint(cpu);
	for (let replay = 0; replay < 2; ++replay) {
		for (let work = 0; work < 512 && !cpu.allocationReady(); ++work) cpu.advanceAllocationRecovery();
		assert.ok(cpu.allocationReady(), 'the recovery completes with reclaimable backing');
		const debt = cpu.instructionBudgetRemaining;
		cpu.resumeAllocation();
		assert.equal(cpu.instructionBudgetRemaining, debt, 'no second charge or execution on resume');
		assert.ok(!cpu.allocationParked());
		assert.equal(cpu.readFramePc(0), pc + INSTRUCTION_BYTES);
		assert.equal(tables.getStringKey(table, beforeKey), valueInteger(9));
		assert.equal(tables.getStringKey(table, field), valueInteger(73));
		if (replay === 0) restoreCpuCheckpoint(cpu, checkpoint);
	}
});

test('ordinary bus writes cannot rebind an array or alter its private elements', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeABC(text, 0, Bc.SETI, 0, 1, 1);
	writeABC(text, 1, Bc.GETI, 2, 0, 1);
	writeAJ(text, 2, Bc.JMP, 0, -3);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 3 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const scalar = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const pc = image.image.functions[0].codeAddress;
	for (const { cpu } of [js, scalar]) {
		const r = cpu.rootThread.currentFrame!.registers;
		r.setTable(0, cpu.createTable(4, 0));
		r.setInteger(1, 71);
	}
	const loopCycles = BASE_CYCLES[OpCode.SETI] + BASE_CYCLES[OpCode.GETI] + BASE_CYCLES[OpCode.JMP];
	runFixedOffer(js.cpu, scalar.cpu, 64 * loopCycles);
	const frame = js.cpu.rootThread.currentFrame!;
	const entry = compiledEntryAt(frame, pc);
	assert.ok(entry, 'the JavaScript path adopted a compiled table region');
	for (const { cpu, memory } of [js, scalar]) {
		const r = cpu.rootThread.currentFrame!.registers;
		const table = r.getPayload(0), storage = cpu.gc.tables.arrayAddress(table);
		for (const address of [table + TableHeader.ArrayStorage, storage]) {
			memory.clearBusFault();
			memory.writeU32(address, 0);
			assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
		}
		assert.equal(cpu.gc.tables.arrayAddress(table), storage);
		assert.equal(cpu.gc.tables.getInteger(table, 1), valueInteger(71));
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
		r.setInteger(1, 89);
	}
	for (const { cpu } of [js, scalar]) {
		assert.deepEqual(runFixtureSchedule(cpu, [1, loopCycles - 1]), { result: RunResult.Yielded, consumed: loopCycles });
		assert.equal(cpu.readFramePc(0), pc);
		assert.equal(cpu.readFrameRegister(0, 2), valueInteger(89));
		assert.equal(cpu.gc.tables.getInteger(cpu.rootThread.currentFrame!.registers.getPayload(0), 1), valueInteger(89));
	}
});

