import { publishedValue } from '../helpers/cpu_execution';
import { RamHistory } from '../../machine/ts/machine/runtime/history/ram_history';
import { integerConstant } from '../../toolchain/ts/lua/number';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valueTag, ValueTag, valueFloatBits, valueBool, valueBuiltinFunction, valueInteger, valueNil, valueString, type Value } from '../../machine/ts/machine/cpu/value';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { LUA_OUT_OF_MEMORY_SIGNAL } from '../../machine/ts/machine/cpu/errors';
import { FRAME_CONTROL_BYTES, FRAME_DETACHED_SLOTS, FRAME_SLOT_ENTRY_MULTRES, FRAME_LINK_SLOT_MASK, FRAME_LINK_SLOT_SHIFT, PROTECTED_CALL_BYTES, FrameField, ProtectedCallKind, ProtectedField, type CallFrame } from '../../machine/ts/machine/cpu/call_state';
import { THREAD_STACK_SLOT_BYTES, ThreadField } from '../../machine/ts/machine/cpu/thread_record';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_OUT_OF_MEMORY } from '../../machine/ts/spec/blua32/cop0';
import { INSTRUCTION_BYTES, MAX_FUNCTION_INSTRUCTIONS } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ, writeASD } from '../helpers/blua32';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
function callImage(maxStack: number, returns: number, base = 0, callerStack = 8) {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, base, 0);
	writeABC(text, 1, Bc.CALL, base, 1, returns === 0 ? 0 : returns + 1);
	writeAJ(text, 2, Bc.JMP, 0, -1);
	writeAD(text, 3, Bc.RET, 0, 2);
	writeAJ(text, 4, Bc.JMP, 0, -1);
	return linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 3, maxStack: callerStack },
		{ firstWord: 3, wordCount: 1, maxStack },
		{ firstWord: 4, wordCount: 1, maxStack: 8 },
	], exceptionFunctionIndex: 2,
	closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
}

test('thread growth resizes only the required storage lane', () => {
	const { cpu, memory } = createTestSystemCpu(callImage(8, 1));
	const thread = cpu.rootThread, frame = thread.currentFrame!;
	const location = (field: ThreadField) => memory.readRamRecordWord(thread.address + field);
	const oldFrameCapacity = location(ThreadField.FrameCapacity), oldFrames = location(ThreadField.FrameBlock);
	frame.registers.setInteger(0, 73);
	const pc = frame.pc;

	thread.resizeStack(64);
	const stack = location(ThreadField.StackBlock);
	assert.equal(location(ThreadField.StackCapacity), 64);
	assert.equal(location(ThreadField.FrameBlock), oldFrames);
	assert.equal(location(ThreadField.ProtectedBlock), 0);
	assert.equal(frame.registers.get(0), valueInteger(73));

	thread.reserveFrame(64);
	const frames = location(ThreadField.FrameBlock);
	assert.equal(location(ThreadField.FrameCapacity), 2 * oldFrameCapacity);
	assert.equal(location(ThreadField.StackBlock), stack);
	assert.equal(location(ThreadField.ProtectedBlock), 0);
	assert.equal(frame.pc, pc);

	const handler = valueBuiltinFunction(BuiltinFunctionId.PCall);
	thread.pushProtectedCall(ProtectedCallKind.PCall, false, 0, 3, handler);
	assert.equal(location(ThreadField.ProtectedCapacity), 1);
	thread.pushProtectedCall(ProtectedCallKind.PCall, true, 1, 6, handler);
	assert.equal(location(ThreadField.ProtectedCapacity), 2);
	assert.equal(location(ThreadField.FrameBlock), frames);
	assert.equal(location(ThreadField.StackBlock), stack);
	assert.equal(thread.protectedWord(0, ProtectedField.Wanted), 3);
	assert.equal(thread.protectedWord(1, ProtectedField.Wanted), 6);
	assert.equal(frame.registers.get(0), valueInteger(73));
});

test('Thread growth at its logical assist threshold admits only the new capacity', () => {
	const { cpu, memory } = createTestSystemCpu(callImage(8, 1));
	const thread = cpu.rootThread, frame = thread.currentFrame!, heap = cpu.luaHeap;
	const read = (field: ThreadField) => memory.readRamRecordWord(thread.address + field);
	const oldValueCount = read(ThreadField.StackCapacity), oldFrameCount = read(ThreadField.FrameCapacity);
	const pc = frame.pc;
	frame.registers.setInteger(0, 73); frame.top = 1;
	let target = heap.usedBytes() + (64 - oldValueCount) * THREAD_STACK_SLOT_BYTES + oldFrameCount * FRAME_CONTROL_BYTES;
	heap.setCollectionTarget(target);
	thread.reserveFrame(64);
	assert.equal(read(ThreadField.StackCapacity), 64);
	assert.equal(read(ThreadField.FrameCapacity), 2 * oldFrameCount);
	assert.equal(heap.usedBytes(), target);
	assert.equal(heap.collectionTarget(), target, 'only the combined increase affects the admission threshold');
	assert.equal(cpu.gc.active(), false);
	assert.equal(frame.pc, pc); assert.equal(frame.registers.get(0), valueInteger(73));

	const handler = valueBuiltinFunction(BuiltinFunctionId.PCall);
	heap.setCollectionTarget(target += PROTECTED_CALL_BYTES);
	thread.pushProtectedCall(ProtectedCallKind.PCall, false, 0, 3, handler);
	assert.equal(read(ThreadField.ProtectedCapacity), 1);
	heap.setCollectionTarget(target += PROTECTED_CALL_BYTES);
	thread.pushProtectedCall(ProtectedCallKind.PCall, true, 1, 6, handler);
	assert.equal(read(ThreadField.ProtectedCapacity), 2);
	assert.equal(thread.protectedWord(0, ProtectedField.Wanted), 3);
	assert.equal(thread.protectedWord(1, ProtectedField.Wanted), 6);
	assert.equal(heap.usedBytes(), target);
	assert.equal(heap.collectionTarget(), target);
	assert.equal(cpu.gc.active(), false);

	heap.setCollectionTarget(target += (128 - 64) * THREAD_STACK_SLOT_BYTES);
	thread.resizeStack(128);
	assert.equal(heap.usedBytes(), target);
	assert.equal(heap.collectionTarget(), target);
	assert.equal(cpu.gc.active(), false);
});

test('full collection trims all three Thread reservations with no replacement space', () => {
	const { cpu, memory } = createTestSystemCpu(callImage(8, 1));
	const thread = cpu.rootThread, arena = cpu.heapAllocator, frame = thread.currentFrame!;
	cpu.luaHeap.reserveThreadFrameStorage(thread.address, 64, 8, valueNil());
	thread.bindStack();
	for (let i = 0; i < 8; ++i) thread.pushProtectedCall(ProtectedCallKind.PCall, false, 2, 1, valueBuiltinFunction(BuiltinFunctionId.PCall));
	thread.protectedDepth = 1;
	frame.registers.setInteger(0, 73); frame.top = 1;
	const read = (field: ThreadField) => memory.readRamRecordWord(thread.address + field);
	const blocks = [ThreadField.StackBlock, ThreadField.FrameBlock, ThreadField.ProtectedBlock];
	const before = blocks.map(read), pc = frame.pc;
	while (arena.allocate(4088, true) !== 0) {}
	while (arena.allocate(4 * PROTECTED_CALL_BYTES, true) !== 0) {}
	const history = new RamHistory();
	history.start(memory);
	const initial = history.capture(memory, null), state = cpu.captureRuntimeState();
	cpu.collectTrackedHeapBytes();
	assert.deepEqual(blocks.map(read), before);
	assert.deepEqual([ThreadField.StackCapacity, ThreadField.FrameCapacity, ThreadField.ProtectedCapacity].map(read), [32, 4, 4]);
	assert.equal(frame.registers.get(0), valueInteger(73));
	assert.equal(frame.pc, pc); assert.equal(thread.protectedWord(0, ProtectedField.Base), 2);
	const regrow = () => {
		cpu.luaHeap.reserveThreadFrameStorage(thread.address, 0, 8, valueNil());
		thread.bindStack();
		for (let i = 1; i < 5; ++i) thread.pushProtectedCall(ProtectedCallKind.PCall, false, i, 1, valueBuiltinFunction(BuiltinFunctionId.PCall));
		assert.deepEqual(blocks.map(read), before);
		assert.equal(frame.pc, pc);
		assert.equal(thread.protectedWord(0, ProtectedField.Base), 2);
		assert.equal(thread.protectedWord(4, ProtectedField.Base), 4);
	};
	regrow();
	const expected = memory.captureSaveState().ram;
	const completed = history.capture(memory, initial);
	history.restore(memory, completed, initial);
	cpu.restoreRuntimeState(state);
	assert.deepEqual([ThreadField.StackCapacity, ThreadField.FrameCapacity, ThreadField.ProtectedCapacity].map(read), [64, 8, 8]);
	assert.equal(cpu.rootThread.currentFrame!.registers.get(0), valueInteger(73));
	cpu.collectTrackedHeapBytes();
	regrow();
	assert.equal(Buffer.compare(memory.captureSaveState().ram, expected), 0, 'rewind restores the tag plane and the allocator suffixes');
});

test('a stack grows when only its increment fits and rewinds to the old tag plane', () => {
	const { cpu, memory } = createTestSystemCpu(callImage(8, 1));
	const thread = cpu.rootThread, arena = cpu.heapAllocator;
	thread.resizeStack(1536);
	const base = memory.readRamRecordWord(thread.address + ThreadField.StackBlock);
	while (arena.allocate(4096, true) !== 0) {}
	thread.resizeStack(1024);
	assert.equal(arena.allocate(1536 * THREAD_STACK_SLOT_BYTES, true), 0);
	const raw = valueFloatBits(0xffa12345);
	thread.stackRegisters.set(1023, raw);
	const history = new RamHistory();
	history.start(memory);
	const before = history.capture(memory, null), state = cpu.captureRuntimeState();
	thread.resizeStack(1536);
	assert.equal(memory.readRamRecordWord(thread.address + ThreadField.StackBlock), base);
	assert.equal(thread.stackRegisters.get(1023), raw);
	assert.equal(valueTag(thread.stackRegisters.get(1024)), ValueTag.Nil);
	assert.equal(valueTag(thread.stackRegisters.get(1535)), ValueTag.Nil);
	const expected = memory.captureSaveState().ram;
	history.restore(memory, history.capture(memory, before), before);
	cpu.restoreRuntimeState(state);
	assert.equal(thread.stackRegisters.capacity(), 1024);
	assert.equal(thread.stackRegisters.get(1023), raw);
	thread.resizeStack(1536);
	assert.equal(Buffer.compare(memory.captureSaveState().ram, expected), 0);
});

test('second-lane physical failure does not publish either replacement or charge', () => {
	const { cpu, memory } = createTestSystemCpu(callImage(8, 1));
	const thread = cpu.rootThread, frame = thread.currentFrame!, arena = cpu.heapAllocator;
	const read = (field: ThreadField) => memory.readRamRecordWord(thread.address + field);
	frame.registers.setInteger(0, 73); frame.top = 1;
	cpu.collectTrackedHeapBytes();
	const fields = [ThreadField.StackBlock, ThreadField.FrameBlock, ThreadField.StackCapacity, ThreadField.FrameCapacity];
	const before = fields.map(read), used = cpu.luaHeap.usedBytes();
	const newValues = 128, valueBytes = newValues * THREAD_STACK_SLOT_BYTES;
	const frameBytes = 2 * before[3] * FRAME_CONTROL_BYTES;
	const spare = arena.allocate(frameBytes, true);
	assert.notEqual(spare, 0);
	assert.notEqual(arena.allocate(frameBytes, true), 0);
	while (arena.allocate(4088, true) !== 0) {}
	while (arena.allocate(frameBytes, true) !== 0) {}
	arena.free(spare);
	const available = arena.allocate(frameBytes, true);
	assert.notEqual(available, 0);
	assert.equal(arena.allocate(valueBytes, true), 0, 'after staging the controls no replacement stack fits');
	arena.free(available);
	const occupied = arena.occupiedBytes();
	assert.throws(() => thread.reserveFrame(newValues), error => error === LUA_OUT_OF_MEMORY_SIGNAL);
	assert.deepEqual(fields.map(read), before);
	assert.equal(frame.registers.get(0), valueInteger(73));
	assert.equal(cpu.luaHeap.usedBytes(), used);
	assert.equal(arena.occupiedBytes(), occupied, 'no destination survives the failed owner allocation');
});

test('reusing a frame view does not publish it before activation', () => {
	const { cpu } = createTestSystemCpu(callImage(8, 1));
	const thread = cpu.rootThread, frames: CallFrame[] = [];
	thread.leaveFrame();
	for (let index = 0; index < 8; ++index) {
		const frame = thread.acquireFrame();
		thread.reserveFrame(thread.stackRegisters.capacity());
		frame.initializeControl(0, 0);
		assert.equal(thread.frameDepth, index, 'preparation does not activate a frame');
		thread.enterFrame(frame); frames.push(frame);
		assert.equal(frame.previous, index === 0 ? null : frames[index - 1]);
	}
	while (thread.frameDepth > 1) thread.leaveFrame();
	const prepared = thread.acquireFrame();
	assert.equal(prepared, frames[1]);
	assert.equal(thread.frameIndex(prepared), -1, 'retained but inactive frames are not diagnostic stack entries');
	assert.equal(thread.currentFrame, frames[0]);
	assert.equal(prepared.controlOffset, frames[0].controlOffset + FRAME_CONTROL_BYTES);
	thread.enterFrame(prepared); prepared.enterProtected(3); thread.leaveFrame();
	assert.equal(thread.currentFrame, frames[0], 'the retired protected slot is not active');
	thread.leaveFrame();
	assert.equal(thread.frameDepth, 0); assert.equal(thread.currentFrame, null);
	assert.equal(thread.acquireFrame(), frames[0], 'an empty thread keeps its first prepared node');
});

for (const backend of [CpuExecutionBackend.Interpreter]) {
	test(`open RET uses the physical value frontier (${backend})`, () => {
		const text = new Uint8Array(INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.RET, 0, 0);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 1, maxStack: 3 }] });
		const { cpu } = createTestSystemCpu(image, backend);
		const frame = cpu.rootThread.currentFrame!;
		frame.registers.setInteger(0, 7);
		frame.registers.setInteger(1, 14);
		frame.registers.setInteger(2, 21);
		frame.top = 2;
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		const values: Value[] = [];
		cpu.readCompletionValues(values);
		assert.deepEqual(values, [valueInteger(7), valueInteger(14)]);
	});

	test(`only the protected target owns completion, including after snapshot restore (${backend})`, () => {
		const text = new Uint8Array(9 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.GETSGL, 0, 0);
		writeAD(text, 1, Bc.CLOSURE, 1, 0);
		writeABC(text, 2, Bc.CALL, 0, 2, 3);
		writeAD(text, 3, Bc.RET, 0, 3);
		writeAD(text, 4, Bc.CLOSURE, 0, 0);
		writeABC(text, 5, Bc.CALL, 0, 1, 2);
		writeAD(text, 6, Bc.RET, 0, 2);
		writeAD(text, 7, Bc.LOADK, 0, 0);
		writeAD(text, 8, Bc.RET, 0, 2);
		const image = linkRawTestSystemBlua32({ text, functions: [
			{ firstWord: 0, wordCount: 4, maxStack: 8 },
			{ firstWord: 4, wordCount: 3, maxStack: 8 },
			{ firstWord: 7, wordCount: 2, maxStack: 8 },
		], constants: [integerConstant(7)], systemGlobalNames: ['pcall'], closureRelocations: [
			{ wordIndex: 1, functionIndex: 1 },
			{ wordIndex: 4, functionIndex: 2 },
		] });
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.setSystemGlobalByKey(cpu.stringPool.intern('pcall'), valueBuiltinFunction(BuiltinFunctionId.PCall));
		for (let grant = 0; grant < 20 && cpu.getFrameDepth() !== 3; ++grant) cpu.runUntilDepth(0, 1);
		assert.equal(cpu.getFrameDepth(), 3);
		assert.equal(cpu.rootThread.protectedDepth, 1);
		assert.equal(cpu.rootThread.currentFrame!.protectedContinuationIndex, -1);
		assert.equal(cpu.rootThread.currentFrame!.previous!.protectedContinuationIndex, 0);
		const snapshot = cpu.captureRuntimeState();
		assert.equal(cpu.rootThread.currentFrame!.previous!.protectedContinuationIndex, 0);
		const ram = cpu.memory.captureSaveState();
		cpu.rootThread.resizeStack(1024);
		assert.notEqual(cpu.heapAllocator.allocate(8192, true), 0); // Block in-place expansion.
		const oldStack = cpu.rootThread.stackOffset();
		cpu.rootThread.resizeStack(2048);
		assert.notEqual(cpu.rootThread.stackOffset(), oldStack);
		assert.equal(cpu.rootThread.protectedWord(0, ProtectedField.Flags), 0);
		assert.equal(cpu.rootThread.protectedWord(0, ProtectedField.Caller), 0);
		assert.equal(cpu.rootThread.protectedWord(0, ProtectedField.Wanted), 3);
		cpu.memory.restoreSaveState(ram);
		cpu.restoreRuntimeState(snapshot);
		assert.deepEqual(cpu.captureRuntimeState(), snapshot);
		assert.equal(cpu.rootThread.currentFrame!.protectedContinuationIndex, -1);
		assert.equal(cpu.rootThread.currentFrame!.previous!.protectedContinuationIndex, 0);
		assert.equal(cpu.runUntilDepth(2, 100), RunResult.Halted);
		assert.equal(cpu.rootThread.protectedDepth, 1, 'ordinary child return must not finish protection');
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		const values: Value[] = []; cpu.readCompletionValues(values);
		assert.deepEqual(values.map(publishedValue), [valueBool(true), valueInteger(7)]);
		assert.equal(cpu.rootThread.protectedDepth, 0);
		assert.equal(cpu.rootThread.protectedDepth, 0);

		cpu.memory.restoreSaveState(ram);
		cpu.restoreRuntimeState(snapshot);
		const control = cpu.memory.readRamRecordWord(cpu.rootThread.address + ThreadField.FrameBlock);
		const protectedControl = cpu.memory.readRamRecordWord(cpu.rootThread.address + ThreadField.ProtectedBlock);
		const target = cpu.rootThread.currentFrame!.previous!;
		cpu.memory.writeRamRecordWord(protectedControl + ProtectedField.Wanted, 4);
		// Wanted 4 selects three results: the third slot is nil padding that
		// the original Wanted 3 would not have written.
		cpu.rootThread.currentFrame!.previous!.registers.setInteger(2, 99);
		assert.equal(cpu.runUntilDepth(1, 100), RunResult.Halted);
		const caller = cpu.rootThread.currentFrame!;
		assert.equal(caller.registers.getTag(2), ValueTag.Nil, 'return placement consumes the RAM record, not a cached host continuation');
		assert.equal(cpu.rootThread.protectedDepth, 0);
	});

	test(`collection across CALL and RET retains the caller but not a retired callee (${backend})`, () => {
		const { cpu } = createTestSystemCpu(callImage(1024, 1, 4), backend), thread = cpu.rootThread;
		cpu.runUntilDepth(0, 1);
		const caller = thread.currentFrame!;
		const live = cpu.stringPool.intern('caller-only-across-admission'); caller.registers.set(0, valueString(live));
		const trackedBytes = cpu.luaHeap.usedBytes();
		cpu.luaHeap.setCollectionTarget(trackedBytes);
		cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CALL]);
		assert.equal(thread.frameDepth, 2);
		assert.equal(cpu.stringPool.find('caller-only-across-admission'), live);
		thread.currentFrame!.registers.set(7, valueString(cpu.stringPool.intern('retired-frame-only')));
		assert.equal(cpu.runUntilDepth(1, 100), RunResult.Halted);
		assert.equal(thread.frameDepth, 1);
		cpu.collectTrackedHeapBytes();
		assert.equal(cpu.stringPool.find('retired-frame-only'), undefined, 'unused retained frames and their old windows are not roots');
		assert.equal(cpu.stringPool.find('caller-only-across-admission'), live);
	});

	test(`return growth keeps the callee rooted until results have moved (${backend})`, () => {
		const { cpu } = createTestSystemCpu(callImage(8, 62), backend), thread = cpu.rootThread;
		while (thread.frameDepth !== 2) cpu.runUntilDepth(0, 1);
		const caller = thread.firstFrame!, callee = thread.currentFrame!;
		const result = cpu.stringPool.intern('returning-frame-only'); callee.registers.set(0, valueString(result)); callee.top = 1;
		const trackedBytes = cpu.luaHeap.usedBytes();
		cpu.luaHeap.setCollectionTarget(trackedBytes);
		assert.equal(cpu.runUntilDepth(1, 100), RunResult.Halted);
		assert.equal(cpu.stringPool.find('returning-frame-only'), result);
		assert.equal(caller.registers.getStringId(0), result); assert.equal(caller.registers.capacity(), 64);
		for (let index = 1; index < 62; ++index) assert.equal(caller.registers.getTag(index), ValueTag.Nil);
		assert.equal(thread.currentFrame, caller); assert.equal(caller.next, callee);
	});

	for (const callerStack of [8, 200]) test(`a suspended caller keeps room for its function's registers (${backend}, registers=${callerStack})`, () => {
		const { cpu } = createTestSystemCpu(callImage(8, 1, 0, callerStack), backend), thread = cpu.rootThread;
		while (thread.frameDepth !== 2) cpu.runUntilDepth(0, 1);
		const caller = thread.firstFrame!;
		thread.resizeStack(512);
		// The callee runs low in the stack: only the caller's function needs more.
		assert.ok(thread.stackTop * 3 < 512);
		cpu.collectTrackedHeapBytes();
		assert.equal(thread.stackRegisters.capacity(), callerStack === 200 ? 512 : 256);
		assert.equal(cpu.runUntilDepth(1, 100), RunResult.Halted);
		assert.equal(thread.currentFrame, caller);
		assert.equal(thread.stackTop, caller.stackBase + callerStack, 'the caller resumes with its function\'s registers');
		assert.equal(caller.registers.capacity(), callerStack);
	});

	for (const completion of [false, true]) test(`failed call admission leaves no unallocated extent (${backend}, completion=${completion})`, () => {
		const { cpu } = createTestSystemCpu(callImage(PSX_MACHINE_SPEC.ramBytes, 1), backend), thread = cpu.rootThread;
		cpu.runUntilDepth(0, 1);
		const caller = thread.currentFrame!, base = caller.stackBase, top = base + 8;
		if (completion) {
			assert.throws(() => cpu.beginCompletionCall(caller.registers.getClosure(0)), error => error === LUA_OUT_OF_MEMORY_SIGNAL);
			assert.equal(thread.frameDepth, 1); assert.equal(thread.stackTop, top);
			assert.equal(caller.next!.executionImage, null);
		} else {
			cpu.runUntilDepth(0, 2);
			assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_OUT_OF_MEMORY);
			// The fault handler is detached: its control slots and frame slot are reserved at the caller's top.
			assert.equal(thread.frameDepth, 2); assert.equal(thread.currentFrame!.stackBase, top + FRAME_DETACHED_SLOTS + 1);
			assert.equal(thread.stackTop, thread.currentFrame!.stackBase + 8);
			const handler = thread.currentFrame!;
			assert.equal(handler.isDetached, true); assert.equal(handler.isExceptionFrame, true);
			assert.equal(handler.entryMultres, thread.multres, 'the interrupted MULTRES lies below the frame slot');
			assert.equal(thread.stackRegisters.getTag(handler.stackBase - 1 - FRAME_SLOT_ENTRY_MULTRES), ValueTag.Integer, 'a control slot is a Value');
		}
		assert.equal(thread.firstFrame, caller); assert.equal(caller.stackBase, base); assert.equal(caller.registerCount, 8);
	});
}

// A frame slot holds the activation's function. A capture open on it would let the callee store to
// its own frame slot; a capture on any other register only aliases a value.
for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript])
for (const captured of [0, 1]) test(`CALL refuses a callee register that is an open capture (${backend}, capture R${captured})`, () => {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, 0, 0);
	writeABC(text, 1, Bc.CALL, 0, 1, 1);
	writeAJ(text, 2, Bc.JMP, 0, -1);
	writeAD(text, 3, Bc.RET, 0, 1);
	writeAJ(text, 4, Bc.JMP, 0, -1);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 3, maxStack: 8 },
		{ firstWord: 3, wordCount: 1, maxStack: 1, staticClosure: false, upvalueDescs: [{ inStack: true, index: captured, immutable: false }] },
		{ firstWord: 4, wordCount: 1, maxStack: 8 },
	], exceptionFunctionIndex: 2, closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
	const { cpu } = createTestSystemCpu(image, backend), thread = cpu.rootThread;
	cpu.runUntilDepth(0, 50);
	if (captured === 0) {
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
		assert.equal(thread.frameDepth, 2);
		assert.equal(thread.currentFrame!.functionAddress, image.symbols.functionAddresses[2], 'the fault handler runs, not the callee');
	} else {
		assert.equal(cpu.readLuaFaultReasonWord(), 0);
		assert.equal(thread.frameDepth, 1, 'the call returned');
	}
});

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript])
test(`a live frame slot links to its caller and is the plain function again after the call (${backend})`, () => {
	const text = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, 2, 0);
	writeABC(text, 1, Bc.CALL, 2, 1, 1);
	writeAJ(text, 2, Bc.JMP, 0, -1);
	writeAD(text, 3, Bc.RET, 0, 1);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 3, maxStack: 8 }, { firstWord: 3, wordCount: 1, maxStack: 2 },
	], closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
	const { cpu } = createTestSystemCpu(image, backend), thread = cpu.rootThread;
	while (thread.frameDepth !== 2) cpu.runUntilDepth(0, 1);
	const caller = thread.firstFrame!, callee = thread.currentFrame!;
	assert.equal(callee.stackBase, caller.stackBase + 3, 'the frame slot is the callee register');
	assert.equal(callee.callerResumeIndex, 2, 'the link is the word after the CALL');
	assert.equal(caller.isDetached, true, "no CALL word entered the thread's first frame");
	assert.equal(callee.isDetached, false); assert.equal(callee.controlFlags, 0);
	assert.equal((thread.stackRegisters.getTag(callee.stackBase - 1) & FRAME_LINK_SLOT_MASK) >>> FRAME_LINK_SLOT_SHIFT, 2, 'the link names the callee register');
	const during = cpu.readFrameRegister(0, 2);
	assert.equal(valueTag(during), ValueTag.Closure);
	assert.equal(cpu.runUntilDepth(1, 100), RunResult.Halted);
	assert.equal(caller.registers.getTag(2), ValueTag.Closure, 'no link remains in the register');
	assert.equal(caller.registers.get(2), during, 'a host reader saw the same function during the call');
});

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript])
test(`a variadic frame links below its arguments and carries its distance below its window (${backend})`, () => {
	const text = new Uint8Array(6 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, 0, 0);
	writeASD(text, 1, Bc.KSMI, 1, 5);
	writeASD(text, 2, Bc.KSMI, 2, 6);
	writeABC(text, 3, Bc.CALL, 0, 3, 1);
	writeAJ(text, 4, Bc.JMP, 0, -1);
	writeAD(text, 5, Bc.RET, 0, 1);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 5, maxStack: 8 }, { firstWord: 5, wordCount: 1, numParams: 1, maxStack: 2, isVararg: true },
	], closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
	const { cpu } = createTestSystemCpu(image, backend), thread = cpu.rootThread;
	while (thread.frameDepth !== 2) cpu.runUntilDepth(0, 1);
	const caller = thread.firstFrame!, callee = thread.currentFrame!;
	assert.equal(callee.stackBase, caller.stackBase + 4, 'two supplied arguments, the slot below the window, then the window');
	assert.equal(callee.varargDistance, 3, 'the slot below the window points down to the callee register');
	assert.equal(callee.callerResumeIndex, 4, 'the link on the callee register is the word after the CALL');
	assert.equal(callee.registers.get(0), valueInteger(5), 'the fixed parameter moved into the window');
	const during = cpu.readFrameRegister(0, 0);
	assert.equal(valueTag(during), ValueTag.Closure);
	assert.equal(cpu.readFrameRegister(0, 3), during, 'a host reader sees the function on both slots');
	assert.equal(cpu.runUntilDepth(1, 100), RunResult.Halted);
	assert.equal(caller.registers.get(0), during, 'no link remains on the callee register');
	assert.equal(caller.registers.get(3), during, 'no distance remains below the departed window');
	assert.equal(caller.registers.get(2), valueInteger(6), 'the extra argument is untouched');
});

test('an image whose function is longer than a frame link can address is refused', () => {
	const words = MAX_FUNCTION_INSTRUCTIONS + 1, text = new Uint8Array(words * INSTRUCTION_BYTES);
	for (let i = 0; i < words - 1; ++i) writeASD(text, i, Bc.KSMI, 0, 0);
	writeAJ(text, words - 1, Bc.JMP, 0, -1);
	assert.throws(() => createTestSystemCpu(linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: words, maxStack: 2 }] }),
		CpuExecutionBackend.Interpreter), /longer than a frame link can address/);
});
