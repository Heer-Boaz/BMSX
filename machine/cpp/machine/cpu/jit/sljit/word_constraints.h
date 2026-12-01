#pragma once

#include "machine/cpu/jit/ir/region.h"

namespace bmsx {
struct NativeWordConstraints {
	unsigned fixed;
	std::array<u16, 4> freeUntil;
};

// Fixed operands and clobbers of the inline sequences, in SLJIT R0..R3
// order. Calls and unmigrated sequences keep their full ABI scratch set.
// Plain edges use R1 for the stack top and R2 for guards and parallel moves.
// R0 becomes the exit descriptor only after dirty values have been published.
inline constexpr unsigned nativeEdgeWordUses = (1u << 1) | (1u << 2);
inline unsigned fixedWordUses(const NativeJump&) { return nativeEdgeWordUses; }
inline unsigned fixedWordUses(const auto&) { return 0xf; }
inline unsigned fixedWordUses(const NativeLiteral& op) {
	return valueTag(op.value) == ValueTag::Float ? 1 : 0;
}
inline unsigned fixedWordUses(const NativeConstantLoad&) { return 3; }
inline unsigned fixedWordUses(const NativePoolRead&) { return 0x7; }
inline unsigned fixedWordUses(const NativeMove& op) {
	return op.result == op.source ? 0 : 1; // Word moves stage the source in R0.
}
// Helper argument/result registers are distinct from the call clobbers
// handled by spillCall. The unused argument registers remain allocatable.
inline unsigned fixedWordUses(const NativeComparison&) {
	// An untyped word may already reside in a floating-point host register.
	return nativeEdgeWordUses | 1u;
}
inline unsigned fixedWordUses(const NativeClearSlots& op) { return op.count <= 1 ? 0 : 0x7; }
inline unsigned fixedWordUses(const NativeWordArithmetic& op) {
	if (op.operation == OpCode::MOD || op.operation == OpCode::FLOORDIV) return 0x7;
	if (op.operation == OpCode::UDIV || op.operation == OpCode::UMOD || op.operation == OpCode::MULHU) return 0x3;
	return op.writesIntegerTag() ? 0x3 : 1;
}
// Include the outgoing transfer, without assuming anything about its successor.
inline void planWordConstraints(std::span<const NativeInstruction> rows, std::span<NativeWordConstraints> result) {
	std::array<u16, 4> distance{};
	for (unsigned r = 0; r < distance.size(); ++r) distance[r] = !(nativeEdgeWordUses & (1u << r));
	for (size_t i = rows.size(); i-- > 0;) {
		unsigned fixed = std::visit([](const auto& op) { return fixedWordUses(op); }, rows[i].operation);
		for (unsigned r = 0; r < distance.size(); ++r)
			distance[r] = fixed & (1u << r) ? 0 : distance[r] + 1;
		result[i] = {fixed, distance};
	}
}
} // namespace bmsx
