#pragma once

#include "machine/cpu/jit/ir/region.h"

namespace bmsx {
struct NativeWordConstraints {
	unsigned fixed;
	std::array<u8, 4> freeUntil;
};

// Fixed operands and clobbers of the inline sequences, in SLJIT R0..R3
// order. Calls and unmigrated sequences keep their full ABI scratch set.
// Edge guards and the parallel shuffle use R2. Only a new loop import needs R1.
// R0 becomes the exit descriptor only after dirty values have been published.
inline constexpr unsigned nativeEdgeWordUses = 1u << 2;
// Cap per-clear snapshot definitions at the cost of a block of single-slot literals.
inline constexpr unsigned nativeVirtualNilSlots = NATIVE_BLOCK_MAX_INSTRUCTIONS;
struct NativeWordOperands {
	const NativeIrBlock& block;
	size_t row;
	std::span<const NativeImageConstant> constants;
	bool watches;
	bool poolLoad(int selector) const { return selector < 0 && !nativeImageConstant(constants, -1 - selector); }

	unsigned operator()(const NativeInlineEnter& op) const {
		if (op.guardSlot == NativeInlineEnter::AtCall) return op.closure ? 0x7 : 0xf;
		return op.padded > nativeVirtualNilSlots ? 0x7 : op.closure || op.guardSlot == NativeInlineEnter::Retained ? 0x6 : 0x7;
	}
	unsigned operator()(const NativeInlineReturn& op) const { return op.received - op.copied() > int(nativeVirtualNilSlots) ? 0x7 : 0x6; }
	unsigned operator()(const NativeTableAllocation&) const { return 0x7; }
	unsigned operator()(const NativeJump& jump) const { return jump.close ? 0x6 : nativeEdgeWordUses; }
	unsigned operator()(const NativeClosingSlot&) const { return 0x2; }
	unsigned operator()(const NativeForControl&) const { return 0x7; }
	unsigned operator()(const NativeIsNext&) const { return nativeEdgeWordUses; }
	unsigned operator()(const NativeTruthBranch&) const { return 0x6; }
	unsigned operator()(const NativeForLoop& op) const {
		const bool integer = op.tag == ValueTag::Integer;
		const bool stepWord = op.lap != NativeForLoop::Steady || (integer && !(op.recorded.initializers & NativeRecordedFor::KStep));
		return nativeEdgeWordUses | unsigned(integer) | (unsigned(stepWord) << 1);
	}
	unsigned operator()(const auto&) const { return 0xf; }
	unsigned operator()(const NativeLiteral&) const { return 0; }
	unsigned operator()(const NativeNot& op) const { return op.sourceTruthy ? 0 : 1u << 1; }
	unsigned operator()(const NativeConstantLoad&) const { return 3; }
	unsigned operator()(const NativePoolRead&) const { return 0x7; }
	unsigned operator()(const NativeForwardedLoad&) const { return 0; }
	unsigned operator()(const NativeUpvalueAccess& op) const { return op.loopHome ? 0 : op.closedCell ? 3 : 0xf; }
	unsigned operator()(const NativeMove& op) const {
		if (op.capture && op.capture->guard) return 3;
		if (op.conversion == ValueMoveKind::Copy) return op.source >= 0 ? 0 : op.copyTag ? 1 : 3;
		return op.conversionCheck == NativeTagCheck::Dynamic ? 1 : 0;
	}
	// Helper argument/result registers are distinct from the call clobbers
	// handled by spillCall. The unused argument registers remain allocatable.
	unsigned operator()(const NativeComparison& op) const {
		const auto* strategy = std::get_if<NativeComparisonStrategy>(&op.strategy);
		if (strategy && *strategy == NativeComparisonStrategy::Word)
			return nativeEdgeWordUses | unsigned(poolLoad(op.left)) | (unsigned(poolLoad(op.right)) << 1);
		if (strategy && *strategy == NativeComparisonStrategy::Float)
			return nativeEdgeWordUses | unsigned(op.left < 0) | (unsigned(op.right < 0) << 1);
		return 0x7;
	}
	unsigned operator()(const NativeVararg& op) const { return op.requested == 0 ? 0 : 0x7; }
	unsigned operator()(const NativeClearSlots& op) const { return op.count <= nativeVirtualNilSlots ? 0 : 0x3; }
	unsigned operator()(const NativeGlobalAccess& op) const {
		return op.access == NativeAccess::Read ? 0 : 0xf;
	}
	unsigned operator()(const NativeTableAccess& op) const {
		if (op.prototype) return 0xf; // A nonempty negative HREF uses the fourth scratch.
		const auto ref = block.nodeOperand(op, row);
		if (op.mode == NativeTableMode::Write && op.store.barrier == NativeGcBarrier::None
			&& (!watches || op.store.historyValueAdmitted)) {
			if (ref && ref->input)
				return 4u | ((op.value < 0 || (op.retainValue && op.retainValue->needsTag)) ? 8u : 0u);
		}
		return op.keyKind == NativeTableKey::Field && op.mode != NativeTableMode::Write
			&& (op.hash.count || (ref && ref->input)) ? 0x7 : 0xf;
	}
	unsigned operator()(const NativeArithmetic& op) const {
		const auto& plan = std::get<NativeNumericPlan>(op.strategy);
		if (plan.action == NativeNumericAction::IntegerDivMod) return 0x7;
		if (plan.action == NativeNumericAction::Kernel) return plan.sampleOperands ? 0x7 : 0x3;
		if (plan.action == NativeNumericAction::DynamicWord) return 0x3;
		if (plan.action == NativeNumericAction::Power) return plan.left && plan.right ? 1 : 3;
		if (plan.action == NativeNumericAction::Float) return 1;
		if (plan.action == NativeNumericAction::DynamicNumber) {
			if (plan.result == ValueTag::Float) return 0x3;
			return 0x3 | (!plan.left ? 4u : 0u) | (op.left != op.right && !plan.right ? 8u : 0u);
		}
		if (plan.action != NativeNumericAction::Word) return 0xf;
		if (op.operation == OpCode::MOD || op.operation == OpCode::FLOORDIV) return unsigned(plan.guardLeft || plan.guardRight || poolLoad(op.left));
		return unsigned(plan.guardLeft || plan.guardRight || poolLoad(op.left))
			| ((!op.unary() && poolLoad(op.right)) ? 2u : 0u);
	}
};

// Include the outgoing transfer only when it has an independent admission.
inline void planWordConstraints(const NativeIrBlock& block, std::span<NativeWordConstraints> result, unsigned edgeUses,
	std::span<const NativeImageConstant> constants, bool watches) {
	const auto rows = block.instructions;
	std::array<u8, 4> distance{};
	for (unsigned r = 0; r < distance.size(); ++r) distance[r] = !(edgeUses & (1u << r));
	for (size_t i = rows.size(); i-- > 0;) {
		unsigned fixed = std::visit(NativeWordOperands{block, i, constants, watches}, rows[i].operation);
		if (i == 0) {
			const auto* enter = std::get_if<NativeInlineEnter>(&rows.back().operation);
			if (enter && enter->guardSlot >= 0) fixed |= enter->closure ? 1u : 0xfu;
		}
		// A terminator may lower both arms itself. Preserve its import
		// scratch for either outcome before taking the branch snapshot.
		if (i + 1 == rows.size()) fixed |= edgeUses & ~nativeEdgeWordUses;
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
		if (static_cast<size_t>(rows[i].attempt) != 0) fixed |= 1; // Counter increment uses R0.
#endif
		for (unsigned r = 0; r < distance.size(); ++r)
			distance[r] = fixed & (1u << r) ? 0 : distance[r] + 1;
		result[i] = {fixed, distance};
	}
}
} // namespace bmsx
