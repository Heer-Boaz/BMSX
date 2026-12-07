import { frameOnStack } from '../helpers/frame_view';
import { FRAME_DETACHED_SLOTS } from '../../machine/ts/machine/cpu/call_state';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPublishedCpuState, runFixedOffer, runFixtureSchedule, preparedCodes, compiledEntryInImage } from '../helpers/cpu_execution';
import { CpuExecutionBackend, CompiledBlockExit } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { ValueTag, valueBool, valueFloatBits, valueInteger, valueString, type Value } from '../../machine/ts/machine/cpu/value';
import { writeLE32 } from '../../machine/ts/common/endian';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import {
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET,
	BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET,
} from '../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { LUA_FAULT_REASON_CALL_NON_FUNCTION, LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_OUT_OF_MEMORY } from '../../machine/ts/spec/blua32/cop0';
import { DYNAMIC_RAM_BASE, SYSTEM_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ, writeRamFunction, installRamFunction, TEST_RAM_FUNCTION, linkRamFunctionHostImage } from '../helpers/blua32';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
for (const open of [false, true]) {
	test(`compiled calls into a RAM function: open counts ${open}`, () => {
		const record = DYNAMIC_RAM_BASE + 0x1800, calleeCode = DYNAMIC_RAM_BASE + 0x1000;
		const text = new Uint8Array(8 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.CLOSURE, 0, 0);
		writeAD(text, 1, Bc.MOV, 4, 0);
		writeAD(text, 2, Bc.LOADK, 5, 0);
		writeAD(text, 3, Bc.LOADK, 6, 1);
		// The open variant requests all results (C=0): the CALL is a MULTRES
		// producer. Its arguments stay fixed: an open-argument CALL (B=0) is only
		// well formed after an open producer, never after ordinary stores.
		writeABC(text, 4, Bc.CALL, 4, 3, open ? 0 : 3);
		writeABC(text, 5, Bc.ADDVV, 3, 4, 5);
		writeAD(text, 6, Bc.HALT, 0, 0);
		writeAJ(text, 7, Bc.JMP, 0, -2);
		const callee = new Uint8Array(3 * INSTRUCTION_BYTES);
		writeABC(callee, 0, Bc.ADDVV, 2, 0, 1);
		writeAD(callee, 1, Bc.MOV, 3, 0);
		writeAD(callee, 2, Bc.RET, 2, 3);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 8, maxStack: 8 }],
			constants: [integerConstant(3), integerConstant(4)], closureRelocations: [{ wordIndex: 0, functionAddress: record }] }, RAM_CODE_FIXTURE_BYTES);
		const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
		// Supplied fixed arguments already occupy the callee window: no placement surcharge.
		const callEntryCycles = BASE_CYCLES[OpCode.MOV] + 2 * BASE_CYCLES[OpCode.LOADK] + BASE_CYCLES[OpCode.CALL];
		for (const { memory } of machines) writeRamFunction(memory, record, calleeCode, callee, { numParams: 2, maxStack: 8 });
		const entry = image.image.functions[0].codeAddress + INSTRUCTION_BYTES;
		for (const { cpu } of machines) for (let visit = 0; visit < 24; ++visit) {
			cpu.clearHaltUntilIrq();
			if (visit > 0) cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry - INSTRUCTION_BYTES);
			assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
			assert.equal(cpu.readFrameRegister(0, 3), valueInteger(10));
			if (open) assert.equal(cpu.rootThread.currentFrame!.top, 6, 'the open CALL publishes its result count as MULTRES');
		}
		const frame = machines[0].cpu.rootThread.currentFrame!;
		const blocks = preparedCodes(frame.executionImage).flatMap(page => page.compiledBlocks?.entries.filter(block => block !== null) ?? []);
		assert.ok(blocks.some(block => block!.terminal.exit === CompiledBlockExit.Call));
		assert.ok(blocks.some(block => block!.terminal.exit === CompiledBlockExit.Return), 'the callee itself is generated, not merely its caller');
		for (const grant of [1, 2, 3, 7, 32, 128]) {
			for (const { cpu } of machines) {
				cpu.clearHaltUntilIrq();
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
				assert.equal(runFixtureSchedule(cpu, [grant, 100]).result, RunResult.Halted);
				assert.equal(cpu.readFrameRegister(0, 4), valueInteger(7));
				assert.equal(cpu.readFrameRegister(0, 5), valueInteger(3));
				assert.equal(cpu.readFrameRegister(0, 3), valueInteger(10));
			}
			assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
		}
		for (const { cpu } of machines) {
			cpu.clearHaltUntilIrq();
			cpu.runUntilDepth(1, 100);
			cpu.rootThread.currentFrame!.registers.setInteger(3, 99);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
			assert.equal(cpu.runUntilDepth(0, callEntryCycles), RunResult.Yielded);
			assert.equal(cpu.getFrameDepth(), 2);
			assert.equal(cpu.rootThread.currentFrame!.pc, calleeCode, 'the setup grant ends at callee entry, before ADD');
			assert.equal(cpu.instructionBudgetRemaining, 0);
			assert.equal(cpu.runUntilDepth(1, 50), RunResult.Halted);
			assert.equal(cpu.instructionBudgetRemaining, 50 - BASE_CYCLES[OpCode.ADD] - BASE_CYCLES[OpCode.MOV] - BASE_CYCLES[OpCode.RET]);
			assert.equal(cpu.rootThread.currentFrame!.registers.get(3), valueInteger(99), 'a compiled RET must not execute a compiled caller beyond the requested depth');
		}
		assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
		for (const { cpu, memory } of machines) {
			const registers = cpu.rootThread.currentFrame!.registers;
			registers.setNil(0); registers.setNil(4);
			cpu.collectTrackedHeapBytes();
			const capacity = cpu.rootThread.stackRegisters.capacity();
			// Reuse a reclaimed RAM record, like the BIOS loader arena does.
			memory.writeMappedU32LE(record + BLUA32_FUNCTION_MAX_STACK_OFFSET, 200);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry - INSTRUCTION_BYTES);
			assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CLOSURE] + callEntryCycles), RunResult.Yielded);
			assert.ok(cpu.rootThread.stackRegisters.capacity() > capacity, 'a recycled prototype supplies its new stack extent');
			const closure = frameOnStack(cpu, cpu.rootThread, 0).registers.getClosure(0);
			const state = cpu.captureRuntimeState();
			cpu.restoreRuntimeState(state);
			const restored = cpu.rootThread.currentFrame!.closure!;
			assert.equal(restored, closure, 'the active frame retains its physical closure reference');
			assert.equal(cpu.captureClosureBinding(restored).functionAddress, record);
			assert.equal(cpu.captureClosureBinding(restored).maxStack, 200, 'the restored binding still supplies the published stack extent');
			assert.equal(cpu.runUntilDepth(1, 50), RunResult.Halted);
			assert.equal(cpu.rootThread.currentFrame!.registers.get(4), valueInteger(7));
		}
		assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
	});
}

test('CALL shares supplied argument slots without clearing them', () => {
	const text = new Uint8Array(8 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, 4, 0);
	writeAD(text, 1, Bc.MOV, 7, 4);
	writeABC(text, 2, Bc.CALL, 7, 2, 2);
	writeAD(text, 3, Bc.MOV, 3, 7);
	writeAJ(text, 4, Bc.JMP, 0, -4);
	writeAD(text, 5, Bc.MOV, 1, 0);
	writeAD(text, 6, Bc.RET, 1, 2);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 5, maxStack: 8 },
		{ firstWord: 5, wordCount: 2, numParams: 1, maxStack: 8 },
	], closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	runFixedOffer(machines[0].cpu, machines[1].cpu, 20000);
	runFixedOffer(machines[0].cpu, machines[1].cpu, 100, 1);
	const entry = image.image.functions[0].codeAddress + INSTRUCTION_BYTES;
	const calleeEntry = image.image.functions[1].codeAddress;
	const executionImage = machines[0].cpu.rootThread.currentFrame!.executionImage;
	for (const pc of [entry, calleeEntry]) assert.ok(compiledEntryInImage(executionImage, pc),
		'the caller and callee are both generated before exercising retained storage');
	for (const { cpu } of machines) {
		const thread = cpu.rootThread;
		const top = thread.currentFrame!.stackBase + 8;
		assert.equal(thread.currentFrame!.registers.capacity(), 8);
		assert.equal(thread.stackTop, top);
		assert.ok(thread.stackRegisters.capacity() >= 16, 'the argument address lies inside retained allocation, not outside its backing');
		// CALL R7,B=2 reads one argument from the slot above the caller's
		// window, which is also the next callee window. No frame expansion or
		// active-slot write occurs.
		thread.stackRegisters.setInteger(top, 63);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
	}
	runFixedOffer(machines[0].cpu, machines[1].cpu, 3);
	for (const { cpu } of machines) {
		assert.equal(cpu.getFrameDepth(), 2);
		assert.equal(cpu.rootThread.currentFrame!.pc, calleeEntry);
		assert.equal(cpu.rootThread.currentFrame!.stackBase, frameOnStack(cpu, cpu.rootThread, 0).stackBase + 8);
		assert.equal(cpu.rootThread.currentFrame!.registers.get(0), valueInteger(63),
			'activation keeps the supplied argument in its original slot');
	}
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
	runFixedOffer(machines[0].cpu, machines[1].cpu, 100, 1);
	for (const { cpu } of machines) assert.equal(cpu.rootThread.currentFrame!.registers.get(7), valueInteger(63),
		'the callee returns the original argument through the shared result window');
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
});

for (const { numParams, maxStack, argCount } of [
	{ numParams: 2, maxStack: 4, argCount: 1 },
	{ numParams: 4, maxStack: 4, argCount: 2 },
	{ numParams: 7, maxStack: 2, argCount: 1 },
	{ numParams: 7, maxStack: 2, argCount: 6 },
	{ numParams: 3, maxStack: 0, argCount: 1 },
	{ numParams: 0, maxStack: 0, argCount: 0 },
]) {
	test(`call initialization preserves raw values and declared extents: parameters ${numParams}, stack ${maxStack}, arguments ${argCount}`, () => {
		const text = new Uint8Array(9 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.CLOSURE, 0, 0);
		writeABC(text, 1, Bc.CALL, 0, 1, 0);
		writeAD(text, 2, Bc.CLOSURE, 0, 0);
		writeABC(text, 3, Bc.CALL, 0, argCount + 1, 0);
		writeAJ(text, 4, Bc.JMP, 0, -2);
		writeAD(text, 5, Bc.RET, numParams, 0);
		writeAD(text, 6, Bc.RET, 0, 0);
		const image = linkRawTestSystemBlua32({ text, functions: [
			{ firstWord: 0, wordCount: 5, maxStack: 8 },
			{ firstWord: 5, wordCount: 1, numParams, maxStack },
			{ firstWord: 6, wordCount: 1, maxStack: 32 },
		], closureRelocations: [
			{ wordIndex: 0, functionIndex: 2 },
			{ wordIndex: 2, functionIndex: 1 },
		] }, RAM_CODE_FIXTURE_BYTES);
		const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
		// The first guest call retains backing storage before the raw function
		// record with parameters beyond maxStack is ever entered.
		runFixedOffer(machines[0].cpu, machines[1].cpu, 20000);
		runFixedOffer(machines[0].cpu, machines[1].cpu, 100, 1);
		const entry = image.image.functions[0].codeAddress + 3 * INSTRUCTION_BYTES;
		const calleeEntry = image.image.functions[1].codeAddress;
		const executionImage = machines[0].cpu.rootThread.currentFrame!.executionImage;
		for (const pc of [entry, calleeEntry]) assert.ok(compiledEntryInImage(executionImage, pc),
			'the real caller and callee are generated before the initialization probe');
		for (const completion of [false, true]) {
			const retainedCapacities = machines.map(({ cpu }) => cpu.rootThread.stackRegisters.capacity());
			const argumentsByMachine = machines.map(({ cpu }) => {
				const thread = cpu.rootThread;
				const caller = thread.currentFrame!;
				const closure = caller.registers.getClosure(0);
				const closureValue = caller.registers.get(0);
				const args: Value[] = [valueFloatBits(0x80000000), valueFloatBits(0xffa12345), valueString(cpu.stringPool.intern('call-initialization')), valueBool(false), valueBool(true), closureValue].slice(0, argCount);
				assert.equal(thread.stackTop, caller.stackBase + 8);
				assert.equal(caller.registers.capacity(), 8);
				assert.ok(thread.stackRegisters.capacity() >= 32);
				for (let index = thread.stackTop; index < 32; ++index) thread.stackRegisters.set(index, closureValue);
				if (completion) cpu.beginCompletionCall(closure, args);
				else {
					for (let index = 0; index < args.length; ++index) caller.registers.set(index + 1, args[index]);
					cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
				}
				return args;
			});
			if (!completion) runFixedOffer(machines[0].cpu, machines[1].cpu, 2);
			for (const [machineIndex, { cpu }] of machines.entries()) {
				const thread = cpu.rootThread;
				const caller = frameOnStack(cpu, thread, 0);
				const callee = thread.currentFrame!;
				const capacity = Math.max(maxStack, numParams, 1);
				// A host entry reserves its control slots and frame slot at the old
				// top; a CALL's frame slot is its callee register.
				const base = caller.stackBase + (completion ? 9 + FRAME_DETACHED_SLOTS : 1);
				assert.equal(cpu.getFrameDepth(), 2);
				assert.equal(callee.pc, calleeEntry);
				assert.equal(callee.stackBase, base);
				assert.equal(callee.registers.capacity(), capacity);
				assert.equal(thread.stackTop, base + capacity, 'all formal parameters belong to the active rooted reservation');
				// A detached entry lies above its caller's whole extent; a CALL's
				// callee starts inside it and the caller's registers return with it.
				if (completion) assert.equal(caller.registers.capacity(), 8);
				assert.equal(thread.stackRegisters.capacity(), retainedCapacities[machineIndex]);
				for (let index = 0; index < argCount; ++index) assert.equal(callee.registers.get(index), argumentsByMachine[machineIndex][index],
					'argument movement preserves number identity, value tags and references');
				for (let index = argCount; index < numParams; ++index) {
					assert.equal(callee.registers.getTag(index), ValueTag.Nil, 'missing formals are nil');
				}
				cpu.collectTrackedHeapBytes();
				const state = cpu.captureRuntimeState();
				assert.equal(thread.stackTop, base + capacity);
				cpu.restoreRuntimeState(state);
				for (let index = 0; index < argCount; ++index) assert.equal(cpu.rootThread.currentFrame!.registers.get(index), argumentsByMachine[machineIndex][index]);
			}
			assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
			runFixedOffer(machines[0].cpu, machines[1].cpu, 100, 1);
		}
	});
}

test('CALL retains varargs below the relocated fixed-parameter window', () => {
	const text = new Uint8Array(7 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, 4, 0);
	writeAD(text, 1, Bc.MOV, 7, 4);
	writeABC(text, 2, Bc.CALL, 7, 4, 2);
	writeAJ(text, 3, Bc.JMP, 0, -3);
	writeAD(text, 4, Bc.VARARG, 1, 3);
	writeAD(text, 5, Bc.RET, 0, 4);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 4, maxStack: 8 },
		{ firstWord: 4, wordCount: 2, numParams: 1, maxStack: 4, isVararg: true },
	], closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	runFixedOffer(machines[0].cpu, machines[1].cpu, 20000);
	runFixedOffer(machines[0].cpu, machines[1].cpu, 100, 1);
	const entry = image.image.functions[0].codeAddress + INSTRUCTION_BYTES;
	const calleeEntry = image.image.functions[1].codeAddress;
	const executionImage = machines[0].cpu.rootThread.currentFrame!.executionImage;
	for (const pc of [entry, calleeEntry]) assert.ok(compiledEntryInImage(executionImage, pc),
		'the caller and callee are generated before the vararg alias probe');
	for (const { cpu } of machines) {
		const thread = cpu.rootThread;
		const top = thread.currentFrame!.stackBase + 8;
		assert.equal(thread.currentFrame!.registers.capacity(), 8);
		assert.equal(thread.stackTop, top);
		assert.ok(thread.stackRegisters.capacity() >= 16);
		thread.stackRegisters.setInteger(top, 71);
		thread.stackRegisters.setInteger(top + 1, 72);
		thread.stackRegisters.setInteger(top + 2, 73);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
	}
	runFixedOffer(machines[0].cpu, machines[1].cpu, 3);
	for (const { cpu } of machines) {
		const thread = cpu.rootThread;
		const callee = thread.currentFrame!;
		const first = frameOnStack(cpu, thread, 0).stackBase + 8;
		// Three supplied arguments, the variadic frame slot, then the window.
		assert.equal(callee.stackBase, first + 4);
		assert.equal(callee.registers.capacity(), 4);
		assert.equal(callee.registers.get(0), valueInteger(71));
		assert.equal(callee.varargBase, first + 1);
		assert.equal(callee.varargCount, 2);
		assert.equal(thread.stackRegisters.getTag(first), ValueTag.Nil, 'moved fixed parameters do not retain duplicate roots');
		assert.equal(thread.stackRegisters.get(first + 1), valueInteger(72));
		assert.equal(thread.stackRegisters.get(first + 2), valueInteger(73));
		assert.equal(callee.closureAddress, frameOnStack(cpu, thread, 0).registers.getPayload(7), 'the slot below a variadic window names its function');
		callee.registers.setInteger(0, 99);
		assert.equal(thread.stackRegisters.get(first + 2), valueInteger(73), 'working parameter writes cannot alter saved extras');
	}
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
	runFixedOffer(machines[0].cpu, machines[1].cpu, 100, 1);
	for (const { cpu } of machines) assert.equal(cpu.rootThread.currentFrame!.registers.get(7), valueInteger(99));
});

test('RET admits only the source values the receiver actually reads', () => {
	for (const selected of [1, 2]) {
		const text = new Uint8Array(8 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.CLOSURE, 0, 0);
		writeABC(text, 1, Bc.CALL, 0, 1, selected + 1);
		writeAD(text, 2, Bc.HALT, 0, 0);
		writeAJ(text, 3, Bc.JMP, 0, -2);
		writeAD(text, 4, Bc.KSMI, 0, 1);
		writeAD(text, 5, Bc.RET, 0, 3);
		writeAD(text, 6, Bc.HALT, 0, 0);
		writeAJ(text, 7, Bc.JMP, 0, -2);
		const image = linkRawTestSystemBlua32({ text, functions: [
			{ firstWord: 0, wordCount: 4, maxStack: 2 }, { firstWord: 4, wordCount: 2, maxStack: 1 }, { firstWord: 6, wordCount: 2 },
		], exceptionFunctionIndex: 2, closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
		for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
			const { cpu } = createTestSystemCpu(image, backend);
			const callCycles = BASE_CYCLES[OpCode.CLOSURE] + BASE_CYCLES[OpCode.CALL];
			assert.equal(cpu.runUntilDepth(0, callCycles), RunResult.Yielded);
			const caller = frameOnStack(cpu, cpu.rootThread, 0), callee = frameOnStack(cpu, cpu.rootThread, 1);
			const before = caller.registers.get(0);
			const grant = BASE_CYCLES[OpCode.KSMI] + 1;
			if (selected === 1) {
				assert.equal(cpu.runUntilDepth(1, grant), RunResult.Halted);
				assert.equal(caller.registers.get(0), valueInteger(1));
				assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.RET]);
			} else {
				assert.equal(cpu.runUntilDepth(1, grant), RunResult.Yielded);
				assert.equal(cpu.readEpcWord(), image.image.functions[1].codeAddress + INSTRUCTION_BYTES);
				assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
				assert.equal(caller.registers.get(0), before);
				assert.equal(callee.registers.get(0), valueInteger(1));
				assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.RET]);
			}
		}
	}
});

test('function records that exceed the physical stack or capture capacity fault before placement', () => {
	for (const captureCount of [false, true]) {
		const text = new Uint8Array(6 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.CLOSURE, 0, 0);
		writeABC(text, 1, Bc.CALL, 0, 1, 1);
		writeAJ(text, 2, Bc.JMP, 0, -3);
		writeAD(text, 3, Bc.HALT, 0, 0);
		writeAJ(text, 4, Bc.JMP, 0, -2);
		writeAD(text, 5, Bc.RET, 0, 1);
		const image = linkRawTestSystemBlua32({ text, functions: [
			{ firstWord: 0, wordCount: 3 }, { firstWord: 5, wordCount: 1 }, { firstWord: 3, wordCount: 2 },
		], exceptionFunctionIndex: 2, closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
		const field = captureCount ? BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET : BLUA32_FUNCTION_MAX_STACK_OFFSET;
		writeLE32(image.romBytes, image.symbols.functionAddresses[1] - SYSTEM_ROM_BASE + field, 0xffffffff);
		for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
			const { cpu } = createTestSystemCpu(image, backend);
			if (!captureCount) assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
			const caller = cpu.rootThread.currentFrame!;
			const value = caller.registers.get(0);
			assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
			assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress + (captureCount ? 0 : INSTRUCTION_BYTES));
			assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_OUT_OF_MEMORY);
			assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[captureCount ? OpCode.CLOSURE : OpCode.CALL]);
			assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.get(0), value);
			assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.capacity(), 1);
		}
	}
});

test('generated CALL/RET preserve full state and fault boundaries', () => {
	const callBody = 2;
	const calleeStart = callBody + 3;
	const text = new Uint8Array(9 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, 4, 0);
	writeAD(text, 1, Bc.MOV, 0, 4);
	writeABC(text, callBody, Bc.CALL, 0, 1, 2);
	writeAD(text, callBody + 1, Bc.MOV, 6, 0);
	writeAJ(text, callBody + 2, Bc.JMP, 0, -4);
	writeAD(text, calleeStart, Bc.KSMI, 0, 1);
	writeAD(text, calleeStart + 1, Bc.RET, 0, 2);
	writeAD(text, calleeStart + 2, Bc.HALT, 0, 0);
	writeAJ(text, calleeStart + 3, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: calleeStart, maxStack: 8 }, { firstWord: calleeStart, wordCount: 2 }, { firstWord: calleeStart + 2, wordCount: 2 },
	], exceptionFunctionIndex: 2, closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] }, RAM_CODE_FIXTURE_BYTES);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	assert.equal(runFixedOffer(js, ref, 10001), RunResult.Yielded);
	assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
	const executionImage = js.rootThread.currentFrame!.executionImage;
	const exits = new Set(preparedCodes(executionImage).flatMap(page => page.compiledBlocks?.entries.filter(block => block !== null).map(block => block!.terminal.exit) ?? []));
	assert.ok(exits.has(CompiledBlockExit.Call) && exits.has(CompiledBlockExit.Return), 'both sides of the call use generated exits');
	for (const cpu of [js, ref]) {
		cpu.runUntilDepth(1, 100);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
		assert.equal(cpu.getFrameDepth(), 1);
		assert.equal(cpu.runUntilDepth(0, 3), RunResult.Yielded);
		assert.equal(cpu.getFrameDepth(), 2);
		assert.equal(cpu.readFrameCallSitePc(1), image.image.functions[0].codeAddress + callBody * INSTRUCTION_BYTES);
		assert.equal(cpu.runUntilDepth(0, 5), RunResult.Yielded);
		assert.equal(cpu.getFrameDepth(), 1);
		cpu.rootThread.currentFrame!.registers.setInteger(4, 77);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_CALL_NON_FUNCTION);
		assert.equal(cpu.readEpcWord(), image.image.functions[0].codeAddress + callBody * INSTRUCTION_BYTES);
		assert.equal(cpu.readFrameRegister(0, 6), valueInteger(1));
	}
	assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
});

// RET reads its receiver from the word before the caller's Pc (LuaJIT's BC_RET reads the CALL at
// PC-4): a frame entered by a CALL stores none. Guest RAM code is writable, so the word in force at
// the return selects the receiver (C++ cpu_decoded_operand_test rewrittenCallWord).
test('RET delivers through the caller\'s current, verified CALL word', () => {
	const recordAddress = DYNAMIC_RAM_BASE + 0x1800, calleeCode = DYNAMIC_RAM_BASE + 0x2000;
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSUREREG, 4, 5);
	writeAD(text, 1, Bc.MOV, 0, 4);
	writeABC(text, 2, Bc.CALL, 0, 1, 2);
	writeAD(text, 3, Bc.HALT, 0, 0);
	writeAJ(text, 4, Bc.JMP, 0, -2);
	const callee = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeAD(callee, 0, Bc.KSMI, 0, 7);
	writeAD(callee, 1, Bc.KSMI, 1, 9);
	writeAD(callee, 2, Bc.RET, 0, 3);
	const image = linkRamFunctionHostImage();
	const states = [];
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu, memory } = createTestSystemCpu(image, backend);
		installRamFunction(memory, text, 5, { maxStack: 8 });
		writeRamFunction(memory, recordAddress, calleeCode, callee, { maxStack: 2 });
		const caller = cpu.rootThread.currentFrame!;
		caller.registers.setInteger(5, recordAddress);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CLOSURE] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.CALL]), RunResult.Yielded);
		assert.equal(cpu.getFrameDepth(), 2, 'the funded CALL enters its callee');
		const closure = cpu.readFrameRegister(0, 0);
		// Two results at register 2 instead of one at register 0.
		const replacement = new Uint8Array(INSTRUCTION_BYTES);
		writeABC(replacement, 0, Bc.CALL, 2, 1, 3);
		memory.writeBytes(DYNAMIC_RAM_BASE + 2 * INSTRUCTION_BYTES, replacement);
		assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted);
		assert.equal(cpu.getFrameDepth(), 1);
		assert.equal(cpu.readFrameRegister(0, 2), valueInteger(7));
		assert.equal(cpu.readFrameRegister(0, 3), valueInteger(9));
		assert.equal(cpu.readFrameRegister(0, 0), closure, 'the issued CALL\'s receiver is not kept');
		states.push(cpu.captureRuntimeState());
	}
	assertPublishedCpuState(states[1], states[0]);
});

for (const editReturn of [false, true]) test(`CALL keeps its bound record when the suspended caller's ${editReturn ? 'return address' : 'call instruction'} is rewritten`, () => {
	const recordAddress = DYNAMIC_RAM_BASE + 0x1800, calleeCode = DYNAMIC_RAM_BASE + 0x2000;
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSUREREG, 4, 5);
	writeAD(text, 1, Bc.MOV, 0, 4);
	writeABC(text, 2, Bc.CALL, 0, 1, 2);
	writeAD(text, 3, Bc.MOV, 3, 0);
	writeAJ(text, 4, Bc.JMP, 0, -4);
	const callee = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeAD(callee, 0, Bc.KSMI, 0, 1);
	writeAD(callee, 1, Bc.RET, 0, 2);
	const image = linkRamFunctionHostImage();
	const states = [];
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu, memory } = createTestSystemCpu(image, backend);
		installRamFunction(memory, text, 5, { maxStack: 8 });
		writeRamFunction(memory, recordAddress, calleeCode, callee);
		cpu.rootThread.currentFrame!.registers.setInteger(5, recordAddress);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE);
		const replacement = new Uint8Array(INSTRUCTION_BYTES);
		writeAD(replacement, 0, Bc.HALT, 0, 0);
		assert.equal(cpu.runUntilDepth(0, 10001), RunResult.Yielded);
		cpu.runUntilDepth(1, 100);
		const page = cpu.rootThread.currentFrame!.code!;
		if (backend === CpuExecutionBackend.JavaScript) assert.equal(page.compiledBlocks!.entries[1]!.terminal.exit, CompiledBlockExit.Call);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE + INSTRUCTION_BYTES);
		memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, calleeCode + INSTRUCTION_BYTES);
		memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, INSTRUCTION_BYTES);
		assert.equal(cpu.runUntilDepth(0, 3), RunResult.Yielded);
		assert.equal(cpu.getFrameDepth(), 2);
		const caller = frameOnStack(cpu, cpu.rootThread, 0), returnPc = DYNAMIC_RAM_BASE + 3 * INSTRUCTION_BYTES;
		assert.equal(cpu.readFramePc(0), returnPc);
		caller.registers.setInteger(3, 73);
		const edit = editReturn ? 3 : 2;
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(page.compiledBlocks!.entries[editReturn ? 3 : 1]);
		memory.writeBytes(DYNAMIC_RAM_BASE + edit * INSTRUCTION_BYTES, replacement);
		if (backend === CpuExecutionBackend.JavaScript) assert.equal(page.compiledBlocks!.entries[editReturn ? 3 : 1], null);
		if (!editReturn) cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE + INSTRUCTION_BYTES);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		assert.equal(cpu.getFrameDepth(), 1);
		assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE + (edit + 1) * INSTRUCTION_BYTES);
		assert.equal(cpu.readFrameRegister(0, 3), valueInteger(73), 'the obsolete MOV must not run');
		// RET reads its receiver from the word before the caller's Pc (LuaJIT BC_RET), not from
		// the CALL that was issued: the retargeted caller receives through CLOSUREREG's A and C.
		if (!editReturn) assert.equal(cpu.readFrameRegister(0, 4), valueInteger(1), 'a retargeted caller receives through the word before its new Pc');
		if (editReturn) assert.equal(cpu.readFrameRegister(0, 0), valueInteger(1), 'RET delivers its result before fetching the new instruction');
		const state = cpu.captureRuntimeState();
		const ram = memory.captureSaveState();
		memory.restoreSaveState(ram);
		cpu.restoreRuntimeState(state);
		assert.deepEqual(cpu.captureRuntimeState(), state);
		states.push(state);
	}
	assertPublishedCpuState(states[1], states[0]);
});
