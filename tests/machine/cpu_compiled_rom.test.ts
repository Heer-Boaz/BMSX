import { frameOnStack } from '../helpers/frame_view';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import { ValueTag, valueInteger, type Value } from '../../machine/ts/machine/cpu/value';
import { assertPublishedCpuState, captureCpuCheckpoint, restoreCpuCheckpoint, runFixedOffer, runFixtureSchedule, compiledEntryAt, compiledEntryInImage } from '../helpers/cpu_execution';
import { writeLE32 } from '../../machine/ts/common/endian';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { COMPILED_SIDE_EXIT_THRESHOLD, COMPILED_BLOCK_THRESHOLD, CompiledBlockExit, CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { DmaController } from '../../machine/ts/machine/devices/dma/controller';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import type { CartridgeSocketMediaPair } from '../../machine/ts/machine/devices/cartridge/contracts';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { DeviceScheduler } from '../../machine/ts/machine/scheduler/device';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { COP0_EXEC, CPU_CAUSE_CODE_DATA_BUS_ERROR } from '../../machine/ts/spec/blua32/cop0';
import {
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, BLUA32_FUNCTION_MAX_STACK_OFFSET,
	BLUA32_IMAGE_FUNCTION_COUNT_OFFSET, BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET,
} from '../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import {
	BUS_FAULT_ACCESS_F64, BUS_FAULT_ACCESS_READ, BUS_FAULT_ACCESS_WORD, BUS_FAULT_UNMAPPED, IO_CART_SELECT,
	IO_SYS_BUS_FAULT_ACCESS, IO_SYS_BUS_FAULT_ACK, IO_SYS_BUS_FAULT_ADDR, IO_SYS_BUS_FAULT_CODE,
} from '../../machine/ts/spec/bmsx/io';
import { CART_RAM_BASE, CART_ROM_BASE, DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET } from '../../machine/ts/spec/bmsx/rom_header';
import { RAM_CODE_FIXTURE_BYTES, linkRawTestBlua32Pair, linkRawTestSystemBlua32, writeRamFunction, writeABC, writeAD, writeAJ, writeASD } from '../helpers/blua32';
import { cartridgeSlots } from '../helpers/cartridge';
import { runGuestToHalt } from '../helpers/cpu_test_harness';

import { BC_CYCLES, BC_LOAD_FIRST, Bc } from '../../machine/ts/spec/blua32/bytecode';
function loadSource(kind: MemoryAccessKind, displaced = false) {
	const text = new Uint8Array(6 * INSTRUCTION_BYTES);
	writeABC(text, 0, BC_LOAD_FIRST + kind, 0, 1, displaced ? 255 : 0);
	writeABC(text, 1, Bc.ADDVV, 3, 0, 2);
	writeAD(text, 2, Bc.MOV, 5, 3);
	writeAJ(text, 3, Bc.JMP, 0, -4);
	writeAD(text, 4, Bc.HALT, 0, 0);
	writeAJ(text, 5, Bc.JMP, 0, -2);
	return { text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 8 }, { firstWord: 4, wordCount: 2 }], exceptionFunctionIndex: 1 };
}

// Enters the cartridge startup through CP0.EXEC; the exception handler halts.
function launcherSource(maxStack: number) {
	const text = new Uint8Array(6 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.LOADK, 0, 0);
	writeABC(text, 1, Bc.LDW, 0, 0, 0);
	writeAD(text, 2, Bc.MTC0, 0, COP0_EXEC);
	writeAD(text, 3, Bc.RET, 0, 1);
	writeAD(text, 4, Bc.HALT, 0, 0);
	writeAJ(text, 5, Bc.JMP, 0, -2);
	return { text, constants: [integerConstant(CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET)],
		functions: [{ firstWord: 0, wordCount: 4, maxStack }, { firstWord: 4, wordCount: 2 }], exceptionFunctionIndex: 1 };
}

function machine(systemRom: Uint8Array, slots: CartridgeSocketMediaPair, backend: CpuExecutionBackend) {
	const memory = new Memory({ systemRom, cartridgeSlots: slots }, PSX_MACHINE_SPEC.ramBytes);
	const irq = new IrqController(memory);
	const addresses = new ExecutionAddressSpace(memory);
	const cpu = new CPU(memory, irq, addresses, backend);
	const scheduler = new DeviceScheduler(cpu);
	const dma = new DmaController(memory, cpu, irq, scheduler);
	memory.cartridgeController.connect(memory, irq, dma);
	cpu.reset();
	return { cpu, memory, addresses };
}

test('one cold RET does not compile its caller, repeated actual transfers do', () => {
	const text = new Uint8Array(12 * 4);
	for (const first of [0, 5]) {
		writeAD(text, first, Bc.CLOSURE, 0, 0);
		writeABC(text, first + 1, Bc.CALL, 0, 1, 2);
		writeAD(text, first + 2, Bc.KSMI, 1, first ? 0 : 1);
		writeABC(text, first + 3, Bc.ADDVV, 0, 0, 1);
		writeAD(text, first + 4, Bc.RET, 0, 2);
	}
	writeAD(text, 10, Bc.KSMI, 0, 1);
	writeAD(text, 11, Bc.RET, 0, 2);
	const image = linkRawTestSystemBlua32({ text,
		functions: [{ firstWord: 0, wordCount: 5, maxStack: 2 }, { firstWord: 5, wordCount: 5, maxStack: 2 },
			{ firstWord: 10, wordCount: 2, maxStack: 1 }],
		closureRelocations: [{ wordIndex: 0, functionIndex: 2 }, { wordIndex: 5, functionIndex: 2 }] });
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = machine(image.romBytes, cartridgeSlots(), backend);
		const call = (func: number, expected: number) => {
			cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[func]);
			assert.equal(cpu.runUntilDepth(1, 256), RunResult.Halted);
			const values: Value[] = [];
			cpu.readCompletionValues(values);
			assert.deepEqual(values, [valueInteger(expected)]);
		};
		const entry = (word: number) => {
			const pc = image.image.header.textAddress + word * 4;
			return compiledEntryInImage(cpu.rootThread.currentFrame!.executionImage, pc);
		};
		for (let i = 0; i <= COMPILED_BLOCK_THRESHOLD; ++i) call(2, 1);
		call(0, 2);
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(!entry(2));
		for (let i = 1; i < COMPILED_SIDE_EXIT_THRESHOLD; ++i) call(0, 2);
		if (backend === CpuExecutionBackend.JavaScript) { assert.ok(entry(2)); assert.ok(!entry(7)); }
		for (let i = 0; i < COMPILED_SIDE_EXIT_THRESHOLD; ++i) call(1, 1);
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(entry(7));
		call(0, 2);
	}
});

test('mapped ROM function hints still require backed extents', () => {
	const image = linkRawTestSystemBlua32(loadSource(MemoryAccessKind.U32LE), RAM_CODE_FIXTURE_BYTES);
	const record = image.vectors.startupFunctionAddress;
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const unbacked = image.romBytes.slice();
		writeLE32(unbacked, image.image.address + BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET, unbacked.length);
		assert.throws(() => machine(unbacked, [null, null], backend), /function directory is not backed/);

		const pastText = image.romBytes.slice();
		writeLE32(pastText, record + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, image.image.header.textByteCount + INSTRUCTION_BYTES);
		assert.throws(() => machine(pastText, [null, null], backend), /invalid TEXT extent/);

		writeLE32(unbacked, image.image.address + BLUA32_IMAGE_FUNCTION_COUNT_OFFSET, 0);
		assert.throws(() => machine(unbacked, [null, null], backend), /has no function directory/);
	}
});

test('one ROM function translates through a physical page boundary with field feedback', () => {
	const text = new Uint8Array(2 * MAPPED_PAGE_BYTE_SIZE);
	const source = { text, functions: [{ firstWord: 0, wordCount: 6, maxStack: 3 }], constants: ['field'] };
	const layout = linkRawTestSystemBlua32(source, RAM_CODE_FIXTURE_BYTES);
	const textAddress = layout.image.header.textAddress;
	const boundary = (textAddress + MAPPED_PAGE_BYTE_SIZE) & -MAPPED_PAGE_BYTE_SIZE;
	const start = (boundary - textAddress) / INSTRUCTION_BYTES - 2;
	source.functions[0].firstWord = start;
	writeAD(text, start, Bc.KSMI, 1, 1);
	writeABC(text, start + 1, Bc.GETFIELD, 2, 0, 0);
	writeABC(text, start + 2, Bc.ADDVV, 2, 2, 1);
	writeAD(text, start + 3, Bc.MOV, 2, 2);
	writeABC(text, start + 4, Bc.SETFIELD, 0, 0, 2);
	writeAJ(text, start + 5, Bc.JMP, 0, -6);
	const image = linkRawTestSystemBlua32(source, RAM_CODE_FIXTURE_BYTES);
	const pc = image.image.functions[0].codeAddress;
	assert.equal(pc + 2 * INSTRUCTION_BYTES, boundary, 'the prefix and body are in different physical pages');
	const compiled = machine(image.romBytes, [null, null], CpuExecutionBackend.JavaScript);
	const scalar = machine(image.romBytes, [null, null], CpuExecutionBackend.Interpreter);
	const js = compiled.cpu, ref = scalar.cpu;
	const cycles = BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.GETFIELD] + BASE_CYCLES[OpCode.ADD]
		+ BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.SETFIELD] + BASE_CYCLES[OpCode.JMP];
	for (const cpu of [js, ref]) {
		const table = cpu.createTable(0, 1);
		cpu.gc.tables.storeStringKey(table, cpu.stringPool.intern('field'), ValueTag.Integer, 0);
		cpu.rootThread.currentFrame!.registers.setTable(0, table);
	}
	const frame = js.rootThread.currentFrame!;
	for (const cpu of [js, ref]) cpu.runUntilDepth(0, 100 * cycles);
	const code = frame.code!, head = compiledEntryAt(frame, pc)!;
	assert.equal(code.compiledBlocks!.sourceUnits, head.region.sourceUnits);
	const probe = new ValueSlots(frame.registers.capacity());
	probe.setTable(0, frame.registers.getPayload(0));
	const table = probe.getPayload(0), key = js.stringPool.intern('field');
	const run = { remainingCycles: cycles, memoryAddress: 0 };
	const exit = head.region.exits[head.region.execute(probe, frame.executionImage.constSlots, code, frame, head.entry, run)];
	assert.equal(exit.exit, CompiledBlockExit.Continue);
	assert.equal(exit.nextPc, pc, 'one generated entry executes the complete loop across the page boundary');
	assert.equal(run.remainingCycles, 0);
	// Direct generated calls leave frame publication to the caller. Restore the
	// table mutation before comparing the two ordinary CPU paths.
	js.gc.tables.storeStringKey(table, key, ValueTag.Integer, probe.getPayload(2) - 1);
	let iterations = 100;
	for (const grant of [1, 2, 3, 4, 7, 19, 57, 120]) {
		iterations += 32;
		for (const cpu of [js, ref]) {
			const completed = runFixtureSchedule(cpu, [grant, 32 * cycles - grant]);
			assert.equal(completed.result, RunResult.Yielded);
			assert.equal(completed.consumed, 32 * cycles);
			assert.equal(cpu.readFramePc(0), pc);
			assert.equal(cpu.readFrameRegister(0, 2), valueInteger(iterations));
		}
	}
	const generatedCheckpoint = captureCpuCheckpoint(js), scalarCheckpoint = captureCpuCheckpoint(ref);
	for (const cpu of [js, ref]) cpu.runUntilDepth(0, 123);
	restoreCpuCheckpoint(js, generatedCheckpoint);
	restoreCpuCheckpoint(ref, scalarCheckpoint);
	assert.deepEqual(captureCpuCheckpoint(js), generatedCheckpoint, 'generated snapshot restore preserves its own captured state');
	assert.deepEqual(captureCpuCheckpoint(ref), scalarCheckpoint, 'scalar snapshot restore preserves its own captured state');
	runFixedOffer(js, ref, 100 * cycles);
	for (const cpu of [js, ref]) assert.equal(cpu.readFrameRegister(0, 2), valueInteger(iterations + 100));
	const observed = [0, 0], point = boundary + 2 * INSTRUCTION_BYTES;
	for (const [index, cpu] of [js, ref].entries()) {
		cpu.setInstructionObserver({ points: [new Set([point]), new Set(), new Set()], observe() { ++observed[index]; } });
	}
	runFixedOffer(js, ref, 100 * cycles);
	assert.ok(observed[1] > 0);
	assert.equal(observed[0], observed[1], 'an observer past the page boundary is not bypassed');
});

for (let format = 0; format <= 5; ++format) for (const displaced of [false, true]) {
	test(`ROM scalar ${format}, displaced ${displaced}: direct reads, tails and every short grant`, () => {
		const source = loadSource(format, displaced);
		writeAD(source.text, 4, Bc.RFE, 0, 0);
		const image = linkRawTestSystemBlua32(source, RAM_CODE_FIXTURE_BYTES);
		const data = (image.romBytes.byteLength + 3) & ~3;
		const bytes = new Uint8Array(data + 4).subarray(1); bytes.set(image.romBytes);
		bytes.set([0x55, 0x33, 0x11], data);
		const card = new Uint8Array([0xff, 0x55, 0x33, 0x11]).subarray(1);
		const machines = [machine(bytes, cartridgeSlots(card), CpuExecutionBackend.JavaScript),
			machine(bytes, cartridgeSlots(card), CpuExecutionBackend.Interpreter)];
		for (const { cpu } of machines) {
			const frame = cpu.rootThread.currentFrame!;
			frame.registers.setInteger(1, DYNAMIC_RAM_BASE + 0x1000 - (displaced ? 1020 : 0));
			frame.registers.setInteger(2, 1); cpu.runUntilDepth(0, 999);
		}
		const frame = machines[0].cpu.rootThread.currentFrame!, code = frame.code!;
		const block = compiledEntryAt(frame, image.image.functions[0].codeAddress)!;
		assert.equal(block.sourceWords, 4);
		const probe = new ValueSlots(frame.registers.capacity());
		probe.setInteger(1, 4 - (displaced ? 1020 : 0));
		probe.setInteger(2, 1);
		const loadCycles = BC_CYCLES[BC_LOAD_FIRST + format];
		const loopCycles = loadCycles + BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
		const run = { remainingCycles: loopCycles, registerTop: frame.top, memoryAddress: 0 };
		const exit = block.region.execute(probe, frame.executionImage.constSlots, code, frame, block.entry, run);
		assert.equal(block.region.exits[exit].nextPc, image.image.functions[0].codeAddress,
			'a backed system-ROM load and dependent arithmetic do not return through the bus owner');

		const width = [4, 1, 2, 4, 4, 8][format];
		for (const address of [4, data, data + 4, CART_ROM_BASE, CART_ROM_BASE + 4]) {
			const available = address >= CART_ROM_BASE ? card.length - (address - CART_ROM_BASE) : bytes.length - address;
			const backed = available >= width;
			// Faults have their own instruction checkpoint. Successful loops vary
			// the first offer, but finish the same predeclared amount of work.
			const offers = backed ? Array.from({ length: 17 }, (_value, index) => index + 1) : [loadCycles];
			for (const grant of offers) {
			for (const { cpu } of machines) {
				const registers = cpu.rootThread.currentFrame!.registers;
				registers.setInteger(0, 73); registers.setInteger(3, 79); registers.setInteger(5, 83);
				registers.setInteger(1, address - (displaced ? 1020 : 0));
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
			}
			for (const { cpu, memory } of machines) {
				const beforeFaults = memory.readBusFaultSequence();
				if (backed) {
					const completed = runFixtureSchedule(cpu, [grant, 32 * loopCycles - grant]);
					assert.equal(completed.result, RunResult.Yielded);
					assert.equal(completed.consumed, 32 * loopCycles);
					assert.equal(cpu.readFramePc(0), image.image.functions[0].codeAddress);
					assert.equal(memory.readBusFaultSequence(), beforeFaults);
				} else {
					assert.equal(cpu.runUntilDepth(0, loadCycles), RunResult.Yielded);
					assert.equal(cpu.instructionBudgetRemaining, 0);
					assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_DATA_BUS_ERROR);
					assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress);
					assert.equal(memory.readBusFaultSequence(), beforeFaults + 1);
					assert.equal(cpu.readFrameRegister(0, 0), valueInteger(73));
					assert.equal(cpu.readFrameRegister(0, 3), valueInteger(79));
					assert.equal(cpu.readFrameRegister(0, 5), valueInteger(83));
				}
			}
			for (const register of [0, 3, 5]) assert.equal(machines[0].cpu.readFrameRegister(0, register), machines[1].cpu.readFrameRegister(0, register));
			assert.equal(machines[0].memory.readBusFaultSequence(), machines[1].memory.readBusFaultSequence());
			assert.equal(machines[0].memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), machines[1].memory.readIoU32(IO_SYS_BUS_FAULT_ADDR));
			for (const { cpu, memory } of machines) {
				if (cpu.getFrameDepth() > 1) assert.equal(cpu.runUntilDepth(1, 20), RunResult.Halted);
				memory.writeMappedWord(IO_SYS_BUS_FAULT_ACK, 1);
			}
			}
		}
	});
}

test('ROM replacement, data selection, reset and restore keep a RAM function coherent', () => {
	const source = loadSource(MemoryAccessKind.Word);
	writeAD(source.text, 4, Bc.RFE, 0, 0);
	const image = linkRawTestSystemBlua32(source, RAM_CODE_FIXTURE_BYTES);
	const data = (image.romBytes.byteLength + 3) & ~3;
	const bytes = new Uint8Array(data + 16); bytes.set(image.romBytes); writeLE32(bytes, data, 11);
	const record = DYNAMIC_RAM_BASE + 0x800;
	const slot0 = new Uint8Array(16), slot1 = new Uint8Array(16);
	writeLE32(slot0, 0, 22); writeLE32(slot1, 0, 33);
	const machines = [machine(bytes, cartridgeSlots(slot0, slot1), CpuExecutionBackend.JavaScript),
		machine(bytes, cartridgeSlots(slot0, slot1), CpuExecutionBackend.Interpreter)];
	for (const [index, { cpu, memory, addresses }] of machines.entries()) {
		const frame = cpu.rootThread.currentFrame!;
		writeRamFunction(memory, record, DYNAMIC_RAM_BASE, source.text.subarray(0, 4 * INSTRUCTION_BYTES), { maxStack: 8 });
		frame.registers.setInteger(1, data); frame.registers.setInteger(2, 1);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, record, DYNAMIC_RAM_BASE);
		cpu.runUntilDepth(0, 999);
		if (index === 0) assert.ok(compiledEntryAt(frame, DYNAMIC_RAM_BASE));
		const replacement = new Uint8Array(bytes.byteLength + 17).subarray(17);
		replacement.set(bytes); writeLE32(replacement, data, 44);
		memory.installSystemRom(replacement); cpu.replaceExecutionImages([addresses.resolveSystemDomain()]); cpu.runUntilDepth(0, 9);
		assert.equal(frame.registers.get(0), valueInteger(44));
		frame.registers.setInteger(1, CART_ROM_BASE);
		for (const select of [0xfffffffe, 0xffffffff, 0, 1]) {
			memory.writeMappedWord(IO_CART_SELECT, select); cpu.runUntilDepth(0, 9);
			assert.equal(frame.registers.get(0), valueInteger((select & 1) === 0 ? 22 : 33));
		}
		writeLE32(replacement, data, 55);
		memory.cartridgeController.installRom(1, replacement.subarray(data, data + 16)); cpu.runUntilDepth(0, 9);
		assert.equal(frame.registers.get(0), valueInteger(55));
		memory.cartridgeController.installRom(1, Uint8Array.of(0x55, 0x33, 0x11));
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, record, DYNAMIC_RAM_BASE);
		const top = frame.top;
		assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.LOAD_MEM_D]), RunResult.Yielded);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_DATA_BUS_ERROR);
		assert.equal(cpu.readEpcWord(), DYNAMIC_RAM_BASE);
		assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.get(0), valueInteger(55));
		assert.equal(cpu.activeThread.multres, top);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), CART_ROM_BASE);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ACCESS), BUS_FAULT_ACCESS_READ | BUS_FAULT_ACCESS_WORD);
		const saved = memory.cartridgeController.captureState();
		memory.cartridgeController.reset();
		assert.equal(cpu.runUntilDepth(1, 20), RunResult.Halted);
		cpu.runUntilDepth(0, 9); assert.equal(frame.registers.get(0), valueInteger(22));
		memory.cartridgeController.restoreState(saved);
		memory.cartridgeController.installRom(1, replacement.subarray(data, data + 16));
		cpu.runUntilDepth(0, 9); assert.equal(frame.registers.get(0), valueInteger(55));

	}
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
});

test('F64 on physical storage reports the first unbacked word without committing the load', () => {
	const image = linkRawTestSystemBlua32(loadSource(MemoryAccessKind.F64LE), RAM_CODE_FIXTURE_BYTES);
	const data = (image.romBytes.length + 3) & ~3;
	const bytes = new Uint8Array(data + 7); bytes.set(image.romBytes); writeLE32(bytes, data, 0x12345678);
	const card = Uint8Array.of(1, 2, 3, 4, 5, 6, 7);
	const slots: CartridgeSocketMediaPair = [{ rom: card, ramByteCount: 7, mailboxPresent: false }, null];
	const pc = image.image.functions[0].codeAddress;
	for (const [address, slot, failingWord] of [
		[data, 0, data + 4], [data + 4, 0, data + 4],
		[CART_ROM_BASE, 0, CART_ROM_BASE + 4], [CART_ROM_BASE, 1, CART_ROM_BASE],
		[CART_RAM_BASE, 0, CART_RAM_BASE + 4],
	]) {
		const machines = [machine(bytes, slots, CpuExecutionBackend.JavaScript), machine(bytes, slots, CpuExecutionBackend.Interpreter)];
		for (const [index, { cpu, memory }] of machines.entries()) {
			const frame = cpu.rootThread.currentFrame!;
			frame.registers.setInteger(1, DYNAMIC_RAM_BASE);
			frame.registers.setInteger(2, 1);
			cpu.runUntilDepth(0, 1000);
			if (index === 0) assert.ok(compiledEntryAt(frame, pc));
			memory.writeMappedWord(IO_CART_SELECT, slot);
			frame.registers.setInteger(0, 73); frame.registers.setInteger(1, address); frame.top = 0;
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
			runGuestToHalt(cpu, 20);
			assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.get(0), valueInteger(73));
			assert.equal(cpu.activeThread.multres, 0);
			assert.equal(cpu.readEpcWord(), pc);
			assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_DATA_BUS_ERROR);
			assert.equal(memory.readBusFaultSequence(), 1);
			assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
			assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), failingWord);
			assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ACCESS), BUS_FAULT_ACCESS_READ | BUS_FAULT_ACCESS_F64);
		}
		assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
	}
});

test('data SELECT does not change the physical socket supplying executable instructions', () => {
	const source0 = loadSource(MemoryAccessKind.Word), source1 = loadSource(MemoryAccessKind.Word);
	writeAD(source1.text, 0, Bc.KSMI, 0, 0);
	const launcher = launcherSource(1);
	const pair0 = linkRawTestBlua32Pair(launcher, source0, RAM_CODE_FIXTURE_BYTES), pair1 = linkRawTestBlua32Pair(launcher, source1, RAM_CODE_FIXTURE_BYTES);
	const data = (Math.max(pair0.cartRomBytes.byteLength, pair1.cartRomBytes.byteLength) + 3) & ~3;
	const cart0 = new Uint8Array(data + 16), cart1 = new Uint8Array(data + 16);
	cart0.set(pair0.cartRomBytes); cart1.set(pair1.cartRomBytes); writeLE32(cart0, data, 22); writeLE32(cart1, data, 33);
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu, memory } = machine(pair0.systemRomBytes, cartridgeSlots(cart0, cart1), backend);
		// Enter through CP0.EXEC, establishing socket 0 before any cartridge fetch.
		cpu.runUntilDepth(0, 7);
		const frame = cpu.rootThread.currentFrame!;
		assert.equal(frame.executionImage.executionDomainId, 0);
		assert.equal(frame.pc, pair0.cartImage.functions[0].codeAddress);
		frame.registers.setInteger(1, CART_ROM_BASE + data); frame.registers.setInteger(2, 1);
		memory.writeMappedWord(IO_CART_SELECT, 1);
		cpu.runUntilDepth(0, 999);
		assert.equal(frame.registers.get(0), valueInteger(33), 'even the first instruction fetch uses the execution socket');
		for (const select of [0, 1, 0xfffffffe, 0xffffffff]) {
			memory.writeMappedWord(IO_CART_SELECT, select); cpu.runUntilDepth(0, 9);
			assert.equal(frame.registers.get(0), valueInteger((select & 1) === 0 ? 22 : 33));
			assert.equal(frame.executionImage.executionDomainId, 0);
		}
	}
});

for (const ramRecord of [false, true]) {
	test(ramRecord ? 'a system caller binds a RAM function record to the system image'
		: 'warm cartridge calls read function records through EXEC rather than data SELECT', () => {
		const record = DYNAMIC_RAM_BASE + 0x4000, code = record + 0x800;
		const systemText = new Uint8Array(12 * INSTRUCTION_BYTES);
		writeAD(systemText, 0, Bc.LOADK, 0, 0);
		writeABC(systemText, 1, Bc.LDW, 0, 0, 0);
		writeAD(systemText, 2, Bc.MTC0, 0, COP0_EXEC);
		writeAD(systemText, 3, Bc.RET, 0, 1);
		writeAD(systemText, 4, Bc.CLOSURE, 4, 0);
		writeAD(systemText, 5, Bc.MOV, 0, 4);
		writeABC(systemText, 6, Bc.CALL, 0, 1, 2);
		writeAD(systemText, 7, Bc.RET, 0, 2);
		writeAD(systemText, 8, Bc.HALT, 0, 0);
		writeAJ(systemText, 9, Bc.JMP, 0, -2);
		writeASD(systemText, 10, Bc.KSMI, 0, 11);
		writeAD(systemText, 11, Bc.RET, 0, 2);
		const system = { text: systemText, functions: [
			{ firstWord: 0, wordCount: 4, maxStack: 8 },
			{ firstWord: 4, wordCount: 4, maxStack: 8 },
			{ firstWord: 8, wordCount: 2 }, { firstWord: 10, wordCount: 2, maxStack: 8 },
		], constants: [integerConstant(CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET)],
			exceptionFunctionIndex: 2, closureRelocations: [{ wordIndex: 4, functionAddress: record }] };
		const text = new Uint8Array(9 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.CLOSURE, 4, 0);
		writeAD(text, 1, Bc.MOV, 0, 4);
		writeABC(text, 2, Bc.CALL, 0, 1, 2);
		writeAD(text, 3, Bc.MOV, 3, 0);
		writeAJ(text, 4, Bc.JMP, 0, -4);
		writeAD(text, 5, Bc.LOADK, 0, 1);
		writeAD(text, 6, Bc.RET, 0, 2);
		writeAD(text, 7, Bc.LOADK, 0, 2);
		writeAD(text, 8, Bc.RET, 0, 2);
		const source = { text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 8 },
			{ firstWord: 5, wordCount: 2, maxStack: 8 }, { firstWord: 7, wordCount: 2, maxStack: 8 }],
			constants: [integerConstant(0), integerConstant(22), integerConstant(44)], closureRelocations: [ramRecord ? { wordIndex: 0, systemFunctionIndex: 1 } : { wordIndex: 0, functionIndex: 1 }] };
		const pair = linkRawTestBlua32Pair(system, source, RAM_CODE_FIXTURE_BYTES);
		const other = linkRawTestBlua32Pair(system, { ...source, constants: [integerConstant(0), integerConstant(33), integerConstant(55)] }, RAM_CODE_FIXTURE_BYTES);
		const otherRecord = other.cartSymbols.functionAddresses[1] - CART_ROM_BASE;
		writeLE32(other.cartRomBytes, otherRecord + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, other.cartImage.functions[2].codeAddress);
		writeLE32(other.cartRomBytes, otherRecord + BLUA32_FUNCTION_MAX_STACK_OFFSET, 12);
		const machines = [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter].map(backend =>
			machine(pair.systemRomBytes, cartridgeSlots(pair.cartRomBytes, other.cartRomBytes), backend));
		for (const { cpu, memory } of machines) {
			if (ramRecord) writeRamFunction(memory, record, code, systemText.subarray(10 * INSTRUCTION_BYTES), { maxStack: 8 });
			assert.equal(cpu.runUntilDepth(0, 7), RunResult.Yielded);
			assert.equal(cpu.readFrameExecutionDomain(0), 0, 'EXEC establishes socket 0 before SELECT changes');
			memory.writeMappedWord(IO_CART_SELECT, 1);
			assert.equal(memory.readMappedU32LE(pair.cartSymbols.functionAddresses[1]), other.cartImage.functions[2].codeAddress,
				'ordinary data reads see the different record fitted to socket 1');
		}
		for (const { cpu } of machines) {
			cpu.runUntilDepth(0, 20000);
			cpu.runUntilDepth(1, 100);
		}
		const entry = pair.cartImage.functions[0].codeAddress + INSTRUCTION_BYTES;
		const calleeCycles = BASE_CYCLES[ramRecord ? OpCode.KSMI : OpCode.LOADK] + BASE_CYCLES[OpCode.RET];
		const relayCycles = BASE_CYCLES[OpCode.CLOSURE] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.CALL]
			+ BASE_CYCLES[OpCode.RET];
		const loopCycles = BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.CALL] + calleeCycles
			+ (ramRecord ? relayCycles : 0) + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
		for (const { cpu } of machines) {
			assert.equal(cpu.rootThread.currentFrame!.registers.get(3), valueInteger(ramRecord ? 11 : 22));
			cpu.writeFrameExecution(0, 0, pair.cartSymbols.functionAddresses[0], entry);
		}
		const root = machines[0].cpu.rootThread.currentFrame!;
		assert.ok(compiledEntryInImage(root.executionImage, entry),
			'the repeated caller has a generated entry');
		for (let grant = 1; grant <= 128; ++grant) {
			for (const { cpu } of machines) {
				const completed = runFixtureSchedule(cpu, [grant, 64 * loopCycles - grant]);
				assert.equal(completed.result, RunResult.Yielded);
				assert.equal(completed.consumed, 64 * loopCycles);
				assert.equal(cpu.getFrameDepth(), 1);
				assert.equal(cpu.readFramePc(0), entry);
				assert.equal(cpu.readFrameRegister(0, 3), valueInteger(ramRecord ? 11 : 22));
			}
		}
		for (const { cpu } of machines) {
			assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.CALL]), RunResult.Yielded);
			assert.equal(cpu.getFrameDepth(), 2);
		}
		if (ramRecord) {
			assert.equal(machines[0].cpu.readFrameExecutionDomain(1), SYSTEM_EXECUTION_DOMAIN_ID);
			const relay = machines[0].cpu.rootThread.currentFrame!;
			const relayEntry = pair.systemImage.functions[1].codeAddress;
			assert.ok(compiledEntryInImage(relay.executionImage, relayEntry),
				'the system relay is also generated');
			for (const { cpu } of machines) {
				assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CLOSURE] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.CALL]), RunResult.Yielded);
			}
		}
		for (const { cpu } of machines) {
			assert.equal(cpu.getFrameDepth(), ramRecord ? 3 : 2);
			const callee = cpu.rootThread.currentFrame!;
			assert.equal(callee.executionImage.executionDomainId, ramRecord ? SYSTEM_EXECUTION_DOMAIN_ID : 0, 'the callee uses the domain bound at closure creation');
			assert.equal(callee.registers.capacity(), 8, 'CALL consumes the execution-socket record, not SELECT metadata');
			assert.equal(callee.pc, ramRecord ? code : pair.cartImage.functions[1].codeAddress);
		}
		const callee = machines[0].cpu.rootThread.currentFrame!;
		assert.ok(compiledEntryInImage(callee.executionImage, callee.pc),
			'the callee body is generated as well as its caller');
		for (const { cpu } of machines) {
			assert.equal(cpu.runUntilDepth(1, 100), RunResult.Halted);
			assert.equal(cpu.rootThread.currentFrame!.registers.get(0), valueInteger(ramRecord ? 11 : 22),
				'the result uses the constants of the closure-bound execution image');
		}
	});
}

test('closure records bind their selected socket and survive cross-domain calls and snapshot restore', () => {
	const launcherText = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeAD(launcherText, 0, Bc.CLOSUREREG, 0, 1);
	writeAJ(launcherText, 1, Bc.JMP, 0, -1);
	writeAD(launcherText, 2, Bc.HALT, 0, 0);
	writeAJ(launcherText, 3, Bc.JMP, 0, -2);
	const cartText = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeASD(cartText, 0, Bc.KSMI, 0, 11);
	writeAD(cartText, 1, Bc.RET, 0, 2);
	writeASD(cartText, 2, Bc.KSMI, 0, 22);
	writeAD(cartText, 3, Bc.RET, 0, 2);
	const pair = linkRawTestBlua32Pair(
		{ text: launcherText, functions: [{ firstWord: 0, wordCount: 2, maxStack: 2 }, { firstWord: 2, wordCount: 2 }], exceptionFunctionIndex: 1 },
		{ text: cartText, functions: [{ firstWord: 0, wordCount: 2, maxStack: 1 }, { firstWord: 2, wordCount: 2, maxStack: 1 }] }, RAM_CODE_FIXTURE_BYTES,
	);
	const cards = [pair.cartRomBytes.slice(), pair.cartRomBytes.slice()];
	writeASD(cards[1], (pair.cartImage.functions[0].codeAddress - CART_ROM_BASE) / INSTRUCTION_BYTES, Bc.KSMI, 0, 55);
	writeASD(cards[0], (pair.cartImage.functions[1].codeAddress - CART_ROM_BASE) / INSTRUCTION_BYTES, Bc.KSMI, 0, 77);
	const record = pair.cartSymbols.functionAddresses[0];
	writeLE32(cards[1], record - CART_ROM_BASE + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, pair.cartImage.functions[1].codeAddress);
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu, memory } = machine(pair.systemRomBytes, cartridgeSlots(cards[0], cards[1]), backend);
		const frame = cpu.rootThread.currentFrame!;
		const entry = pair.systemImage.functions[0].codeAddress;
		const closures = [];
		for (const slot of [0, 1]) {
			memory.writeMappedWord(IO_CART_SELECT, slot);
			frame.registers.setInteger(1, record);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, pair.systemSymbols.functionAddresses[0], entry);
			cpu.runUntilDepth(0, 1);
			closures.push(frame.registers.getClosure(0));
		}
		assert.notEqual(closures[0], closures[1]);
		assert.equal(cpu.captureClosureBinding(closures[0]).executionDomainId, 0);
		assert.equal(cpu.captureClosureBinding(closures[1]).executionDomainId, 1);
		assert.equal(cpu.captureClosureBinding(closures[0]).codeAddress, pair.cartImage.functions[0].codeAddress);
		assert.equal(cpu.captureClosureBinding(closures[1]).codeAddress, pair.cartImage.functions[1].codeAddress);
		frame.registers.setClosure(0, closures[0]);
		frame.registers.setClosure(1, closures[1]);
		const state = cpu.captureRuntimeState();
		cpu.restoreRuntimeState(state);
		for (const slot of [0, 1]) {
			memory.writeMappedWord(IO_CART_SELECT, 1 - slot);
			const closure = cpu.rootThread.currentFrame!.registers.getClosure(slot);
			cpu.beginCompletionCall(closure);
			cpu.runUntilDepth(1, 100);
			const result: Value[] = [];
			cpu.readCompletionValues(result);
			assert.deepEqual(result, [valueInteger(slot === 0 ? 11 : 22)]);
		}
	}
});
