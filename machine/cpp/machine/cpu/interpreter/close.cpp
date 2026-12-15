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
			invokeImplicit(CallResultPlacement::discard(), method, {&value, 1});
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
	const i32 target = thread.protectedResult(index).base;
	if (kind == ProtectedCallKind::XPCallHandler) {
		if (target < 0) thread.setProtectedDepth(index);
		else thread.setMessageHandlerDepth(index, 0);
		unwindLuaScopes(target < 0 ? target : static_cast<i32>(index), propagatedError(result));
		return;
	}
	const Value saved = thread.protectedValue(index);
	thread.setProtectedDepth(index);
	if (kind == ProtectedCallKind::CloseJump) closeJump(*thread.currentFrame, index - 1, target);
	else unwindLuaScopes(target, saved);
}

// A suspended __close names its catch by record index or by the
// complemented FRAME_PCALL slot. Slot zero is the end of the thread.
void CPU::unwindLuaScopes(i32 target, Value error) {
	Thread& thread = *m_activeThread;
	const u32 keep = target >= 0 ? thread.protectedWord(target, ProtectedField::Caller)
		: target == -1 ? 0u : ~target - frameLinkRegister(thread.stack.get(~target));
	i32 index = static_cast<i32>(thread.protectedDepth()) - 1;
	if (index >= 0 && index > target && thread.base() > keep) thread.closeUpvaluesAbove(keep);
	for (; index >= 0 && index > target; --index) {
		const u32 owner = thread.protectedWord(index, ProtectedField::Caller);
		if (target < -1 && owner <= keep) break;
		if ((thread.protectedWord(index, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK) != static_cast<u32>(ProtectedCallKind::ClosingSlot)) continue;
		const Value value = thread.protectedValue(index);
		thread.setProtectedDepth(index);
		if (thread.base() > owner) unwindToBase(owner);
		const auto kind = target == -1 ? ProtectedCallKind::CloseThread : ProtectedCallKind::CloseUnwind;
		if (!invokeUnwindMethod(kind, target, error, TableRecord(m_heap, valuePayload(value)).metatableField(CLOSE_KEY), value)) return;
	}
	thread.setProtectedDepth(index + 1);
	unwindToBase(keep);
	if (target != -1) { finishProtectedCallWithError(target, error); return; }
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
	// lj_err.c err_unwind / errfunc: stop at the innermost protected
	// link or at the issuer of a pending runtime continuation.
	i32 index = static_cast<i32>(thread.protectedDepth()) - 1;
	u32 flags = 0;
	auto kind = ProtectedCallKind::PCall;
	for (; index >= 0; --index) {
		flags = thread.protectedWord(index, ProtectedField::Flags);
		kind = static_cast<ProtectedCallKind>(flags & PROTECTED_CALL_KIND_MASK);
		if (kind != ProtectedCallKind::ClosingSlot && kind != ProtectedCallKind::CloseJump && kind != ProtectedCallKind::CloseUnwind) break;
	}
	const u32 caller = index >= 0 ? thread.protectedWord(index, ProtectedField::Caller) : 0u;
	if (caller > thread.base()) return false;
	for (FrameCursor frame = ThreadRecord::runningFrame(m_memory, thread.address); frame.base > caller; frame.toCaller()) {
		if (frame.flags() & (FRAME_EXCEPTION | FRAME_COMPLETION)) return false;
		if ((valueHeader(*frame.linkSlot()) & FRAME_TYPE_MASK) != FRAME_TYPE_PROTECTED) continue;
		const Value handler = frame.linkSlot()[-FrameControlSlot::Protected];
		if (valueTag(handler) == ValueTag::Integer) continue;
		const i32 target = ~static_cast<i32>(frame.linkIndex());
		if (isNil(handler) || reason == LUA_FAULT_REASON_OUT_OF_MEMORY) {
			unwindLuaScopes(target, propagatedError(error));
			return true;
		}
		// xpcall needs an unwind record only while its handler runs.
		auto roots = acquireLocalRoots();
		trackLocalRoot(error);
		index = thread.pushProtectedCall(ProtectedCallKind::XPCallBody, false, {target, CallResultPlacement::discard().word}, handler);
		kind = ProtectedCallKind::XPCallBody;
		flags = 0;
		break;
	}
	if (index < 0) return false;
	i32 target = kind == ProtectedCallKind::CloseThread ? -1 : index;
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
		const i32 body = thread.protectedResult(index).base;
		if (body < 0) {
			thread.setProtectedDepth(index);
			target = body;
		} else if (kind == ProtectedCallKind::XPCallHandler) thread.setMessageHandlerDepth(index, 0);
	}
	unwindLuaScopes(target, propagatedError(error));
	return true;
}

} // namespace bmsx
