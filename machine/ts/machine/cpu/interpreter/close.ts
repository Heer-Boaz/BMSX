import {
	LUA_FAULT_REASON_EXPLICIT_ERROR, LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_OUT_OF_MEMORY,
} from '../../../spec/blua32/cop0';
import { INSTRUCTION_BYTES } from '../../../spec/blua32/instruction_format';
import { CLOSE_KEY, ERROR_IN_ERROR_HANDLING_STRING, luaFaultMessageString } from '../../../spec/blua32/machine_strings';
import { ValueTag, valuePayload, type Value } from '../../../spec/blua32/value';
import type { CPU } from '../cpu';
import { LuaExecutionError } from '../errors';
import {
	FRAME_COMPLETION, FRAME_EXCEPTION, FRAME_TYPE_MASK, FRAME_TYPE_PROTECTED, FRAME_TYPE_DETACHED, frameDeltaSlot, frameLinkDelta,
	FRAME_IMPLICIT_RESULT, FRAME_CONT_NOP, FRAME_CONT_ERRHANDLER, FRAME_CONT_CLOSEUNWIND, FRAME_CONT_CLOSETHREAD,
	ProtectedField, MAX_MESSAGE_HANDLER_DEPTH, type CallFrame,
} from '../frames/call_state';
import { ThreadStatus } from '../frames/thread';
import { valueTable, valueNil, valueString, valueInteger, isNil } from '../values/value';

export function registerClosingSlot(cpu: CPU, frame: CallFrame, a: number): void {
	const tag = frame.registers.getTag(a);
	if (tag <= ValueTag.False) return;
	if (tag !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const address = frame.registers.getPayload(a);
	if (isNil(cpu.gc.tables.metafield(address, CLOSE_KEY)))
		throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	frame.thread.pushClosing(a, valueTable(address));
}

/** Call value:__close(error) on top of the running frame. Its continuation goes on with what
 * closes it: the next value of the scope, the unwind to a pcall, or the end of the thread. The
 * error in flight waits in the frame (C++ CPU::invokeClose). */
function invokeClose(cpu: CPU, continuation: number, value: Value, error: Value): void {
	const thread = cpu.activeThread, roots = cpu.localRoots.length;
	const method = cpu.gc.tables.metafield(valuePayload(value), CLOSE_KEY);
	cpu.localRoots.push(value, error, method);
	try {
		const count = isNil(error) ? 1 : 2;
		// A scope's close returns to its UCLO, which then closes the next value.
		const scope = continuation === FRAME_CONT_NOP;
		const slot = cpu.linkDetached(method, count, continuation, FRAME_IMPLICIT_RESULT,
			scope ? valueInteger(thread.multres) : error, thread.stackTop, scope ? thread.pc - INSTRUCTION_BYTES : thread.pc);
		const slots = thread.stackRegisters, first = cpu.detachedArguments;
		slots.set(first, value);
		if (count === 2) slots.set(first + 1, error);
		cpu.enterFrame(slot, first - slot - 1 + count);
	} finally { cpu.localRoots.length = roots; }
}

/** BC_UCLO with a value to close (Lua 5.5 luaF_close): one __close per pass (C++ CPU::closeScope). */
export function closeScope(cpu: CPU, frame: CallFrame): void {
	const thread = frame.thread, index = thread.protectedDepth - 1;
	const value = thread.protectedValue(index);
	thread.protectedDepth = index;
	invokeClose(cpu, FRAME_CONT_NOP, value, valueNil());
}

// Only the propagated object is non-nil. The message handler takes the original argument.
export function propagatedError(error: Value): Value {
	return isNil(error) ? valueString(luaFaultMessageString(LUA_FAULT_REASON_EXPLICIT_ERROR)) : error;
}

/** coroutine.close (Lua 5.5 lua_closethread): the pending __close methods of the active thread run
 * top-down, each on the frame that owns its value. Then the thread ends and its resumer's close
 * gets true, or false and the error (C++ CPU::closeThread). */
export function closeThread(cpu: CPU, error: Value): void {
	const thread = cpu.activeThread, depth = thread.protectedDepth;
	if (depth) {
		const value = thread.protectedValue(depth - 1);
		const owner = thread.protectedWord(depth - 1, ProtectedField.Caller);
		thread.protectedDepth = depth - 1;
		if (thread.base > owner) cpu.unwindToBase(owner);
		invokeClose(cpu, FRAME_CONT_CLOSETHREAD, value, error);
		return;
	}
	cpu.unwindToBase(0);
	thread.status = ThreadStatus.Dead;
	thread.entry = valueNil();
	thread.stackTop = 0;
	thread.error = error;
	const count = cpu.handToResumer(thread, 0, 0, isNil(error), error);
	thread.error = valueNil();
	const slot = cpu.activeThread.base - 1;
	cpu.returnValues(cpu.handedLink, slot, slot, count);
}

/** vm_arm.dasc ->vm_unwind_ff after lj_err.c err_unwind found the pcall whose frame has this base:
 * close what the frames above it still own (Lua 5.5 luaD_closeprotected), then false and the error
 * are the pcall's results (C++ CPU::unwindToCatch). */
function unwindToCatch(cpu: CPU, pcallBase: number, error: Value): void {
	const thread = cpu.activeThread;
	if (thread.base > pcallBase) thread.closeUpvaluesAbove(pcallBase);
	const depth = thread.protectedDepth;
	if (depth) {
		const owner = thread.protectedWord(depth - 1, ProtectedField.Caller);
		if (owner > pcallBase) {
			const value = thread.protectedValue(depth - 1);
			thread.protectedDepth = depth - 1;
			if (thread.base > owner) cpu.unwindToBase(owner);
			invokeClose(cpu, FRAME_CONT_CLOSEUNWIND, value, error);
			return;
		}
	}
	const roots = cpu.localRoots.length;
	cpu.localRoots.push(error);
	try {
		cpu.unwindToBase(pcallBase);
		const slots = thread.stackRegisters, link = slots.getTag(pcallBase - 1);
		thread.reserveFrame(pcallBase + 1, valueNil());
		slots.setBoolean(pcallBase - 1, false);
		slots.set(pcallBase, error);
		cpu.returnValues(link, pcallBase - 1, pcallBase - 1, 2);
	} finally { cpu.localRoots.length = roots; }
}

/** lj_err.c err_unwind: walk the frames from the running one. False when nothing on this thread
 * catches the error. `handled`: the message handler already ran, or a __close goes on with an
 * unwind in progress (C++ CPU::unwindError). */
export function unwindError(cpu: CPU, reason: number, error: Value, handled: boolean): boolean {
	const thread = cpu.activeThread;
	if (thread.currentFrame === null) return false;
	let handlers = 0;
	const frame = cpu.indexedFrame;
	for (frame.toRunning(thread.address); frame.base !== 0; frame.toCaller()) {
		const link = frame.linkWord, type = link & FRAME_TYPE_MASK;
		if (type === FRAME_TYPE_DETACHED) {
			const flags = frameDeltaSlot(link);
			// A host or exception boundary is not a catch.
			if ((flags & (FRAME_EXCEPTION | FRAME_COMPLETION)) !== 0) return false;
			if ((flags & FRAME_IMPLICIT_RESULT) === 0) continue;
			const kind = frame.contKind;
			if (kind === FRAME_CONT_ERRHANDLER) ++handlers;
			else if (kind === FRAME_CONT_CLOSETHREAD) {
				// The thread close catches: this __close is over, the new error goes on.
				frame.toCaller();
				const base = frame.base, roots = cpu.localRoots.length;
				cpu.localRoots.push(error);
				try {
					cpu.unwindToBase(base);
					closeThread(cpu, propagatedError(error));
				} finally { cpu.localRoots.length = roots; }
				return true;
			}
			continue;
		}
		if (type !== FRAME_TYPE_PROTECTED) continue;
		const delta = frameLinkDelta(link);
		const pcallBase = frame.linkIndex + 1 - delta;
		const handler = delta === 2 ? thread.stackRegisters.get(pcallBase) : valueNil();
		if (!handled && !isNil(handler) && reason !== LUA_FAULT_REASON_OUT_OF_MEMORY) {
			if (handlers < MAX_MESSAGE_HANDLER_DEPTH) {
				// lj_err.c lj_err_run: the handler runs on top of the frames it reports on.
				const roots = cpu.localRoots.length;
				cpu.localRoots.push(error);
				try {
					const slot = cpu.linkDetached(handler, 1, FRAME_CONT_ERRHANDLER, FRAME_IMPLICIT_RESULT, valueNil(), thread.stackTop, thread.pc);
					thread.stackRegisters.set(cpu.detachedArguments, error);
					cpu.enterFrame(slot, cpu.detachedArguments - slot);
				} finally { cpu.localRoots.length = roots; }
				return true;
			}
			error = valueString(ERROR_IN_ERROR_HANDLING_STRING);
		}
		unwindToCatch(cpu, pcallBase, propagatedError(error));
		return true;
	}
	return false;
}
