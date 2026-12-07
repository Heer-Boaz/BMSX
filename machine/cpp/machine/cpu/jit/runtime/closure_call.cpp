#include "machine/cpu/cpu.h"

#include <algorithm>

#include "machine/cpu/frame_placement.h"
#include "machine/cpu/jit/runtime/execution.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {
namespace {

inline void enterNativeActivation(NativeCpuRunState& run, const NativeBlockExitSite& exit, CallFrame& callee,
	u32 closure, PreparedCode* code, int stackBase, u32 varargDistance, size_t capacity, int top) noexcept {
	auto& state = run.state;
	callee.executionImage = state.frame->executionImage;
	callee.code = code;
	callee.hotCallEntry = false;
	callee.registers = callee.thread->stack.subspan(stackBase, capacity);
	callee.pendingNativeClosure = closure;
	callee.pendingNativeStackBase = stackBase;
	callee.pendingNativeVarargDistance = varargDistance;
	callee.pendingNativeCall = &exit;
	if (!run.firstPendingFrame) run.firstPendingFrame = &callee;
	state.frame = &callee;
	++state.frameDepth;
	state.closure = closure;
	state.stackBase = stackBase;
	state.registerTop = top;
}

} // namespace

void NativeCpuRunState::materializeInline(NativeCpuRunState* run, const NativeBlockExitSite* exit,
	const u32* closures) noexcept {
	const auto* leaf = exit->activation;
	std::array<const NativeInlineActivation*, NATIVE_INLINE_DEPTH> chain;
	for (auto* f = leaf; f; f = f->parent) chain[f->depth - 1u] = f;
	auto& state = run->state;
	for (u16 i = 0; i < leaf->depth; ++i) {
		const auto& frame = *chain[i];
		const auto& layout = frame.target;
		const int base = state.stackBase + frame.call->operands.call.callee + 1;
		const int formals = layout.copied + layout.padded;
		state.registerTop = frame.call->top.resolve(state.registerTop);
		const u32 closure = frame.closure.address ? frame.closure.address : closures[i];
		const auto& functions = state.frame->executionImage->romFunctions;
		auto* code = functions.prepared[functions.versionIndex(layout.prototype)].get();
		enterNativeActivation(*run, *frame.call, *state.frame->next, closure, code, base, 0u,
			layout.capacity, formals);
	}
	state.registerCapacity = leaf->target.capacity;
	state.registerTop = exit->top.resolve(state.registerTop);
}

void NativeCpuRunState::writePendingFrame(CallFrame& frame, u32 callSlot, u32 callerResumeIndex) const noexcept {
	const auto base = frame.pendingNativeStackBase;
	const u32 distance = frame.pendingNativeVarargDistance;
	const auto closure = frame.pendingNativeClosure;
	const FrameEntryControl entry{0u,
		base, static_cast<i32>(frame.registers.size())};
	// An inlined call never stored its callee: the frame slot names it now,
	// with the link to its caller's resume position.
	if (distance != 0u) frame.thread->stack.setAdmitted(static_cast<size_t>(base) - 1u, frameVarargSlotValue(closure, distance));
	frame.thread->stack.setAdmitted(static_cast<size_t>(base) - 1u - distance, frameSlotValue(closure, callSlot, callerResumeIndex));
	entry.writeWords([&frame](FrameField field, u32 word) { frame.writeAdmittedControl(field, word); });
}

void NativeCpuRunState::publishActivation(u32 pc) noexcept {
	if (!firstPendingFrame) {
		state.frame->thread->setAdmittedPc(pc);
		state.frame->thread->setAdmittedMultres(state.registerTop);
		return;
	}

	auto* callee = firstPendingFrame;
	auto& parent = *callee->previous;
	auto& thread = *parent.thread;
	const auto& firstCall = *callee->pendingNativeCall;
	thread.setAdmittedMultres(state.registerTop);
	parent.nativeContinuationCell = firstCall.continuationCell;
	parent.nativeContinuationPc = firstCall.nextPc;
	u32 callerResumeIndex = parent.code->index(firstCall.nextPc);
	i32 callerBase = parent.stackBase();
	for (;;) {
		const bool current = callee == state.frame;
		const auto* nextCall = current ? nullptr : callee->next->pendingNativeCall;
		const auto resume = current ? pc : nextCall->nextPc;
		const i32 base = callee->pendingNativeStackBase;
		writePendingFrame(*callee, static_cast<u32>(base - 1 - static_cast<i32>(callee->pendingNativeVarargDistance) - callerBase), callerResumeIndex);
		callerBase = base;
		if (!current) callerResumeIndex = callee->code->index(resume);
		callee->pendingNativeCall = nullptr;
		callee->nativeContinuationPc = resume;
		callee->nativeContinuationCell = current ? decltype(callee->nativeContinuationCell){} : nextCall->continuationCell;
		if (current) break;
		callee = callee->next;
	}
	// The running frame's position; each frame below resumes at the link above it.
	thread.setAdmittedPc(pc);
	thread.publishAdmittedFrame(*callee, state.frameDepth, state.stackBase + static_cast<i32>(callee->registers.size()));
	firstPendingFrame = nullptr;
}

std::optional<NativeFixedCallPlan> CPU::captureNativeFixedCall(Blua32ExecutionImage& image, u32 prototype, int supplied) const {
	const auto version = image.romFunctions.find(prototype);
	if (!version) return std::nullopt;
	const FunctionEntry* function = &version->entry;

	if ((function->flags & BLUA32_FUNCTION_VARARG) != 0) return std::nullopt;
	const auto layout = ArgumentPlacement::forEntry(0, supplied, *function);
	if (!layout) return std::nullopt;
	return NativeFixedCallPlan{prototype, function->codeAddress, static_cast<u32>(layout->capacity),
		layout->formals.copied, layout->formals.padded};
}

void* CPU::resumeScalarAfterNativeTransfer(NativeCpuRunState& run, const NativeBlockExitSite& exit, u32 pc) noexcept {
	BMSX_TRACE_ONLY(run.witness = {.kind = exit.exit, .route = NativeExitRoute::Transfer, .reason = NativeStopReason::NoEntry,
		.site = exit.currentPc, .target = pc, .credit = run.state.remainingCycles};)
	auto& cpu = *run.cpu;
	cpu.m_currentInstructionPc = exit.currentPc;
	cpu.lastPc = exit.lastPc;
	// Native transfers stay in the currently bound image. Attribute the
	// executed instruction before publishing the receiving activation.
	cpu.m_lastExecutionDomainId = cpu.m_activeExecutionDomainId;
	cpu.instructionBudgetRemaining = run.state.remainingCycles;
	run.publishActivation(pc);
	// The transfer is committed. Null instead declines it and runs the
	// original CALL or RET in the semantic dispatcher.
	return nativeBlockGate().complete;
}

void* CPU::tryCallNativeFrame(NativeCpuRunState* run, const NativeBlockExitSite* exit) noexcept {
	auto& cpu = *run->cpu;
	auto& state = run->state;
	auto& caller = *state.frame;
	const auto& call = exit->operands.call;
	if (exit->callStrategy == NativeCallStrategy::Fixed) return tryCallNativeFixedFrame(run, exit);
	const int base = call.callee;
	// Run-state frames are bound to the linear value slots of the grant.
	switch (caller.registers.tag(base)) {
		case ValueTag::BuiltinFunction: {
			const u32 builtin = caller.registers.admittedPayload(base);
			return nativeBuiltinLeafId(builtin) ? tryRunNativeBuiltinLeaf(run, exit, builtin) : nullptr;
		}
		case ValueTag::Closure: if (state.remainingCycles <= 0) return nullptr; break;
		default: return nullptr;
	}

	const u32 closure = caller.registers.admittedPayload(base);
	const ClosureRecord::BindingFlags binding{cpu.m_memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS)};
	auto& image = *caller.executionImage;
	if (binding.domain() != image.executionDomainId) return nullptr;
	const u32 functionAddress = cpu.m_memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS);

	FunctionEntry latched;
	const FunctionEntry* function;
	PreparedCode* code = nullptr;
	if (binding.latched()) {
		latched = ClosureRecord::readLatchedEntry(cpu.m_memory, closure);
		function = &latched;
		const auto versions = image.ramCode.find(functionAddress);
		if (versions != image.ramCode.end())
			for (const auto& prepared : versions->second) if (prepared->entry == latched) { code = prepared.get(); break; }
	} else {
		const i32 version = image.romFunctions.versionIndex(functionAddress);
		if (version < 0) return nullptr;
		function = &image.romFunctions.versions[version].entry;
		code = image.romFunctions.prepared[version].get();
	}

	// The actual invocation chooses the prototype. The code/cell is borrowed
	// from that prototype rather than rediscovered through a bus/page index.
	if (exit->callStrategy == NativeCallStrategy::Observe && !binding.latched()) {
		if (const auto plan = cpu.captureNativeFixedCall(image, functionAddress, call.supplied)) {
			std::construct_at(&exit->fixedCall, NativeFixedCallBinding{*plan, code, code ? code->entryCell(plan->entryPc) : nullptr});
			exit->callStrategy = NativeCallStrategy::Fixed;
			return tryCallNativeFixedFrame(run, exit);
		}
	}

	// The caller's native grant has already admitted the contiguous thread
	// backing and paid the instruction prefix. This path cannot grow it.
	auto& thread = *caller.thread;
	const u32 depth = state.frameDepth + 1u;
	auto* callee = thread.retainedFrameForEntry(caller, depth);
	if (!callee || cpu.retargetsHaltedFrame(thread, depth)) return nullptr;
	const int supplied = call.supplied < 0 ? std::max(state.registerTop - base - 1, 0) : call.supplied;
	const auto admitted = ArgumentPlacement::forEntry(state.stackBase + base + 1, supplied, *function);
	if (!admitted) return nullptr;
	const auto& placement = *admitted;
	// The semantic CALL refuses a captured frame slot.
	if (thread.capturesFrameSlot(placement.argumentBase, placement.frameSlot())) return nullptr;
	const size_t stackBase = placement.stackBase;
	if (stackBase > thread.stackCapacity || placement.capacity > thread.stackCapacity - stackBase) return nullptr;

	const auto cell = code ? code->entryCell(function->codeAddress) : nullptr;
	void* const target = cell ? *cell : nullptr;

	// Admission of the activation is independent of code residency. Only
	// requests that need the semantic CALL path are still unplaced.
	const auto [copied, padded] = placement.formals;
	if (placement.relocatesFormals) {
		thread.stack.placeAdmitted(placement.stackBase, thread.stack, placement.argumentBase, copied, padded);
		thread.stack.clearAdmitted(placement.argumentBase, copied);
		thread.stack.setAdmitted(placement.frameSlot(), valueClosure(closure));
	} else {
		thread.stack.clearAdmitted(placement.stackBase + copied, padded);
	}
	enterNativeActivation(*run, *exit, *callee, closure, code, placement.stackBase, placement.varargDistance(),
		placement.capacity, placement.top());
	callee->hotCallEntry = !target;
	return target ? target : resumeScalarAfterNativeTransfer(*run, *exit, function->codeAddress);
}

void* CPU::tryCallNativeFixedFrame(NativeCpuRunState* run, const NativeBlockExitSite* exit) noexcept {
	auto& cpu = *run->cpu;
	auto& state = run->state;
	auto& caller = *state.frame;
	const auto& call = exit->operands.call;
	auto& binding = exit->fixedCall;
	const auto& plan = binding.plan;
	if (state.remainingCycles <= 0) return nullptr;
	const int base = call.callee;
	const auto miss = [&] {

		exit->callStrategy = NativeCallStrategy::Generic;
		return tryCallNativeFrame(run, exit);
	};
	// A prototype version identifies code and frame layout, never captures.
	// The actual heap closure remains the owner of every capture slot.
	if (caller.registers.tag(base) != ValueTag::Closure) {
		return miss();
	}
	const u32 closure = caller.registers.admittedPayload(base);
	const ClosureRecord::BindingFlags flags{cpu.m_memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS)};
	if (flags.latched() || flags.domain() != caller.executionImage->executionDomainId
		|| cpu.m_memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS) != plan.prototype) {
		return miss();
	}

	if (!binding.code) {
		const auto& directory = caller.executionImage->romFunctions;
		binding.code = directory.prepared[directory.versionIndex(plan.prototype)].get();
	}
	if (!binding.entryCell && binding.code) binding.entryCell = binding.code->entryCell(plan.entryPc);
	void* const target = binding.entryCell ? *binding.entryCell : nullptr;
	auto& thread = *caller.thread;
	const u32 depth = state.frameDepth + 1u;
	auto* callee = thread.retainedFrameForEntry(caller, depth);
	if (!callee || cpu.retargetsHaltedFrame(thread, depth)) return nullptr;
	const i32 stackBase = state.stackBase + base + 1;
	if (static_cast<size_t>(stackBase) + plan.capacity > thread.stackCapacity) return nullptr;
	// The semantic CALL refuses a captured frame slot.
	if (thread.capturesFrameSlot(stackBase, stackBase - 1)) return nullptr;

	const int top = plan.copied + plan.padded;
	thread.stack.clearAdmitted(stackBase + plan.copied, plan.padded);
	enterNativeActivation(*run, *exit, *callee, closure, binding.code, stackBase, 0u, plan.capacity, top);
	callee->hotCallEntry = !target;
	return target ? target : resumeScalarAfterNativeTransfer(*run, *exit, plan.entryPc);
}

int CPU::placeNativeVarargs(NativeBlockRunState* state, int first, int requested) noexcept {
	auto& frame = *state->frame;
	const bool pending = frame.pendingNativeCall != nullptr;
	const u32 distance = pending ? frame.pendingNativeVarargDistance : frame.varargDistance();
	const u32 numParams = frame.code->entry.numParams;
	const int available = frameVarargCount(distance, numParams);
	const bool open = requested < 0;
	const auto placement = ValuePlacement::fit(available, open ? available : requested);
	const int count = placement.count();
	const int top = first + count;
	const int capacity = pending ? static_cast<int>(frame.registers.size())
		: frame.readAdmittedWindow(FrameField::StackCapacity);
	if (count != 0 && top > capacity) return 0;

	const int source = (pending ? state->stackBase : frame.readAdmittedWindow(FrameField::StackBase))
		- static_cast<int>(distance) + static_cast<int>(numParams);
	frame.registers.placeAdmitted(first, frame.thread->stack, source, placement.copied, placement.padded);
	if (open) state->registerTop = top;
	return 1;
}

} // namespace bmsx
