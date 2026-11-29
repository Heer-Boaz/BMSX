#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/runtime/execution.h"
#include "machine/cpu/value_arithmetic.h"

#include <algorithm>

#include "machine/common/numeric.h"
#include "machine/devices/irq/controller.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {

namespace {
enum class NativeBlockTransition : u8 {
	Redispatch,
	// The same frame/image remains active. Its register window can change
	// within the already-bound physical Thread backing.
	NextInstruction,
	// Read-only lookup plus a result write in the already-admitted window.
};
} // namespace

#include "machine/cpu/cpu_memory.inl"
#include "machine/cpu/cpu_control.inl"

void CPU::retireNativeRegisterJump(NativeCpuRunState* run, const NativeBlockExitSite* exit, u32 target) noexcept {
	auto& cpu = *run->cpu;
	auto& state = run->state;
	auto& frame = *state.frame;
#if defined(BMSX_NATIVE_GATE_PROFILE)
	auto& profile = cpu.m_nativeGateProfile.exits[static_cast<size_t>(NativeBlockExit::RegisterJump)];
	++profile.entries;
	++profile.returns;
#endif
	frame.compilationEntry = true;
	cpu.m_currentInstructionPc = exit->currentPc;
	cpu.m_lastExecutionDomainId = run->codeImage->executionDomainId;
	cpu.lastPc = exit->lastPc;
	if ((target & (INSTRUCTION_BYTES - 1u)) != 0u) {
		cpu.instructionBudgetRemaining = state.remainingCycles;
		run->publishActivation(exit->nextPc);
		try {
			cpu.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, target);
		} catch (...) {
			run->error = std::current_exception();
		}
#if defined(BMSX_NATIVE_GATE_PROFILE)
		++profile.exceptions;
#endif
		return;
	}
	const int link = exit->operands.registerJump.link;
	if (link >= 0) {
		state.publishRegisterBase();
		frame.registers.setAdmitted(link, valueInteger(toSignedWord(exit->nextPc)));
		state.physicalTop = std::max(state.physicalTop, state.registerBase + link + 1);
	}
	cpu.instructionBudgetRemaining = state.remainingCycles;
	run->publishActivation(target);
}

void* CPU::dispatchNativeExit(NativeCpuRunState* run, const NativeBlockExitSite* exit) noexcept {
	auto& cpu = *run->cpu;
	auto& state = run->state;
#if defined(BMSX_NATIVE_GATE_PROFILE)
	auto& gateProfile = cpu.m_nativeGateProfile.exits[static_cast<size_t>(exit->exit)];
	++gateProfile.entries;
#endif
	CallFrame* frame = state.frame;
	const auto& codeImage = *run->codeImage;
	if (exit->exit == NativeBlockExit::ScalarBoundary) {
		if (exit->operands.replay.hasCompletedInstruction) {
			cpu.m_currentInstructionPc = exit->currentPc;
			cpu.m_lastExecutionDomainId = codeImage.executionDomainId;
			cpu.lastPc = exit->lastPc;
		}
		cpu.instructionBudgetRemaining = state.remainingCycles;
		run->publishActivation(exit->nextPc);
		run->replay = NativeCpuRunState::Replay{exit->nextPc, exit->operands.replay.arithmetic};
#if defined(BMSX_NATIVE_GATE_PROFILE)
		++gateProfile.returns;
#endif
		return nullptr;
	}
	const auto kind = exit->exit;
	const bool continuing = kind == NativeBlockExit::Continue;
	frame->compilationEntry = true;
	cpu.m_currentInstructionPc = exit->currentPc;
	cpu.m_lastExecutionDomainId = codeImage.executionDomainId;
	cpu.lastPc = exit->lastPc;
	if (continuing && state.remainingCycles > 0 && (exit->nextPc & (INSTRUCTION_BYTES - 1u)) == 0u) {
		// A pure edge cannot rebind the activation or bank. Keep the native
		// grant and top live unless we actually leave compiled execution.
		auto* page = NativeCodeLookup::findInRoot(run->codeRoot, exit->nextPc);
		if (page && page->nativeBlocks) {
			auto* target = page->nativeBlocks->entries[(exit->nextPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES].get();
			// Like the already-linked edge, this cannot change the admitted
			// frame, stack geometry, halt latch or write-watch epoch.
			if (target) {
				// Shared system code entering a selectable cartridge bank must
				// resolve that bank on each traversal instead of patching the edge.
				if (exit->link.patchAddress != 0 && !exit->link.target
					&& (codeImage.executionDomainId != SYSTEM_EXECUTION_DOMAIN_ID
						|| exit->nextPc < CART_ROM_BASE || exit->currentPc >= CART_ROM_BASE)) target->linkFrom(*exit);
#if defined(BMSX_NATIVE_GATE_PROFILE)
				++gateProfile.resumes;
#endif
				state.publishRegisterBase();
				return target->m_body;
			}
		}
		// Only a taken, positive-budget exit with no native destination
		// contributes side heat. Linked traversals do not enter this gate.
		auto& visits = exit->sideExitVisits[run->cartridgeSlot];
		if (++visits == NATIVE_SIDE_EXIT_THRESHOLD) {
			visits = 0;
			run->hotSidePc = exit->nextPc;
		}
	}
	cpu.instructionBudgetRemaining = state.remainingCycles;
	run->publishActivation(exit->nextPc);
	if (continuing) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
		++gateProfile.returns;
#endif
		return nullptr;
	}
	try {
		auto transition = NativeBlockTransition::NextInstruction;
		switch (kind) {
		case NativeBlockExit::InvalidConstant:
		case NativeBlockExit::ReservedInstruction:
			cpu.enterSynchronousException(*frame, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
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
		case NativeBlockExit::SupervisorCall:
			cpu.executeSupervisorCall(*frame, exit->operands.supervisorCall.source, exit->operands.supervisorCall.width);
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::ExceptionReturn:
			cpu.returnFromException(*frame);
			transition = NativeBlockTransition::Redispatch;
			break;
		case NativeBlockExit::SkipInstruction:
			cpu.skipNextInstruction(*frame);
			transition = NativeBlockTransition::Redispatch;
			break;

		case NativeBlockExit::InvalidOperand:
			throw OperandTrap{};
		case NativeBlockExit::ReadMemory:
		case NativeBlockExit::WriteMemory:
		case NativeBlockExit::WriteWords: {
			const auto& access = exit->operands.memory;
			const u32 address = readRKPayload(codeImage, frame->registers, access.address) + access.displacement;
			if (exit->exit == NativeBlockExit::ReadMemory)
				cpu.executeMemoryLoad(*frame, access.slot, access.format, address);
			else if (exit->exit == NativeBlockExit::WriteMemory)
				cpu.executeMemoryStore(*frame, access.slot, access.format, address);
			else
				cpu.executeWordStores(*frame, address, access.slot, access.wordCount);
			transition = NativeBlockTransition::Redispatch;
			break;
		}
		case NativeBlockExit::Continue:
		case NativeBlockExit::ScalarBoundary:
		case NativeBlockExit::RegisterJump:
		case NativeBlockExit::Count:
			BMSX_UNREACHABLE();
		}
		if (transition == NativeBlockTransition::Redispatch
			&& (cpu.m_runSignals || cpu.canAcceptMaskableInterruptLine())) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		if (cpu.instructionBudgetRemaining <= 0) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		auto& thread = *cpu.m_activeThread;
		const auto depth = static_cast<int>(thread.frameDepth());
		if (depth <= run->targetDepth
			|| cpu.retargetsHaltedFrame(thread, depth)
			|| thread.stackRequiresScalar()) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		thread.recordNativeWrites(cpu.m_memory.ramWriteWatches());
		frame = thread.currentFrame;
		state.frame = frame;
		state.frameDepth = depth;
		const bool sameFrame = transition == NativeBlockTransition::NextInstruction;
		const u32 pc = frame->readControl(FrameField::Pc);
		if (!frame->executionImage) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		if (frame->executionImage != cpu.m_activeExecutionImage)
			cpu.latchActiveExecutionImage(frame->executionImage->executionDomainId, frame->executionImage);
		if ((pc & (INSTRUCTION_BYTES - 1u)) != 0u) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		auto* receivingCode = cpu.instructionImageForFrame(*frame, pc);
		if (!receivingCode || !receivingCode->nativeCodeLookup) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		const auto& lookup = receivingCode->nativeCodeLookup;
		const u32 slot = cpu.m_memory.cartridgeController().selectedSlot(cpu.m_executionBusSignals);
		auto* page = lookup->find(pc, slot);
		if (!page || !page->nativeBlocks) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		auto* target = page->nativeBlocks->entries[(pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES].get();
		if (!target) {
#if defined(BMSX_NATIVE_GATE_PROFILE)
			++gateProfile.returns;
#endif
			return nullptr;
		}
		// Every helper can change socket selection, even without changing the
		// frame/image. Bind the live physical bank again before native dispatch.
		run->codeImage = receivingCode;
		run->codeRoot = lookup->root(slot);
		run->cartridgeSlot = slot;
		state.constants = receivingCode->constPool;
		if (!sameFrame) {
			run->ramAliases = frame->thread->nativeRamAliases;
		}
		state.remainingCycles = cpu.instructionBudgetRemaining;
		state.readWindow(*frame);
#if defined(BMSX_NATIVE_GATE_PROFILE)
		++gateProfile.resumes;
#endif
		return target->m_body;
	} catch (...) {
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
