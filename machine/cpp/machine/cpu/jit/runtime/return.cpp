#include "machine/cpu/cpu.h"

#include <algorithm>

#include "machine/cpu/frame_placement.h"
#include "machine/cpu/jit/runtime/execution.h"

namespace bmsx {

void* CPU::tryReturnNativeFrame(NativeCpuRunState* run, const NativeBlockExitSite* exit) noexcept {
	auto& state = run->state;
	if (run->codeImage != state.frame->executionImage) return nullptr;
	state.publishRegisterBase();
	auto& leaving = *state.frame;
	auto* caller = leaving.previous;
	const auto* pending = leaving.pendingNativeCall;
	u32 flags = 0;
	if (pending) {
		if (!caller->pendingNativeCall && (caller->readAdmittedControl(FrameField::Flags) & FRAME_BANK_MASK) != run->frameBank)
			return nullptr;
	} else {
		flags = leaving.readAdmittedControl(FrameField::Flags);
		if (!caller || caller->executionImage != leaving.executionImage
			|| (caller->readAdmittedControl(FrameField::Flags) & FRAME_BANK_MASK) != run->frameBank
			|| (flags & FRAME_COMPLETION) != 0
			|| leaving.readAdmittedControl(FrameField::OpenHead) != 0)
			return nullptr;
	}

	auto& thread = *leaving.thread;
	const u32 receivingDepth = state.frameDepth - 1u;
	if (static_cast<int>(receivingDepth) <= run->targetDepth || run->cpu->retargetsHaltedFrame(thread, static_cast<int>(receivingDepth)))
		return nullptr;

	const auto& returned = exit->operands.returned;
	int source = returned.first;
	int produced = returned.produced;
	const auto& values = returned.fromArguments ? thread.stack : leaving.registers;
	if (returned.fromArguments) {
		if (!leaving.registers.containsRange(source, 1)) return nullptr;
		const auto start = leaving.registers.get(source);
		if (!valueIsInteger(start)) return nullptr;
		const int base = pending ? leaving.pendingNativeVarargBase : leaving.readAdmittedWindow(FrameField::VarargBase);
		const int available = std::max(state.stackOrigin + state.registerBase - base, 0);
		const int skip = static_cast<int>(std::min(static_cast<u32>(available), valuePayload(start)));
		source = base + skip;
		produced = produced < 0 ? available - skip : std::min(produced, available - skip);
	} else if (produced < 0) produced = std::max(state.physicalTop - state.registerBase - source, 0);
	const auto result = pending
		? CallResultPlacement::call(pending->operands.call.callee, pending->operands.call.requested)
		: CallResultPlacement::frame(leaving.readAdmittedWindow(FrameField::ReturnBase),
			leaving.readAdmittedWindow(FrameField::ReturnCount), flags);
	const auto placement = ValuePlacement::fit(produced, result.selected(produced));
	const int count = placement.count();
	const int extent = result.base + count;
	if (state.remainingCycles <= count
		|| (count != 0 && static_cast<size_t>(extent) > caller->registers.size())
		|| !values.containsRange(source, placement.copied))
		return nullptr;

	const u32 pc = pending ? pending->nextPc : caller->readAdmittedControl(FrameField::Pc);
	auto cell = pending ? pending->continuationCells[run->cartridgeSlot] : caller->nativeContinuationCells[run->cartridgeSlot];
	if (!cell || (!pending && caller->nativeContinuationPc != pc))
		cell = NativeCodeLookup::findEntryCellInRoot(run->codeRoot, pc);
	void* const target = cell && run->cpu->instructionImageForFrame(*caller, pc) == run->codeImage ? *cell : nullptr;

	// Place the return once even if the caller's next instruction needs
	// scalar dispatch. The admitted stack needs no growth or bus access.
	caller->registers.placeAdmitted(result.base, values, source, placement.copied, placement.padded);
	const int resultTop = caller->registerBase() + extent;
	const int nextTop = result.extendsTop()
		? std::max(caller->readAdmittedWindow(FrameField::Top), resultTop) : resultTop;
	if (pending) {
		run->writePendingFrame(leaving, exit->nextPc, state.physicalTop);
		if (run->firstPendingFrame == &leaving) run->firstPendingFrame = nullptr;
		thread.discardPendingFrame(leaving);
	} else {
		leaving.writeAdmittedControl(FrameField::Pc, exit->nextPc);
		leaving.setAdmittedPhysicalTop(state.physicalTop);
		thread.retireAdmittedFrame(leaving, *caller, receivingDepth);
	}
	state.frame = caller;
	state.frameDepth = receivingDepth;
	state.physicalTop = nextTop;
	state.closure = caller->pendingNativeCall ? caller->pendingNativeClosure : caller->readAdmittedControl(FrameField::Closure);
	state.registerBase = caller->registerBase();
	state.stackOrigin = caller->pendingNativeCall ? caller->pendingNativeStackBase : caller->readAdmittedWindow(FrameField::StackBase);
	state.windowWidth = static_cast<u32>(caller->registers.size()) + static_cast<u32>(state.registerBase);
	state.remainingCycles -= count;
	if (target) return target;
	void* const scalar = resumeScalarAfterNativeTransfer(*run, *exit, pc);
	caller->compilationEntry = true;
	if (pending) {
		// The discarded child never materialized this CALL's continuation.
		caller->nativeContinuationCells = pending->continuationCells;
		caller->nativeContinuationPc = pc;
	}
	return scalar;
}

} // namespace bmsx
