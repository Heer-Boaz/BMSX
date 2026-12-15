import { LUA_FAULT_REASON_CALL_NON_FUNCTION, LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { readLE32 } from '../../../common/endian';
import { INSTRUCTION_BYTES, instructionA, instructionABC, instructionC, instructionOp } from '../../../spec/blua32/instruction_format';
import { decodeValueCount, encodeFixedValueCount, VARARG_COUNT } from '../../../spec/blua32/opcode';
import { ValueTag, valueTagIsLuaFunction } from '../../../spec/blua32/value';
import { type CPU, RunSignal } from '../cpu';
import { LuaExecutionError } from '../errors';
import {
	FRAME_TYPE_MASK, FRAME_TYPE_PROTECTED, FRAME_SLOT_PROTECTED, frameLinkIndex, frameFunctionTag, frameInstruction, frameDeltaSlot, FRAME_DELTA, ProtectedCallKind,
	ProtectedField, PROTECTED_CALL_KIND_MASK, PROTECTED_CALL_PARENT, CONCAT_RESULT_BASE, CALL_RESULT_IMPLICIT, COROUTINE_WRAP,
	frameVarargWord, selectedCallResultCount, type CallFrame,
} from '../frames/call_state';
import * as Closure from '../frames/closure';
import { ThreadStatus } from '../frames/thread';
import { ThreadField } from '../frames/thread_record';
import { DispatchOp, type Blua32ExecutionImage, type PreparedCode } from '../image/execution_image';
import { valueNil } from '../values/value';
import { finishUnwindMethod } from './close';
import { finishConcatReturns } from './concat';
import { instructionBacked } from './dispatch';

export function executeClosure(cpu: CPU, frame: CallFrame, a: number, functionAddress: number): boolean {
	if (!cpu.readFunctionRecordOnBus(cpu.activeExecutionImage, functionAddress)) {
		cpu.hardHalt();
		return false;
	}
	// A published record without captures is its own value: every evaluation of the
	// expression gives the same function (Lua 5.5 leaves closure identity open).
	const record = cpu.functionRecordLatch;
	if (record.romBacked && record.recordUpvalueCount === 0) {
		frame.registers.setRomFunction(a, record.functionAddress);
		return true;
	}
	const closure = cpu.createClosure(frame);
	if (closure === 0) {
		return false;
	}
	frame.registers.setClosure(a, closure);
	return true;
}

export function executeCall(cpu: CPU, frame: CallFrame, a: number, b: number, c: number, tail: boolean): boolean {
	const registers = frame.registers;
	const argCount = decodeValueCount(b, Math.max(frame.top - a - 1, 0));
	const capacity = registers.capacity();
	switch (registers.getTag(a)) {
		case ValueTag.BuiltinFunction: {
			// Unlike closure placement, a primitive does not reserve a new
			// argument window. Its shared source must already be backed.
			const last = a + argCount;
			if (last >= capacity && frame.stackBase + last >= frame.thread.stackRegisters.capacity()) {
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			}
			// BC_CALLT label 5: use the original CALL's receiver, not an
			// intermediate open return in the function we are replacing.
			const link = tail ? frame.linkWord : 0;
			if (tail && !(link & FRAME_TYPE_MASK)) {
				const thread = frame.thread, slots = thread.stackRegisters, source = frame.stackBase + a;
				const delta = link & FRAME_DELTA;
				let call = delta ? 0 : frameInstruction(cpu.memory, link);
				const receiver = delta ? frameDeltaSlot(link) : instructionA(call);
				const slot = frame.stackBase - 1 - frame.varargDistance, base = slot - receiver;
				const payload = slots.getPayload(base - 1), tag = frameFunctionTag(payload);
				const image = cpu.executionImageForDomain(Closure.functionDomain(cpu.memory, tag, payload))!;
				const code = cpu.codeForFunction(image, tag, payload);
				const resume = frameLinkIndex(link, code.firstPc);
				if (delta) call = callReceiver(cpu, image, code, resume);
				if (!delta || instructionA(call) === receiver) {
					thread.pc = (code.firstPc + resume * INSTRUCTION_BYTES) >>> 0;
					const caller = thread.bindHandover(base, Math.max(instructionA(code.words[0]), receiver + argCount + 1), image);
					caller.code = code;
					thread.leaveFrame();
					slots.copyWithin(slot, source, argCount + 1);
					cpu.resumeFrameBank();
					a = receiver;
					c = instructionC(call);
				}
			}
			if (cpu.runBuiltinFunction(registers.getBuiltinFunctionId(a), frame, a, c, argCount)) finishConcatReturns(cpu);
			return false;
		}
		case ValueTag.Closure: case ValueTag.RomFunction:
			cpu.pushFrame(registers.getTag(a), registers.getPayload(a), frame, 0, a + 1, argCount, 0, 0, undefined, tail);
			return true;
		default:
			throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
	}
}

// BC_CALL/BC_IFUNCF/BC_IFUNCV: a ROM prototype and a latched
// RAM closure both enter the same frame, including on first use.
export function enterLuaCall(cpu: CPU, frame: CallFrame, a: number, b: number, link: number): boolean {
	const registers = frame.registers, tag = registers.getTag(a);
	if (!valueTagIsLuaFunction(tag)) return false;
	const payload = registers.getPayload(a);
	const image = cpu.executionImageForDomain(Closure.functionDomain(cpu.memory, tag, payload))!;
	const code = cpu.codeForFunction(image, tag, payload);

	const thread = frame.thread, slots = thread.stackRegisters, source = frame.stackBase + a + 1;
	// A real CALL link is never zero. CALLT inherits its link.
	const argumentBase = link ? source : frame.stackBase - frame.varargDistance;
	if (cpu.gc.threads.openSlotTop(thread.address) >= argumentBase) return false;
	// B includes the function slot: it is also the distance to a variadic window.
	if (!b) b = Math.max(thread.multres - a, 1);
	const vararg = instructionOp(code.words[0]) === DispatchOp.IFUNCV;
	const base = vararg ? argumentBase + b : argumentBase;
	if (base + instructionA(code.words[0]) > slots.capacity()) return false;
	if (link) registers.setEncoded(a, link, payload);
	else frame.replaceTailFrame(argumentBase, source, b - 1, payload);
	if (vararg) {
		slots.setEncoded(base - 1, frameVarargWord(b), payload);
		const copied = Math.min(b - 1, code.numParams);
		slots.copyRangeTo(slots, base, argumentBase, copied);
		slots.clear(copied, argumentBase);
	}
	if (b <= code.numParams) slots.clear(code.numParams - b + 1, base + b - 1);
	frame.executionImage = image;
	frame.code = code;
	frame.stackBase = base;
	registers.rebase(slots, base, instructionA(code.words[0]));
	return true;
}

// BC_RET_Z reads the operands at PC-4, without issuing or preparing
// that instruction. A word no longer on the bus selects no results.
export function callReceiver(cpu: CPU, image: Blua32ExecutionImage, code: PreparedCode, resume: number): number {
	const index = resume - 1, word = code.words[resume];
	if ((word & 0xff) !== DispatchOp.Refresh) return word;
	const offset = index * INSTRUCTION_BYTES, pc = code.firstPc + offset;
	if (!instructionBacked(cpu, image, pc)) return instructionABC(0, 0, 0, encodeFixedValueCount(0));
	return readLE32(code.sourceBytes, code.sourceByteOffset + offset);
}

// The resume index follows a CALL and cannot be zero. A zero result leaves
// the current window untouched for executeReturn (including special links).
export function leaveLuaCall(cpu: CPU, frame: CallFrame, a: number, d: number, ret1: boolean): number {
	const registers = frame.registers, thread = frame.thread, slots = thread.stackRegisters;
	const distance = frame.varargDistance, slot = frame.stackBase - 1 - distance, link = slots.getTag(slot);
	if ((link & FRAME_TYPE_MASK) !== 0) return 0;
	const delta = link & FRAME_DELTA;
	let call = delta ? 0 : frameInstruction(cpu.memory, link);
	const receiver = delta ? frameDeltaSlot(link) : instructionA(call), base = slot - receiver;
	const payload = slots.getPayload(base - 1), tag = frameFunctionTag(payload);
	const image = cpu.executionImageForDomain(Closure.functionDomain(cpu.memory, tag, payload))!;
	const code = cpu.codeForFunction(image, tag, payload);
	const resume = frameLinkIndex(link, code.firstPc);
	if (delta) {
		call = callReceiver(cpu, image, code, resume);
		if (instructionA(call) !== receiver) return 0;
	}
	const c = instructionC(call);
	let placed = c - 1;
	// Discarding results never reads the source, even for an open RET.
	if (c === 1) {
		slots.setEncoded(slot, frameFunctionTag(slots.getPayload(slot)), slots.getPayload(slot));
	} else if (ret1 && c === 2) {
		if (receiver >= instructionA(code.words[0])) return 0;
		slots.copySlotFrom(registers, slot, a);
	} else {
		const count = d !== 0 ? d - 1 : Math.max(thread.multres - a, 0);
		if (c === 0) placed = count;
		const copied = Math.min(count, placed);
		if (a + copied > registers.capacity() || receiver + placed > instructionA(code.words[0])) return 0;
		if (placed === 0) slots.setEncoded(slot, frameFunctionTag(slots.getPayload(slot)), slots.getPayload(slot));
		else registers.copyRangeTo(slots, slot, a, copied, placed - copied);
		if (c === 0) thread.multres = receiver + placed;
	}
	if (distance !== 0 && placed <= distance) registers.setEncoded(-1, frameFunctionTag(registers.getPayload(-1)), registers.getPayload(-1));
	frame.executionImage = image;
	frame.code = code;
	frame.stackBase = base;
	registers.rebase(slots, base, instructionA(code.words[0]));
	return resume;
}

/** LuaJIT's BC_RET (vm_arm.dasc) reads the frame link once, takes the ordinary Lua-to-Lua
 * return inline and leaves for other frame types on the type bits. Same shape here (C++
 * CPU::executeReturn): a thread's first frame, protected and detached activations leave this
 * path on the link's type. */
export function executeReturn(cpu: CPU, frame: CallFrame, a: number, b: number): boolean {
	const registers = frame.registers, thread = frame.thread, slots = thread.stackRegisters;
	const total = decodeValueCount(b, Math.max(frame.top - a, 0));
	// The link is on the frame's real slot: below a variadic window's arguments.
	const linkIndex = frame.stackBase - 1 - frame.varargDistance, link = slots.getTag(linkIndex);
	const type = link & FRAME_TYPE_MASK;
	const prepend = type === FRAME_TYPE_PROTECTED && slots.getTag(linkIndex - FRAME_SLOT_PROTECTED) !== ValueTag.Integer;
	if (type && !prepend) return executeSpecialReturn(cpu, frame, a, total);
	// The caller is re-created from its frame slot, as ->BC_RET_Z does: its base lies
	// `register` slots below this frame's slot, its code is its function's, and it resumes
	// with its function's registers (LuaJIT: base + framesize).
	const delta = link & FRAME_DELTA;
	let word = delta ? 0 : frameInstruction(cpu.memory, link);
	const receiver = delta ? frameDeltaSlot(link) : instructionA(word);
	const callerBase = linkIndex - receiver;
	const caller = thread.bindHandover(callerBase, 0, cpu.executionImageForDomain(
		Closure.functionDomain(cpu.memory, frameFunctionTag(slots.getPayload(callerBase - 1)), slots.getPayload(callerBase - 1)))!);
	const code = cpu.codeForFrame(caller), resume = frameLinkIndex(link, code.firstPc);
	caller.registers.setSize(instructionA(code.words[0]));
	// LuaJIT's BC_RET reads the caller's CALL at PC-4 for the result base and the wanted count.
	if (delta) word = callReceiver(cpu, caller.executionImage, code, resume);
	const dest = delta ? instructionA(word) : receiver, wanted = instructionC(word);
	// vm_returnp: the true prefix participates in CALL result adjustment.
	const placed = selectedCallResultCount(wanted, total + (prepend ? 1 : 0));
	const prefix = prepend && placed ? 1 : 0;
	const copied = Math.min(total, placed - prefix);
	if (copied !== 0 && a + copied > registers.capacity()) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	thread.pc = (code.firstPc + resume * INSTRUCTION_BYTES) >>> 0;
	if (placed) {
		const target = cpu.ensureRegisterCapacity(caller, dest + placed - 1);
		registers.copyRangeTo(target, dest + prefix, a, copied, placed - copied - prefix);
		if (prepend) target.setBoolean(dest, true);
	}
	caller.placeResultTop(dest + placed, wanted);
	thread.leaveFrame();
	cpu.resumeFrameBank();
	return true;
}

function executeSpecialReturn(cpu: CPU, frame: CallFrame, a: number, total: number): boolean {
	const registers = frame.registers;
	if (total !== 0 && a + total > registers.capacity()) {
		const copied = returnSourceCount(cpu, frame, total);
		if (copied !== 0 && a + copied > registers.capacity()) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	}
	// The return is admitted: from here the thread's position is the caller's.
	const caller = cpu.publishCaller(frame);
	if (frame.restoresEntryMultres) frame.thread.multres = frame.entryMultres;
	const index = frame.protectedContinuationIndex;
	if (index >= 0) {
		const flags = cpu.activeThread.protectedWord(index, ProtectedField.Flags);
		const kind = flags & PROTECTED_CALL_KIND_MASK;
		if (kind >= ProtectedCallKind.XPCallHandler) {
			const result = kind === ProtectedCallKind.XPCallHandler && total ? registers.get(a) : valueNil();
			frame.thread.leaveFrame();
			cpu.resumeFrameBank();
			finishUnwindMethod(cpu, index, kind, result);
			finishConcatReturns(cpu);
			return false;
		}
		if ((flags & PROTECTED_CALL_PARENT) !== 0 && (cpu.activeThread.protectedWord(index, ProtectedField.Wanted) & CALL_RESULT_IMPLICIT) !== 0) {
			frame.thread.leaveFrame();
			cpu.resumeFrameBank();
			cpu.finishImplicitProtectedHandler(index, true);
			finishConcatReturns(cpu);
			return false;
		}
		cpu.finishProtectedCall(index, registers, a, total);
		frame.thread.leaveFrame();
		cpu.resumeFrameBank(); finishConcatReturns(cpu);
		return false;
	}
	if (frame.returnToCompletionLatch) {
		cpu.latchCompletionValues(registers, a, total);
		frame.thread.leaveFrame();
		cpu.resumeFrameBank();
		// The boundary frame of a host call (LuaJIT's FRAME_C, ->vm_return): the run ends
		// here. Without a caller the empty thread ends it.
		if (caller !== null) cpu.runSignals |= RunSignal.Returned;
		return false;
	}
	if (caller === null && cpu.activeThread.resumer !== 0) {
		const finished = cpu.activeThread;
		finished.status = ThreadStatus.Dead;
		cpu.returnToResumer(registers, a, total);
		finished.stackTop = 0;
		frame.thread.leaveFrame(); finishConcatReturns(cpu);
		return false;
	}
	if (caller === null) {
		// A thread's first frame: nothing to rebind, the run ends.
		cpu.latchCompletionValues(registers, a, total);
		frame.thread.leaveFrame();
		cpu.resumeFrameBank();
		return false;
	}
	// A detached activation keeps its receiver below its frame slot.
	const dest = frame.returnBase;
	cpu.writeReturnValues(caller, dest, frame.returnCount, registers, a, total);
	frame.thread.leaveFrame();
	cpu.resumeFrameBank();
	if (dest & CONCAT_RESULT_BASE) { finishConcatReturns(cpu); return false; }
	return true;
}

/** A receiver may discard part or all of the produced range without reading it. */
function returnSourceCount(cpu: CPU, frame: CallFrame, produced: number): number {
	const thread = frame.thread;
	const continuation = frame.protectedContinuationIndex;
	if (continuation >= 0) {
		const flags = thread.protectedWord(continuation, ProtectedField.Flags);
		const kind = flags & PROTECTED_CALL_KIND_MASK;
		if (kind >= ProtectedCallKind.XPCallHandler) return kind === ProtectedCallKind.XPCallHandler ? Math.min(1, produced) : 0;
		const wanted = thread.protectedWord(continuation, ProtectedField.Wanted);
		if ((flags & PROTECTED_CALL_PARENT) !== 0 && (wanted & CALL_RESULT_IMPLICIT) !== 0) return 0;
		return Math.max(0, Math.min(produced, selectedCallResultCount(wanted, produced + 1) - 1));
	}
	if (frame.returnToCompletionLatch) return produced;
	// A detached activation with a caller: its receiver lies below its frame slot.
	if (!frame.isFirstFrame) return Math.min(produced, selectedCallResultCount(frame.returnCount, produced));
	const resumer = thread.resumer;
	if (resumer === 0) return produced;
	const wanted = cpu.memory.readRamRecordWord(resumer + ThreadField.ReturnCount);
	const prefix = (wanted & COROUTINE_WRAP) ? 0 : 1;
	return Math.max(0, Math.min(produced, selectedCallResultCount(wanted, produced + prefix) - prefix));
}

export function executeVararg(cpu: CPU, frame: CallFrame, a: number, b: number): void {
	if (b === VARARG_COUNT) {
		frame.registers.setInteger(a, frame.varargCount);
		return;
	}
	const count = decodeValueCount(b, frame.varargCount);
	if (count !== 0) {
		cpu.ensureRegisterCapacity(frame, a + count - 1);
		const copied = Math.min(count, frame.varargCount);
		frame.thread.stackRegisters.copyRangeTo(frame.registers, a, frame.varargBase, copied, count - copied);
	}
	// An open VARARG is a MULTRES producer (call_state.ts placeResultTop).
	if (b === 0) frame.top = a + count;
}
