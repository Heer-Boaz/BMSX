#include "machine/cpu/cpu.h"

#include <algorithm>

#include "machine/cpu/frame_placement.h"
#include "machine/cpu/jit/runtime/execution.h"

namespace bmsx {

namespace {

// The already prepared code of a closure's function, as CPU::codeForFrame
// selects it. Null leaves the return to the semantic owner, which prepares it.
PreparedCode* residentCode(Memory& memory, Blua32ExecutionImage& image, u32 closure) {
	const u32 function = ClosureRecord::prototype(memory, closure);
	if (const i32 version = image.romFunctions.versionIndex(function); version >= 0)
		return image.romFunctions.prepared[version].get();
	const ClosureRecord::BindingFlags binding{memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS)};
	if (!binding.latched()) return nullptr;
	const auto versions = image.ramCode.find(function);
	if (versions == image.ramCode.end()) return nullptr;
	const FunctionEntry latched = ClosureRecord::readLatchedEntry(memory, closure);
	for (const auto& prepared : versions->second) if (prepared->entry == latched) return prepared.get();
	return nullptr;
}

} // namespace

void* CPU::tryReturnNativeFrame(NativeCpuRunState* run, const NativeBlockExitSite* exit) noexcept {
	auto& state = run->state;
	BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::None;)
	if (state.remainingCycles <= 0) { BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Credit;) return nullptr; }
	auto& leaving = *state.frame;
	auto& thread = *leaving.thread;
	const auto* pending = leaving.pendingNativeCall;
	// A pending activation returns to the view below it. A published one
	// has no caller view: its link names the caller's base, function and
	// resume position (LuaJIT's BC_RET, vm_arm.dasc: PC from the frame slot,
	// then the caller's function from its own frame slot).
	CallFrame* caller = nullptr;
	PreparedCode* code;
	i32 callerBase = 0;
	u32 resume = 0u;
	if (pending) {
		caller = &leaving == run->pendingFrames.data() ? thread.currentFrame : &leaving - 1;
		code = caller->code;
		if (!caller->pendingNativeCall && caller->executionImage != leaving.executionImage) {
			BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Bank;)
			return nullptr;
		}
	} else {
		// A thread's first frame, a protected target and a detached
		// activation return through the semantic owner.
		const Value* slot = leaving.linkSlot();
		const Value link = *slot;
		if ((valueHeader(link) & FRAME_TYPE_MASK) != 0u) {
			BMSX_TRACE_ONLY(run->returnCheck = (frameLinkFlags(link) & FRAME_PROTECTED) != 0 ? NativeReturnCheck::Protected : NativeReturnCheck::Completion;)
			return nullptr;
		}
		callerBase = static_cast<i32>(slot - thread.stack.slots()) - static_cast<i32>(frameLinkRegister(link));
		const u32 closure = thread.stack.admittedPayload(static_cast<size_t>(callerBase) - 1u);
		auto& image = *leaving.executionImage;
		if (ClosureRecord::domain(run->cpu->m_memory, closure) != image.executionDomainId) {
			BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Image;)
			return nullptr;
		}
		code = residentCode(run->cpu->m_memory, image, closure);
		resume = frameLinkIndex(link);
	}

	const u32 receivingDepth = state.frameDepth - 1u;
	if (static_cast<int>(receivingDepth) <= run->targetDepth || run->cpu->retargetsHaltedFrame(thread, static_cast<int>(receivingDepth))) {
		BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Depth;)
		return nullptr;
	}

	const auto& returned = exit->operands.returned;
	const int source = returned.first;
	const int produced = returned.produced < 0 ? std::max(state.registerTop - source, 0) : returned.produced;
	// A published frame's caller resumes at the linked position; the
	// receiver is the CALL word before it (CPU::callReceiver). A word that
	// must be prepared again is the semantic return's work.
	u32 pc = 0u;
	u32 callWord = 0u;
	// A published caller resumes with its function's registers
	// (CPU::publishCaller); a pending one never left them.
	size_t callerExtent;
	if (pending) { pc = pending->nextPc; callerExtent = caller->registers.size(); }
	else {
		if (!code || instructionOp(callWord = code->words[resume - 1u]) == dispatchByte(DispatchOp::Refresh)) {
			BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Window;)
			return nullptr;
		}
		pc = code->firstPc + resume * INSTRUCTION_BYTES;
		callerExtent = code->capacity;
	}
	const auto result = pending
		? CallResultPlacement::call(pending->operands.call.callee, pending->operands.call.requested)
		: CallResultPlacement{static_cast<i32>(instructionA(callWord)), instructionC(callWord)};
	const auto placement = ValuePlacement::fit(produced, result.selected(produced));
	const int count = placement.count();
	const int extent = result.base + count;
	if ((count != 0 && static_cast<size_t>(extent) > callerExtent)
		|| !leaving.registers.containsRange(source, placement.copied)) {
		BMSX_TRACE_ONLY(run->returnCheck = NativeReturnCheck::Window;)
		return nullptr;
	}

	auto cell = pending ? pending->continuationCell : nullptr;
	if (!cell && code) cell = code->entryCell(pc);
	void* const target = cell ? *cell : nullptr;

	// Place the return once even if the caller's next instruction needs
	// scalar dispatch. The admitted stack needs no growth or bus access.
	if (pending) {
		caller->registers.placeAdmitted(result.base, leaving.registers, source, placement.copied, placement.padded);
		--run->nextPendingFrame;
	} else {
		// A published frame slot becomes the plain closure before a result
		// can be placed on it (Thread::leaveFrame).
		const size_t slot = static_cast<size_t>(state.stackBase) - 1u;
		const u32 distance = leaving.varargDistance();
		thread.stack.setAdmitted(slot, valueClosure(thread.stack.admittedPayload(slot)));
		if (distance != 0u) thread.stack.setAdmitted(slot - distance, valueClosure(thread.stack.admittedPayload(slot)));
		// The running view becomes the caller's: the leaving window is read
		// through its own copy.
		const ValueSpan results = leaving.registers;
		CallFrame& view = thread.bindHandover(callerBase, callerExtent, leaving.executionImage);
		view.code = code;
		view.registers.placeAdmitted(result.base, results, source, placement.copied, placement.padded);
		thread.retireAdmittedFrame(receivingDepth);
		caller = thread.currentFrame;
	}
	state.frame = caller;
	state.frameDepth = receivingDepth;
	// The caller's MULTRES. Exact for an open request; for a fixed or
	// implicit request it is dead, and the same unconditional store is
	// cheaper than a test (same rule as the sljit return gate).
	state.registerTop = extent;
	state.closure = caller->pendingNativeCall ? caller->pendingNativeClosure : caller->closureAddress();
	state.stackBase = caller->stackBase();
	return target ? target : resumeScalarAfterNativeTransfer(*run, *exit, pc);
}

} // namespace bmsx
