#include "machine/cpu/cpu.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

void CPU::registerClosingSlot(CallFrame& frame, int a, Value value) {
	if (!valueIsTable(value) || isNil(TableRecord(m_heap, valuePayload(value)).metatableField(CLOSE_KEY)))
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	frame.thread->pushClosing(static_cast<u32>(a), value);
}

// Call value:__close(error) on top of the running frame. Its continuation
// goes on with what closes it: the next value of the scope, the unwind to a
// pcall, or the end of the thread. The error in flight waits in the frame.
void CPU::invokeClose(u32 continuation, Value value, Value error) {
	Thread& thread = *m_activeThread;
	auto roots = acquireLocalRoots();
	trackLocalRoot(value);
	trackLocalRoot(error);
	const Value method = TableRecord(m_heap, valuePayload(value)).metatableField(CLOSE_KEY);
	trackLocalRoot(method);
	const int count = isNil(error) ? 1 : 2;
	// A scope's close returns to its UCLO, which then closes the next value.
	const bool scope = continuation == FrameCont::Nop;
	const auto placed = linkDetached(method, count, continuation, FRAME_IMPLICIT_RESULT,
		scope ? valueInteger(thread.multres()) : error, thread.stackTop(), scope ? thread.pc() - INSTRUCTION_BYTES : thread.pc());
	thread.stack.set(placed.arguments, value);
	if (count == 2) thread.stack.set(placed.arguments + 1, error);
	enterFrame(placed.slot, placed.arguments - placed.slot - 1 + count);
}

// BC_UCLO with a value to close (Lua 5.5 luaF_close): one __close per pass.
void CPU::closeScope(CallFrame& frame) {
	Thread& thread = *frame.thread;
	const u32 index = thread.protectedDepth() - 1u;
	const Value value = thread.protectedValue(index);
	thread.setProtectedDepth(index);
	invokeClose(FrameCont::Nop, value, valueNil());
}

// Only the propagated object is non-nil. The message handler takes the original argument.
Value CPU::propagatedError(Value error) const {
	return isNil(error) ? valueString(luaFaultMessageString(LUA_FAULT_REASON_EXPLICIT_ERROR)) : error;
}

// coroutine.close (Lua 5.5 lua_closethread): the pending __close methods of
// the active thread run top-down, each on the frame that owns its value. Then
// the thread ends and its resumer's close gets true, or false and the error.
void CPU::closeThread(Value error) {
	Thread& thread = *m_activeThread;
	if (const u32 depth = thread.protectedDepth()) {
		const Value value = thread.protectedValue(depth - 1u);
		const u32 owner = thread.protectedWord(depth - 1u, ProtectedField::Caller);
		thread.setProtectedDepth(depth - 1u);
		if (thread.base() > owner) unwindToBase(owner);
		invokeClose(FrameCont::CloseThread, value, error);
		return;
	}
	unwindToBase(0u);
	thread.setStatus(ThreadStatus::Dead);
	thread.setEntry(valueNil());
	thread.setStackTop(0);
	thread.setError(error);
	const auto results = handToResumer(thread, 0, 0, isNil(error), error);
	thread.setError(valueNil());
	returnValues(results);
}

// vm_arm.dasc ->vm_unwind_ff after lj_err.c err_unwind found the pcall whose
// frame has this base: close what the frames above it still own (Lua 5.5
// luaD_closeprotected), then false and the error are the pcall's results.
void CPU::unwindToCatch(u32 pcallBase, Value error) {
	Thread& thread = *m_activeThread;
	if (thread.base() > pcallBase) thread.closeUpvaluesAbove(pcallBase);
	if (const u32 depth = thread.protectedDepth()) {
		const u32 owner = thread.protectedWord(depth - 1u, ProtectedField::Caller);
		if (owner > pcallBase) {
			const Value value = thread.protectedValue(depth - 1u);
			thread.setProtectedDepth(depth - 1u);
			if (thread.base() > owner) unwindToBase(owner);
			invokeClose(FrameCont::CloseUnwind, value, error);
			return;
		}
	}
	auto roots = acquireLocalRoots();
	trackLocalRoot(error);
	unwindToBase(pcallBase);
	const i32 base = static_cast<i32>(pcallBase);
	const Value link = thread.stack.get(base - 1);
	thread.reserveFrame(static_cast<size_t>(base + 1));
	thread.stack.setPrimitive(base - 1, ValueTag::False);
	thread.stack.set(base, error);
	returnValues({link, base - 1, base - 1, 2});
}

// lj_err.c err_unwind: walk the frames from the running one. False when
// nothing on this thread catches the error. `handled`: the message handler
// already ran, or a __close goes on with an unwind in progress.
bool CPU::unwindError(u32 reason, Value error, bool handled) {
	Thread& thread = *m_activeThread;
	if (!thread.currentFrame) return false;
	u32 handlers = 0;
	for (FrameCursor frame = ThreadRecord::runningFrame(m_memory, thread.address); frame.base; frame.toCaller()) {
		const Value* slot = frame.linkSlot();
		const u32 type = valueHeader(*slot) & FRAME_TYPE_MASK;
		if (type == FRAME_TYPE_DETACHED) {
			const u32 flags = frameDeltaSlot(*slot);
			// A host or exception boundary is not a catch.
			if ((flags & (FRAME_EXCEPTION | FRAME_COMPLETION)) != 0u) return false;
			if ((flags & FRAME_IMPLICIT_RESULT) == 0u) continue;
			const u32 kind = valuePayload(slot[-FrameControlSlot::Continuation]);
			if (kind == FrameCont::ErrHandler) ++handlers;
			else if (kind == FrameCont::CloseThread) {
				// The thread close catches: this __close is over, the new error goes on.
				frame.toCaller();
				auto roots = acquireLocalRoots();
				trackLocalRoot(error);
				unwindToBase(frame.base);
				closeThread(propagatedError(error));
				return true;
			}
			continue;
		}
		if (type != FRAME_TYPE_PROTECTED) continue;
		const u32 delta = frameLinkDelta(*slot);
		const u32 pcallBase = frame.linkIndex() + 1u - delta;
		const Value handler = delta == 2u ? frame.stack[pcallBase] : valueNil();
		if (!handled && !isNil(handler) && reason != LUA_FAULT_REASON_OUT_OF_MEMORY) {
			if (handlers < MAX_MESSAGE_HANDLER_DEPTH) {
				// lj_err.c lj_err_run: the handler runs on top of the frames it reports on.
				auto roots = acquireLocalRoots();
				trackLocalRoot(error);
				const auto placed = linkDetached(handler, 1, FrameCont::ErrHandler, FRAME_IMPLICIT_RESULT, valueNil(), thread.stackTop(), thread.pc());
				thread.stack.set(placed.arguments, error);
				enterFrame(placed.slot, placed.arguments - placed.slot);
				return true;
			}
			error = valueString(ERROR_IN_ERROR_HANDLING_STRING);
		}
		unwindToCatch(pcallBase, propagatedError(error));
		return true;
	}
	return false;
}

} // namespace bmsx
