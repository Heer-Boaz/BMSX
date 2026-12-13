import type { CPU } from '../cpu';
import { CLOSE_KEY } from '../../../spec/blua32/machine_strings';
import { ValueTag, valuePayload } from '../../../spec/blua32/value';
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { valueTable, valueNil, isNil } from '../values/value';
import { LuaExecutionError } from '../errors';
import { ProtectedCallKind, DISCARD_CALL_RESULT, type CallFrame } from '../frames/call_state';

export function registerClosingSlot(cpu: CPU, frame: CallFrame, a: number): void {
	const tag = frame.registers.getTag(a);
	if (tag <= ValueTag.False) return;
	if (tag !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const address = frame.registers.getPayload(a);
	if (isNil(cpu.gc.tables.metafield(address, CLOSE_KEY)))
		throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	frame.thread.pushProtectedCall(ProtectedCallKind.ClosingSlot, false, a, 0, valueTable(address));
}

// PC is already at the jump target. Extra records exist only while Lua
// actually runs a handler with further close/unwind work left to do.
export function closeJump(cpu: CPU, frame: CallFrame, index: number, level: number): void {
	const thread = frame.thread;
	for (;; --index) {
		const value = thread.protectedValue(index);
		thread.protectedDepth = index;
		const method = cpu.gc.tables.metafield(valuePayload(value), CLOSE_KEY);
		if (!index || thread.closingIndex(level) < 0) {
			cpu.invokeImplicit(frame, method, 0, DISCARD_CALL_RESULT, value);
			return;
		}
		if (!cpu.invokeUnwindMethod(ProtectedCallKind.CloseJump, level, valueNil(), method, value)) return;
	}
}
