#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/value_transport.h"
#include "machine/cpu/value_comparison.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {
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

void NativeLowering::lowerOperation(const NativeComparison& comparison, const NativeInstruction& instruction) {
	const auto& ir = m_ir[m_current];
	auto& taken = *sideExit(ir.taken);
	auto& terminal = m_blocks[m_current]->terminal;
	const auto op = comparison.operation;
	std::array<sljit_label*, 2> external{};
	const auto outcome = [&](bool skip, EdgePosition position) {
		emitExit(skip ? taken : terminal, skip, position, &external[skip]);
	};
	const auto icmp = SLJIT_32 | (op == OpCode::EQ ? SLJIT_EQUAL : op == OpCode::LT ? SLJIT_SIG_LESS : SLJIT_SIG_LESS_EQUAL);
	const auto fcmp = op == OpCode::EQ ? SLJIT_ORDERED_EQUAL : op == OpCode::LT ? SLJIT_ORDERED_LESS : SLJIT_ORDERED_LESS_EQUAL;
	sljit_jump *matched, *integerMatch = nullptr, *integerMiss = nullptr, *typeMiss = nullptr;
	if (const auto* slice = std::get_if<NativeStringSliceEquality>(&comparison.strategy)) {
		matched = emitStringSliceEquality(*slice, instruction);
	} else if (const auto* eq = std::get_if<NativeTaggedEquality>(&comparison.strategy)) {
		const int other = eq->knownLeft ? comparison.right : comparison.left;
		if (eq->knownBoth && eq->tag <= ValueTag::True) {
			outcome(comparison.skipOnMatch, EdgePosition::Tail);
			return;
		}
		const auto left = comparison.left < 0 ? nativeImageConstant(m_constants, -1 - comparison.left) : std::nullopt;
		const auto right = comparison.right < 0 ? nativeImageConstant(m_constants, -1 - comparison.right) : std::nullopt;
		if (left && right) {
			outcome(valuesEqual(*left, *right) == comparison.skipOnMatch, EdgePosition::Tail);
			return;
		}
		if (!eq->knownBoth) emitTag(other, SLJIT_R0);
		if (eq->tag <= ValueTag::True) {
			matched = sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, static_cast<u8>(eq->tag));
		} else {
			if (!eq->knownBoth) typeMiss = sljit_emit_cmp(m_compiler, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, static_cast<u8>(eq->tag));
			const int first = left ? comparison.right : comparison.left;
			sljit_s32 lhs = SLJIT_R0;
			if (eq->knownBoth) lhs = readTyped(first, eq->tag, SLJIT_R0, SLJIT_FR0).reg;
			else emitPayload(first, lhs);
			if (left || right) {
				matched = sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, lhs, 0, SLJIT_IMM, valuePayload(left ? *left : *right));
			} else {
				sljit_s32 rhs = SLJIT_R1;
				if (eq->knownBoth) rhs = readTyped(comparison.right, eq->tag, SLJIT_R1, SLJIT_FR1).reg;
				else emitPayload(comparison.right, rhs);
				matched = sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, lhs, 0, rhs, 0);
			}
		}
	} else switch (std::get<NativeComparisonStrategy>(comparison.strategy)) {
	case NativeComparisonStrategy::Word: {
		const auto [lhs, lhsArg] = readIntegerOperand(comparison.left, SLJIT_R0);
		const auto [rhs, rhsArg] = readIntegerOperand(comparison.right, SLJIT_R1);
		matched = sljit_emit_cmp(m_compiler, icmp, lhs, lhsArg, rhs, rhsArg);
		break;
	}
	case NativeComparisonStrategy::Float: {
		const auto left = readTyped(comparison.left, ValueTag::Float, SLJIT_R0, SLJIT_FR0),
				   right = readTyped(comparison.right, ValueTag::Float, SLJIT_R1, SLJIT_FR1);
		matched = sljit_emit_fcmp(m_compiler, fcmp | SLJIT_32, left.reg, 0, right.reg, 0);
		break;
	}
	case NativeComparisonStrategy::LeftInteger: case NativeComparisonStrategy::RightInteger: {
		auto* c = m_compiler;
		const bool left = std::get<NativeComparisonStrategy>(comparison.strategy) == NativeComparisonStrategy::LeftInteger;
		const auto dynamic = left ? comparison.right : comparison.left;
		emitPayload(left ? comparison.left : comparison.right, SLJIT_R0);
		emitRawLoad(dynamic, SLJIT_R1, SLJIT_R2);
		auto* notInteger = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0,
			SLJIT_IMM, static_cast<u8>(ValueTag::Integer));
		integerMatch = sljit_emit_cmp(c, icmp, left ? SLJIT_R0 : SLJIT_R1, 0, left ? SLJIT_R1 : SLJIT_R0, 0);
		integerMiss = sljit_emit_jump(c, SLJIT_JUMP);
		sljit_set_label(notInteger, sljit_emit_label(c));
		typeMiss = sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0,
			SLJIT_IMM, static_cast<u8>(ValueTag::Float));
		if (op != OpCode::EQ) {
			fault(typeMiss, *sideExit(instruction.replay), m_cache.state());
			typeMiss = nullptr;
		}
		// Binary64 represents both the signed word and every binary32 number
		// exactly. Never round an Integer to binary32 to compare it.
		sljit_emit_fop1(c, SLJIT_CONV_F64_FROM_S32, SLJIT_FR0, 0, SLJIT_R0, 0);
		sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR1, SLJIT_R1);
		sljit_emit_fop1(c, SLJIT_CONV_F64_FROM_F32, SLJIT_FR1, 0, SLJIT_FR1, 0);
		matched = sljit_emit_fcmp(c, fcmp, left ? SLJIT_FR0 : SLJIT_FR1, 0, left ? SLJIT_FR1 : SLJIT_FR0, 0);
		break;
	}
	case NativeComparisonStrategy::Kernel: {
		constexpr auto args = NativeBlockAbi::helperResultOffset;
		emitRawLoad(comparison.left, SLJIT_R0, SLJIT_R1);
		emitValueTransportStore(m_compiler, SLJIT_SP, args, SLJIT_R0, SLJIT_R1);
		emitRawLoad(comparison.right, SLJIT_R0, SLJIT_R1);
		emitValueTransportStore(m_compiler, SLJIT_SP, args + sizeof(Value), SLJIT_R0, SLJIT_R1);
		m_cache.spillCall(false, 0, NativeRegisterCache::FrameSlots::Unchanged);
		sljit_get_local_base(m_compiler, SLJIT_R0, 0, args);
		if (op == OpCode::EQ) {
			sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R1, 0, NativeBlockAbi::ram, 0);
			sljit_emit_icall(m_compiler, SLJIT_CALL, SLJIT_ARGS2(32, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(testValueEquality));
		} else {
			sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R1, 0, SLJIT_IMM, reinterpret_cast<sljit_sw>(m_bindings.strings));
			const auto kernel = op == OpCode::LT ? &testValueOrder<OpCode::LT> : &testValueOrder<OpCode::LE>;
			sljit_emit_icall(m_compiler, SLJIT_CALL, SLJIT_ARGS2(32, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(kernel));
		}
		m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::Unchanged);
		fault(sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, DEFERRED_COMPARISON),
			*sideExit(instruction.replay), m_cache.state());
		matched = sljit_emit_cmp(m_compiler, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0);
		break;
	}
	default: BMSX_UNREACHABLE();
	}
	if (typeMiss || integerMiss) {
		auto* miss = sljit_emit_label(m_compiler);
		if (integerMiss) sljit_set_label(integerMiss, miss);
		if (typeMiss) sljit_set_label(typeMiss, miss);
	}
	const auto state = m_cache.state();
	outcome(!comparison.skipOnMatch, EdgePosition::BeforeAlternate);
	auto* match = sljit_emit_label(m_compiler);
	sljit_set_label(matched, match);
	if (integerMatch) sljit_set_label(integerMatch, match);
	m_cache.setState(state);
	outcome(comparison.skipOnMatch, EdgePosition::Tail);
}
} // namespace bmsx
