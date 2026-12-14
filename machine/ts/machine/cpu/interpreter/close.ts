import {
	LUA_FAULT_REASON_EXPLICIT_ERROR, LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_OUT_OF_MEMORY,
} from '../../../spec/blua32/cop0';
import { CLOSE_KEY, ERROR_IN_ERROR_HANDLING_STRING, luaFaultMessageString } from '../../../spec/blua32/machine_strings';
import { ValueTag, valuePayload, type Value } from '../../../spec/blua32/value';
import type { CPU } from '../cpu';
import { LuaExecutionError } from '../errors';
import {
	FRAME_COMPLETION, FRAME_EXCEPTION, ProtectedCallKind, ProtectedField, PROTECTED_CALL_KIND_MASK,
	PROTECTED_HANDLER_SHIFT, MAX_MESSAGE_HANDLER_DEPTH, DISCARD_CALL_RESULT, type CallFrame,
} from '../frames/call_state';
import { ThreadStatus } from '../frames/thread';
import { valueTable, valueNil, valueString, isNil } from '../values/value';
import { invokeImplicit } from './table_ops';

export function registerClosingSlot(cpu: CPU, frame: CallFrame, a: number): void {
	const tag = frame.registers.getTag(a);
	if (tag <= ValueTag.False) return;
	if (tag !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const address = frame.registers.getPayload(a);
	if (isNil(cpu.gc.tables.metafield(address, CLOSE_KEY)))
		throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	frame.thread.pushProtectedCall(ProtectedCallKind.ClosingSlot, false, a, 0, valueTable(address));
}

// The PC is already at the jump target. Extra records exist only while Lua
// actually runs a handler with further close/unwind work left to do.
export function closeJump(cpu: CPU, frame: CallFrame, index: number, level: number): void {
	const thread = frame.thread;
	for (;; --index) {
		const value = thread.protectedValue(index);
		thread.protectedDepth = index;
		const method = cpu.gc.tables.metafield(valuePayload(value), CLOSE_KEY);
		if (!index || thread.closingIndex(frame.stackBase, level) < 0) {
			invokeImplicit(cpu, frame, method, 0, DISCARD_CALL_RESULT, value);
			return;
		}
		if (!invokeUnwindMethod(cpu, ProtectedCallKind.CloseJump, level, valueNil(), method, value)) return;
	}
}

function invokeUnwindMethod(cpu: CPU, kind: ProtectedCallKind, target: number, error: Value, method: Value, self: Value): boolean {
	const roots = cpu.localRoots.length, args = cpu.acquireRegisterBuiltinArgs();
	cpu.localRoots.push(method, self, error);
	try {
		const thread = cpu.activeThread;
		const index = thread.pushProtectedCall(kind, false, target, DISCARD_CALL_RESULT, error);
		args.bindDetached(self, isNil(error) ? undefined : error);
		cpu.invokeProtectedTarget(index, method, 0, args.length, args.registers);
		return thread.protectedDepth === index; // A builtin already finished in its issuer.
	} finally { cpu.releaseRegisterBuiltinArgs(args); cpu.localRoots.length = roots; }
}

// Only the propagated object is non-nil. The message handler takes the original argument.
export function propagatedError(error: Value): Value {
	return isNil(error) ? valueString(luaFaultMessageString(LUA_FAULT_REASON_EXPLICIT_ERROR)) : error;
}

export function finishUnwindMethod(cpu: CPU, index: number, kind: ProtectedCallKind, result: Value): void {
	const thread = cpu.activeThread;
	if (kind === ProtectedCallKind.XPCallHandler) {
		thread.setMessageHandlerDepth(index, 0);
		unwindLuaScopes(cpu, index, propagatedError(result));
		return;
	}
	const target = thread.protectedWord(index, ProtectedField.Base) | 0;
	const saved = thread.protectedValue(index);
	thread.protectedDepth = index;
	if (kind === ProtectedCallKind.CloseJump) closeJump(cpu, thread.currentFrame!, index - 1, target);
	else unwindLuaScopes(cpu, target, saved);
}

// target is the pcall that catches the error, or -1 for coroutine.close.
// Nil means a normal thread reset (one actual argument).
export function unwindLuaScopes(cpu: CPU, target: number, error: Value): void {
	const thread = cpu.activeThread;
	// Frames above this base go: all of them for a thread that ends.
	const keep = target < 0 ? 0 : thread.protectedWord(target, ProtectedField.Caller);
	const top = thread.protectedDepth - 1;
	if (top > target && thread.base > keep) thread.closeUpvaluesAbove(keep);
	for (let index = top; index > target; --index) {
		if ((thread.protectedWord(index, ProtectedField.Flags) & PROTECTED_CALL_KIND_MASK) !== ProtectedCallKind.ClosingSlot) continue;
		const owner = thread.protectedWord(index, ProtectedField.Caller);
		const value = thread.protectedValue(index);
		thread.protectedDepth = index;
		if (thread.base > owner) cpu.unwindToBase(owner);
		const kind = target >= 0 ? ProtectedCallKind.CloseUnwind : ProtectedCallKind.CloseThread;
		if (!invokeUnwindMethod(cpu, kind, target, error, cpu.gc.tables.metafield(valuePayload(value), CLOSE_KEY), value)) return;
	}
	thread.protectedDepth = target + 1;
	cpu.unwindToBase(keep);
	if (target >= 0) { cpu.finishProtectedCallWithError(target, error); return; }
	thread.status = ThreadStatus.Dead;
	thread.entry = valueNil();
	thread.stackTop = 0;
	thread.error = error;
	const success = isNil(error);
	cpu.returnToResumer(success ? thread.stackRegisters : null, 0, success ? 0 : 1);
	thread.error = valueNil();
}

export function handleProtectedCallError(cpu: CPU, reason: number, error: Value): boolean {
	const thread = cpu.activeThread;
	for (let index = thread.protectedDepth - 1; index >= 0; --index) {
		const flags = thread.protectedWord(index, ProtectedField.Flags);
		const kind = flags & PROTECTED_CALL_KIND_MASK;
		if (kind === ProtectedCallKind.ClosingSlot || kind === ProtectedCallKind.CloseJump || kind === ProtectedCallKind.CloseUnwind) continue;
		const caller = thread.protectedWord(index, ProtectedField.Caller);
		if (caller > thread.base) return false;
		// The issuer is live: the walk ends at its base.
		for (const frame = cpu.indexedFrame.toRunning(thread.address); frame.base > caller; frame.toCaller()) {
			if ((frame.flags & (FRAME_EXCEPTION | FRAME_COMPLETION)) !== 0) return false;
		}
		if (kind === ProtectedCallKind.XPCallBody || kind === ProtectedCallKind.XPCallHandler) {
			const nesting = (flags >>> PROTECTED_HANDLER_SHIFT) & MAX_MESSAGE_HANDLER_DEPTH;
			if (reason !== LUA_FAULT_REASON_OUT_OF_MEMORY && nesting < MAX_MESSAGE_HANDLER_DEPTH) {
				thread.setMessageHandlerDepth(index, nesting + 1);
				const args = cpu.acquireRegisterBuiltinArgs(), roots = cpu.localRoots.length;
				cpu.localRoots.push(error);
				try {
					args.bindDetached(error);
					cpu.invokeProtectedTarget(index, thread.protectedValue(index), 0, 1, args.registers);
				} finally { cpu.releaseRegisterBuiltinArgs(args); cpu.localRoots.length = roots; }
				return true;
			}
			if (reason !== LUA_FAULT_REASON_OUT_OF_MEMORY) error = valueString(ERROR_IN_ERROR_HANDLING_STRING);
			if (kind === ProtectedCallKind.XPCallHandler) thread.setMessageHandlerDepth(index, 0);
		}
		unwindLuaScopes(cpu, kind === ProtectedCallKind.CloseThread ? -1 : index, propagatedError(error));
		return true;
	}
	return false;
}
