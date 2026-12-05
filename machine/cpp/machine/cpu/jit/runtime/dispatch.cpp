#include "machine/cpu/string_library.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/numeric_for.h"
#include "machine/cpu/frame_placement.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/runtime/execution.h"
#include "machine/cpu/upvalue.h"
#include "machine/cpu/value_arithmetic.h"
#include "machine/cpu/value_length.h"

#include <algorithm>

#include "machine/common/numeric.h"
#include "machine/devices/irq/controller.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {

namespace {
enum class NativeBlockTransition : u8 {
	Redispatch,
	RebindFrame,
	// The same frame/image remains active; its register storage may have changed.
	NextInstruction,
	// Read-only lookup plus a result write in the already-admitted window.
	SameWindow,
};
} // namespace

#include "machine/cpu/cpu_calls.inl"
#include "machine/cpu/cpu_memory.inl"
#include "machine/cpu/cpu_control.inl"

u32 CPU::readNativeLength(GcHeap* heap, const StringPool* strings, Value* operand) noexcept {
	if (valueIsTable(*operand) && TableRecord(*heap, valuePayload(*operand)).metatableAddress() != 0u) return 0;
	const auto length = measureValueLength(*operand, *strings, heap);
	if (!length) return 0;
	*operand = valueInteger(*length);
	return 1;
}



NativeBuiltinCallOutcome CPU::runNativeBuiltinLeaf(CPU* cpu, NativeBlockRunState* state, const NativeBlockExitSite* exit, u32 builtinWord) noexcept {
	const auto& call = exit->operands.call;
	const int base = call.callee;
	int receiving;
	const int count = call.supplied < 0 ? std::max(state->registerTop - base - 1, 0) : call.supplied;
	auto& frame = *state->frame;
	auto& registers = frame.registers;
	ConstValueSpan args;
	if (registers.containsRange(base + 1, count)) {
		args = registers.subspan(base + 1, count);
	} else {
		const int first = state->stackBase + base + 1;
		if (!frame.thread->stack.containsRange(first, count)) return NativeBuiltinCallOutcome::Declined;
		args = frame.thread->stack.subspan(first, count);
	}
	const auto id = static_cast<BuiltinFunctionId>(builtinWord);
	if (id == BuiltinFunctionId::Select) {
		if (!count) return NativeBuiltinCallOutcome::Declined;
		// A declined leaf reissues CALL. Leave numeral scanning to the
		// non-speculative call, so a long or invalid string is parsed once.
		const auto start = cpu->selectArgumentStart(args.get(0), count - 1, false);
		if (!start) return NativeBuiltinCallOutcome::Declined;
		const int produced = *start ? count - *start : 1;
		receiving = CallResultPlacement::call(base, call.requested).selected(produced);
		if (!registers.containsRange(base, receiving)) return NativeBuiltinCallOutcome::Declined;
		const auto placement = ValuePlacement::fit(produced, receiving);
		if (*start) {
			registers.placeAdmitted(base, args, *start, placement.copied, placement.padded);
		} else {
			if (placement.copied) registers.setAdmitted(base, valueInteger(count - 1));
			registers.clearAdmitted(base + placement.copied, placement.padded);
		}
	} else if (id == BuiltinFunctionId::StringByte) {
		// In-region CALL can publish at most one result. Text conversion
		// and explicit ranges belong to the issuing CALL, before any write.
		if (count < 1 || count > 2 || call.requested > 1 || args.tag(0) != ValueTag::String)
			return NativeBuiltinCallOutcome::Declined;
		i32 position = 1;
		if (count == 2 && args.tag(1) != ValueTag::Nil && !valueToInteger(args.get(1), position))
			return NativeBuiltinCallOutcome::Declined;
		const StringId source = args.payload(0);
		const i32 index = call.requested == 0 ? -1 : singleByteIndex(cpu->m_stringPool.byteLength(source), position);
		receiving = CallResultPlacement::call(base, call.requested).selected(index >= 0 ? 1 : 0);
		if (!registers.containsRange(base, receiving)) return NativeBuiltinCallOutcome::Declined;
		if (receiving) registers.set(base, index >= 0 ? valueInteger(cpu->m_stringPool.byteAt(source, index)) : valueNil());
	} else {
		receiving = call.requested == 0 ? 0 : 1;
		if (call.requested > 1 || !registers.containsRange(base, receiving)) return NativeBuiltinCallOutcome::Declined;
		Value result;
		if (!cpu->executeBuiltinLeaf(id, BuiltinArgsView(args), result)) return NativeBuiltinCallOutcome::Declined;
		if (receiving) registers.set(base, result);
	}
	state->registerTop = base + receiving;
	state->remainingCycles -= BUILTIN_CYCLES[static_cast<size_t>(id)];
	if (state->remainingCycles <= 0 || !cpu->m_heap.nativeGrantAllowed() || cpu->m_runSignals || cpu->canAcceptMaskableInterruptLine()
		|| cpu->retargetsHaltedFrame(*frame.thread, static_cast<int>(state->frameDepth)))
		return NativeBuiltinCallOutcome::CompletedStop;
	return NativeBuiltinCallOutcome::CompletedResume;
}

void* CPU::tryRunNativeBuiltinLeaf(NativeCpuRunState* run, const NativeBlockExitSite* exit, u32 builtinWord) noexcept {
	auto& cpu = *run->cpu;
	auto& state = run->state;
#if defined(BMSX_NATIVE_GATE_PROFILE)
	++cpu.m_nativeGateProfile.builtinAttempts;
#endif
	CallFrame& frame = *state.frame;
	const auto completion = runNativeBuiltinLeaf(&cpu, &state, exit, builtinWord);
	if (completion == NativeBuiltinCallOutcome::Declined) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
		++cpu.m_nativeGateProfile.builtinDeclines;
#endif
		return nullptr;
	}
	frame.compilationEntry = true;
	cpu.m_currentInstructionPc = exit->currentPc;
	cpu.m_lastExecutionDomainId = frame.executionImage->executionDomainId;
	cpu.lastPc = exit->lastPc;
	if (completion == NativeBuiltinCallOutcome::CompletedResume && static_cast<int>(state.frameDepth) > run->targetDepth) {
		void* const* const cell = exit->continuationCells[run->cartridgeSlot];
		if (void* target = cell ? *cell : nullptr) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++cpu.m_nativeGateProfile.builtinResumes;
#endif
			return target;
		}
		run->resumeTracePc = exit->nextPc;
	}
	// Completion only needs a RAM frontier when it leaves the native grant.
	run->publishActivation(exit->nextPc);
	cpu.instructionBudgetRemaining = state.remainingCycles;
#if defined(BMSX_NATIVE_GATE_PROFILE)
	++cpu.m_nativeGateProfile.builtinStops;
#endif
	BMSX_TRACE_ONLY(run->witness = {.kind = exit->exit, .route = NativeExitRoute::Builtin,
		.reason = completion == NativeBuiltinCallOutcome::CompletedResume ? NativeStopReason::NoEntry :
			state.remainingCycles <= 0 ? NativeStopReason::Credit : NativeStopReason::Semantic,
		.site = exit->currentPc, .target = exit->nextPc, .credit = state.remainingCycles};)
	return nativeBlockGate().complete;
}

void* CPU::dispatchNativeExit(NativeCpuRunState* run, const NativeBlockExitSite* exit) noexcept {
	auto& cpu = *run->cpu;
#if defined(BMSX_NATIVE_GATE_PROFILE)
	auto& gateProfile = cpu.m_nativeGateProfile.exits[static_cast<size_t>(exit->exit)];
	++gateProfile.entries;
#endif
	auto& state = run->state;
	CallFrame* frame = state.frame;
	const auto kind = exit->exit;
	const bool continuing = kind == NativeBlockExit::Continue;
	BMSX_TRACE_ONLY(run->witness = {.kind = kind, .returnCheck = kind == NativeBlockExit::Return ? run->returnCheck : NativeReturnCheck::None,
		.site = kind == NativeBlockExit::ScalarBoundary ? exit->nextPc : exit->currentPc,
		.target = exit->nextPc, .credit = state.remainingCycles};
		if ((continuing || kind == NativeBlockExit::ScalarBoundary) && exit->link.guard) {
			auto& guard = *exit->link.guard;
			run->witness.guardRoot = guard.parent->traceStartPc;
			run->witness.side = state.remainingCycles <= 0 ? NativeSideStatus::NoCredit
				: exit->link.target ? NativeSideStatus::Linked : NativeSideStatus::Cold;
		})
	if ((continuing || kind == NativeBlockExit::ScalarBoundary) && state.remainingCycles > 0) {
		// trace_hotside counts this particular snapshot, even when the
		// resume PC already has independent code. Never link the parent
		// register ABI to that public entry.
		auto* guard = exit->link.guard;
		if (guard && !exit->link.target) {
			auto& heat = guard->visits;
			if (cpu.m_nativeTrace.phase != NativeTraceRecording::Idle) {
				BMSX_TRACE_ONLY(run->witness.side = NativeSideStatus::RecorderBusy;)
#if defined(BMSX_NATIVE_COMPILER_WORKER)
			} else if (cpu.m_pendingNativeCompilation.origin.exit == guard) {
				BMSX_TRACE_ONLY(run->witness.side = NativeSideStatus::WorkerPending;)
#endif
			} else if (guard->parent->m_root->sideTraces().size() >= NATIVE_MAX_SIDE_TRACES) {
				BMSX_TRACE_ONLY(run->witness.side = NativeSideStatus::FamilyFull;)
			} else if (heat >= NATIVE_SIDE_EXIT_THRESHOLD + NATIVE_SIDE_EXIT_TRIES - 1) {
				BMSX_TRACE_ONLY(run->witness.side = NativeSideStatus::TriesSpent;)
			} else if (++heat >= NATIVE_SIDE_EXIT_THRESHOLD) {
				BMSX_TRACE_ONLY(run->witness.side = NativeSideStatus::RecordingRequested;)
				run->hotGuard = {guard->parent->shared_from_this(), guard};
				run->resumeTracePc = exit->nextPc;
			}
		}
	}
	if (exit->exit == NativeBlockExit::ScalarBoundary) {
		if (exit->operands.replay.hasCompletedInstruction) {
			cpu.m_currentInstructionPc = exit->currentPc;
			cpu.m_lastExecutionDomainId = frame->executionImage->executionDomainId;
			cpu.lastPc = exit->lastPc;
		}
		cpu.instructionBudgetRemaining = state.remainingCycles;
		run->publishActivation(exit->nextPc);
		BMSX_TRACE_ONLY(run->witness.reason = std::exchange(state.coldCheck, NativeStopReason::GuardReplay);)
		run->replay = NativeCpuRunState::Replay{exit->nextPc, exit->operands.replay.arithmetic};

#if defined(BMSX_NATIVE_GATE_PROFILE)
		++gateProfile.returns;
#endif
		return nullptr;
	}
	frame->compilationEntry = true;
	cpu.m_currentInstructionPc = exit->currentPc;
	cpu.m_lastExecutionDomainId = frame->executionImage->executionDomainId;
	cpu.lastPc = exit->lastPc;
	if (continuing && state.remainingCycles > 0 && (exit->nextPc & (INSTRUCTION_BYTES - 1u)) == 0u) {
		if (run->hotGuard.exit) {
			BMSX_TRACE_ONLY(run->witness.reason = NativeStopReason::HotSide;)
			cpu.instructionBudgetRemaining = state.remainingCycles;
			run->publishActivation(exit->nextPc);
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		auto* guard = exit->link.guard;
		// A pure edge cannot rebind the activation or bank. Keep the native
		// grant and top live unless we actually leave compiled execution.
		auto* page = NativeCodeLookup::findInRoot(run->codeRoot, exit->nextPc);
		BMSX_TRACE_ONLY(run->witness.reason = page && page->nativeBlocks ? NativeStopReason::NoEntry : NativeStopReason::NoPage;)
		if (page && page->nativeBlocks) {
			auto* target = page->nativeBlocks->entry((exit->nextPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES).get();
			// Like the already-linked edge, this cannot change the admitted
			// frame, stack geometry, halt latch or write-watch epoch.
			if (target) {
				// Shared system code entering a selectable cartridge bank must
				// resolve that bank on each traversal instead of patching the edge.
				if (!guard && exit->link.patchAddress != 0 && !exit->link.target
					&& (frame->executionImage->executionDomainId != SYSTEM_EXECUTION_DOMAIN_ID
						|| exit->nextPc < CART_ROM_BASE || exit->currentPc >= CART_ROM_BASE)) target->linkFrom(*exit);
#if defined(BMSX_NATIVE_GATE_PROFILE)
				++gateProfile.resumes;
#endif
				return target->m_body;
			}
		}
		if (!guard) run->resumeTracePc = exit->nextPc;
	}
	// A lookup may finish without a VM observer. Decide from the result, not
	// from the fact that the generated code needed help locating the value.
	bool liveFrontier = kind == NativeBlockExit::ReadField || kind == NativeBlockExit::ReadIndex
		|| kind == NativeBlockExit::ReadInteger || kind == NativeBlockExit::IterateTable;
	if (!liveFrontier) {
		cpu.instructionBudgetRemaining = state.remainingCycles;
		run->publishActivation(exit->nextPc);
	}
	if (continuing) {
		BMSX_TRACE_ONLY(if (state.remainingCycles <= 0) run->witness.reason = NativeStopReason::Credit;
			else if (exit->nextPc & (INSTRUCTION_BYTES - 1)) run->witness.reason = NativeStopReason::Unaligned;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
		++gateProfile.returns;
#endif
		return nullptr;
	}
	// A helper may retire its source descriptor. The image owns this cell;
	// reading it after the helper observes any target withdrawal/publication.
	void* const* continuation = exit->continuationCells[run->cartridgeSlot];
	u32 continuationPc = exit->nextPc;
	try {
		auto transition = NativeBlockTransition::NextInstruction;
		switch (kind) {
		case NativeBlockExit::CompletedCall:
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::Call: {
			const auto call = exit->operands.call;
			transition = cpu.executeCall(*frame, call.callee, call.supplied, call.requested)
				? NativeBlockTransition::RebindFrame : NativeBlockTransition::Redispatch;
			break;
		}
		case NativeBlockExit::Return: {
			const auto& returned = exit->operands.returned;
			transition = cpu.executeReturn(*frame, returned.first, returned.produced)
				? NativeBlockTransition::RebindFrame : NativeBlockTransition::Redispatch;
			break;
		}
		case NativeBlockExit::RegisterClosingSlot: {
			const auto slot = exit->operands.scope.slot;
			cpu.registerClosingSlot(*frame, slot, frame->registers.get(slot));
			break;
		}
		case NativeBlockExit::CloseJump: {
			const auto level = exit->operands.scope.slot;
			frame->thread->closeUpvalues(frame->stackBase() + level);
			const int closing = frame->thread->closingIndex(level);
			if (closing >= 0) { cpu.closeJump(*frame, closing, level); transition = NativeBlockTransition::Redispatch; }
			break;
		}
		case NativeBlockExit::PrepareFor: {
			const auto control = exit->operands.numericFor;
			if (!prepareNumericFor(frame->registers, control.base, cpu.m_stringPool)) frame->writeControl(FrameField::Pc, control.target);
			break;
		}
		case NativeBlockExit::ReservedInstruction:
			cpu.enterSynchronousException(*frame, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::HardHalt:
			cpu.hardHalt();
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::Halt:
			cpu.haltUntilIrq();
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::ControlFault:
			if (cpu.isUserMode()) cpu.enterSynchronousException(*frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			else cpu.hardHalt();
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::WriteControl:
			cpu.executeControlWrite(*frame, exit->operands.control.slot, exit->operands.control.field);
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::ControlBoundary:
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::ExceptionReturn:
			cpu.returnFromException(*frame);
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::CreateClosure: {
			const auto& closure = exit->operands.closure;
			cpu.executeClosure(*frame, closure.result, closure.address, closure.flags);
			transition = NativeBlockTransition::Redispatch;
			break;
		}
		case NativeBlockExit::Concat: {
			const auto& concat = exit->operands.concat;
			if (cpu.executeConcat(*frame, concat.result, concat.left, concat.right)) transition = NativeBlockTransition::Redispatch;
			break;
		}
		case NativeBlockExit::SetList:
			cpu.executeSetList(*frame, exit->operands.setList.table, exit->operands.setList.offset);
			break;
		case NativeBlockExit::ConcatRange: {
			const auto& concat = exit->operands.concatRange;
			if (cpu.executeConcatRange(*frame, concat.result, concat.first, concat.count)) transition = NativeBlockTransition::Redispatch;
			break;
		}
		case NativeBlockExit::SkipInstruction:
			cpu.skipNextInstruction(*frame);
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::IterateTable: {
			const auto iterator = exit->operands.iterator;
			if (cpu.stepTableIterator(frame->registers, iterator.base, iterator.first, iterator.count)) {
				state.registerTop = std::max(state.registerTop, static_cast<int>(iterator.first) + iterator.count);
				// Only a skip without a compiled following word reaches
				// this path. The instruction fetch owner resolves it.
				cpu.instructionBudgetRemaining = state.remainingCycles;
				run->publishActivation(continuationPc);
				liveFrontier = false;
				cpu.skipNextInstruction(*frame);
				if (state.remainingCycles > 0) run->resumeTracePc = frame->readControl(FrameField::Pc);
				BMSX_TRACE_ONLY(run->witness.target = frame->readControl(FrameField::Pc); run->witness.reason = NativeStopReason::NoEntry;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
				++gateProfile.returns;
#endif
				return nullptr;
			}
			if (state.remainingCycles > 0) {
				auto* page = NativeCodeLookup::findInRoot(run->codeRoot, continuationPc);
				if (page && page->nativeBlocks) {
					const auto& target = page->nativeBlocks->entry((continuationPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
					if (target) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
						++gateProfile.resumes;
#endif
						return target->m_body;
					}
				}
				run->resumeTracePc = continuationPc;
			}
			cpu.instructionBudgetRemaining = state.remainingCycles;
			run->publishActivation(continuationPc);
				BMSX_TRACE_ONLY(run->witness.reason = state.remainingCycles > 0 ? NativeStopReason::NoEntry : NativeStopReason::Credit;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		case NativeBlockExit::Vararg:
			cpu.executeVararg(*frame, exit->operands.vararg.first, exit->operands.vararg.requested);
			break;
		case NativeBlockExit::ReadUpvalue: {
			const auto access = exit->operands.upvalue;
			frame->registers.set(access.slot, Upvalue::load(cpu.m_memory, frame->captureAddress(access.capture)));
			frame->extendTop(access.slot + 1);
			transition = NativeBlockTransition::SameWindow;
			break;
		}
		case NativeBlockExit::WriteUpvalue:
			Upvalue::store(cpu.m_heap, frame->captureAddress(exit->operands.upvalue.capture), frame->registers.get(exit->operands.upvalue.slot));
			break;
		case NativeBlockExit::InvalidOperand:
		case NativeBlockExit::InvalidConstant:
			throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		case NativeBlockExit::Length: {
			const auto length = exit->operands.length;
			transition = cpu.executeLength(*frame, length.result, frame->registers.get(length.source))
				? NativeBlockTransition::Redispatch : NativeBlockTransition::SameWindow;
			break;
		}
		case NativeBlockExit::ReadField:
		case NativeBlockExit::ReadIndex:
		case NativeBlockExit::ReadInteger: {
			const auto access = exit->operands.table;
			const Value base = frame->registers.get(access.receiver);
			const Value key = kind == NativeBlockExit::ReadInteger ? valueInteger(access.key)
				: kind == NativeBlockExit::ReadField ? frame->executionImage->constPool.get(access.key)
				: readRK(*frame->executionImage, frame->registers, access.key);
			const bool stringKey = kind == NativeBlockExit::ReadField || valueIsString(key);
			TableLookupResult result;
			TableRecord::resolveIndex(cpu.m_heap, base, key, result);

			// An inherited result (or a result from the String library) is
			// not evidence about the receiver's own slot.
			const bool resolved = result.status == TableLookupStatus::Resolved;
			const bool contradicts = resolved && stringKey && access.resultProof
				&& result.receiver == valuePayload(base) && !isNil(result.value) && valueIsTable(base)
				&& valueTag(result.value) != *access.resultProof;
			if (resolved && !contradicts) {
				frame->registers.setAdmitted(access.value, result.value);
				state.registerTop = std::max(state.registerTop, access.value + 1);
				// This cell belongs to the installed image and no operation
				// above can change its bank, stack window or interrupt state.
				if (state.remainingCycles > 0) {
					if (void* target = *continuation) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
						++gateProfile.resumes;
#endif
						return target;
					}
					run->resumeTracePc = continuationPc;
				}
				cpu.instructionBudgetRemaining = state.remainingCycles;
				run->publishActivation(continuationPc);
				BMSX_TRACE_ONLY(run->witness.reason = state.remainingCycles > 0 ? NativeStopReason::NoEntry : NativeStopReason::Credit;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
				++gateProfile.returns;
#endif
				return nullptr;
			}

			// The remaining paths can invoke guest code, throw or recompile.
			cpu.instructionBudgetRemaining = state.remainingCycles;
			run->publishActivation(continuationPc);
			liveFrontier = false;
			const bool invoked = cpu.finishTableRead(*frame, access.value, key, result);
			if (contradicts) {
				auto& page = *NativeCodeLookup::findInRoot(run->codeRoot, cpu.m_currentInstructionPc);
				const u32 word = (cpu.m_currentInstructionPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
				if (page.fieldProofFeedback.contradict(word, *access.resultProof)) cpu.retireNativeInstructionUsers(page, word);
			}
			transition = invoked ? NativeBlockTransition::Redispatch : NativeBlockTransition::SameWindow;
			break;
		}
		case NativeBlockExit::WriteField:
		case NativeBlockExit::WriteIndex: {
			const auto access = exit->operands.table;
			const Value base = frame->registers.get(access.receiver);
			const bool field = exit->exit == NativeBlockExit::WriteField;
			const Value key = field
				? frame->executionImage->constPool.get(access.key)
				: readRK(*frame->executionImage, frame->registers, access.key);
			const Value value = readRK(*frame->executionImage, frame->registers, access.value);
			if (field || valueIsString(key)) {
				if (cpu.storeTableFieldIndex(*frame, base, asStringId(key), value, access.extraHashSlots))
					transition = NativeBlockTransition::Redispatch;
			} else if (cpu.storeTableIndex(*frame, base, key, value)) transition = NativeBlockTransition::Redispatch;
			break;
		}
		case NativeBlockExit::WriteInteger: {
			const auto& access = exit->operands.table;
			if (cpu.storeTableIntegerIndex(*frame, frame->registers.get(access.receiver), access.key,
				readRK(*frame->executionImage, frame->registers, access.value))) transition = NativeBlockTransition::Redispatch;
			break;
		}
		case NativeBlockExit::ReadMemory:
		case NativeBlockExit::WriteMemory:
		case NativeBlockExit::WriteWords: {
			const auto& access = exit->operands.memory;
			const u32 address = wordOperand(readRK(*frame->executionImage, frame->registers, access.address)) + access.displacement;
			if (exit->exit == NativeBlockExit::ReadMemory)
				cpu.executeMemoryLoad(*frame, access.slot, access.format, address);
			else if (exit->exit == NativeBlockExit::WriteMemory)
				cpu.executeMemoryStore(*frame, access.slot, access.format, address);
			else
				cpu.executeWordStores(*frame, address, access.slot, access.wordCount);
			BMSX_TRACE_ONLY(run->witness.reason = NativeStopReason::Device;)
			// The gate already returned to the host before general bus work.
			// Ordinary CPU dispatch now owns the next grant and binding; do
			// not resolve a native target here only to look it up again there.
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		case NativeBlockExit::AllocateTable: {
			const auto& allocation = exit->operands.allocation;
			const int a = allocation.result, array = allocation.arraySize;
			const u32 address = cpu.reserveNewTable(*frame, a, array, allocation.hashSize);
			if (!address) {
				transition = NativeBlockTransition::Redispatch;
				break;
			}
			cpu.retireNewTable(*frame, a, address);
			break;
		}
		case NativeBlockExit::Continue:
		case NativeBlockExit::ScalarBoundary:
		case NativeBlockExit::Count:
			BMSX_UNREACHABLE();
		}
		if (transition == NativeBlockTransition::Redispatch
			&& (cpu.allocationParked() || cpu.m_runSignals || cpu.canAcceptMaskableInterruptLine())) {
			BMSX_TRACE_ONLY(run->witness.reason = cpu.allocationParked() ? NativeStopReason::Parked : NativeStopReason::Signal;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		if (cpu.instructionBudgetRemaining <= 0 || !cpu.m_heap.nativeGrantAllowed()) {
			BMSX_TRACE_ONLY(run->witness.reason = cpu.instructionBudgetRemaining <= 0 ? NativeStopReason::Credit : NativeStopReason::Collector;
				run->witness.credit = cpu.instructionBudgetRemaining;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		const bool sameWindow = transition == NativeBlockTransition::SameWindow;
		if (!sameWindow) {
			auto& thread = *cpu.m_activeThread;
			const auto depth = static_cast<int>(thread.frameDepth());
			if (depth <= run->targetDepth
				|| cpu.retargetsHaltedFrame(thread, depth)) {
				BMSX_TRACE_ONLY(run->witness.reason = depth <= run->targetDepth ? NativeStopReason::Depth : NativeStopReason::Halted;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
				++gateProfile.returns;
#endif
				return nullptr;
			}
			thread.recordNativeWrites(cpu.m_memory.ramWriteWatches());
			frame = thread.currentFrame;
			state.frame = frame;
			state.frameDepth = depth;
			run->nativeStackCapacity = thread.stackCapacity;
			run->retainedFrameDepth = thread.retainedFrameDepth();
			run->haltedCallDepth = cpu.m_haltedUntilIrqThreadAddress == thread.address ? cpu.m_haltedUntilIrqFrameDepth : -1;
		}
		// Read-only helpers preserve the admitted window. Other same-frame
		// helpers can relocate it but leave the image, bank and globals bound.
		const bool sameFrame = sameWindow || transition == NativeBlockTransition::NextInstruction;
		const u32 pc = frame->readControl(FrameField::Pc);
		BMSX_TRACE_ONLY(run->witness.target = pc; run->witness.credit = cpu.instructionBudgetRemaining;)
		// A record write can change the physical frame's PC. A cached cell
		// is an optimization of the sequential continuation, not its owner.
		if (sameFrame && continuation && continuationPc == pc) {
			void* target = *continuation;
			BMSX_TRACE_ONLY(if (!target) run->witness.reason = NativeStopReason::NoEntry;)
			if (target) {
				state.remainingCycles = cpu.instructionBudgetRemaining;
				state.registerTop = frame->readWindow(FrameField::Top);
			} else run->resumeTracePc = pc;
#if defined(BMSX_NATIVE_GATE_PROFILE)
			if (target) ++gateProfile.resumes;
			else ++gateProfile.returns;
#endif
			return target;
		}
		// CALL/RET have already committed the real activation. Rebind its image
		// and instruction chip-select before looking up a warm receiving body.
		if (!frame->executionImage) {
			BMSX_TRACE_ONLY(run->witness.reason = NativeStopReason::NoImage;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		if (frame->executionImage != cpu.m_activeExecutionImage)
			cpu.latchActiveExecutionImage(frame->executionImage->executionDomainId, frame->executionImage);
		if ((pc & (INSTRUCTION_BYTES - 1u)) != 0u) {
			BMSX_TRACE_ONLY(run->witness.reason = NativeStopReason::Unaligned;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		const auto& lookup = frame->executionImage->nativeCodeLookup;
		if (!lookup) {
			run->resumeTracePc = pc;
			BMSX_TRACE_ONLY(run->witness.reason = NativeStopReason::NoDirectory;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		const u32 slot = cpu.m_memory.cartridgeController().selectedSlot(cpu.m_executionBusSignals);
		auto* page = lookup->find(pc, slot);
		if (!page || !page->nativeBlocks) {
			run->resumeTracePc = pc;
			BMSX_TRACE_ONLY(run->witness.reason = NativeStopReason::NoPage;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		auto* target = page->nativeBlocks->entry((pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES).get();
		if (!target) {
			run->resumeTracePc = pc;
			BMSX_TRACE_ONLY(run->witness.reason = NativeStopReason::NoEntry;)
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		// Every helper can change socket selection, even without changing the
		// frame/image. Bind the live physical bank again before native dispatch.
		run->codeRoot = lookup->root(slot);
		run->cartridgeSlot = slot;
		run->frameBank = frameBankWord(frame->executionImage->executionDomainId);
		run->closureDomain = ClosureRecord::domainBits(frame->executionImage->executionDomainId);
		if (!sameFrame) {
			state.constants = frame->executionImage->constPool;
			state.closure = frame->closureAddress();
			state.stackBase = frame->stackBase();
		}
		state.remainingCycles = cpu.instructionBudgetRemaining;
		state.registerTop = frame->readWindow(FrameField::Top);
#if defined(BMSX_NATIVE_GATE_PROFILE)
		++gateProfile.resumes;
#endif
		return target->m_body;
	} catch (...) {
		BMSX_TRACE_ONLY(run->witness.reason = NativeStopReason::Fault;)
		if (liveFrontier) {
			cpu.instructionBudgetRemaining = state.remainingCycles;
			run->publishActivation(continuationPc);
		}
		// Generated frames have no C++ unwind metadata. Preserve the actual
		// exception and rethrow only after the gate restores the registered caller.
		run->error = std::current_exception();
#if defined(BMSX_NATIVE_GATE_PROFILE)
		++gateProfile.exceptions;
		++gateProfile.returns;
#endif
		return nullptr;
	}
}

} // namespace bmsx
