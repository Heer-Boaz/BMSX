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
			&& !std::holds_alternative<NativeTruthBranch>(op) && !std::holds_alternative<NativeInlineEnter>(op)
			&& !std::holds_alternative<NativeInlineReturn>(op)) return false;
	}
	return true;
}

} // namespace

// Like the recorder's maxslot, top is an operand of each exit, not a VM
// write at each CALL/RET. Unlike LuaJIT we must also name the exact issued
// tariff. Only a bounded, single-entry sequence can defer that debit.
void NativeIrRegion::planTraceProgress(NativeCompileSpecializations specs) {
	size_t previous = m_blocks.size(), heads = 0;
	for (auto b : m_recordedBlocks) {
		auto& block = m_blocks[b];
		const size_t cost = block.instructions.size() + block.hasFusedJump;
		const bool full = block.recordedRows == block.instructions.size();
		const bool fixed = full && fixedTraceRun(block);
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
			if (fixed) block.progress.top = specs.parentSnapshot->top;
		}
		bool joined = false;
		if (previous < m_blocks.size() && block.entry == NativeIrBlock::Local && block.incoming == 1) {
			auto& pred = m_blocks[previous];
			for (u8 edge = 0; edge < 2; ++edge) if (pred.successors[edge] == b) {
				const auto& exit = edge ? sideExits(pred)[*pred.taken] : pred.terminal;
				replayAfter(exit);
				if (fixed && heads && heads + cost <= NATIVE_BLOCK_MAX_INSTRUCTIONS) {
					block.progress = {exit.cycles, exit.top};
					pred.groupEdge = edge;
					joined = true;
				}
				break;
			}
		}
		// Form one immutable prefix description for each way out. CALL and
		// RET select the receiving frame's exact top rather than raising it.
		const auto prefix = block.progress;
		if (prefix.cycles || prefix.top.operand) {
			const auto extend = [&](NativeIrExit& exit) {
				exit.cycles += prefix.cycles;
				if (!exit.top.exact()) exit.top = prefix.top.written(exit.top.extent());
			};
			extend(block.terminal);
			for (auto& exit : std::span(m_sideExits).subspan(block.firstSideExit, block.sideExitCount)) extend(exit);
		}
		heads = fixed ? cost + (joined ? heads : 0) : 0;
		previous = full ? b : m_blocks.size();
	}
}

} // namespace bmsx
