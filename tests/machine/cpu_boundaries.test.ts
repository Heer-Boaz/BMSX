import { frameOnStack } from '../helpers/frame_view';
import { FRAME_DETACHED_SLOTS } from '../../machine/ts/machine/cpu/call_state';
import { textToByteString } from '../../machine/ts/common/byte_string';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { ThreadField } from '../../machine/ts/machine/cpu/thread_record';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { valueTag, asStringId, isNil, type Value, valueBool, valueFloat, valueFloatBits, valueInteger, valueNil, valueIsString, valueTable, valueString, ValueTag } from '../../machine/ts/machine/cpu/value';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { readLE16, writeLE32 } from '../../machine/ts/common/endian';
import {
	CPU_CAUSE_CODE_RESERVED_INSTRUCTION,
	CPU_CAUSE_CODE_TRAP,
	CPU_CAUSE_IRQ,
	LUA_FAULT_REASON_INVALID_ARGUMENT,
} from '../../machine/ts/spec/blua32/cop0';
import { SYSTEM_EXECUTION_DOMAIN_ID, SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, MAX_INSTRUCTION_SD, MIN_INSTRUCTION_SD, instructionABC, instructionAD, instructionOp, writeInstructionWord } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET } from '../../machine/ts/spec/bmsx/rom_header';
import { IO_IRQ_MASK, IRQ_GPU } from '../../machine/ts/spec/bmsx/io';
import { DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, createTestBlua32PairCpu, linkRawTestBlua32Pair, linkRawTestSystemBlua32, writeRamFunction, writeABC, writeAD, writeAJ, writeASD } from '../helpers/blua32';
import { cartridgeSlots } from '../helpers/cartridge';
import { publishedValue } from '../helpers/cpu_execution';

import { BC_COUNT, BC_CYCLES, Bc } from '../../machine/ts/spec/blua32/bytecode';
import { DispatchOp } from '../../machine/ts/machine/cpu/execution_image';
function returnImage(word = instructionAD(Bc.RET, 0, 2)) {
	const ret = instructionOp(word) === Bc.RET;
	const text = new Uint8Array((ret ? 1 : 2) * INSTRUCTION_BYTES);
	writeInstructionWord(text, 0, word);
	if (!ret) writeAD(text, 1, Bc.RET, 0, 2);
	return linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: ret ? 1 : 2 }], constants: [integerConstant(11), integerConstant(29)] }, RAM_CODE_FIXTURE_BYTES);
}

test('normal scalar dispatch publishes a warmed arithmetic prefix once before MMIO', () => {
	const text = new Uint8Array(6 * INSTRUCTION_BYTES);
	writeASD(text, 0, Bc.KSMI, 0, 41);
	writeAD(text, 1, Bc.KSMI, 1, 1);
	writeABC(text, 2, Bc.ADDVV, 2, 0, 1);
	writeABC(text, 3, Bc.LDU32, 4, 3, 0);
	writeAD(text, 4, Bc.HALT, 0, 0);
	writeAD(text, 5, Bc.RET, 0, 1);
	const image = linkRawTestSystemBlua32({ text,
		functions: [{ firstWord: 0, wordCount: 6, maxStack: 8 }] });
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const frame = cpu.rootThread.currentFrame!, entry = image.image.functions[0].codeAddress;
	const device = { reads: 0 };
	memory.mapIoRead(IO_IRQ_MASK, device, probe => {
		++probe.reads;
		assert.equal(memory.readRamRecordWord(frame.thread.address + ThreadField.Pc), entry + 4 * INSTRUCTION_BYTES);
		assert.equal(cpu.lastPc, entry + 3 * INSTRUCTION_BYTES);
		assert.equal(frame.registers.getInteger(2), 42);
		return 73;
	});
	frame.registers.setInteger(3, IO_IRQ_MASK);
	assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
	cpu.clearHaltUntilIrq();
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
	frame.top = 0;
	const pcs: number[] = [], tops: number[] = [];
	const write = memory.writeRamRecordWord.bind(memory);
	memory.writeRamRecordWord = (address, word) => {
		if (address === frame.thread.address + ThreadField.Pc) pcs.push(word);
		if (address === frame.thread.address + ThreadField.Multres) tops.push(word);
		write(address, word);
	};
	const prefix = BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.ADD];
	assert.equal(cpu.runUntilDepth(0, prefix), RunResult.Yielded);
	assert.deepEqual(pcs, [entry + 3 * INSTRUCTION_BYTES]);
	// KSMI/ADD are ordinary stores: no MULTRES write at all, not even at
	// publication (CPU.publishScalarFrontier, C++ CPU::runLoop rule 7).
	assert.deepEqual(tops, []);
	assert.equal(frame.pc, pcs[0]);
	assert.equal(device.reads, 1);
	assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
	assert.equal(device.reads, 2);
	assert.equal(frame.registers.getInteger(4), 73);
});

test('string.byte uses exact relative byte positions in a builtin CALL', () => {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	for (const word of [1, 3]) {
		writeAD(text, word, Bc.HALT, 0, 0);
		writeAJ(text, word + 1, Bc.JMP, 0, -2);
	}
	for (const backend of [CpuExecutionBackend.Interpreter]) {
		for (const [source, position, expected] of [
			['Aé雪\0😀Z', undefined, 65], ['Aé雪\0😀Z', valueNil(), 65],
			['Aé雪\0😀Z', valueInteger(2), 0xc3], ['Aé雪\0😀Z', valueInteger(3), 0xa9],
			['Aé雪\0😀Z', valueInteger(6), 0xaa], ['Aé雪\0😀Z', valueInteger(7), 0],
			['Aé雪\0😀Z', valueInteger(8), 0xf0], ['Aé雪\0😀Z', valueInteger(12), 90],
			['Aé雪\0😀Z', valueInteger(13), null], ['', undefined, null], ['abc', valueInteger(0), null],
			['abc', valueInteger(-1), 99], ['abc', valueFloat(2.9), 'fault'], ['abc', valueFloat(2 ** 31), 'fault'],
			['a'.repeat(511) + 'Z', valueFloat(2 ** 32 + 512), 'fault'], ['a'.repeat(4096), valueInteger(4096), 97],
			['abc', valueFloatBits(0xffa12345), 'fault'], ['abc', valueFloat(Infinity), 'fault'],
			['abc', valueFloat(-Infinity), 'fault'], ['abc', valueBool(false), 'fault'],
		] as const) {
			writeABC(text, 0, Bc.CALL, 0, position === undefined ? 2 : 3, 2);
			const { cpu } = createTestSystemCpu(linkRawTestSystemBlua32({
				text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 3 }, { firstWord: 3, wordCount: 2 }],
				exceptionFunctionIndex: 1,
			}, RAM_CODE_FIXTURE_BYTES), backend);
			const registers = cpu.rootThread.currentFrame!.registers;
			registers.setBuiltinFunction(0, BuiltinFunctionId.StringByte);
			registers.setString(1, cpu.stringPool.intern(textToByteString(source)));
			if (position !== undefined) registers.set(2, position);
			const pc = cpu.readFramePc(0);
			const callee = registers.get(0);
			assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
			if (expected === 'fault') {
				assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
				assert.equal(cpu.readEpcWord(), pc);
				assert.equal(cpu.readFrameRegister(0, 0), callee);
			} else {
				assert.equal(cpu.readCauseWord(), 0);
				const result = cpu.readFrameRegister(0, 0);
				if (expected === null) assert.ok(isNil(result));
				else assert.equal(result, valueInteger(expected));
			}
		}
	}
});

test('LOADKR converts its Number index to U32 and faults outside the constant pool', () => {
	for (const [input, expected] of [[valueInteger(0), 11], [valueFloat(1.9), 29], [valueFloat(2 ** 32), 11], [valueFloat(-0), 11]] as const) {
		const image = returnImage(instructionAD(Bc.LOADKR, 0, 0));
		const { cpu } = createTestSystemCpu(image);
		cpu.rootThread.currentFrame!.registers.set(0, input);
		cpu.runUntilDepth(0, 1);
		assert.equal(cpu.readFrameRegister(0, 0), valueInteger(expected));
	}
	for (const input of [valueInteger(2), valueInteger(-1), valueFloat(NaN), valueFloat(Infinity), valueFloat(-Infinity)]) {
		const image = returnImage(instructionAD(Bc.LOADKR, 0, 0));
		const { cpu } = createTestSystemCpu(image);
		cpu.rootThread.currentFrame!.registers.set(0, input);
		const pc = cpu.readFramePc(0);
		cpu.runUntilDepth(0, 1);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_TRAP);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
		assert.equal(cpu.readEpcWord(), pc);
	}
});

test('CLOSURE faults on an out-of-window descriptor without publishing its destination', () => {
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) for (const inStack of [true, false]) {
		const text = new Uint8Array(4 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.CLOSURE, 2, 0);
		writeAD(text, 1, Bc.HALT, 0, 0);
		writeAJ(text, 2, Bc.JMP, 0, -2);
		writeAD(text, 3, Bc.RET, 0, 1);
		const image = linkRawTestSystemBlua32({
			text, functions: [
				{ firstWord: 0, wordCount: 3, maxStack: 4 },
				{ firstWord: 3, wordCount: 1, staticClosure: false, upvalueDescs: [
					{ inStack: true, index: 0, immutable: false }, { inStack, index: inStack ? 4 : 0, immutable: false },
				] },
			],
			// The exception route reuses the existing root closure. Its first
			// instruction cannot execute after the deliberately short grant.
			exceptionFunctionIndex: 0,
			closureRelocations: [{ wordIndex: 0, functionIndex: 1 }],
		}, RAM_CODE_FIXTURE_BYTES);
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.rootThread.resizeStack(64);
		const parent = cpu.rootThread.currentFrame!;
		assert.equal(parent.registers.capacity(), 4, 'the parent window, not the larger Thread backing, bounds a register capture');
		assert.equal(parent.captureCount, 0);
		parent.registers.setInteger(0, 73);
		parent.registers.setInteger(2, 91);
		const pc = parent.pc;
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_TRAP);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
		assert.equal(cpu.readEpcWord(), pc, 'the CLOSURE is the faulting instruction');
		assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.get(2), valueInteger(91), 'the failed CLOSURE leaves its destination untouched');
		assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.get(0), valueInteger(73), 'the previous valid descriptor leaves its source unchanged');
	}
});

test('BOR accepts exact signed Integers and never truncates a Float as a word operand', () => {
	const text = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.BORVV, 0, 1, 2);
	writeAD(text, 1, Bc.HALT, 0, 0);
	writeAJ(text, 2, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 3 }] }, RAM_CODE_FIXTURE_BYTES);
	for (const backend of [CpuExecutionBackend.Interpreter]) {
		for (const [input, expected] of [
			[valueInteger(0x7fffffff), 0x7fffffff], [valueFloat(-0), 0], [valueFloat(-(2 ** 31)), -(2 ** 31)],
			[valueFloat(0.75), null], [valueFloat(-1.75), null], [valueFloat(2 ** 31), null],
			[valueFloat(2 ** 32), null], [valueFloatBits(1), null], [valueFloatBits(0xffa12345), null],
			[valueFloat(Infinity), null], [valueFloat(-Infinity), null],
		] as const) {
			const { cpu } = createTestSystemCpu(image, backend);
			const pc = cpu.readFramePc(0);
			const registers = cpu.rootThread.currentFrame!.registers;
			registers.setInteger(0, 91); registers.set(1, input); registers.setInteger(2, 0);
			cpu.runUntilDepth(0, 1);
			if (expected === null) {
				assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
				assert.equal(cpu.readEpcWord(), pc);
				assert.equal(cpu.readFrameRegister(0, 0), valueInteger(91));
			} else {
				assert.equal(cpu.readCauseWord(), 0);
				assert.equal(cpu.readFrameRegister(0, 0), valueInteger(expected));
			}
		}
	}
});

test('zero-count LOADNIL writes no slot', () => {
	const image = returnImage(instructionAD(Bc.LOADNIL, 6, 0));
	const { cpu } = createTestSystemCpu(image);
	const window = cpu.getFrameRegisterCount(0);
	const registers = cpu.rootThread.currentFrame!.registers;
	for (let i = 0; i < window; ++i) registers.setInteger(i, 100 + i);
	cpu.runUntilDepth(0, 1);
	for (let i = 0; i < window; ++i) assert.equal(cpu.readFrameRegister(0, i), valueInteger(100 + i));
});

test('KSMI signed immediates retain their complete range', () => {
	for (const instrumented of [false, true]) for (const immediate of [MIN_INSTRUCTION_SD, MIN_INSTRUCTION_SD + 1, -1, 0, 1, MAX_INSTRUCTION_SD]) {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeASD(text, 0, Bc.KSMI, 0, immediate);
		writeAD(text, 1, Bc.RET, 0, 2);
		const { cpu } = createTestSystemCpu(linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2 }] }, RAM_CODE_FIXTURE_BYTES));
		if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const pc = cpu.readFramePc(0);
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
		assert.equal(cpu.readFrameRegister(0, 0), valueInteger(immediate));
		assert.equal(cpu.readFramePc(0), pc + INSTRUCTION_BYTES);
		assert.equal(cpu.lastPc, pc);
		assert.equal(cpu.runUntilDepth(0, 2), RunResult.Halted);
		const values: Value[] = [];
		cpu.readCompletionValues(values);
		assert.deepEqual(values, [valueInteger(immediate)]);
	}
});

test('return ranges preserve shifted source slots when growing the caller stack', () => {
	for (const instrumented of [false, true]) for (const openReturn of [false, true]) {
		for (const produced of [0, 1, 3, 61]) for (const requested of [0, 1, 4, 48]) {
			const text = new Uint8Array(5 * INSTRUCTION_BYTES);
			writeAD(text, 0, Bc.CLOSURE, 2, 0);
			writeABC(text, 1, Bc.CALL, 2, 1, requested === 0 ? 0 : requested + 1);
			writeAD(text, 2, Bc.HALT, 0, 0);
			writeAJ(text, 3, Bc.JMP, 0, -2);
			writeAD(text, 4, Bc.RET, 5, openReturn ? 0 : produced + 1);
			const { cpu } = createTestSystemCpu(linkRawTestSystemBlua32({ text,
				functions: [{ firstWord: 0, wordCount: 4, maxStack: 3 },
					{ firstWord: 4, wordCount: 1, maxStack: 5 + Math.max(produced, 1) }],
				closureRelocations: [{ wordIndex: 0, functionIndex: 1 }],
			}, RAM_CODE_FIXTURE_BYTES));
			if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
			const table = cpu.createTable(0, 0);
			cpu.rootThread.currentFrame!.registers.setInteger(0, 91);
			cpu.rootThread.currentFrame!.registers.setTable(1, table);
			assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CLOSURE] + BASE_CYCLES[OpCode.CALL]), RunResult.Yielded);
			assert.equal(cpu.getFrameDepth(), 2);
			const callee = cpu.rootThread.currentFrame!;
			const samples: Value[] = [valueFloat(-0), valueNil(), valueBool(false), valueString(cpu.stringPool.intern('result')), valueTable(table)];
			for (let i = 0; i < produced; ++i) callee.registers.set(5 + i, samples[i % 5]);
			callee.top = 5 + produced;
			assert.equal(cpu.runUntilDepth(1, 2), RunResult.Halted);
			assert.equal(cpu.getFrameDepth(), 1);
			const targetCount = requested === 0 ? produced : requested;
			// Only an open request (C=0) is a MULTRES producer.
			if (requested === 0) assert.equal(cpu.rootThread.currentFrame!.top, 2 + targetCount);
			assert.equal(cpu.readFrameRegister(0, 0), valueInteger(91));
			assert.equal(cpu.readFrameRegister(0, 1), valueTable(table));
			for (let i = 0; i < targetCount; ++i) assert.equal(publishedValue(cpu.readFrameRegister(0, 2 + i)), i < produced ? samples[i % 5] : valueNil());
			const caller = cpu.rootThread.currentFrame!;
			assert.equal(cpu.rootThread.stackTop, caller.stackBase + caller.registers.capacity());
		}
	}
});

test('builtin-owned result ranges survive destination growth with an exact open count', () => {
	for (const instrumented of [false, true]) for (const requested of [0, 1, 4, 48]) for (const kind of [0, 1, 2]) {
		const text = new Uint8Array(3 * INSTRUCTION_BYTES);
		writeABC(text, 0, Bc.CALL, 2, kind === 0 ? 2 : 3, requested === 0 ? 0 : requested + 1);
		writeAD(text, 1, Bc.HALT, 0, 0);
		writeAJ(text, 2, Bc.JMP, 0, -2);
		const { cpu } = createTestSystemCpu(linkRawTestSystemBlua32({ text,
			functions: [{ firstWord: 0, wordCount: 3, maxStack: 5 }],
		}, RAM_CODE_FIXTURE_BYTES));
		if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const table = cpu.createTable(1, 0);
		const result = valueString(cpu.stringPool.intern('result'));
		if (kind === 2) cpu.gc.tables.setInteger(table, 1, result);
		const registers = cpu.rootThread.currentFrame!.registers;
		registers.setInteger(0, 91); registers.setBoolean(1, true);
		registers.setBuiltinFunction(2, kind === 0 ? BuiltinFunctionId.Select : BuiltinFunctionId.Next);
		registers.set(3, kind === 0 ? valueInteger(1) : valueTable(table));
		registers.setNil(4);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		assert.equal(cpu.readCauseWord(), 0);
		const targetCount = requested === 0 ? kind : requested;
		// Only an open request (C=0) is a MULTRES producer.
		if (requested === 0) assert.equal(cpu.rootThread.currentFrame!.top, 2 + targetCount);
		assert.equal(cpu.readFrameRegister(0, 0), valueInteger(91));
		assert.equal(valueTag(cpu.readFrameRegister(0, 1)), ValueTag.True);
		for (let i = 0; i < targetCount; ++i) assert.equal(publishedValue(cpu.readFrameRegister(0, 2 + i)), kind === 2 && i < 2 ? (i === 0 ? valueInteger(1) : result) : valueNil());
	}
});

test('an observation edge waits for the instruction', () => {
	for (const instrumented of [false, true]) {
		const text = new Uint8Array(6 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.MOV, 6, 7);
		writeAD(text, 1, Bc.KSMI, 6, 0);
		writeAD(text, 2, Bc.RET, 0, 1);
		writeAD(text, 3, Bc.KSMI, 0, 1);
		writeAD(text, 4, Bc.HALT, 0, 0);
		writeAJ(text, 5, Bc.JMP, 0, -2);
		const image = linkRawTestSystemBlua32({ text,
			functions: [{ firstWord: 0, wordCount: 3, maxStack: 8 }, { firstWord: 3, wordCount: 3 }],
			irqFunctionIndex: 1, exceptionFunctionIndex: 1,
		}, RAM_CODE_FIXTURE_BYTES);
		const memory = new Memory({ systemRom: image.romBytes, cartridgeSlots: cartridgeSlots() }, PSX_MACHINE_SPEC.ramBytes);
		const irq = new IrqController(memory), cpu = new CPU(memory, irq, new ExecutionAddressSpace(memory));
		cpu.reset();
		cpu.rootThread.currentFrame!.registers.setInteger(6, 0);
		cpu.rootThread.currentFrame!.registers.setInteger(7, 99);
		const pc = cpu.readFramePc(0);
		let edges = 0;
		cpu.setInstructionObserver({ points: [new Set([pc]), new Set(), new Set()],
			observe: () => { edges += 1; irq.raise(IRQ_GPU); } });
		memory.writeMappedU32LE(IO_IRQ_MASK, IRQ_GPU);
		if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.KSMI]), RunResult.Yielded);
		assert.equal(edges, 1);
		assert.equal(cpu.activeThread.frameDepth, 2);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_IRQ);
		assert.equal(cpu.readEpcWord(), pc + INSTRUCTION_BYTES);
		assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.getInteger(6), 99);
		assert.equal(cpu.activeThread.currentFrame!.registers.getInteger(0), 1);
	}
});

const RAM_RECORD = DYNAMIC_RAM_BASE + 0x100;

test('RAM function code crosses pages and observes code writes between guest grants', () => {
	for (const instrumented of [false, true]) {
		const text = new Uint8Array(INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.RET, 0, 2);
		const image = linkRawTestSystemBlua32({ text,
			functions: [{ firstWord: 0, wordCount: 1, maxStack: 3 }] }, RAM_CODE_FIXTURE_BYTES);
		const { cpu, memory } = createTestSystemCpu(image);
		if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const code = new Uint8Array(4 * INSTRUCTION_BYTES);
		writeAD(code, 0, Bc.KSMI, 0, 1);
		writeASD(code, 1, Bc.KSMI, 1, 66);
		writeAD(code, 2, Bc.KSMI, 2, 1);
		writeAJ(code, 3, Bc.JMP, 0, -4);
		const pc = DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE - 2 * INSTRUCTION_BYTES;
		writeRamFunction(memory, RAM_RECORD, pc, code, { maxStack: 3 });
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, RAM_RECORD, pc);
		for (const phase of [0, 1, 2]) {
			if (phase === 1) {
				writeASD(code, 1, Bc.KSMI, 1, 79);
				memory.writeBytes(pc + INSTRUCTION_BYTES, code.subarray(INSTRUCTION_BYTES, 2 * INSTRUCTION_BYTES));
			} else if (phase === 2) {
				writeASD(code, 0, Bc.KSMI, 0, -1);
				memory.writeBytes(pc, code.subarray(0, INSTRUCTION_BYTES));
			}
			assert.equal(cpu.runUntilDepth(0, 3 * BC_CYCLES[Bc.KSMI] + BC_CYCLES[Bc.JMP]), RunResult.Yielded);
			assert.equal(cpu.instructionBudgetRemaining, 0);
			assert.equal(cpu.readCauseWord(), 0);
			assert.equal(cpu.readFramePc(0), pc);
			assert.equal(cpu.lastPc, pc + 3 * INSTRUCTION_BYTES);
			assert.equal(cpu.readFrameRegister(0, 0), valueInteger(phase === 2 ? -1 : 1));
			assert.equal(cpu.readFrameRegister(0, 1), valueInteger(phase === 0 ? 66 : 79));
			assert.equal(cpu.readFrameRegister(0, 2), valueInteger(1));
		}
	}
});

test('rewriting a cached instruction replaces its cycle charge in normal, observed and instrumented execution', () => {
	for (const instrumented of [false, true]) for (const observed of [false, true]) {
		const text = new Uint8Array(INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.RET, 0, 2);
		const image = linkRawTestSystemBlua32({ text,
			functions: [{ firstWord: 0, wordCount: 1, maxStack: 2 }] }, RAM_CODE_FIXTURE_BYTES);
		const { cpu, memory } = createTestSystemCpu(image);
		if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const pc = DYNAMIC_RAM_BASE + 0x4000;
		const destination = pc + 0x100;
		const code = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeAJ(code, 1, Bc.JMP, 0, -2);
		writeRamFunction(memory, RAM_RECORD, pc, code, { maxStack: 2 });
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, RAM_RECORD, pc);
		cpu.rootThread.currentFrame!.registers.setInteger(1, destination);
		let observations = 0;
		if (observed) cpu.setInstructionObserver({
			points: [new Set([pc]), new Set(), new Set()],
			observe: () => { observations += 1; },
		});
		for (const word of [instructionAD(Bc.KSMI, 0, 1), instructionABC(Bc.STU32, 0, 1, 0), instructionAD(Bc.KSMI, 0, 0)]) {
			writeInstructionWord(code, 0, word);
			memory.writeBytes(pc, code.subarray(0, INSTRUCTION_BYTES));
			cpu.rootThread.currentFrame!.pc = pc;
			assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
			assert.equal(cpu.instructionBudgetRemaining, 1 - BC_CYCLES[instructionOp(word)]);
			assert.equal(cpu.readFramePc(0), pc + INSTRUCTION_BYTES);
			assert.equal(cpu.lastPc, pc);
		}
		assert.equal(memory.readMappedU32LE(destination), 1);
		assert.equal(observations, observed ? 3 : 0);
	}
});

test('partial code writes retain unrelated decoded starts and the page watch', () => {
	for (const instrumented of [false, true]) {
		const text = new Uint8Array(INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.RET, 0, 2);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 1, maxStack: 2 }] }, RAM_CODE_FIXTURE_BYTES);
		const { cpu, memory } = createTestSystemCpu(image);
		if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const code = new Uint8Array(10 * INSTRUCTION_BYTES);
		for (let word = 0; word < 10; word++) writeAD(code, word, Bc.MOV, 0, 0);
		writeAD(code, 0, Bc.KSMI, 0, 1);
		writeAD(code, 8, Bc.KSMI, 1, 1);
		writeAJ(code, 9, Bc.JMP, 0, -10);
		const pc = DYNAMIC_RAM_BASE + 0x5000;
		writeRamFunction(memory, RAM_RECORD, pc, code, { maxStack: 2 });
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, RAM_RECORD, pc);
		assert.equal(cpu.runUntilDepth(0, 9 * BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP]), RunResult.Yielded);
		assert.equal(cpu.readFramePc(0), pc);
		const prepared = cpu.rootThread.currentFrame!.code!;
		const refreshing = (word: number) => (prepared.words[word] & 0xff) === DispatchOp.Refresh;
		assert.equal(refreshing(0), false);
		assert.equal(refreshing(8), false);
		writeAD(code, 0, Bc.KSMI, 0, 0);
		memory.writeMappedU8(pc + 2, code[2]);
		assert.equal(refreshing(0), true);
		assert.equal(refreshing(8), false, 'unrelated prepared word remains usable');
		writeAD(code, 8, Bc.KBOOL, 1, 0);
		memory.writeMappedU8(pc + 8 * INSTRUCTION_BYTES, code[8 * INSTRUCTION_BYTES]);
		assert.equal(refreshing(8), true, 'a write before preparation remains watched');
		memory.writeMappedU16LE(pc + 8 * INSTRUCTION_BYTES + 2, readLE16(code, 8 * INSTRUCTION_BYTES + 2));
		assert.equal(refreshing(4), false);
		assert.equal(cpu.runUntilDepth(0, 9 * BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP]), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFrameRegister(0, 0), valueInteger(0));
		assert.equal(valueTag(cpu.readFrameRegister(0, 1)), ValueTag.False);
	}
});

test('rewriting the second word of a fused pair across a page invalidates the fusion', () => {
	for (const instrumented of [false, true]) {
		const text = new Uint8Array(INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.RET, 0, 2);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 1, maxStack: 5 }] }, RAM_CODE_FIXTURE_BYTES);
		const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const code = new Uint8Array(3 * INSTRUCTION_BYTES);
		writeABC(code, 0, Bc.ADDVV, 3, 0, 1);
		writeABC(code, 1, Bc.SHLVV, 4, 3, 2);
		writeAJ(code, 2, Bc.JMP, 0, -3);
		const pc = DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE - INSTRUCTION_BYTES;
		writeRamFunction(memory, RAM_RECORD, pc, code, { maxStack: 5 });
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, RAM_RECORD, pc);
		const frame = cpu.rootThread.currentFrame!;
		frame.registers.setInteger(0, 2);
		frame.registers.setInteger(1, 3);
		frame.registers.setInteger(2, 1);
		assert.equal(cpu.runUntilDepth(0, 2 * (BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.SHL] + BASE_CYCLES[OpCode.JMP])), RunResult.Yielded);
		assert.equal(cpu.readFrameRegister(0, 4), valueInteger(10));
		if (!instrumented) assert.equal(frame.code!.words[0] & 0xff, DispatchOp.FusedAddShl);
		writeABC(code, 1, Bc.BXORVV, 4, 3, 2);
		memory.writeMappedU8(pc + INSTRUCTION_BYTES, code[INSTRUCTION_BYTES]);
		assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.BXOR] + BASE_CYCLES[OpCode.JMP]), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFrameRegister(0, 4), valueInteger(4));
	}
});

test('closure call and return preserve grants, depth, register bases and call-side observer IRQs', () => {
	for (const instrumented of [false, true]) for (const edgeKind of [0, 2, 4, 5]) {
		const text = new Uint8Array(9 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.CLOSURE, 3, 0);
		writeABC(text, 1, Bc.CALL, 3, 1, 2);
		writeAD(text, 2, Bc.KSMI, 2, 1);
		writeAD(text, 3, Bc.RET, 3, 2);
		writeAD(text, 4, Bc.KSMI, 0, 1);
		writeAD(text, 5, Bc.RET, 0, 2);
		writeAD(text, 6, Bc.KSMI, 0, 1);
		writeAD(text, 7, Bc.HALT, 0, 0);
		writeAJ(text, 8, Bc.JMP, 0, -2);
		const image = linkRawTestSystemBlua32({ text,
			functions: [{ firstWord: 0, wordCount: 4, maxStack: 4 },
				{ firstWord: 4, wordCount: 2 }, { firstWord: 6, wordCount: 3 }],
			closureRelocations: [{ wordIndex: 0, functionIndex: 1 }], irqFunctionIndex: 2, exceptionFunctionIndex: 2 }, RAM_CODE_FIXTURE_BYTES);
		const memory = new Memory({ systemRom: image.romBytes, cartridgeSlots: cartridgeSlots() }, PSX_MACHINE_SPEC.ramBytes);
		const irq = new IrqController(memory), cpu = new CPU(memory, irq, new ExecutionAddressSpace(memory));
		cpu.reset();
		const calleePc = image.image.functions[1].codeAddress;
		let edges = 0;
		if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		cpu.rootThread.currentFrame!.registers.setInteger(2, 99);
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
		const callPc = cpu.readFramePc(0);
		if (edgeKind === 4 || edgeKind === 5) {
			if (edgeKind === 5) assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CALL] + BASE_CYCLES[OpCode.KSMI]), RunResult.Yielded);
			const state = cpu.captureRuntimeState();
			state.haltedUntilIrqFrameDepth = edgeKind === 4 ? 2 : 1;
			state.haltedUntilIrqThreadAddress = state.activeThreadAddress;
			cpu.restoreRuntimeState(state);
			assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[edgeKind === 4 ? OpCode.CALL : OpCode.RET] + 1), RunResult.Halted);
			assert.equal(cpu.instructionBudgetRemaining, 1);
			assert.equal(cpu.readFrameRegister(0, 2), valueInteger(99));
			if (edgeKind === 4) assert.equal(cpu.activeThread.currentFrame!.registers.getTag(0), ValueTag.Nil);
			continue;
		}
		if (edgeKind === 2) cpu.setInstructionObserver({ points: [new Set([callPc]), new Set(), new Set()],
			observe: () => { edges += 1; irq.raise(IRQ_GPU); } });
		memory.writeMappedU32LE(IO_IRQ_MASK, IRQ_GPU);
		assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CALL] + BASE_CYCLES[OpCode.KSMI]), RunResult.Yielded);
		if (edgeKind === 2) {
			assert.equal(edges, 1);
			assert.equal(cpu.activeThread.frameDepth, 3);
			assert.equal(cpu.readCauseWord(), CPU_CAUSE_IRQ);
			assert.equal(cpu.readEpcWord(), calleePc);
			assert.equal(frameOnStack(cpu, cpu.activeThread, 1).registers.getTag(0), ValueTag.Nil);
			assert.equal(cpu.activeThread.currentFrame!.registers.getInteger(0), 1);
			continue;
		}
		assert.equal(cpu.activeThread.frameDepth, 2);
		assert.equal(cpu.readFramePc(1), calleePc + INSTRUCTION_BYTES);
		assert.equal(cpu.runUntilDepth(1, 20), RunResult.Halted);
		assert.equal(cpu.instructionBudgetRemaining, 20 - BASE_CYCLES[OpCode.RET]);
		assert.equal(cpu.readFrameRegister(0, 3), valueInteger(1));
		assert.equal(cpu.readFrameRegister(0, 2), valueInteger(99));
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
		assert.equal(cpu.readFrameRegister(0, 2), valueInteger(1));
	}
});

test('unassigned opcodes raise a reserved-instruction exception without a tariff', () => {
	for (const op of [BC_COUNT, 0xff]) {
		for (const instrumented of [false, true]) {
			const text = new Uint8Array(2 * INSTRUCTION_BYTES);
			writeInstructionWord(text, 0, instructionAD(op, 0, 0));
			writeAD(text, 1, Bc.RET, 0, 0);
			const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 1 }, { firstWord: 1, wordCount: 1 }], exceptionFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
			const { cpu, memory } = createTestSystemCpu(image);
			const pc = cpu.readFramePc(0);
			let observations = 0;
			cpu.setInstructionObserver({ points: [new Set([pc]), new Set(), new Set()], observe: () => { observations += 1; } });
			if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
			const busSequence = memory.readBusFaultSequence();
			assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
			assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
			assert.equal(cpu.readEpcWord(), pc);
			// The reserved word has no tariff; the handler's RET is the grant's only charge.
			assert.equal(cpu.instructionBudgetRemaining, 1 - BC_CYCLES[Bc.RET]);
			assert.equal(memory.readBusFaultSequence(), busSequence);
			assert.equal(observations, 1);
		}
	}
});

test('zero-maxStack calls produce true zero results and only requested padding is nil', () => {
	const text = new Uint8Array(8 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, 0, 0);
	writeABC(text, 1, Bc.CALL, 0, 1, 0);
	writeAD(text, 2, Bc.CLOSURE, 0, 0);
	writeABC(text, 3, Bc.CALL, 0, 1, 2);
	writeAD(text, 4, Bc.RET, 0, 2);
	writeAD(text, 5, Bc.KSMI, 0, 1);
	writeAD(text, 6, Bc.RET, 0, 0);
	writeAD(text, 7, Bc.RET, 0, 1);
	const image = linkRawTestSystemBlua32({
		text,
		functions: [{ firstWord: 0, wordCount: 5 }, { firstWord: 5, wordCount: 2 }, { firstWord: 7, wordCount: 1, maxStack: 0 }],
		closureRelocations: [{ wordIndex: 0, functionIndex: 1 }, { wordIndex: 2, functionIndex: 2 }],
	}, RAM_CODE_FIXTURE_BYTES);
	const { cpu } = createTestSystemCpu(image);
	assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted);
	const results: Value[] = [];
	cpu.readCompletionValues(results);
	assert.deepEqual(results.map(publishedValue), [valueNil()]);
	// The entry's control slots and frame slot come first; register 0 is the slot above them.
	cpu.rootThread.stackRegisters.setInteger(FRAME_DETACHED_SLOTS + 1, 91);
	cpu.beginCompletionCallInExecutionDomain(-1, image.symbols.functionAddresses[2]);
	assert.equal(cpu.readFrameRegister(0, 0), valueInteger(91), 'scratch storage is not cleared at activation');
	assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted);
	cpu.readCompletionValues(results);
	assert.deepEqual(results, []);
});

test('halt and blocked states retain a concurrent yield request in both dispatch modes', () => {
	for (const instrumented of [false, true]) {
		for (const latch of ['hardHalted', 'memoryWriteBlocked', 'halt'] as const) {
			const { cpu } = createTestSystemCpu(returnImage());
			if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
			if (latch === 'halt') cpu.haltUntilIrq();
			else {
				const state = cpu.captureRuntimeState();
				state[latch] = true;
				cpu.restoreRuntimeState(state);
			}
			cpu.requestYield();
			assert.equal(cpu.runUntilDepth(0, 1), RunResult.Halted);
			assert.equal(cpu.captureRuntimeState().yieldRequested, true);
		}
	}
});

test('image String records preserve BOM bytes, NUL, and all validated-length byte sequences', () => {
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.LOADK, 0, 0);
	writeAD(text, 1, Bc.RET, 0, 2);
	for (const sequence of [[0xef, 0xbb, 0xbf, 0x41], [0x00], [0xc0, 0x80], [0xed, 0xa0, 0x80],
		[0xf4, 0x90, 0x80, 0x80], [0xe2, 0x82], [0x80], [0xe2, 0x28, 0xa1]]) {
		const bytes = String.fromCharCode(...sequence);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2 }], constants: [bytes] }, RAM_CODE_FIXTURE_BYTES);
		const { cpu } = createTestSystemCpu(image);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		const results: Value[] = [];
		cpu.readCompletionValues(results);
		assert.ok(valueIsString(results[0]));
		assert.equal(cpu.stringPool.bytes(asStringId(results[0])), bytes);
	}
});

test('cartridge image address addition wraps at the boot-address boundary', () => {
	const text = new Uint8Array(INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.RET, 0, 0);
	const source = { text, functions: [{ firstWord: 0, wordCount: 1 }] };
	const pair = linkRawTestBlua32Pair(source, source, RAM_CODE_FIXTURE_BYTES);
	writeLE32(pair.cartRomBytes, BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET, 0xfffffff0);
	const { executionAddressSpace } = createTestBlua32PairCpu(pair);
	assert.equal(executionAddressSpace.resolveDomain(0)!.imageAddress, 0x0ffffff0);
});
