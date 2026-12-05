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

// loop_unroll copy-substitutes the pre-roll's proofs. An identical
// prototype sample is not enough: the *value* supplying the callee must
// be the same incoming slot on entry and on both backedges.
void NativeIrRegion::planLoopBindings() {
	const size_t n = m_blocks.size() / 2;
	const auto pre = std::span(m_blocks).first(n), body = std::span(m_blocks).last(n);
	std::array<unsigned, NATIVE_INLINE_DEPTH + 1> dynamicCalls{};
	for (const auto& block : pre) {
		if (!fixedTraceRun(block)) return; // A callback or stack change invalidates a prior binding.
		if (const auto* enter = std::get_if<NativeInlineEnter>(&block.instructions.back().operation); enter && !enter->closure)
			++dynamicCalls[m_inlineFrames[enter->child - 1].depth];
	}
	const auto carried = [](std::span<const NativeIrBlock> lap, size_t b) -> NativeValueRef {
		const auto id = nativeTraceOrigin(lap, b, 0, lap[b].values.rows.back().inputs[0]);
		if (id.site == lap.front().values.parameterSite && id.lane >= 0) {
			const auto back = lap.back().outgoingValue(id.lane);
			if (back && nativeTraceOrigin(lap, lap.size() - 1, 0, *back) == id) return id.lane;
		}
		return NATIVE_NO_OPERAND;
	};
	// Inherited activations stay live. Each virtual CALL below replaces the
	// proof at its own depth; a returning callback is not a fixed trace run.
	std::array<bool, NATIVE_INLINE_DEPTH + 1> sameClosure;
	sameClosure.fill(true);
	for (size_t b = 0; b < n; ++b) {
		auto& block = body[b];
		const auto depth = block.frame ? m_inlineFrames[block.frame - 1].depth : 0;
		if (sameClosure[depth]) {
			for (auto& row : block.instructions)
				if (auto* move = std::get_if<NativeMove>(&row.operation); move && move->capture) move->capture->guard = false;
		}
		if (auto* enter = std::get_if<NativeInlineEnter>(&block.instructions.back().operation)) {
			const auto slot = carried(pre, b);
			const bool invariant = slot != NATIVE_NO_OPERAND && carried(body, b) == slot;
			const auto childDepth = m_inlineFrames[enter->child - 1].depth;
			if (invariant) {
				// Exact calls use constants. A sole dynamic writer at this depth
				// left the very same closure in its snapshot home on the first lap.
				enter->guardSlot = !enter->closure && dynamicCalls[childDepth] == 1 ? NativeInlineEnter::Retained : NativeInlineEnter::Proved;
			}
			sameClosure[childDepth] = invariant || enter->closure != 0;
		}
	}
}

// Only a bounded, single-entry sequence can defer the issued guest tariff.
// Starting a new grant group does not reset the virtual frame extent.
void NativeIrRegion::planTraceProgress(NativeCompileSpecializations specs) {
	size_t heads = 0;
	for (size_t b = 0; b < m_blocks.size(); ++b) {
		auto& block = m_blocks[b];
		const size_t cost = block.instructions.size() + block.hasFusedJump;
		// A successful STRREF/XLOAD cannot rebind the loop's closures, but
		// the original CALL still has a separate credit/observer boundary.
		const auto* cmp = std::get_if<NativeComparison>(&block.instructions.back().operation);
		const bool fixed = fixedTraceRun(block) && !(cmp && std::holds_alternative<NativeStringSliceEquality>(cmp->strategy));
		// If the first operation itself fails its guard, it did not issue.
		// A private entry knows which instruction (including its WIDE word)
		// completed before it, even when that instruction used another grant.
		const auto replayAfter = [&](const auto& predecessor) {
			const auto complete = [&](NativeIrSideExit id) {
				if (!id) return;
				auto& replay = m_sideExits[block.firstSideExit + *id];
				replay.operands.replay.hasCompletedInstruction = true;
				replay.currentPc = predecessor.currentPc;
				replay.lastPc = predecessor.lastPc;
			};
			const auto& head = block.instructions.front();
			complete(head.replay);
			if (head.slow && head.slow != head.replay && m_sideExits[block.firstSideExit + *head.slow].exit == NativeBlockExit::ScalarBoundary)
				complete(head.slow);
			const auto& last = block.instructions.back();
			if (const auto* enter = std::get_if<NativeInlineEnter>(&last.operation); enter && enter->guardSlot >= 0) complete(last.replay);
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
