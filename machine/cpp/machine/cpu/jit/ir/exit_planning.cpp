#include "machine/cpu/jit/ir/region.h"

#include <algorithm>
#include "machine/cpu/jit/source_policy.h"
#include "spec/blua32/cop0.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {
namespace {

struct NativeExitPlan {
	NativeBlockExit kind = NativeBlockExit::Continue;
	NativeExitOperands operands{};
};

// Checked operations leave the completed prefix plus the instruction's base
// charge to the runtime. Describe the operands here, not in the SLJIT code.
struct NativeCheckedExit {
	NativeExitPlan operator()(const auto&) const { return {}; }

	NativeExitPlan operator()(const NativeArithmetic& op) const {
		switch (std::get<NativeNumericPlan>(op.strategy).action) {
		case NativeNumericAction::Fault: BMSX_UNREACHABLE();
		case NativeNumericAction::Power: {
			const auto& plan = std::get<NativeNumericPlan>(op.strategy);
			return plan.left && plan.right ? NativeExitPlan{} : NativeExitPlan{NativeBlockExit::InvalidOperand};
		}
		case NativeNumericAction::Kernel: case NativeNumericAction::DynamicNumber:
		case NativeNumericAction::IntegerDivMod: case NativeNumericAction::DynamicWord: return {NativeBlockExit::InvalidOperand};
		case NativeNumericAction::Word: case NativeNumericAction::Float: return {};
		}
		BMSX_UNREACHABLE();
	}
	NativeExitPlan operator()(const NativePoolRead&) const { return {NativeBlockExit::InvalidConstant}; }


	NativeExitPlan operator()(const NativeControlAccess& access) const {
		switch (access.mode) {
		case NativeControlMode::ReadFault:
			return {NativeBlockExit::ControlFault};
		case NativeControlMode::ReadWord: case NativeControlMode::ReadZero:
			return access.checkPrivilege ? NativeExitPlan{NativeBlockExit::ControlFault} : NativeExitPlan{};
		case NativeControlMode::WriteWord: case NativeControlMode::ConsumeWord:
			if (!access.checkPrivilege) return {};
			[[fallthrough]];
		case NativeControlMode::WriteSemantic:
			return {NativeBlockExit::WriteControl, {.control = {access.slot, access.field}}};
		}
		BMSX_UNREACHABLE();
	}


	NativeExitPlan operator()(const NativeMemoryAccess& access) const {
		const NativeExitOperands operands{.memory = {access.slot, access.address, access.wordCount, access.format, access.displacementWords}};
		switch (access.mode) {
		case NativeMemoryMode::Load: return {NativeBlockExit::ReadMemory, operands};
		case NativeMemoryMode::Store: return {NativeBlockExit::WriteMemory, operands};
		case NativeMemoryMode::StoreWords: return {NativeBlockExit::WriteWords, operands};
		}
		BMSX_UNREACHABLE();
	}
};

struct NativeTerminalExit {
	NativeExitPlan operator()(const auto&) const { return {}; }
	NativeExitPlan operator()(const NativeRegisterJump& jump) const { return {jump.terminalExit, {.registerJump = jump}}; }
	NativeExitPlan operator()(const NativeHalt&) const { return {NativeHalt::terminalExit}; }
	NativeExitPlan operator()(const NativeSupervisorCall& call) const {
		return {call.terminalExit, {.supervisorCall = call}};
	}
	NativeExitPlan operator()(const NativeExceptionReturn&) const { return {NativeExceptionReturn::terminalExit}; }

	NativeExitPlan operator()(const NativeControlAccess& access) const {
		if (access.mode == NativeControlMode::WriteSemantic && cop0WriteRetiresControl(access.field))
			return {NativeBlockExit::WriteControl, {.control = {access.slot, access.field}}};
		return {};
	}
};

// The observable prefix before a guest instruction. The charge and top
// describe only the instructions that already completed.
struct NativeResumePoint {
	struct CompletedInstruction {
		u32 pc, lastWord;
	};
	u32 pc;
	int cycles;
	std::optional<CompletedInstruction> completed{};
};

NativeIrExit scalarReplay(const NativeResumePoint& before, std::optional<NativeArithmeticFeedback> arithmetic = {}) {
	NativeIrExit exit{
		.exit = NativeBlockExit::ScalarBoundary,
		.operands = {.replay = {before.completed.has_value(), arithmetic}},
		.cycles = before.cycles, .nextPc = before.pc,
	};
	if (before.completed) {
		exit.currentPc = before.completed->pc;
		exit.lastPc = before.completed->lastWord;
	}
	return exit;
}

} // namespace

void NativeIrRegion::buildBlock(const NativeBlockSource& source, std::span<NativeInstruction> operations) {
	const auto instructions = source.instructions;
	const auto* skipped = source.skippedInstruction;
	auto& block = m_blocks.emplace_back(NativeIrBlock{
		.instructions = operations, .firstPc = instructions.front().pc});
	bool controlGuarded = false;
	for (size_t row = 0; row < operations.size(); ++row) {
		auto& instruction = operations[row];
		const auto& decoded = *instructions[row].decoded;
		instruction.pc = instructions[row].pc;
		instruction.width = decoded.width;
		instruction.baseCycles = decoded.baseCycles;
		block.sourceWords += decoded.width;
		if (auto* control = std::get_if<NativeControlAccess>(&instruction.operation); control && control->checkPrivilege) {
			control->checkPrivilege = !controlGuarded;
			controlGuarded = true;
		}
	}
	const auto& last = operations.back();
	const auto& final = last.operation;
	const bool reachesEnd = nativeOperationFlow(final) != NativeOperationFlow::LeavesNative;
	if (const auto* move = std::get_if<NativeWindowMove>(&final); move && move->kind == ValueMoveKind::AddBase)
		block.basisDelta = static_cast<i16>(move->b);
	if (std::holds_alternative<NativeComparison>(final) && skipped) {
		block.skippedWidth = skipped->width;
		block.sourceWords += skipped->width;
		block.hasFusedJump = nativeComparisonPairsJump(*skipped);
		if (block.hasFusedJump) block.fusedJumpCycles = skipped->baseCycles;
	}
	const auto [kind, operands] = std::visit(NativeTerminalExit{}, final);
	const auto* jump = std::get_if<NativeJump>(&final);
	block.terminal = {.exit = kind, .operands = operands,
		.nextPc = jump ? jump->target : block.hasFusedJump ? skipped->bx() : last.pc + u32{last.width} * INSTRUCTION_BYTES};
	block.nativeSuccessor = reachesEnd && kind == NativeBlockExit::Continue;
}

void NativeIrRegion::finalizeBlockExits(NativeIrBlock& block) {
	block.firstSideExit = m_sideExits.size();
	const auto appendExit = [&](const NativeIrExit& exit, NativeIrSideExit& id) -> NativeIrExit& {
		if (m_sideExits.capacity() == 0) m_sideExits.reserve(m_instructions.size());
		id = block.sideExitCount++;
		return m_sideExits.emplace_back(exit);
	};
	// Timing is independent of the selected fast path. Materialize an exit
	// only for a path the specialized operation can take.
	NativeIrExit state;
	for (auto& instruction : block.instructions) {
		const u32 pc = instruction.pc;
		NativeResumePoint before{pc, state.cycles};
		if (pc != block.firstPc) {
			before.completed = NativeResumePoint::CompletedInstruction{state.currentPc, state.lastPc};
			block.admissionCycles = state.cycles;
		}
		state.cycles += instruction.baseCycles;
		state.currentPc = pc;
		state.nextPc = pc + u32{instruction.width} * INSTRUCTION_BYTES;
		state.lastPc = state.nextPc - INSTRUCTION_BYTES;
		const auto* memory = std::get_if<NativeMemoryAccess>(&instruction.operation);
		if (memory && memory->format == MemoryAccessKind::F64LE)
			state.cycles += F64_ACCESS_EXTRA_CYCLES;
		if (const auto* move = std::get_if<NativeWindowMove>(&instruction.operation); move && move->kind != ValueMoveKind::ReadBase)
			appendExit(scalarReplay(before), instruction.slow);
		const auto [slow, operands] = std::visit(NativeCheckedExit{}, instruction.operation);
		if (slow != NativeBlockExit::Continue) {
			auto& exit = appendExit(state, instruction.slow);
			exit.exit = slow;
			exit.operands = operands;

		}
		auto* arithmetic = std::get_if<NativeArithmetic>(&instruction.operation);
		auto* numeric = arithmetic ? &std::get<NativeNumericPlan>(arithmetic->strategy) : nullptr;
		if (numeric) {
			auto& plan = *numeric;
			if (plan.guardLeft || plan.guardRight)
				appendExit(scalarReplay(before, std::exchange(plan.feedbackAssumption, {})), instruction.replay);
		} else if (std::holds_alternative<NativeReplay>(instruction.operation)) {
			appendExit(scalarReplay(before), instruction.replay);
		}
		// The checked exit owns the start charge above. Per-slot and
		// per-word charges are applied here only for fast completion.
		if (memory) state.cycles += memory->wordCount;
		if (const auto* nils = std::get_if<NativeClearSlots>(&instruction.operation))
			state.cycles += nils->count;
	}

	const auto& final = block.instructions.back().operation;
	if (std::holds_alternative<NativeComparison>(final)) {
		if (block.hasFusedJump) {
			// Multi-instruction blocks already check a positive prefix
			// grant on every entry. Include the compare in that check so
			// neither outcome needs another check before the fused jump.
			if (block.admissionCycles != 0)
				block.admissionCycles = state.cycles;
			else
				appendExit(state, block.beforeFusedJump);
		}
		auto& taken = appendExit(state, block.taken);
		taken.exit = block.skippedWidth == 0 ? NativeBlockExit::SkipInstruction : NativeBlockExit::Continue;
		taken.nextPc += u32{block.skippedWidth} * INSTRUCTION_BYTES;
		if (block.hasFusedJump) {
			state.cycles += block.fusedJumpCycles;
			state.currentPc = state.nextPc;
			state.lastPc = taken.nextPc - INSTRUCTION_BYTES;
		}
	} else if (const auto* branch = std::get_if<NativeTruthBranch>(&final)) {
		appendExit(state, block.taken).nextPc = branch->target;
	}
	block.terminal.cycles = state.cycles;
	block.terminal.currentPc = state.currentPc;
	block.terminal.lastPc = state.lastPc;
}

void NativeIrRegion::planAdmissionReplays() {
	m_admissionReplays.reserve(m_blocks.size());
	const auto appendReplay = [&](const NativeResumePoint& point) {
		const auto id = m_admissionReplays.size();
		m_admissionReplays.push_back(scalarReplay(point));
		return id;
	};
	for (auto& block : m_blocks) {
		block.entryReplay = appendReplay({block.firstPc, 0});
		const auto exits = sideExits(block);
		const auto& primary = block.terminal;
		for (size_t edge = 0; edge < block.successors.size(); ++edge) {
			const auto target = block.successors[edge];
			if (target == m_blocks.size()) continue;
			const auto& successor = m_blocks[target];
			// The source admission already covers a translated successor
			// range contained within the old high-water bound.
			if (edge == 0 && block.basisDelta != 0 && successor.requiredSlots != 0
				&& static_cast<int>(successor.requiredSlots) + block.basisDelta > static_cast<int>(block.requiredSlots))
				block.rebasedAdmissionSlots = successor.requiredSlots;
			if ((edge != 0 || block.rebasedAdmissionSlots == 0)
				&& successor.admissionCycles == 0 && (successor.entryTypes.empty() || block.provesEntryTo(target)))
				continue;
			const auto& completed = edge == 0 ? primary : exits[*block.taken];
			if (edge == 1 && target == block.successors[0]
				&& completed.currentPc == primary.currentPc && completed.lastPc == primary.lastPc) {
				block.edgeReplay[edge] = block.edgeReplay[0];
				continue;
			}
			block.edgeReplay[edge] = appendReplay({successor.firstPc, 0,
				NativeResumePoint::CompletedInstruction{completed.currentPc, completed.lastPc}});
		}
	}
}

} // namespace bmsx
