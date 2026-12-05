#include "machine/cpu/jit/sljit/lowering.h"

namespace bmsx {

// FORI/IFORL on a public entry without recorded subtype/direction. Keep
// normalized control in the integer or F32 datapath. Only FORPREP can
// require coercion (or raise the zero-stride error).
void NativeLowering::lowerOperation(const NativeForControl& op, const NativeInstruction& row) {
	auto* c = m_compiler;
	const int a = op.base;
	auto* cold = sideExit(row.slow);
	const auto prefix = m_cache.state();
	emitTag(a, SLJIT_R2);
	auto* floating = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, u8(ValueTag::Integer));
	if (op.prepare) {
		fault(guardTag(a + 1, ValueTag::Integer, SLJIT_R2), *cold, prefix);
		fault(guardTag(a + 2, ValueTag::Integer, SLJIT_R2), *cold, prefix);
	}
	emitPayload(a, SLJIT_R0); emitPayload(a + 1, SLJIT_R1); emitPayload(a + 2, SLJIT_R2);
	sljit_jump* overflow = nullptr;
	if (op.prepare)
		fault(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 0), *cold, prefix);
	else {
		sljit_emit_op2(c, SLJIT_ADD32 | SLJIT_SET_OVERFLOW, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_R2, 0);
		overflow = sljit_emit_jump(c, SLJIT_OVERFLOW);
	}
	auto* descending = sljit_emit_cmp(c, SLJIT_SIG_LESS_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 0);
	auto* intUpDone = sljit_emit_cmp(c, SLJIT_SIG_GREATER | SLJIT_32, SLJIT_R0, 0, SLJIT_R1, 0);
	auto* intEnter = sljit_emit_jump(c, SLJIT_JUMP);
	sljit_set_label(descending, sljit_emit_label(c));
	auto* intDownDone = sljit_emit_cmp(c, SLJIT_SIG_LESS | SLJIT_32, SLJIT_R0, 0, SLJIT_R1, 0);
	sljit_set_label(intEnter, sljit_emit_label(c));
	if (!op.prepare) sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, u8(ValueTag::Integer));
	auto* placed = sljit_emit_jump(c, SLJIT_JUMP);

	sljit_set_label(floating, sljit_emit_label(c));
	if (op.prepare) {
		fault(guardTag(a, ValueTag::Float, SLJIT_R2), *cold, prefix);
		fault(guardTag(a + 1, ValueTag::Float, SLJIT_R2), *cold, prefix);
		fault(guardTag(a + 2, ValueTag::Float, SLJIT_R2), *cold, prefix);
	}
	emitPayload(a, SLJIT_R0); emitPayload(a + 1, SLJIT_R1); emitPayload(a + 2, SLJIT_R2);
	sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR1, SLJIT_R2);
	sljit_emit_fset32(c, SLJIT_FR0, 0.0f);
	if (op.prepare)
		fault(sljit_emit_fcmp(c, SLJIT_ORDERED_EQUAL | SLJIT_32, SLJIT_FR1, 0, SLJIT_FR0, 0), *cold, prefix);
	sljit_emit_fop1(c, SLJIT_CMP_F32 | SLJIT_SET_ORDERED_GREATER, SLJIT_FR1, 0, SLJIT_FR0, 0);
	sljit_emit_op_flags(c, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_ORDERED_GREATER);
	sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR0, SLJIT_R0);
	if (!op.prepare) sljit_emit_fop2(c, SLJIT_ADD_F32, SLJIT_FR0, 0, SLJIT_FR0, 0, SLJIT_FR1, 0);
	sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR1, SLJIT_R1);
	auto* floatDown = sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, 0);
	// Normalization rejects an ordered, past-limit initial index. A step
	// continues only while its new index is ordered and inside the limit.
	auto* floatUpDone = sljit_emit_fcmp(c, (op.prepare ? SLJIT_ORDERED_GREATER : SLJIT_UNORDERED_OR_GREATER) | SLJIT_32, SLJIT_FR0, 0, SLJIT_FR1, 0);
	auto* floatEnter = sljit_emit_jump(c, SLJIT_JUMP);
	sljit_set_label(floatDown, sljit_emit_label(c));
	auto* floatDownDone = sljit_emit_fcmp(c, (op.prepare ? SLJIT_ORDERED_LESS : SLJIT_UNORDERED_OR_LESS) | SLJIT_32, SLJIT_FR0, 0, SLJIT_FR1, 0);
	sljit_set_label(floatEnter, sljit_emit_label(c));
	if (!op.prepare) {
		sljit_emit_fcopy(c, SLJIT_COPY32_FROM_F32, SLJIT_FR0, SLJIT_R0);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, u8(ValueTag::Float));
	}
	sljit_set_label(placed, sljit_emit_label(c));
	if (!op.prepare) emitRawStore(a, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, a));
	auto& target = *sideExit(m_ir[m_current].taken);
	auto& next = m_blocks[m_current]->terminal;
	emitExit(op.prepare ? next : target, !op.prepare, EdgePosition::BeforeAlternate);
	auto* done = sljit_emit_label(c);
	for (auto* exit : {intUpDone, intDownDone, floatUpDone, floatDownDone}) sljit_set_label(exit, done);
	if (overflow) sljit_set_label(overflow, done);
	m_cache.setState(prefix);
	emitExit(op.prepare ? target : next, op.prepare);
}

void NativeLowering::lowerOperation(const NativeForLoop& loop, const NativeInstruction& instruction) {
	auto* c = m_compiler;
	const int a = loop.base;
	auto* replay = sideExit(instruction.replay);
	if (!loop.proved) fault(guardTag(a, loop.tag, SLJIT_R2), *replay, m_cache.state());
	const bool integer = loop.tag == ValueTag::Integer, up = loop.recorded.ascending;
	const auto k = loop.lap == NativeForLoop::Single ? 0 : loop.recorded.initializers;
	if (loop.lap != NativeForLoop::Steady && !(k & NativeRecordedFor::KStep)) {
		const auto [step, arg] = m_cache.wordOperand(a + 2, SLJIT_R1);
		fault(sljit_emit_cmp(c, (up ? SLJIT_SIG_LESS_EQUAL : SLJIT_SIG_GREATER) | SLJIT_32, step, arg, SLJIT_IMM, 0),
			*replay, m_cache.state());
	}
	sljit_jump *overflow = nullptr, *end;
	if (integer) {
		using Operand = std::pair<sljit_s32, sljit_sw>;
		const auto control = [&](u8 literal, int slot, i32 bits, sljit_s32 scratch) -> Operand {
			if (!(k & literal)) return m_cache.wordOperand(slot, scratch);
			// A public entry may follow a debugger write or a jump over setup.
			// Check once, before the edge which makes the value a loop invariant.
			if (loop.lap == NativeForLoop::First) {
				const auto [from, arg] = m_cache.wordOperand(slot, scratch);
				fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, from, arg, SLJIT_IMM, bits), *replay, m_cache.state());
			}
			return {SLJIT_IMM, bits};
		};
		const auto [index, indexArg] = m_cache.wordOperand(a, SLJIT_R0);
		const auto [step, stepArg] = control(NativeRecordedFor::KStep, a + 2, loop.recorded.step, SLJIT_R1);
		const auto [stop, stopArg] = control(NativeRecordedFor::KLimit, a + 1, loop.recorded.limit, SLJIT_R2);
		const bool check = loop.lap != NativeForLoop::Steady || !loop.rangeFits;
		sljit_emit_op2(c, SLJIT_ADD32 | (check ? SLJIT_SET_OVERFLOW : 0), SLJIT_R0, 0, index, indexArg, step, stepArg);
		if (check) overflow = sljit_emit_jump(c, SLJIT_OVERFLOW);
		end = sljit_emit_cmp(c, (up ? SLJIT_SIG_GREATER : SLJIT_SIG_LESS) | SLJIT_32, SLJIT_R0, 0, stop, stopArg);
		// rec_for_check: once the next index is in range, stop+step fitting
		// proves every subsequent add fits, in *this* direction. Fold known
		// operands; keep checked latches for an observed overflowing endpoint.
		if (loop.lap == NativeForLoop::First && loop.rangeFits && k != (NativeRecordedFor::KLimit | NativeRecordedFor::KStep)) {
			if (!k) {
				sljit_emit_op2u(c, SLJIT_ADD32 | SLJIT_SET_OVERFLOW, stop, stopArg, step, stepArg);
				fault(sljit_emit_jump(c, SLJIT_OVERFLOW), *replay, m_cache.state());
			} else {
				const bool fixedStep = k & NativeRecordedFor::KStep;
				const auto constant = fixedStep ? loop.recorded.step : loop.recorded.limit;
				if (up ? constant > 0 : constant < 0) {
					const auto edge = (up ? INT32_MAX : INT32_MIN) - constant;
					fault(sljit_emit_cmp(c, (up ? SLJIT_SIG_GREATER : SLJIT_SIG_LESS) | SLJIT_32,
						fixedStep ? stop : step, fixedStep ? stopArg : stepArg, SLJIT_IMM, edge), *replay, m_cache.state());
				}
			}
		}
	} else {
		const auto index = m_cache.read(a, ValueTag::Float), step = m_cache.read(a + 2, ValueTag::Float);
		sljit_emit_fop2(c, SLJIT_ADD_F32, SLJIT_FR0, 0, index.reg, 0, step.reg, 0);
		const auto stop = m_cache.read(a + 1, ValueTag::Float);
		end = sljit_emit_fcmp(c, (up ? SLJIT_UNORDERED_OR_GREATER : SLJIT_UNORDERED_OR_LESS) | SLJIT_32, SLJIT_FR0, 0, stop.reg, 0);
	}
	const auto prefix = m_cache.state();
	auto dst = m_cache.write(a, loop.tag);
	if (integer) sljit_emit_op1(c, SLJIT_MOV32, dst.reg, 0, SLJIT_R0, 0);
	else sljit_emit_fop1(c, SLJIT_MOV_F32, dst.reg, 0, SLJIT_FR0, 0);
	emitExit(*sideExit(m_ir[m_current].taken), 1, EdgePosition::BeforeAlternate);
	auto* done = sljit_emit_label(c);
	if (overflow) sljit_set_label(overflow, done);
	sljit_set_label(end, done);
	m_cache.setState(prefix);
	emitExit(m_blocks[m_current]->terminal, 0);
}

} // namespace bmsx
