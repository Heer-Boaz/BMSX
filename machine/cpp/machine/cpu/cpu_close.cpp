#include "machine/cpu/cpu.h"

namespace bmsx {

void CPU::registerClosingSlot(CallFrame& frame, int a, Value value) {
	if (!valueIsTable(value) || isNil(TableRecord(m_heap, valuePayload(value)).metatableField(m_heap.closeKey)))
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	frame.thread->pushProtectedCall(ProtectedCallKind::ClosingSlot, false, {a, 0}, value);
}

void CPU::closeJump(CallFrame& frame, u32 index, u32 level) {
	Thread& thread = *frame.thread;
	for (;;) {
		const Value value = thread.protectedValue(index);
		thread.setProtectedDepth(index);
		const Value method = TableRecord(m_heap, valuePayload(value)).metatableField(m_heap.closeKey);
		if (!index || thread.closingIndex(level) < 0) {
			invokeImplicit(frame, CallResultPlacement::discard(), method, {&value, 1});
			return;
		}
		if (!invokeUnwindMethod(ProtectedCallKind::CloseJump, level, valueNil(), method, {&value, 1})) return;
		--index;
	}
}

bool CPU::invokeUnwindMethod(ProtectedCallKind kind, i32 target, Value saved, Value method, std::span<const Value> args) {
	auto roots = acquireLocalRoots();
	trackLocalRoot(method);
	trackLocalRoot(saved);
	for (Value arg : args) trackLocalRoot(arg);
	Thread& thread = *m_activeThread;
	const u32 index = thread.pushProtectedCall(kind, false, {target, CallResultPlacement::discard().word}, saved);
	invokeProtectedTarget(index, method, {nullptr, args.data(), 0, static_cast<int>(args.size())});
	// A builtin can complete in this call. Drain it here, not by recursively
	// entering the unwinder for every scope on the guest stack.
	return thread.protectedDepth() == index;
}

void CPU::finishUnwindMethod(u32 index, ProtectedCallKind kind, Value result) {
	Thread& thread = *m_activeThread;
	if (kind == ProtectedCallKind::XPCallHandler) {
		thread.setProtectedKind(index, ProtectedCallKind::XPCallBody);
		unwindLuaScopes(index, &result);
		return;
	}
	const i32 target = thread.protectedResult(index).base;
	const Value saved = thread.protectedValue(index);
	thread.setProtectedDepth(index);
	if (kind == ProtectedCallKind::CloseJump) closeJump(*thread.currentFrame, index - 1, target);
	else unwindLuaScopes(target, kind == ProtectedCallKind::CloseThread ? nullptr : &saved);
}

// The private entry retains the fourth result and its lexical level. A real guest call is the
// only suspension point; its continuation is part of the thread, not C++.
void CPU::unwindLuaScopes(i32 target, const Value* error) {
	Thread& thread = *m_activeThread;
	const u32 keep = target < 0 ? 0u : thread.protectedWord(target, ProtectedField::Caller) + 1u;
	const i32 top = static_cast<i32>(thread.protectedDepth()) - 1;
	if (top > target && thread.frameDepth() > keep) thread.closeFrameUpvalues(keep);
	for (i32 index = top; index > target; --index) {
		if ((thread.protectedWord(index, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK) != static_cast<u32>(ProtectedCallKind::ClosingSlot)) continue;
		const u32 owner = thread.protectedWord(index, ProtectedField::Caller);
		const Value value = thread.protectedValue(index), saved = error ? *error : valueNil();
		thread.setProtectedDepth(index);
		if (thread.frameDepth() > owner + 1) unwindToDepth(owner + 1);
		const std::array args{value, saved};
		const auto kind = target >= 0 ? ProtectedCallKind::CloseUnwind
			: error ? ProtectedCallKind::CloseFailedThread : ProtectedCallKind::CloseThread;
		if (!invokeUnwindMethod(kind, target, saved, TableRecord(m_heap, valuePayload(value)).metatableField(m_heap.closeKey),
			std::span(args).first(error ? 2 : 1))) return;
	}
	thread.setProtectedDepth(target + 1);
	unwindToDepth(keep);
	if (target >= 0) { finishProtectedCallWithError(target, *error); return; }
	thread.setStatus(ThreadStatus::Dead);
	thread.setEntry(0u);
	thread.setStackTop(0);
	thread.setError(error ? *error : valueNil());
	returnToResumer({nullptr, error, 0, error ? 1 : 0}, !error);
	thread.setError(valueNil());
}

bool CPU::handleProtectedCallError(Value error) {
	Thread& thread = *m_activeThread;
	for (u32 depth = thread.protectedDepth(); depth; --depth) {
		const u32 index = depth - 1;
		const auto kind = static_cast<ProtectedCallKind>(thread.protectedWord(index, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK);
		if (kind == ProtectedCallKind::ClosingSlot || kind == ProtectedCallKind::CloseJump || kind == ProtectedCallKind::CloseUnwind) continue;
		const u32 caller = thread.protectedWord(index, ProtectedField::Caller);
		if (caller >= thread.frameDepth()) return false;
		auto* frame = thread.currentFrame;
		for (u32 at = thread.frameDepth() - 1; at > caller; --at, frame = frame->previous)
			if (frame->hasControlFlag(FRAME_EXCEPTION | FRAME_COMPLETION)) return false;
		if (kind == ProtectedCallKind::XPCallBody) {
			// Run the message handler on the faulting stack; no new catch entry
			// (and therefore no allocation just to handle an allocation failure).
			thread.setProtectedKind(index, ProtectedCallKind::XPCallHandler);
			auto roots = acquireLocalRoots();
			trackLocalRoot(error);
			invokeProtectedTarget(index, thread.protectedValue(index), {nullptr, &error, 0, 1});
		} else if (kind == ProtectedCallKind::XPCallHandler) {
			finishUnwindMethod(index, kind, m_errorInErrorHandlingValue);
		} else unwindLuaScopes(kind == ProtectedCallKind::PCall ? static_cast<i32>(index) : -1, &error);
		return true;
	}
	return false;
}

} // namespace bmsx
