#include "machine/cpu/jit/sljit/lowering.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {
void NativeLowering::lowerOperation(const NativeComparison& comparison, const NativeInstruction&) {
	const auto& ir = m_ir[m_current];
	auto& taken = *sideExit(ir.taken);
	auto& terminal = m_blocks[m_current]->terminal;
	const auto op = comparison.operation;
	std::array<sljit_label*, 2> external{};
	const auto outcome = [&](bool skip, EdgePosition position) {
		if (!skip && ir.beforeFusedJump) {
			auto& deferred = *sideExit(ir.beforeFusedJump);
			fault(sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS_EQUAL | SLJIT_32, NativeBlockAbi::budget, 0, SLJIT_IMM,
					  deferred.cycles),
				deferred, m_cache.state());
		}
		emitExit(skip ? taken : terminal, skip, position, &external[skip]);
	};
	// Put the adjacent successor at the tail even when it is the non-match
	// arm.
	const bool invert = m_current + 1 < m_ir.size()
		&& ir.successors[!comparison.skipOnMatch] == m_current + 1;
	const bool skipOnBranch = comparison.skipOnMatch != invert;
	sljit_jump* matched;
	if (op >= OpCode::FEQ) {
		const auto relation = op == OpCode::FEQ ? SLJIT_ORDERED_EQUAL
			: op == OpCode::FLT ? SLJIT_ORDERED_LESS : SLJIT_ORDERED_LESS_EQUAL;
		emitPayload(comparison.left, SLJIT_R0);
		sljit_emit_fcopy(m_compiler, SLJIT_COPY32_TO_F32, SLJIT_FR0, SLJIT_R0);
		emitPayload(comparison.right, SLJIT_R0);
		sljit_emit_fcopy(m_compiler, SLJIT_COPY32_TO_F32, SLJIT_FR1, SLJIT_R0);
		matched = sljit_emit_fcmp(m_compiler, (relation ^ int(invert)) | SLJIT_32, SLJIT_FR0, 0, SLJIT_FR1, 0);
	} else {
		const auto relation = op == OpCode::IEQ ? SLJIT_EQUAL : op == OpCode::LTU ? SLJIT_LESS
			: op == OpCode::LEU ? SLJIT_LESS_EQUAL : op == OpCode::ILT ? SLJIT_SIG_LESS : SLJIT_SIG_LESS_EQUAL;
		const auto [lhs, lhsArg] = readWordOperand(comparison.left, SLJIT_R0);
		const auto [rhs, rhsArg] = readWordOperand(comparison.right, SLJIT_R1);
		matched = sljit_emit_cmp(m_compiler, (relation ^ int(invert)) | SLJIT_32, lhs, lhsArg, rhs, rhsArg);
	}
	const auto state = m_cache.state();
	outcome(!skipOnBranch, EdgePosition::BeforeAlternate);
	auto* match = sljit_emit_label(m_compiler);
	sljit_set_label(matched, match);
	m_cache.setState(state);
	outcome(skipOnBranch, EdgePosition::Tail);
}
} // namespace bmsx
