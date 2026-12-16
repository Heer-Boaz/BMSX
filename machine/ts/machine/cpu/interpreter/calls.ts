import { LUA_FAULT_REASON_CALL_NON_FUNCTION, LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { Bc, VARG_COUNT } from '../../../spec/blua32/bytecode';
import { INSTRUCTION_BYTES, instructionA, instructionOp } from '../../../spec/blua32/instruction_format';
import { decodeValueCount } from '../../../spec/blua32/opcode';
import { ValueTag, valueTagIsLuaFunction } from '../../../spec/blua32/value';
import { type CPU, RunSignal } from '../cpu';
import { LuaExecutionError } from '../errors';
import {
	FRAME_MARK, FRAME_TYPE_MASK, FRAME_TYPE_PROTECTED, FRAME_SLOT_PROTECTED, frameLinkIndex, frameFunctionTag, frameInstruction, frameDeltaSlot, FRAME_DELTA, ProtectedCallKind,
	ProtectedField, PROTECTED_CALL_KIND_MASK, PROTECTED_CALL_PARENT, CONCAT_RESULT_BASE, CALL_RESULT_IMPLICIT, COROUTINE_WRAP,
	callReceiverBase, callReceiverWord, selectedCallResultCount, type CallFrame,
} from '../frames/call_state';
import { functionPc, protoFrameSize } from '../frames/closure';
import { ThreadStatus } from '../frames/thread';
import { ThreadField } from '../frames/thread_record';
import { valueNil } from '../values/value';
import { finishUnwindMethod } from './close';
import { finishConcatReturns } from './concat';

// `word` is a CALL, CALLM, CALLT, CALLMT or ITERN with `argCount` arguments above A.
export function executeCall(cpu: CPU, frame: CallFrame, word: number, argCount: number): void {
	const registers = frame.registers;
	let a = instructionA(word), wanted = callReceiverWord(word);
	const tail = instructionOp(word) === Bc.CALLT || instructionOp(word) === Bc.CALLMT;
	switch (registers.getTag(a)) {
		case ValueTag.BuiltinFunction: {
			// fff_fallback: a fast function borrows the caller's slots, not a Lua frame. Its
			// shared source must already be backed.
			const last = a + argCount;
			if (last >= registers.capacity() && frame.stackBase + last >= frame.thread.stackRegisters.capacity()) {
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			}
			const id = registers.getBuiltinFunctionId(a);
			// vm_arm.dasc BC_CALLT label 5: a fast function inherits the caller's CALL.
			// Special links have no ordinary Lua receiver.
			const link = tail ? frame.linkWord : 0;
			if (tail && !(link & FRAME_TYPE_MASK)) {
				const thread = frame.thread, slots = thread.stackRegisters, source = frame.stackBase + a;
				const site = frameInstruction(cpu.memory, link);
				const receiver = callReceiverBase(site);
				const slot = frame.stackBase - 1 - frame.varargDistance, base = slot - receiver;
				const payload = slots.getPayload(base - 1);
				const frameSize = cpu.functionValueRegisterCapacity(frameFunctionTag(payload), payload);
				thread.pc = link & ~FRAME_MARK;
				thread.bindHandover(base, Math.max(frameSize, receiver + argCount + 1));
				thread.leaveFrame();
				slots.copyWithin(slot, source, argCount + 1);
				a = receiver;
				wanted = callReceiverWord(site);
			}
			if (cpu.runBuiltinFunction(id, cpu.activeThread.currentFrame!, a, wanted, argCount)) finishConcatReturns(cpu);
			return;
		}
		case ValueTag.Closure: case ValueTag.RomFunction:
			cpu.pushFrame(registers.getTag(a), registers.getPayload(a), frame, 0, a + 1, argCount, 0, 0, undefined, tail);
			return;
		default:
			throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
	}
}

// The interpreter's Lua-to-Lua call and return, as LuaJIT's BC_CALL with BC_FUNCF and BC_RET
// (vm_arm.dasc). BC_CALL checks the callee's tag, stores the caller's PC in the frame slot and
// continues at LFUNC->pc; BC_FUNCF checks maxstack and nils the missing parameters; BC_RET tests
// the link's type bits, copies the results and takes the caller's base from the CALL word's A.
// None of them calls the runtime. Return 0 for the general executeCall/executeReturn paths.
// Differences from LuaJIT:
//  - a frame slot must not be an open capture (CPU.pushFrame), so the highest open capture is
//    compared;
//  - the left frame slot becomes the plain function again: a register holds a value, never
//    link bits.

// ins_call: link the frame and make the `nargs` arguments the window; the callee's bc[0]
// completes the entry. Returns LFUNC->pc. A real CALL link is never zero; CALLT inherits its
// frame's link.
export function enterLuaCall(cpu: CPU, frame: CallFrame, a: number, nargs: number, link: number): number {
	const registers = frame.registers, tag = registers.getTag(a);
	if (!valueTagIsLuaFunction(tag)) return 0;
	const payload = registers.getPayload(a);
	const thread = frame.thread, slots = thread.stackRegisters, source = frame.stackBase + a + 1;
	const argumentBase = link ? source : frame.stackBase - frame.varargDistance;
	if (cpu.gc.threads.openSlotTop(thread.address) >= argumentBase) return 0;
	if (link) registers.setEncoded(a, link, payload);
	else frame.replaceTailFrame(argumentBase, source, nargs, payload);
	frame.stackBase = argumentBase;
	registers.rebase(slots, argumentBase, nargs);
	return functionPc(cpu.memory, tag, payload);
}

// The result replaces the real link. Until admission succeeds, the window still names the
// callee, so a special return can publish it for the runtime. Returns the caller's resume pc.
export function leaveLuaCall(cpu: CPU, frame: CallFrame, a: number, count: number): number {
	const registers = frame.registers, thread = frame.thread, slots = thread.stackRegisters;
	const distance = frame.varargDistance, slot = frame.stackBase - 1 - distance, link = slots.getTag(slot);
	if ((link & FRAME_TYPE_MASK) !== 0) return 0;
	const memory = cpu.memory, resume = link & ~FRAME_MARK;
	const site = memory.guestWords[(resume - INSTRUCTION_BYTES) >>> 2];
	const receiver = callReceiverBase(site), base = slot - receiver;
	const payload = slots.getPayload(base - 1);
	const frameSize = protoFrameSize(memory.guestBytes, functionPc(memory, frameFunctionTag(payload), payload));
	const wanted = callReceiverWord(site);
	let placed = wanted - 1;
	// The CALL selects the results. A discard reads no source at all. One fixed result
	// replaces the link directly.
	if (wanted === 1) {
		slots.setEncoded(slot, frameFunctionTag(slots.getPayload(slot)), slots.getPayload(slot));
	} else if (count === 1 && wanted === 2) {
		if (receiver >= frameSize) return 0;
		slots.copySlotFrom(registers, slot, a);
	} else {
		if (wanted === 0) placed = count;
		const copied = Math.min(count, placed);
		if (a + copied > registers.capacity() || receiver + placed > frameSize) return 0;
		if (placed === 0) slots.setEncoded(slot, frameFunctionTag(slots.getPayload(slot)), slots.getPayload(slot));
		else registers.copyRangeTo(slots, slot, a, copied, placed - copied);
		if (wanted === 0) thread.multres = receiver + placed;
	}
	// The variadic link only survives if the results did not reach it.
	if (distance !== 0 && placed <= distance) registers.setEncoded(-1, frameFunctionTag(registers.getPayload(-1)), registers.getPayload(-1));
	frame.stackBase = base;
	registers.rebase(slots, base, frameSize);
	return resume;
}

/** LuaJIT's BC_RET (vm_arm.dasc) reads the frame link once, takes the ordinary Lua-to-Lua
 * return inline and leaves for other frame types on the type bits. Same shape here (C++
 * CPU::executeReturn): a thread's first frame, protected and detached activations leave this
 * path on the link's type. */
export function executeReturn(cpu: CPU, frame: CallFrame, a: number, total: number): void {
	const registers = frame.registers, thread = frame.thread, slots = thread.stackRegisters;
	// The link is on the frame's real slot: below a variadic window's arguments.
	const linkIndex = frame.stackBase - 1 - frame.varargDistance, link = slots.getTag(linkIndex);
	const type = link & FRAME_TYPE_MASK;
	const prepend = type === FRAME_TYPE_PROTECTED && slots.getTag(linkIndex - FRAME_SLOT_PROTECTED) !== ValueTag.Integer;
	if (type && !prepend) { executeSpecialReturn(cpu, frame, a, total); return; }
	// The caller is re-created from its frame slot, as ->BC_RET_Z does: its base lies
	// `register` slots below this frame's slot, its code is its function's, and it resumes
	// with its function's registers (LuaJIT: base + framesize).
	const delta = link & FRAME_DELTA;
	const memory = cpu.memory;
	let site = delta ? 0 : frameInstruction(memory, link);
	const receiver = delta ? frameDeltaSlot(link) : callReceiverBase(site);
	const callerBase = linkIndex - receiver;
	const payload = slots.getPayload(callerBase - 1);
	const callerPc = functionPc(memory, frameFunctionTag(payload), payload);
	const caller = thread.bindHandover(callerBase, protoFrameSize(memory.guestBytes, callerPc));
	const resume = (callerPc + frameLinkIndex(link, callerPc) * INSTRUCTION_BYTES) >>> 0;
	// LuaJIT's BC_RET reads the caller's CALL at PC-4 for the result base and the wanted count.
	if (delta) site = memory.guestWords[(resume - INSTRUCTION_BYTES) >>> 2];
	const dest = callReceiverBase(site), wanted = callReceiverWord(site);
	// vm_returnp: the true prefix participates in CALL result adjustment.
	const placed = selectedCallResultCount(wanted, total + (prepend ? 1 : 0));
	const prefix = prepend && placed ? 1 : 0;
	const copied = Math.min(total, placed - prefix);
	if (copied !== 0 && a + copied > registers.capacity()) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	// Only an admitted return may publish the caller position.
	thread.pc = resume;
	if (placed) {
		const target = cpu.ensureRegisterCapacity(caller, dest + placed - 1);
		registers.copyRangeTo(target, dest + prefix, a, copied, placed - copied - prefix);
		if (prepend) target.setBoolean(dest, true);
	}
	caller.placeResultTop(dest + placed, wanted);
	thread.leaveFrame();
}

function executeSpecialReturn(cpu: CPU, frame: CallFrame, a: number, total: number): void {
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
			finishUnwindMethod(cpu, index, kind, result);
			finishConcatReturns(cpu);
			return;
		}
		if ((flags & PROTECTED_CALL_PARENT) !== 0 && (cpu.activeThread.protectedWord(index, ProtectedField.Wanted) & CALL_RESULT_IMPLICIT) !== 0) {
			frame.thread.leaveFrame();
			cpu.finishImplicitProtectedHandler(index, true);
			finishConcatReturns(cpu);
			return;
		}
		cpu.finishProtectedCall(index, registers, a, total);
		frame.thread.leaveFrame();
		finishConcatReturns(cpu);
		return;
	}
	if (frame.returnToCompletionLatch) {
		cpu.latchCompletionValues(registers, a, total);
		frame.thread.leaveFrame();
		// The boundary frame of a host call (LuaJIT's FRAME_C, ->vm_return): the run ends
		// here. Without a caller the empty thread ends it.
		if (caller !== null) cpu.runSignals |= RunSignal.Returned;
		return;
	}
	if (caller === null && cpu.activeThread.resumer !== 0) {
		const finished = cpu.activeThread;
		finished.status = ThreadStatus.Dead;
		cpu.returnToResumer(registers, a, total);
		finished.stackTop = 0;
		frame.thread.leaveFrame(); finishConcatReturns(cpu);
		return;
	}
	if (caller === null) {
		// A thread's first frame: nothing to rebind, the run ends.
		cpu.latchCompletionValues(registers, a, total);
		frame.thread.leaveFrame();
		return;
	}
	// A detached activation keeps its receiver below its frame slot.
	const dest = frame.returnBase;
	cpu.writeReturnValues(caller, dest, frame.returnCount, registers, a, total);
	frame.thread.leaveFrame();
	if (dest & CONCAT_RESULT_BASE) { finishConcatReturns(cpu); return; }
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

// LuaJIT's BC_VARG A,B,C: B is the result count + 1 (0: all, into MULTRES), C is numparams. The
// extras start numparams above the real frame slot, which the Varg distance below the window
// locates.
export function executeVararg(cpu: CPU, frame: CallFrame, a: number, operand: number, numParams: number): void {
	const distance = frame.varargDistance, available = Math.max(distance - 1 - numParams, 0);
	if (operand === VARG_COUNT) {
		frame.registers.setInteger(a, available);
		return;
	}
	const count = decodeValueCount(operand, available);
	if (count !== 0) {
		const registers = cpu.ensureRegisterCapacity(frame, a + count - 1);
		const copied = Math.min(count, available);
		frame.thread.stackRegisters.copyRangeTo(registers, a, frame.stackBase - distance + numParams, copied, count - copied);
	}
	// An open VARG is a MULTRES producer (call_state.ts placeResultTop).
	if (operand === 0) frame.top = a + count;
}
