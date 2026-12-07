import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publishedValue, assertPublishedCpuState, runFixedOffer, runFixtureSchedule, compiledEntryAt } from '../helpers/cpu_execution';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { readLE32 } from '../../machine/ts/common/endian';
import { COMPILED_BLOCK_THRESHOLD, CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CPU_CAUSE_CODE_DATA_BUS_ERROR, LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../machine/ts/spec/blua32/cop0';
import { valueBool, valueNil, valueInteger, valueFloat, valueFloatBits, ValueTag } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { DYNAMIC_RAM_BASE, IO_BASE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BUS_FAULT_UNMAPPED, IO_SYS_BUS_FAULT_ADDR, IO_SYS_BUS_FAULT_CODE } from '../../machine/ts/spec/bmsx/io';
import { MAPPED_BUS_MASTER_DMA } from '../../machine/ts/machine/memory/bus_signals';
import { RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ, installRamFunction, writeRamFunction, TEST_RAM_FUNCTION } from '../helpers/blua32';

import { BC_CYCLES, BC_LOAD_FIRST, BC_STORE_FIRST, Bc } from '../../machine/ts/spec/blua32/bytecode';
function memoryLoop(op: OpCode.LOAD_MEM_D | OpCode.STORE_MEM_D | OpCode.STORE_MEM_WORDS, kind: MemoryAccessKind, displacement = 0) {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 4, 1);
	if (op === OpCode.STORE_MEM_WORDS) writeABC(text, 1, Bc.STWORDS, 0, 1, kind);
	else writeABC(text, 1, (op === OpCode.LOAD_MEM_D ? BC_LOAD_FIRST + kind : BC_STORE_FIRST + kind) as Bc, 0, 1, displacement);
	writeAD(text, 2, Bc.MOV, 6, 0);
	writeAJ(text, 3, Bc.JMP, 0, -4);
	writeAD(text, 4, Bc.HALT, 0, 0);
	writeAJ(text, 5, Bc.JMP, 0, -2);
	return linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 4, maxStack: 8 }, { firstWord: 4, wordCount: 2 },
	], exceptionFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
}

const widths = [4, 1, 2, 4, 4, 8];

for (const op of [OpCode.LOAD_MEM_D, OpCode.STORE_MEM_D, OpCode.STORE_MEM_WORDS] as const) {
	test(`warm memory transfers respect the public RAM fence (${op})`, () => {
		const counted = op === OpCode.STORE_MEM_WORDS, load = op === OpCode.LOAD_MEM_D;
		const image = memoryLoop(op, counted ? 2 : MemoryAccessKind.F64LE, counted ? 0 : 1);
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
		const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
		const start = image.image.functions[0].codeAddress;
		const loopCycles = BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[op] + 2 + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
		for (const cpu of [js, ref]) {
			const frame = cpu.rootThread.frameAtDepth(0);
			frame.registers.setInteger(0, 29);
			frame.registers.setInteger(1, DYNAMIC_RAM_BASE + 0x1000 - (counted ? 0 : 4));
		}
		assert.equal(runFixedOffer(js, ref, (COMPILED_BLOCK_THRESHOLD + 2) * loopCycles), RunResult.Yielded);
		assert.ok(compiledEntryAt(js.rootThread.frameAtDepth(0), start));
		for (const cpu of [js, ref]) {
			const fence = cpu.memory.ramBusEnd(), frame = cpu.rootThread.frameAtDepth(0);
			cpu.memory.writeMappedU32LE(fence - 4, 0x12345678);
			frame.registers.setInteger(0, 29);
			frame.registers.setInteger(1, fence - (counted ? 4 : 8));
		}
		assert.equal(runFixedOffer(js, ref, BASE_CYCLES[OpCode.KSMI] + 1), RunResult.Yielded);
		for (const cpu of [js, ref]) {
			const fence = cpu.memory.ramBusEnd(), frame = cpu.rootThread.frameAtDepth(0);
			assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_DATA_BUS_ERROR);
			assert.equal(cpu.readEpcWord(), start + INSTRUCTION_BYTES);
			assert.equal(cpu.memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
			assert.equal(cpu.memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), fence);
			assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[op] - 2);
			assert.equal(frame.registers.get(0), valueInteger(29), 'the faulting load does not commit its destination');
			assert.equal(cpu.memory.readMappedU32LE(fence - 4), load ? 0x12345678 : counted ? 29 : 0,
				'only the completed public half of a store commits');
		}
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
	});
}

test('cached values reach field, memory and fault owners without stale tags or noncanonical numeric bits', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.MOV, 0, 1);
	writeABC(text, 1, Bc.GETFIELD, 2, 0, 0);
	writeAD(text, 2, Bc.KSMI, 3, 0);
	writeABC(text, 3, Bc.DIVVV, 4, 12, 13);
	writeABC(text, 4, Bc.SETFIELD, 0, 1, 4);
	writeABC(text, 5, Bc.STF64, 4, 5, 0);
	writeAD(text, 6, Bc.KSMI, 6, 1);
	writeABC(text, 7, Bc.ADDVV, 7, 6, 2);
	writeAD(text, 8, Bc.MOV, 8, 0);
	writeAD(text, 9, Bc.MOV, 9, 7);
	writeABC(text, 10, Bc.GETFIELD, 10, 8, 1);
	writeAD(text, 11, Bc.MOV, 11, 10);
	writeAJ(text, 12, Bc.JMP, 0, -13);
	writeAD(text, 13, Bc.HALT, 0, 0);
	writeAJ(text, 14, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 13, maxStack: 14 }, { firstWord: 13, wordCount: 2 },
	], constants: ['stable', 'result'], exceptionFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	const address = DYNAMIC_RAM_BASE + 0x1000;
	const loopCycles = [OpCode.MOV, OpCode.GETFIELD, OpCode.KSMI, OpCode.DIV, OpCode.SETFIELD, OpCode.STORE_MEM_D,
		OpCode.KSMI, OpCode.ADD, OpCode.MOV, OpCode.MOV, OpCode.GETFIELD, OpCode.MOV, OpCode.JMP]
		.reduce((cycles, op) => cycles + BASE_CYCLES[op], 2); // Second bus transfer for F64LE.
	for (const { cpu } of machines) {
		const table = cpu.createTable(0, 2);
		cpu.gc.tables.storeStringKey(table, cpu.stringPool.intern('stable'), ValueTag.Integer, 22);
		cpu.gc.tables.storeStringKey(table, cpu.stringPool.intern('result'), ValueTag.Integer, 0);
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setTable(1, table); frame.registers.setInteger(5, address);
		frame.registers.setFloat(12, Infinity); frame.registers.setFloat(13, Infinity);
		cpu.runUntilDepth(0, (COMPILED_BLOCK_THRESHOLD + 1) * loopCycles);
	}
	const entry = image.image.functions[0].codeAddress;
	assert.ok(compiledEntryAt(machines[0].cpu.rootThread.frameAtDepth(0), entry));
	for (const { cpu, memory } of machines) {
		assert.equal(memory.readMappedWord(address), 0); assert.equal(memory.readMappedWord(address + 4), 0x7ff80000);
		const r = cpu.rootThread.frameAtDepth(0).registers;
		assert.equal(r.getTag(1), ValueTag.Table);
		assert.equal(cpu.gc.tables.getStringKey(r.getPayload(1), cpu.stringPool.find('stable')!), valueInteger(22));
		assert.equal(cpu.gc.tables.getStringKey(r.getPayload(1), cpu.stringPool.find('result')!), valueFloat(NaN));
		assert.equal(r.get(9), valueInteger(23)); assert.equal(r.get(11), valueFloat(NaN));
	}
	assert.deepEqual(machines[0].memory.ramData().subarray(0, machines[0].memory.ramBusEnd() - RAM_BASE),
		machines[1].memory.ramData().subarray(0, machines[1].memory.ramBusEnd() - RAM_BASE), 'public RAM retains canonical numeric bits');
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
	for (const { cpu } of machines) {
		const current = cpu.rootThread.frameAtDepth(0);
		current.registers.setInteger(1, 5); current.top = 0;
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		assert.equal(current.registers.getInteger(0), 5, 'the field fault sees the new cached base, not the old table slot');
		assert.equal(current.registers.getInteger(2), 22, 'the failed field destination remains unchanged');
		assert.equal(current.top, 1);
		assert.equal(cpu.readEpcWord(), entry + INSTRUCTION_BYTES);
	}
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
});

for (let format = 0; format <= 5; ++format) for (const displaced of [false, true]) {
	test(`generated RAM format ${format}, displaced ${displaced}: data, aliases and short grants`, () => {
		const image = memoryLoop(OpCode.STORE_MEM_D, format, displaced ? 255 : 0);
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
		const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		const entry = image.image.functions[0].codeAddress;
		const address = DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE - 4;
		for (const machine of [js, ref]) {
			machine.cpu.rootThread.frameAtDepth(0).registers.setInteger(1, address - (displaced ? 1020 : 0));
			machine.cpu.rootThread.frameAtDepth(0).registers.setInteger(0, 1);
			machine.cpu.runUntilDepth(0, 1200);
		}
		assert.ok(compiledEntryAt(js.cpu.rootThread.frameAtDepth(0), entry));
		const loopCycles = BASE_CYCLES[OpCode.KSMI] + BC_CYCLES[BC_STORE_FIRST + format]
			+ BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
		for (const value of [valueInteger(-1), valueInteger(16777217), valueFloat(-0), valueFloat(0.25), valueFloat(-1.75),
			valueFloat(2 ** 32 + 512), valueFloat(-(2 ** 32) - 512), valueFloatBits(0x7f7fffff), valueFloatBits(1),
			...(format >= MemoryAccessKind.F32LE ? [valueFloat(Infinity), valueFloat(-Infinity), valueFloatBits(0xffa12345)] : [])]) {
			for (const grant of [1, 2, 3, 4, 5, 9, 33, 256]) {
				for (const machine of [js, ref]) {
					machine.cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
					machine.cpu.rootThread.frameAtDepth(0).registers.set(0, value);
				}
				const cycles = 64 * loopCycles;
				for (const { cpu } of [js, ref]) {
					const completed = runFixtureSchedule(cpu, [grant, cycles - grant]);
					assert.equal(completed.result, RunResult.Yielded);
					assert.equal(completed.consumed, cycles);
					assert.equal(cpu.readFramePc(0), entry);
					assert.equal(cpu.readFrameRegister(0, 4), valueInteger(1));
					assert.equal(cpu.readFrameRegister(0, 6), value);
				}
				assert.deepEqual(js.memory.ramData().subarray(address - RAM_BASE, address - RAM_BASE + widths[format]),
					ref.memory.ramData().subarray(address - RAM_BASE, address - RAM_BASE + widths[format]));
			}
		}
		const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
		writeABC(text, 0, (BC_LOAD_FIRST + format) as Bc, 1, 1, 0);
		writeAD(text, 1, Bc.MOV, 2, 1);
		writeAD(text, 2, Bc.MOV, 1, 3);
		writeAJ(text, 3, Bc.JMP, 0, -4);
		const loads = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 4 }] }, RAM_CODE_FIXTURE_BYTES);
		for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
			const machine = createTestSystemCpu(loads, backend);
			machine.cpu.rootThread.frameAtDepth(0).registers.setInteger(1, machine.memory.ramBusEnd() - widths[format]);
			machine.cpu.rootThread.frameAtDepth(0).registers.setInteger(3, machine.memory.ramBusEnd() - widths[format]);
			machine.cpu.runUntilDepth(0, 1200);
			assert.equal(machine.cpu.readFrameRegister(0, 2), format >= MemoryAccessKind.F32LE ? valueFloat(0) : valueInteger(0));
			if (backend === CpuExecutionBackend.JavaScript) assert.ok(machine.cpu.rootThread.frameAtDepth(0).code!.compiledBlocks!.sourceUnits > 0);
		}
	});
}

test('an invalid scalar store faults at the issuing word without writing either half or executing the next MOV', () => {
	for (const format of [MemoryAccessKind.Word, MemoryAccessKind.F32LE, MemoryAccessKind.F64LE]) {
		const image = memoryLoop(OpCode.STORE_MEM_D, format);
		const pc = image.image.functions[0].codeAddress + INSTRUCTION_BYTES;
		const invalid = [valueNil(), valueBool(true)];
		if (format === MemoryAccessKind.Word) invalid.push(valueFloatBits(0xffa12345), valueFloat(Infinity));
		for (const source of invalid) {
			const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
			const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
			for (const { cpu, memory } of [js, ref]) {
				const frame = cpu.rootThread.frameAtDepth(0);
				frame.registers.setInteger(0, 1); frame.registers.setInteger(1, DYNAMIC_RAM_BASE);
				const entry = image.image.functions[0].codeAddress;
				cpu.runUntilDepth(0, 1200);
				if (cpu === js.cpu) assert.ok(compiledEntryAt(frame, entry));
				frame.registers.set(0, source); frame.registers.setInteger(6, 37);
				memory.writeMappedWord(DYNAMIC_RAM_BASE, 0x11223344); memory.writeMappedWord(DYNAMIC_RAM_BASE + 4, 0x55667788);
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
			}
			runFixedOffer(js.cpu, ref.cpu, 1);
			for (const { cpu, memory } of [js, ref]) {
				assert.equal(cpu.readEpcWord(), pc); assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
				assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.STORE_MEM_D] - (format === MemoryAccessKind.F64LE ? 2 : 0));
				assert.equal(cpu.rootThread.frameAtDepth(0).registers.getInteger(6), 37);
				assert.equal(memory.readMappedWord(DYNAMIC_RAM_BASE), 0x11223344);
				assert.equal(memory.readMappedWord(DYNAMIC_RAM_BASE + 4), 0x55667788);
			}
			assertPublishedCpuState(js.cpu.captureRuntimeState(), ref.cpu.captureRuntimeState());
		}
	}
});

test('a generated MMIO store checks readiness before width faults or source consumption', () => {
	const image = memoryLoop(OpCode.STORE_MEM_D, MemoryAccessKind.U16LE);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	for (const { cpu, memory } of machines) {
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setInteger(0, 12); frame.registers.setInteger(1, DYNAMIC_RAM_BASE + 0x1000);
		cpu.runUntilDepth(0, 1200);
		const target = RAM_BASE + 0x5000;
		const device = { ready: false, writes: 0 };
		memory.mapIoWrite(target, device, state => { ++state.writes; });
		memory.mapIoWriteReady(target, (state: typeof device) => state.ready);
		frame.top = 0; frame.registers.setInteger(1, target);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
		assert.equal(cpu.runUntilDepth(0, 20), RunResult.Halted);
		assert.equal(cpu.captureRuntimeState().memoryWriteBlocked, true);
		assert.equal(memory.readBusFaultSequence(), 0);
		assert.equal(frame.top, 5);
		assert.equal(device.writes, 0);
		device.ready = true;
		cpu.resumeMemoryWrite(target);
		assert.equal(cpu.runUntilDepth(0, 20), RunResult.Halted);
		assert.equal(memory.readBusFaultSequence(), 1);
		assert.equal(device.writes, 0, 'the attempted U16 store faults rather than becoming a register write');
	}
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
});

test('a generated F64 load retains its destination when the second bus transfer faults', () => {
	const image = memoryLoop(OpCode.LOAD_MEM_D, MemoryAccessKind.F64LE, 255);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	for (const { cpu, memory } of machines) {
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setInteger(1, DYNAMIC_RAM_BASE + 0x404 - 1020);
		cpu.runUntilDepth(0, 1200);
		frame.registers.setInteger(0, 73); frame.top = 0;
		frame.registers.setInteger(1, memory.ramBusEnd() - 4 - 1020);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
		assert.equal(cpu.runUntilDepth(0, 20), RunResult.Halted);
		assert.equal(frame.registers.getInteger(0), 73);
		assert.equal(frame.top, 5);
		assert.equal(cpu.captureRuntimeState().epcWord, image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
		assert.equal(memory.readBusFaultSequence(), 1);
	}
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
});

test('a watched RAM store retires its own generated source only after returning', () => {
	const image = memoryLoop(OpCode.STORE_MEM_D, MemoryAccessKind.U32LE);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	for (const [index, { cpu, memory }] of machines.entries()) {
		const frame = cpu.rootThread.frameAtDepth(0);
		installRamFunction(memory, image.image.textBytes, 4, { maxStack: 8 });
		frame.registers.setInteger(0, 7); frame.registers.setInteger(1, DYNAMIC_RAM_BASE + 0x1000);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		cpu.runUntilDepth(0, 1200);
		const page = frame.code!;
		if (index === 0) assert.ok(page.compiledBlocks!.entries[0]);
		const replacement = new Uint8Array(INSTRUCTION_BYTES);
		writeAD(replacement, 0, Bc.HALT, 0, 0);
		frame.top = 0; frame.registers.setInteger(0, readLE32(replacement, 0));
		frame.registers.setInteger(1, DYNAMIC_RAM_BASE + INSTRUCTION_BYTES);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		assert.equal(cpu.runUntilDepth(0, 5), RunResult.Yielded);
		assert.equal(frame.pc, DYNAMIC_RAM_BASE + 2 * INSTRUCTION_BYTES);
		assert.equal(frame.top, 5);
		assert.equal(frame.registers.getInteger(6), 7, 'the future MOV was not executed');
		if (index === 0) assert.ok(page.compiledBlocks!.entries[0] === null);
		assert.equal(cpu.runUntilDepth(0, 20), RunResult.Halted);
	}
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
	assert.deepEqual(machines[0].memory.ramData().subarray(0, machines[0].memory.ramBusEnd() - RAM_BASE),
		machines[1].memory.ramData().subarray(0, machines[1].memory.ramBusEnd() - RAM_BASE), 'public source bytes and effects agree');
});

test('a DMA memory span retires generated RAM code before its next execution', () => {
	const image = memoryLoop(OpCode.LOAD_MEM_D, MemoryAccessKind.U32LE);
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu, memory } = createTestSystemCpu(image, backend);
		const frame = cpu.rootThread.frameAtDepth(0);
		installRamFunction(memory, image.image.textBytes, 4, { maxStack: 8 });
		frame.registers.setInteger(1, DYNAMIC_RAM_BASE + 0x1000);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		cpu.runUntilDepth(0, 1200);
		const page = frame.code!;
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(page.compiledBlocks!.entries[0]);
		const replacement = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeAD(replacement, 0, Bc.KSMI, 0, 1);
		writeAD(replacement, 1, Bc.HALT, 0, 0);
		const source = DYNAMIC_RAM_BASE + 0x2000;
		memory.writeBytes(source, replacement);
		memory.transferDmaBlock(source, DYNAMIC_RAM_BASE, 2, 4, 4, MAPPED_BUS_MASTER_DMA, MAPPED_BUS_MASTER_DMA);
		if (backend === CpuExecutionBackend.JavaScript) assert.equal(page.compiledBlocks!.entries[0], null);
		frame.registers.setInteger(0, 0);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		assert.equal(frame.registers.getInteger(0), 1);
	}
});

test('continuous RAM rewrites are visible on the next loop iteration', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeABC(text, 0, Bc.STU32, 0, 1, 0);
	writeAD(text, 1, Bc.KSMI, 6, 1);
	writeABC(text, 2, Bc.BXORVV, 0, 0, 4);
	writeABC(text, 3, Bc.ADDVV, 7, 6, 2);
	writeAJ(text, 4, Bc.JMP, 0, -5);
	writeAD(text, 8, Bc.KSMI, 6, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 8 }] }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	const loopCycles = BASE_CYCLES[OpCode.STORE_MEM_D] + BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.BXOR]
		+ BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.JMP];
	for (const { cpu, memory } of machines) {
		installRamFunction(memory, text, 5, { maxStack: 8 });
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setInteger(0, readLE32(text, INSTRUCTION_BYTES));
		frame.registers.setInteger(1, DYNAMIC_RAM_BASE + INSTRUCTION_BYTES);
		frame.registers.setInteger(2, 1);
		frame.registers.setInteger(4, readLE32(text, INSTRUCTION_BYTES) ^ readLE32(text, 8 * INSTRUCTION_BYTES));
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		cpu.runUntilDepth(0, 200 * loopCycles);
	}
	for (const grant of [1200, 1, 2, 3, 9, 33, 256]) {
		const cycles = 200 * loopCycles;
		for (const { cpu, memory } of machines) {
			const completed = runFixtureSchedule(cpu, [grant, cycles - grant]);
			assert.equal(completed.result, RunResult.Yielded);
			assert.equal(completed.consumed, cycles);
			assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE);
			assert.equal(cpu.readFrameRegister(0, 6), valueInteger(0));
			assert.equal(cpu.readFrameRegister(0, 7), valueInteger(1));
			assert.equal(memory.readMappedU32LE(DYNAMIC_RAM_BASE + INSTRUCTION_BYTES), readLE32(text, 8 * INSTRUCTION_BYTES));
		}
	}
});

for (const grant of [5, 9]) test(`an MMIO read can retire its source and resume a hot continuation (grant=${grant})`, () => {
	const image = memoryLoop(OpCode.LOAD_MEM_D, MemoryAccessKind.U32LE);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	for (const [index, { cpu, memory }] of machines.entries()) {
		installRamFunction(memory, image.image.textBytes, 4, { maxStack: 8 });
		memory.writeMappedWord(DYNAMIC_RAM_BASE + 0x1000, 7);
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setInteger(1, DYNAMIC_RAM_BASE + 0x1000);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		cpu.runUntilDepth(0, 1200);
		const page = frame.code!;
		if (index === 0) assert.ok(page.compiledBlocks!.entries[0]);
		const replacement = new Uint8Array(INSTRUCTION_BYTES);
		writeAD(replacement, 0, Bc.HALT, 0, 0);
		const device = { reads: 0 };
		const port = RAM_BASE + 0x5000;
		memory.mapIoRead(port, device, state => {
			++state.reads;
			memory.writeBytes(DYNAMIC_RAM_BASE + INSTRUCTION_BYTES, replacement);
			return 11;
		});
		frame.top = 0; frame.registers.setInteger(1, port);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
		assert.equal(frame.pc, DYNAMIC_RAM_BASE + (grant === 5 ? 2 * INSTRUCTION_BYTES : 0));
		assert.equal(frame.registers.getInteger(0), 11);
		assert.equal(frame.registers.getInteger(6), grant === 5 ? 7 : 11);
		assert.equal(frame.top, grant === 5 ? 5 : 7);
		assert.equal(device.reads, 1);
		if (index === 0) assert.ok(page.compiledBlocks!.entries[0] === null);
		assert.equal(cpu.runUntilDepth(0, 20), RunResult.Halted);
	}
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
});

test('fatal helper errors unwind after the completed generated prefix, without retrying IO', () => {
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const image = memoryLoop(OpCode.LOAD_MEM_D, MemoryAccessKind.U32LE);
		const { cpu, memory } = createTestSystemCpu(image, backend);
		const entry = image.image.functions[0].codeAddress, frame = cpu.rootThread.frameAtDepth(0);
		memory.writeMappedWord(DYNAMIC_RAM_BASE + 0x1000, 7);
		frame.registers.setInteger(1, DYNAMIC_RAM_BASE + 0x1000);
		cpu.runUntilDepth(0, 1200);
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(compiledEntryAt(frame, entry));
		const failure = new Error('test device failure'), device = { fail: true, reads: 0 };
		const address = RAM_BASE + 0x5000;
		memory.mapIoRead(address, device, state => {
			++state.reads;
			assert.equal(frame.pc, entry + 2 * INSTRUCTION_BYTES, 'the mapped device sees the continuation PC during the instruction');
			assert.equal(cpu.lastPc, entry + INSTRUCTION_BYTES, 'the issuing instruction owns lastPc');
			assert.equal(frame.top, state.reads === 3 ? 7 : 5, 'the mapped device sees the completed register frontier');
			assert.equal(frame.registers.getInteger(4), 1);
			if (state.fail) throw failure;
			return 11;
		});
		frame.top = 0; frame.registers.setInteger(1, address);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
		assert.throws(() => cpu.runUntilDepth(0, 9), error => error === failure, 'the original host exception is preserved');
		assert.equal(device.reads, 1); assert.equal(frame.pc, entry + 2 * INSTRUCTION_BYTES);
		assert.equal(frame.top, 5); assert.equal(cpu.instructionBudgetRemaining, 4);
		assert.equal(frame.registers.getInteger(0), 7); assert.equal(frame.registers.getInteger(6), 7);
		device.fail = false;
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
		assert.equal(cpu.runUntilDepth(0, 18), RunResult.Yielded);
		assert.equal(device.reads, 3);
		assert.equal(frame.registers.getInteger(0), 11); assert.equal(frame.registers.getInteger(6), 11);
	}
});

test('word producers, overwrites and externally entered continuations preserve completed scalar results', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	const code = [
		[Bc.LOADK, 0, 4], [Bc.MOV, 1, 0], [Bc.BANDVK, 2, 1, 1],
		[Bc.MOV, 3, 2], [Bc.BNOT, 4, 3], [Bc.ADDVK, 2, 2, 3],
		[Bc.BXORVK, 5, 2, 2], [Bc.MOV, 2, 12], [Bc.BANDVK, 6, 2, 1],
		[Bc.LOADNIL, 2, 2], [Bc.BNOT, 7, 1],
		[Bc.LDU32, 8, 13, 0], [Bc.BNOT, 9, 8],
		[Bc.STU32, 9, 14, 0], [Bc.MOV, 10, 9],
		[Bc.JMPIF, 15, 1], [Bc.MOV, 10, 12], [Bc.BANDVK, 11, 10, 1],
		[Bc.HALT, 0, 0],
	] as const;
	for (let i = 0; i < code.length; ++i) {
		const instruction = code[i];
		const [op, a, b] = instruction;
		if (op === Bc.JMPIF) writeAJ(text, i, op, a, b);
		else if (instruction.length === 4) writeABC(text, i, op, a, b, instruction[3]);
		else writeAD(text, i, op, a, b);
	}
	writeAJ(text, code.length, Bc.JMP, 0, -2);
	for (const constant of [integerConstant(-1), { kind: 'float', word: 0x40400000 } as const]) {
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: code.length + 1, maxStack: 16 }],
			constants: [integerConstant(-2147483648), integerConstant(-1), integerConstant(0), integerConstant(7), constant] }, RAM_CODE_FIXTURE_BYTES);
		const generated = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
		const reference = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		const machines = [generated, reference];
		const inputAddress = DYNAMIC_RAM_BASE + 0x1000, outputAddress = inputAddress + 4;
		for (const { cpu, memory } of machines) {
			const r = cpu.rootThread.frameAtDepth(0).registers;
			r.setInteger(12, 5); r.setInteger(13, inputAddress); r.setInteger(14, outputAddress); r.setBoolean(15, true);
			memory.writeMappedWord(inputAddress, 0x80000000);
		}
		const start = image.image.functions[0].codeAddress;
		for (const { cpu } of machines) for (let visit = 0; visit <= COMPILED_BLOCK_THRESHOLD; ++visit) {
			cpu.clearHaltUntilIrq();
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
			const warmed = cpu.runUntilDepth(0, 1000);
			assert.equal(warmed, RunResult.Halted, `warm visit=${visit}, pc=${cpu.readFramePc(0) - start}, fault=${cpu.readCauseWord()}, budget=${cpu.instructionBudgetRemaining}`);
		}
		assert.ok(compiledEntryAt(generated.cpu.rootThread.frameAtDepth(0), start),
			'the producer/consumer body is compiled before boundary mutations');
		for (const incoming of [valueInteger(5), valueInteger(0x7fffffff), valueInteger(-2147483648), valueInteger(-1), valueFloat(-1), valueFloat(0), valueFloat(16777216)])
		for (const entry of [0, 3, 8, 12, 14, 17]) for (const grant of [1, 2, 19, 67]) {
			for (const { cpu, memory } of machines) {
				cpu.clearHaltUntilIrq();
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start + entry * INSTRUCTION_BYTES);
				const frame = cpu.rootThread.frameAtDepth(0), r = frame.registers;
				for (let i = 0; i < 13; ++i) {
					r.set(i, incoming);
				}
				r.setBoolean(15, (grant & 1) !== 0); frame.top = 0;
				memory.writeMappedWord(inputAddress, (entry & 1) === 0 ? 0xffffffff : 0x80000000);
			}
			const charge = (instruction: readonly number[]) => BC_CYCLES[instruction[0]];
			const cycles = code.reduce((cycles, instruction, index) =>
				cycles + (index >= entry && (index !== 16 || (grant & 1) === 0) ? charge(instruction) : 0), 0);
			for (const { cpu } of machines) {
				const completed = runFixtureSchedule(cpu, [grant, 1000]);
				assert.equal(completed.result, RunResult.Halted);
				assert.equal(completed.consumed, cycles);
				assert.equal(cpu.readFramePc(0), start + code.length * INSTRUCTION_BYTES);
			}
			for (let register = 0; register < 16; ++register) {
				assert.equal(publishedValue(generated.cpu.readFrameRegister(0, register)), publishedValue(reference.cpu.readFrameRegister(0, register)));
			}
			assert.equal(generated.memory.readMappedU32LE(outputAddress), reference.memory.readMappedU32LE(outputAddress));
		}
	}
});


test('a ready edge completes the latched store without refetching rewritten code or paying its base twice', () => {
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const image = memoryLoop(OpCode.STORE_MEM_D, MemoryAccessKind.Word);
		const { cpu, memory } = createTestSystemCpu(image, backend);
		const code = DYNAMIC_RAM_BASE + 0x1000;
		writeRamFunction(memory, TEST_RAM_FUNCTION, code, image.image.textBytes.subarray(0, 4 * INSTRUCTION_BYTES), { maxStack: 8 });
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setInteger(0, 0x12345678);
		frame.registers.setInteger(1, code + 0x2000);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, code);
		cpu.runUntilDepth(0, 2400);
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(frame.code!.compiledBlocks!.sourceUnits > 0);
		const device = { ready: false, writes: [] as number[] };
		const port = IO_BASE + 0x5000;
		memory.mapIoWrite(port, device, (state, _address, value) => { state.writes.push(value); });
		memory.mapIoWriteReady(port, (state: typeof device) => state.ready);
		frame.registers.setInteger(1, port);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, code);
		assert.equal(cpu.runUntilDepth(0, 20), RunResult.Halted);
		const saved = cpu.captureRuntimeState();
		const replacement = new Uint8Array(INSTRUCTION_BYTES);
		writeAD(replacement, 0, Bc.KSMI, 0, 1);
		memory.writeMappedU32LE(code + INSTRUCTION_BYTES, readLE32(replacement, 0));
		cpu.restoreRuntimeState(saved);
		device.ready = true;
		cpu.resumeMemoryWrite(port);
		cpu.runUntilDepth(0, 0);
		assert.deepEqual(device.writes, [], 'a zero grant does not resume the pending instruction');
		cpu.requestYield();
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
		assert.deepEqual(device.writes, [], 'a requested yield precedes the pending side effect');
		cpu.runUntilDepth(0, 1);
		assert.deepEqual(device.writes, [0x12345678]);
		assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.MOV]);
		assert.equal(cpu.readFramePc(0), code + 3 * INSTRUCTION_BYTES, 'the successor MOV uses the new grant');
	}
});


test('external call entry and active-PC redirection flush an unaccepted physical store latch', () => {
	const port = IO_BASE + 0x5000;
	const text = new Uint8Array(9 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.STW, 0, 1, 0);
	writeAD(text, 1, Bc.HALT, 0, 0);
	writeAJ(text, 2, Bc.JMP, 0, -2);
	writeAD(text, 3, Bc.KSMI, 0, 1);
	writeAD(text, 4, Bc.RET, 0, 2);
	writeAD(text, 5, Bc.LOADK, 0, 0);
	writeAD(text, 6, Bc.LOADK, 1, 1);
	writeABC(text, 7, Bc.STW, 0, 1, 0);
	writeAD(text, 8, Bc.RET, 0, 1);
	const image = linkRawTestSystemBlua32({ text, constants: [integerConstant(0x87654321), integerConstant(port)], functions: [
		{ firstWord: 0, wordCount: 3, maxStack: 2 }, { firstWord: 3, wordCount: 2, maxStack: 1 },
		{ firstWord: 5, wordCount: 4, maxStack: 2 },
	] }, RAM_CODE_FIXTURE_BYTES);
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		for (const takeover of ['call-blocked', 'call-ready', 'redirect', 'abort-call']) {
			const { cpu, memory } = createTestSystemCpu(image, backend);
			const device = { ready: false, writes: [] as number[] };
			memory.mapIoWrite(port, device, (state, _address, word) => { state.writes.push(word); });
			memory.mapIoWriteReady(port, (state: typeof device) => state.ready);
			const frame = cpu.rootThread.frameAtDepth(0);
			frame.registers.setInteger(0, 0x12345678); frame.registers.setInteger(1, port);
			assert.equal(cpu.runUntilDepth(0, 10), RunResult.Halted);
			if (takeover === 'call-ready' || takeover === 'redirect') { device.ready = true; cpu.resumeMemoryWrite(port); }
			if (takeover === 'redirect') {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
				cpu.runUntilDepth(0, 10);
				assert.deepEqual(device.writes, [], 'setting the active PC does not execute the abandoned store');
			} else if (takeover === 'abort-call') {
				cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[2]);
				cpu.runUntilDepth(1, 20);
				assert.equal(cpu.isMemoryWriteBlocked(), true);
				cpu.abortCompletionCall(1);
				device.ready = true;
				cpu.runUntilDepth(0, 20);
				assert.deepEqual(device.writes, [0x12345678], 'unwinding abandons the callee wait, not the caller instruction');
				assert.equal(cpu.getFrameDepth(), 1);
			} else {
				cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[1]);
				assert.equal(cpu.runUntilDepth(1, 10), RunResult.Halted);
				assert.equal(cpu.getFrameDepth(), 1);
				assert.deepEqual(device.writes, [], 'the suspended access does not execute in the injected call');
				device.ready = true;
				cpu.runUntilDepth(0, 10);
				assert.deepEqual(device.writes, [0x12345678], 'the caller starts a fresh store at its retained PC');
			}
		}
	}
});
