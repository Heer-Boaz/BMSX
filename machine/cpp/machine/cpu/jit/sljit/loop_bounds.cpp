#include "machine/cpu/jit/sljit/lowering.h"

namespace bmsx {

// FORLOOP stops on overflow. Only the step direction and the array key
// (stop + offset) need a proof before reusing this endpoint.
std::pair<sljit_s32, sljit_sw> NativeLowering::emitArrayEndpoint(const NativeArrayRange& range, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	const auto [stop, step] = range.operands;
	const bool up = range.ascending;
	if (stop.slot >= 0) {
		if (range.checkProgress) fault(guardTag(stop.slot, ValueTag::Integer, SLJIT_R2), exit, m_cache.state());
		emitPayload(stop.slot, SLJIT_R2);
	}
	if (range.checkProgress && step.slot >= 0) {
		fault(guardTag(step.slot, ValueTag::Integer, SLJIT_R3), exit, m_cache.state());
		emitPayload(step.slot, SLJIT_R3);
		fault(sljit_emit_cmp(c, (up ? SLJIT_SIG_LESS_EQUAL : SLJIT_SIG_GREATER_EQUAL) | SLJIT_32,
			SLJIT_R3, 0, SLJIT_IMM, 0), exit, m_cache.state());
	}
	if (stop.slot < 0) return {SLJIT_IMM, sljit_sw(i64(stop.constant) + range.offset - 1)};
	if (range.offset) {
		sljit_emit_op2(c, SLJIT_ADD32 | SLJIT_SET_OVERFLOW, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, range.offset);
		fault(sljit_emit_jump(c, SLJIT_OVERFLOW), exit, m_cache.state());
	}
	sljit_emit_op2(c, SLJIT_SUB32, SLJIT_R2, 0, SLJIT_R2, 0, SLJIT_IMM, 1);
	if constexpr (sizeof(sljit_sw) > sizeof(u32)) sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R2, 0, SLJIT_R2, 0);
	return {SLJIT_R2, 0};
}
} // namespace bmsx
