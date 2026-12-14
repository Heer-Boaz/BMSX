#include "machine/cpu/cpu.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

void CPU::registerClosingSlot(CallFrame& frame, int a, Value value) {
	if (!valueIsTable(value) || isNil(TableRecord(m_heap, valuePayload(value)).metatableField(CLOSE_KEY)))
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	frame.thread->pushProtectedCall(ProtectedCallKind::ClosingSlot, false, {a, 0}, value);
}

void CPU::closeJump(CallFrame& frame, u32 index, u32 level) {
	Thread& thread = *frame.thread;
	for (;;) {
		const Value value = thread.protectedValue(index);
		thread.setProtectedDepth(index);
		const Value method = TableRecord(m_heap, valuePayload(value)).metatableField(CLOSE_KEY);
		if (!index || thread.closingIndex(frame.stackBase(), level) < 0) {
			invokeImplicit(frame, CallResultPlacement::discard(), method, {&value, 1});
			return;
		}
		if (!invokeUnwindMethod(ProtectedCallKind::CloseJump, level, valueNil(), method, value)) return;
		--index;
	}
}

bool CPU::invokeUnwindMethod(ProtectedCallKind kind, i32 target, Value error, Value method, Value self) {
	auto roots = acquireLocalRoots();
	trackLocalRoot(method);
	trackLocalRoot(error);
	trackLocalRoot(self);
	Thread& thread = *m_activeThread;
	const u32 index = thread.pushProtectedCall(kind, false, {target, CallResultPlacement::discard().word}, error);
	const std::array args{self, error};
	invokeProtectedTarget(index, method, {nullptr, args.data(), 0, isNil(error) ? 1 : 2});
	// A builtin can complete in this call. Drain it here, not by recursively
	// entering the unwinder for every scope on the guest stack.
	return thread.protectedDepth() == index;
}

// Only the propagated object is non-nil. The message handler takes the original argument.
Value CPU::propagatedError(Value error) const {
	return isNil(error) ? valueString(luaFaultMessageString(LUA_FAULT_REASON_EXPLICIT_ERROR)) : error;
}

void CPU::finishUnwindMethod(u32 index, ProtectedCallKind kind, Value result) {
	Thread& thread = *m_activeThread;
	if (kind == ProtectedCallKind::XPCallHandler) {
		thread.setMessageHandlerDepth(index, 0);
		unwindLuaScopes(index, propagatedError(result));
		return;
	}
	const i32 target = thread.protectedResult(index).base;
	const Value saved = thread.protectedValue(index);
	thread.setProtectedDepth(index);
	if (kind == ProtectedCallKind::CloseJump) closeJump(*thread.currentFrame, index - 1, target);
	else unwindLuaScopes(target, saved);
}

// The private entry retains the fourth result and its lexical level. A real guest call is the
// only suspension point; its continuation is part of the thread, not C++.
void CPU::unwindLuaScopes(i32 target, Value error) {
	Thread& thread = *m_activeThread;
	// Frames above this base go: all of them for a thread that ends.
	const u32 keep = target < 0 ? 0u : thread.protectedWord(target, ProtectedField::Caller);
	const i32 top = static_cast<i32>(thread.protectedDepth()) - 1;
	if (top > target && thread.base() > keep) thread.closeUpvaluesAbove(keep);
	for (i32 index = top; index > target; --index) {
		if ((thread.protectedWord(index, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK) != static_cast<u32>(ProtectedCallKind::ClosingSlot)) continue;
		const u32 owner = thread.protectedWord(index, ProtectedField::Caller);
		const Value value = thread.protectedValue(index);
		thread.setProtectedDepth(index);
		if (thread.base() > owner) unwindToBase(owner);
		const auto kind = target >= 0 ? ProtectedCallKind::CloseUnwind : ProtectedCallKind::CloseThread;
		if (!invokeUnwindMethod(kind, target, error, TableRecord(m_heap, valuePayload(value)).metatableField(CLOSE_KEY), value)) return;
	}
	thread.setProtectedDepth(target + 1);
	unwindToBase(keep);
	if (target >= 0) { finishProtectedCallWithError(target, error); return; }
	thread.setStatus(ThreadStatus::Dead);
	thread.setEntry(valueNil());
	thread.setStackTop(0);
	thread.setError(error);
	const bool success = isNil(error);
	returnToResumer({nullptr, &error, 0, success ? 0 : 1}, success);
	thread.setError(valueNil());
}

bool CPU::handleProtectedCallError(u32 reason, Value error) {
	Thread& thread = *m_activeThread;
	for (u32 depth = thread.protectedDepth(); depth; --depth) {
		const u32 index = depth - 1;
		const u32 flags = thread.protectedWord(index, ProtectedField::Flags);
		const auto kind = static_cast<ProtectedCallKind>(flags & PROTECTED_CALL_KIND_MASK);
		if (kind == ProtectedCallKind::ClosingSlot || kind == ProtectedCallKind::CloseJump || kind == ProtectedCallKind::CloseUnwind) continue;
		const u32 caller = thread.protectedWord(index, ProtectedField::Caller);
		if (caller > thread.base()) return false;
		// The issuer is live: the walk ends at its base.
		for (FrameCursor frame = ThreadRecord::runningFrame(m_memory, thread.address); frame.base > caller; frame.toCaller())
			if ((frame.flags() & (FRAME_EXCEPTION | FRAME_COMPLETION)) != 0u) return false;
		if (kind == ProtectedCallKind::XPCallBody || kind == ProtectedCallKind::XPCallHandler) {
			const u32 nesting = (flags >> PROTECTED_HANDLER_SHIFT) & MAX_MESSAGE_HANDLER_DEPTH;
			if (reason != LUA_FAULT_REASON_OUT_OF_MEMORY && nesting < MAX_MESSAGE_HANDLER_DEPTH) {
				thread.setMessageHandlerDepth(index, nesting + 1);
				auto roots = acquireLocalRoots();
				trackLocalRoot(error);
				invokeProtectedTarget(index, thread.protectedValue(index), {nullptr, &error, 0, 1});
				return true;
			}
			if (reason != LUA_FAULT_REASON_OUT_OF_MEMORY) error = valueString(ERROR_IN_ERROR_HANDLING_STRING);
			if (kind == ProtectedCallKind::XPCallHandler) thread.setMessageHandlerDepth(index, 0);
		}
		unwindLuaScopes(kind == ProtectedCallKind::CloseThread ? -1 : static_cast<i32>(index), propagatedError(error));
		return true;
	}
	return false;
}

} // namespace bmsx
