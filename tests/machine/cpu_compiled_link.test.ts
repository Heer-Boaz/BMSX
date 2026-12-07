import { valueInteger } from '../../machine/ts/machine/cpu/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPublishedCpuState, runFixedOffer, runFixtureSchedule } from '../helpers/cpu_execution';
import { CpuExecutionBackend, CompiledBlockExit } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { IO_SYS_BUS_FAULT_CODE } from '../../machine/ts/spec/bmsx/io';
import { DYNAMIC_RAM_BASE, IO_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, installRamFunction, linkRawTestSystemBlua32, TEST_RAM_FUNCTION, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_test_harness';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
test('inline RAM stays in its admitted source group and retains the complete charge', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 8, 1);
	writeABC(text, 1, Bc.LDU32, 0, 1, 0);
	writeAD(text, 2, Bc.MOV, 4, 8);
	writeABC(text, 3, Bc.STU32, 4, 1, 0);
	writeAD(text, 4, Bc.MOV, 5, 0);
	writeAJ(text, 5, Bc.JMP, 0, -6);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 6, maxStack: 9 }] }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	for (const { cpu } of machines) {
		cpu.rootThread.frameAtDepth(0).registers.setInteger(1, DYNAMIC_RAM_BASE);
		cpu.runUntilDepth(0, 2048);
	}
	const frame = machines[0].cpu.rootThread.frameAtDepth(0), page = frame.code!;
	const first = 0;
	assert.ok(page.compiledBlocks!.entries[first], 'the starting entry is compiled before the grant sweep');
	assert.equal(page.compiledBlocks!.entries[first]!.sourceWords, 6);
	assert.equal(page.compiledBlocks!.entries[first + 2], null, 'a successful inline load needs no separate resume entry');
	const loopCycles = BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.LOAD_MEM_D] + BASE_CYCLES[OpCode.MOV]
		+ BASE_CYCLES[OpCode.STORE_MEM_D] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
	for (const grant of [0, 1, loopCycles, loopCycles + 1]) {
		const { cpu, memory } = machines[0];
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
		memory.writeU32(DYNAMIC_RAM_BASE, 17);
		assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
		const iterations = Math.ceil(grant / loopCycles);
		assert.equal(cpu.instructionBudgetRemaining, grant - iterations * loopCycles);
		assert.equal(frame.pc, image.image.functions[0].codeAddress);
		assert.equal(memory.readU32(DYNAMIC_RAM_BASE), iterations === 0 ? 17 : 1);
	}
	for (let grant = 1; grant <= 20; ++grant) {
		for (const { cpu, memory } of machines) {
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
			memory.writeU32(DYNAMIC_RAM_BASE, 17);
			const work = runFixtureSchedule(cpu, [grant, 3 * loopCycles - grant]);
			assert.deepEqual(work, { result: RunResult.Yielded, consumed: 3 * loopCycles });
			assert.equal(cpu.instructionBudgetRemaining, 0);
			assert.equal(cpu.readFramePc(0), image.image.functions[0].codeAddress);
			assert.equal(memory.readU32(DYNAMIC_RAM_BASE), 1);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
		}
	}
});

for (const inRam of [false, true]) test(`short grants do not promote sequential positions (inRam=${inRam})`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	for (let word = 0; word < 12; ++word) writeABC(text, word, Bc.ADDVV, 0, 0, 1);
	writeAJ(text, 12, Bc.JMP, 0, -13); // -13 words
	writeAJ(text, 32, Bc.JMP, 0, -29); // enter word 4
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 33, maxStack: 12 }] }, RAM_CODE_FIXTURE_BYTES);
	const functionAddress = inRam ? TEST_RAM_FUNCTION : image.symbols.functionAddresses[0];
	const start = inRam ? DYNAMIC_RAM_BASE : image.image.functions[0].codeAddress;
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	for (const { cpu, memory } of machines) {
		if (inRam) installRamFunction(memory, text, 33, { maxStack: 12 });
		const frame = cpu.rootThread.frameAtDepth(0); frame.registers.setInteger(0, 0); frame.registers.setInteger(1, 1);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, functionAddress, start);
	}
	runFixedOffer(machines[0].cpu, machines[1].cpu, 4096);
	const cache = machines[0].cpu.rootThread.frameAtDepth(0).code!.compiledBlocks!;
	const entry = 0;
	assert.ok(cache.entries[entry]); assert.equal(cache.entries[entry]!.sourceWords, 13);
	const loopCycles = 12 * BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.JMP];
	for (const { cpu } of machines) {
		cpu.rootThread.frameAtDepth(0).registers.setInteger(0, 0);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, functionAddress, start);
		assert.deepEqual(runFixtureSchedule(cpu, Array<number>(20 * loopCycles).fill(1)), { result: RunResult.Yielded, consumed: 20 * loopCycles });
		assert.equal(cpu.readFrameRegister(0, 0), valueInteger(240)); assert.equal(cpu.readFramePc(0), start);
	}
	assert.equal(cache.entries.filter(block => block !== null).length, 1,
		'arbitrary sequential grant resumptions must not create overlapping suffix translations');
	assert.equal(cache.entries[entry + 4], null);
	const prefixCycles = BASE_CYCLES[OpCode.JMP] + 8 * BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.JMP];
	for (const { cpu } of machines) for (let visit = 0; visit < 24; ++visit) {
		cpu.rootThread.frameAtDepth(0).registers.setInteger(0, 0);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, functionAddress, start + 32 * INSTRUCTION_BYTES);
		assert.deepEqual(runFixtureSchedule(cpu, [1, prefixCycles + 10 * loopCycles - 1]), { result: RunResult.Yielded, consumed: prefixCycles + 10 * loopCycles });
		assert.equal(cpu.readFrameRegister(0, 0), valueInteger(128)); assert.equal(cpu.readFramePc(0), start);
		assert.equal(cpu.instructionBudgetRemaining, 0);
	}
	assert.ok(cache.entries[entry + 4], 'a real branch into the same interior position is still eligible');
});

test('linked counted stores preserve whole-round charges and stop at blocked IO', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 6, 1); writeAJ(text, 1, Bc.JMP, 0, 2);
	writeABC(text, 4, Bc.STWORDS, 8, 0, 5);
	writeAD(text, 5, Bc.KSMI, 7, 1); writeAJ(text, 6, Bc.JMP, 0, -7);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 7, maxStack: 13 }] }, RAM_CODE_FIXTURE_BYTES);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const pc = image.image.functions[0].codeAddress, address = DYNAMIC_RAM_BASE + 0x4000;
	for (const { cpu } of [js, ref]) {
		const r = cpu.rootThread.frameAtDepth(0).registers; r.setInteger(0, address);
		for (let i = 0; i < 5; ++i) r.setInteger(8 + i, 73 + i);
		cpu.runUntilDepth(0, 1024);
	}
	const cache = js.cpu.rootThread.frameAtDepth(0).code!.compiledBlocks!, first = cache.entries[0]!;
	const store = cache.entries[4]!;
	const prefixCycles = BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.JMP];
	const storeCycles = BASE_CYCLES[OpCode.STORE_MEM_WORDS] + 5;
	assert.ok(store && store.region === first.region);
	assert.ok(store.region.exits.some(exit => exit.exit === CompiledBlockExit.WriteWords && exit.currentPc === pc + 4 * INSTRUCTION_BYTES));
	const loopCycles = prefixCycles + storeCycles + BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.JMP];
	for (const grant of [1, prefixCycles, prefixCycles + 1, prefixCycles + storeCycles,
		prefixCycles + storeCycles + 1, loopCycles, loopCycles + 1]) {
		for (const { cpu, memory } of [js, ref]) {
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
			const frame = cpu.rootThread.frameAtDepth(0); frame.top = 0; frame.registers.setInteger(7, 99);
			for (let index = 0; index < 5; ++index) memory.writeMappedWord(address + index * 4, 0);
			assert.deepEqual(runFixtureSchedule(cpu, [grant, 3 * loopCycles - grant]), { result: RunResult.Yielded, consumed: 3 * loopCycles });
			assert.equal(cpu.instructionBudgetRemaining, 0); assert.equal(frame.pc, pc);
			assert.equal(frame.registers.getInteger(6), 1); assert.equal(frame.registers.getInteger(7), 1);
			assert.deepEqual(Array.from({ length: 5 }, (_, i) => memory.readMappedWord(address + i * 4)), [73, 74, 75, 76, 77]);
		}
	}
	const endpoints = [];
	for (const { cpu, memory } of [js, ref]) {
		const port = { ready: false, writes: [] as number[] }; endpoints.push(port);
		for (let i = 0; i < 5; ++i) {
			memory.mapIoWrite(IO_BASE + 0x5000 + i * 4, port, (state, _address, word) => state.writes.push(word));
			memory.mapIoWriteReady<typeof port>(IO_BASE + 0x5000 + i * 4, state => state.ready);
		}
		const frame = cpu.rootThread.frameAtDepth(0); frame.registers.setInteger(0, IO_BASE + 0x5000); frame.registers.setInteger(7, 99);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
		runGuestToHalt(cpu, prefixCycles + 1);
		assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.STORE_MEM_WORDS]);
		const chargedBeforeWait = prefixCycles + 1 - cpu.instructionBudgetRemaining;
		assert.equal(frame.pc, pc + 4 * INSTRUCTION_BYTES); assert.equal(cpu.stalledMemoryWriteAddress(), IO_BASE + 0x5000); assert.deepEqual(port.writes, []);
		port.ready = true; cpu.resumeMemoryWrite(IO_BASE + 0x5000);
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 1 - (storeCycles - BASE_CYCLES[OpCode.STORE_MEM_WORDS]));
		assert.equal(chargedBeforeWait + 1 - cpu.instructionBudgetRemaining, prefixCycles + storeCycles,
			'the linked store retains its initial base charge and pays its word surcharge exactly once');
		assert.equal(frame.pc, pc + 5 * INSTRUCTION_BYTES); assert.equal(frame.registers.getInteger(7), 99);
		assert.deepEqual(port.writes, [73, 74, 75, 76, 77]);
	}
	assertPublishedCpuState(js.cpu.captureRuntimeState(), ref.cpu.captureRuntimeState());
	assert.deepEqual(endpoints[0], endpoints[1]);
});

test('linked memory side exits retain predecessor state before MMIO and synchronous faults', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeABC(text, 0, Bc.ADDVV, 9, 9, 1);
	writeAJ(text, 1, Bc.JMP, 0, 2);
	writeABC(text, 4, Bc.LDU32, 3, 0, 0);
	writeABC(text, 5, Bc.ADDVV, 2, 2, 3);
	writeAJ(text, 6, Bc.JMP, 0, -7);
	writeAD(text, 7, Bc.HALT, 0, 0);
	writeAJ(text, 8, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 7, maxStack: 12 }, { firstWord: 7, wordCount: 2 },
	], exceptionFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	for (const { cpu, memory } of machines) {
		installRamFunction(memory, text, 7, { maxStack: 12 }); memory.writeMappedU32LE(DYNAMIC_RAM_BASE + 0x800, 5);
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setInteger(0, DYNAMIC_RAM_BASE + 0x800); frame.registers.setInteger(1, 1);
		frame.registers.setInteger(2, 0); frame.registers.setInteger(9, 0);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
	}
	runFixedOffer(machines[0].cpu, machines[1].cpu, 1200);
	const page = machines[0].cpu.rootThread.frameAtDepth(0).code!, root = page.compiledBlocks!.entries[0]!;
	assert.ok(page.compiledBlocks!.entries[4]?.region === root.region, 'the memory successor remains inside the source region');
	for (const address of [IO_SYS_BUS_FAULT_CODE, 0x01000000]) {
		for (const { cpu } of machines) {
			const frame = cpu.rootThread.frameAtDepth(0); frame.registers.setInteger(0, address); frame.top = 0;
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		}
		runFixedOffer(machines[0].cpu, machines[1].cpu, 6);
		assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
	}
	assert.equal(machines[0].cpu.readEpcWord(), DYNAMIC_RAM_BASE + 4 * INSTRUCTION_BYTES);
});
