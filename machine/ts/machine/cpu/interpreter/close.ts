import {
	LUA_FAULT_REASON_EXPLICIT_ERROR, LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_OUT_OF_MEMORY,
} from '../../../spec/blua32/cop0';
import { CLOSE_KEY, ERROR_IN_ERROR_HANDLING_STRING, luaFaultMessageString } from '../../../spec/blua32/machine_strings';
import { ValueTag, valueTag, valuePayload, type Value } from '../../../spec/blua32/value';
import type { CPU } from '../cpu';
import { LuaExecutionError } from '../errors';
import {
	FRAME_COMPLETION, FRAME_EXCEPTION, FRAME_TYPE_MASK, FRAME_TYPE_PROTECTED, FRAME_LINK_SLOT_SHIFT, FRAME_SLOT_PROTECTED, ProtectedCallKind, ProtectedField, PROTECTED_CALL_KIND_MASK,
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
	const target = thread.protectedWord(index, ProtectedField.Base) | 0;
	if (kind === ProtectedCallKind.XPCallHandler) {
		if (target < 0) thread.protectedDepth = index;
		else thread.setMessageHandlerDepth(index, 0);
		unwindLuaScopes(cpu, target < 0 ? target : index, propagatedError(result));
		return;
	}
	const saved = thread.protectedValue(index);
	thread.protectedDepth = index;
	if (kind === ProtectedCallKind.CloseJump) closeJump(cpu, thread.currentFrame!, index - 1, target);
	else unwindLuaScopes(cpu, target, saved);
}

// A suspended __close names its catch by record index or by the
// complemented FRAME_PCALL slot. Slot zero is the end of the thread.
export function unwindLuaScopes(cpu: CPU, target: number, error: Value): void {
	const thread = cpu.activeThread;
	const keep = target >= 0 ? thread.protectedWord(target, ProtectedField.Caller)
		: target === -1 ? 0 : ~target - ((thread.stackRegisters.getTag(~target) >>> FRAME_LINK_SLOT_SHIFT) & 0xff);
	let index = thread.protectedDepth - 1;
	if (index >= 0 && index > target && thread.base > keep) thread.closeUpvaluesAbove(keep);
	for (; index >= 0 && index > target; --index) {
		const owner = thread.protectedWord(index, ProtectedField.Caller);
		if (target < -1 && owner <= keep) break;
		if ((thread.protectedWord(index, ProtectedField.Flags) & PROTECTED_CALL_KIND_MASK) !== ProtectedCallKind.ClosingSlot) continue;
		const value = thread.protectedValue(index);
		thread.protectedDepth = index;
		if (thread.base > owner) cpu.unwindToBase(owner);
		const kind = target === -1 ? ProtectedCallKind.CloseThread : ProtectedCallKind.CloseUnwind;
		if (!invokeUnwindMethod(cpu, kind, target, error, cpu.gc.tables.metafield(valuePayload(value), CLOSE_KEY), value)) return;
	}
	thread.protectedDepth = index + 1;
	cpu.unwindToBase(keep);
	if (target !== -1) { cpu.finishProtectedCallWithError(target, error); return; }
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
	// lj_err.c err_unwind / errfunc: stop at the innermost protected
	// link or at the issuer of a pending runtime continuation.
	let index = thread.protectedDepth - 1, flags = 0, kind: ProtectedCallKind = ProtectedCallKind.PCall;
	for (; index >= 0; --index) {
		flags = thread.protectedWord(index, ProtectedField.Flags);
		kind = flags & PROTECTED_CALL_KIND_MASK;
		if (kind !== ProtectedCallKind.ClosingSlot && kind !== ProtectedCallKind.CloseJump && kind !== ProtectedCallKind.CloseUnwind) break;
	}
	const caller = index >= 0 ? thread.protectedWord(index, ProtectedField.Caller) : 0;
	if (caller > thread.base) return false;
	for (const frame = cpu.indexedFrame.toRunning(thread.address); frame.base > caller; frame.toCaller()) {
		if (frame.flags & (FRAME_EXCEPTION | FRAME_COMPLETION)) return false;
		if ((frame.linkWord & FRAME_TYPE_MASK) !== FRAME_TYPE_PROTECTED) continue;
		const handler = thread.stackRegisters.get(frame.linkIndex - FRAME_SLOT_PROTECTED);
		if (valueTag(handler) === ValueTag.Integer) continue;
		const target = ~frame.linkIndex;
		if (isNil(handler) || reason === LUA_FAULT_REASON_OUT_OF_MEMORY) {
			unwindLuaScopes(cpu, target, propagatedError(error));
			return true;
		}
		// xpcall needs an unwind record only while its handler runs.
		const roots = cpu.localRoots.length;
		cpu.localRoots.push(error);
		try { index = thread.pushProtectedCall(ProtectedCallKind.XPCallBody, false, target, DISCARD_CALL_RESULT, handler); }
		finally { cpu.localRoots.length = roots; }
		kind = ProtectedCallKind.XPCallBody;
		flags = 0;
		break;
	}
	if (index < 0) return false;
	let target = kind === ProtectedCallKind.CloseThread ? -1 : index;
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
		const body = thread.protectedWord(index, ProtectedField.Base) | 0;
		if (body < 0) {
			thread.protectedDepth = index;
			target = body;
		} else if (kind === ProtectedCallKind.XPCallHandler) thread.setMessageHandlerDepth(index, 0);
	}
	unwindLuaScopes(cpu, target, propagatedError(error));
	return true;
}
