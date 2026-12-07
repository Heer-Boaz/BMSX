#include "machine/cpu/cpu.h"

#include <algorithm>

#include "machine/cpu/frame_placement.h"
#include "machine/cpu/jit/runtime/execution.h"

namespace bmsx {

void* CPU::tryReturnNativeFrame(NativeCpuRunState* run, const NativeBlockExitSite* exit) noexcept {
	auto& state = run->state;
	BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::None;)
	if (state.remainingCycles <= 0) { BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Credit;) return nullptr; }
	auto& leaving = *state.frame;
	auto* caller = leaving.previous;
	const auto* pending = leaving.pendingNativeCall;
	u32 flags = 0;
	if (pending) {
		if (!caller->pendingNativeCall && (caller->readAdmittedControl(FrameField::Flags) & FRAME_BANK_MASK) != run->frameBank) {
			BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Bank;)
			return nullptr;
		}
	} else {
		flags = leaving.readAdmittedControl(FrameField::Flags);
		if (!caller || caller->executionImage != leaving.executionImage
			|| (caller->readAdmittedControl(FrameField::Flags) & FRAME_BANK_MASK) != run->frameBank
			|| (flags & FRAME_SPECIAL_RETURN) != 0) {
			BMSX_TRACE_ONLY(run->returnCheck = !caller ? NativeReturnCheck::NoCaller :
				caller->executionImage != leaving.executionImage ? NativeReturnCheck::Image :
				(caller->readAdmittedControl(FrameField::Flags) & FRAME_BANK_MASK) != run->frameBank ? NativeReturnCheck::Bank :
				(flags & FRAME_PROTECTED) != 0 ? NativeReturnCheck::Protected : NativeReturnCheck::Completion;)
			return nullptr;
		}
	}

	auto& thread = *leaving.thread;
	const u32 receivingDepth = state.frameDepth - 1u;
	if (static_cast<int>(receivingDepth) <= run->targetDepth || run->cpu->retargetsHaltedFrame(thread, static_cast<int>(receivingDepth))) {
		BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Depth;)
		return nullptr;
	}

	const auto& returned = exit->operands.returned;
	const int source = returned.first;
	const int produced = returned.produced < 0 ? std::max(state.registerTop - source, 0) : returned.produced;
	// A published frame's link names where its caller resumes; the receiver
	// is the CALL word before it (CPU::callReceiver). A word that must be
	// prepared again is the semantic return's work.
	u32 pc = 0u;
	u32 callWord = 0u;
	if (pending) pc = pending->nextPc;
	else {
		const PreparedCode* code = caller->code;
		const u32 resume = leaving.callerResumeIndex();
		if (!code || instructionOp(callWord = code->words[resume - 1u]) == dispatchByte(DispatchOp::Refresh)) {
			BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Window;)
			return nullptr;
		}
		pc = code->firstPc + resume * INSTRUCTION_BYTES;
	}
	const auto result = pending
		? CallResultPlacement::call(pending->operands.call.callee, pending->operands.call.requested)
		: CallResultPlacement{static_cast<i32>(instructionA(callWord)), instructionC(callWord)};
	const auto placement = ValuePlacement::fit(produced, result.selected(produced));
	const int count = placement.count();
	const int extent = result.base + count;
	if ((count != 0 && static_cast<size_t>(extent) > caller->registers.size())
		|| !leaving.registers.containsRange(source, placement.copied)) {
		BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Window;)
		return nullptr;
	}

	auto cell = pending ? pending->continuationCell : caller->nativeContinuationCell;
	if (!cell || (!pending && caller->nativeContinuationPc != pc))
		cell = caller->code ? caller->code->entryCell(pc) : nullptr;
	void* const target = cell ? *cell : nullptr;

	// Place the return once even if the caller's next instruction needs
	// scalar dispatch. The admitted stack needs no growth or bus access.
	if (!pending) {
		// A published frame slot becomes the plain closure before a result
		// can be placed on it (Thread::leaveFrame).
		const size_t slot = static_cast<size_t>(state.stackBase) - 1u;
		const u32 distance = leaving.varargDistance();
		thread.stack.setAdmitted(slot, valueClosure(thread.stack.admittedPayload(slot)));
		if (distance != 0u) thread.stack.setAdmitted(slot - distance, valueClosure(thread.stack.admittedPayload(slot)));
	}
	caller->registers.placeAdmitted(result.base, leaving.registers, source, placement.copied, placement.padded);
	if (pending) {
		if (run->firstPendingFrame == &leaving) run->firstPendingFrame = nullptr;
		thread.discardPendingFrame(leaving);
	} else {
		thread.retireAdmittedFrame(leaving, *caller, receivingDepth);
	}
	state.frame = caller;
	state.frameDepth = receivingDepth;
	// The caller's MULTRES. Exact for an open request; for a fixed or
	// implicit request it is dead, and the same unconditional store is
	// cheaper than a test (same rule as the sljit return gate).
	state.registerTop = extent;
	state.closure = caller->pendingNativeCall ? caller->pendingNativeClosure : caller->closureAddress();
	state.stackBase = caller->pendingNativeCall ? caller->pendingNativeStackBase : caller->readAdmittedWindow(FrameField::StackBase);
	if (target) return target;
	void* const scalar = resumeScalarAfterNativeTransfer(*run, *exit, pc);
	if (pending) {
		// The discarded child never materialized this CALL's continuation.
		caller->nativeContinuationCell = pending->continuationCell;
		caller->nativeContinuationPc = pc;
	}
	return scalar;
}

} // namespace bmsx
