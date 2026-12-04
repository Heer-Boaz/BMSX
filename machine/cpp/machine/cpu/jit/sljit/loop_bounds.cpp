#include "machine/cpu/jit/sljit/lowering.h"

namespace bmsx {

// rec_for_check / rec_idx_abc. BLua ADD wraps: establish monotonic signed
// progress through the last addition, not just that the observed step fits.
std::pair<sljit_s32, sljit_sw> NativeLowering::emitArrayEndpoint(const NativeArrayRange& range, NativeBlockExitSite& exit) {
	auto* c = m_compiler;
	const auto [stop, step] = range.operands;
	const bool up = range.ascending;
	const auto limit = up ? INT32_MAX : INT32_MIN;
	const auto outside = up ? SLJIT_SIG_GREATER : SLJIT_SIG_LESS;
	const auto miss = [&](int test, sljit_s32 reg, i32 imm) {
		fault(sljit_emit_cmp(c, test | SLJIT_32, reg, 0, SLJIT_IMM, imm), exit, m_cache.state());
	};
	if (stop.slot >= 0) {
		if (range.checkProgress) fault(guardTag(stop.slot, ValueTag::Integer, SLJIT_R2), exit, m_cache.state());
		emitPayload(stop.slot, SLJIT_R2);
	}
	if (range.checkProgress && step.slot >= 0) {
		fault(guardTag(step.slot, ValueTag::Integer, SLJIT_R3), exit, m_cache.state());
		emitPayload(step.slot, SLJIT_R3);
		miss(up ? SLJIT_SIG_LESS_EQUAL : SLJIT_SIG_GREATER_EQUAL, SLJIT_R3, 0);
		if (stop.slot >= 0) {
			sljit_emit_op2u(c, SLJIT_ADD32 | SLJIT_SET_OVERFLOW, SLJIT_R2, 0, SLJIT_R3, 0);
			fault(sljit_emit_jump(c, SLJIT_OVERFLOW), exit, m_cache.state());
		} else if (up ? stop.constant > 0 : stop.constant < 0) {
			miss(outside, SLJIT_R3, limit - stop.constant);
		}
	} else if (range.checkProgress && stop.slot >= 0) {
		miss(outside, SLJIT_R2, limit - step.constant);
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
