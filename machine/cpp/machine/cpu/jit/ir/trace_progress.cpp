#include "machine/cpu/jit/ir/region.h"

namespace bmsx {
namespace {

// Successful fixed field hits and numeric operations do not call the VM.
// Bus, variable-work and observer checkpoints retain their own admission.
bool fixedTraceRun(const NativeIrBlock& block) {
	for (const auto& inst : block.instructions) {
		const auto& op = inst.operation;
		if (std::holds_alternative<NativeMemoryAccess>(op) || std::holds_alternative<NativeControlAccess>(op)) return false;
		if (const auto* cmp = std::get_if<NativeComparison>(&op)) {
			const auto* strategy = std::get_if<NativeComparisonStrategy>(&cmp->strategy);
			if (cmp->operation != OpCode::EQ && strategy && *strategy == NativeComparisonStrategy::Kernel) return false;
		} else if (nativeOperationFlow(op) != NativeOperationFlow::Linear && !std::holds_alternative<NativeJump>(op)
			&& !std::holds_alternative<NativeIsNext>(op) && !std::holds_alternative<NativeForLoop>(op) && !std::holds_alternative<NativeTruthBranch>(op) && !std::holds_alternative<NativeInlineEnter>(op)
			&& !std::holds_alternative<NativeInlineReturn>(op)) return false;
	}
	return true;
}

} // namespace

// Only a bounded, single-entry sequence can defer the issued guest tariff.
// Starting a new grant group does not reset the virtual frame extent.
void NativeIrRegion::planTraceProgress(NativeCompileSpecializations specs) {
	size_t heads = 0;
	for (size_t b = 0; b < m_blocks.size(); ++b) {
		auto& block = m_blocks[b];
		const size_t cost = block.instructions.size() + block.hasFusedJump;
		const bool fixed = fixedTraceRun(block);
		// If the first operation itself fails its guard, it did not issue.
		// A private entry knows which instruction (including its WIDE word)
		// completed before it, even when that instruction used another grant.
		const auto replayAfter = [&](const auto& predecessor) {
			if (auto id = block.instructions.front().replay) {
				auto& replay = m_sideExits[block.firstSideExit + *id];
				replay.operands.replay.hasCompletedInstruction = true;
				replay.currentPc = predecessor.currentPc;
				replay.lastPc = predecessor.lastPc;
			}
		};
		if (block.entry == NativeIrBlock::ParentSnapshot) {
			if (specs.parentSnapshot->hasCompletedInstruction) replayAfter(*specs.parentSnapshot);
		}
		bool joined = false;
		if (b && block.entry == NativeIrBlock::Local) {
			auto& pred = m_blocks[b - 1];
			for (u8 edge = 0; edge < 2; ++edge) if (pred.successors[edge] == b) {
				const auto& exit = completedEdge(pred, edge);
				// At LOOP both incoming edges completed the same recorded
				// instruction, but each already paid its own lap.
				replayAfter(exit);
				if (block.incoming == 1 && fixed && heads && heads + cost <= NATIVE_BLOCK_MAX_INSTRUCTIONS) {
					block.grantPrefix = exit.cycles;
					pred.groupEdge = edge;
					joined = true;
				}
				break;
			}
		}
		if (block.grantPrefix) {
			block.terminal.cycles += block.grantPrefix;
			for (auto& exit : std::span(m_sideExits).subspan(block.firstSideExit, block.sideExitCount))
				exit.cycles += block.grantPrefix;
		}
		heads = fixed ? cost + (joined ? heads : 0) : 0;
	}
}

} // namespace bmsx
