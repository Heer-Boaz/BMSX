#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/value_transport.h"
#include "machine/cpu/value_comparison.h"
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
	if (const auto* known = std::get_if<NativeKnownComparison>(&comparison.strategy)) {
		outcome(known->matches == comparison.skipOnMatch, EdgePosition::Tail);
		return;
	}
	// Put the adjacent successor at the tail even when it is the non-match
	// arm. Multi-arm predicates still join on their existing match/miss labels.
	const auto* strategy = std::get_if<NativeComparisonStrategy>(&comparison.strategy);
	const bool invert = strategy && *strategy != NativeComparisonStrategy::LeftInteger
		&& *strategy != NativeComparisonStrategy::RightInteger
		&& m_current + 1 < m_ir.size() && ir.successors[!comparison.skipOnMatch] == m_current + 1;
	const bool skipOnBranch = comparison.skipOnMatch != invert;
	const auto icmp = SLJIT_32 | ((op == OpCode::EQ ? SLJIT_EQUAL
		: op == OpCode::LT ? SLJIT_SIG_LESS : SLJIT_SIG_LESS_EQUAL) ^ int(invert));
	const auto fcmp = (op == OpCode::EQ ? SLJIT_ORDERED_EQUAL
		: op == OpCode::LT ? SLJIT_ORDERED_LESS : SLJIT_ORDERED_LESS_EQUAL) ^ int(invert);
	sljit_jump *matched, *integerMatch = nullptr, *integerMiss = nullptr, *typeMiss = nullptr;
	if (const auto* eq = std::get_if<NativeTaggedEquality>(&comparison.strategy)) {
		const int other = eq->knownLeft ? comparison.right : comparison.left;
		if (eq->tag <= ValueTag::True) {
			emitTag(other, SLJIT_R0);
			matched = sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, static_cast<u8>(eq->tag));
		} else {
			typeMiss = guardTag(other, eq->tag, SLJIT_R0);
			const auto [lhs, lhsArg] = readWordOperand(comparison.left, SLJIT_R0);
			const auto [rhs, rhsArg] = readWordOperand(comparison.right, SLJIT_R1);
			matched = sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, lhs, lhsArg, rhs, rhsArg);
		}
	} else switch (std::get<NativeComparisonStrategy>(comparison.strategy)) {
	case NativeComparisonStrategy::Word: {
		const auto [lhs, lhsArg] = readWordOperand(comparison.left, SLJIT_R0);
		const auto [rhs, rhsArg] = readWordOperand(comparison.right, SLJIT_R1);
		matched = sljit_emit_cmp(m_compiler, icmp, lhs, lhsArg, rhs, rhsArg);
		break;
	}
	case NativeComparisonStrategy::Float: {
		const auto left = readTyped(comparison.left, ValueTag::Float, SLJIT_R0, SLJIT_FR0),
				   right = readTyped(comparison.right, ValueTag::Float, SLJIT_R1, SLJIT_FR1);
		matched = sljit_emit_fcmp(m_compiler, fcmp | SLJIT_32, left.reg, 0, right.reg, 0);
		break;
	}
	case NativeComparisonStrategy::IntegerFloat: case NativeComparisonStrategy::FloatInteger: {
		const bool integerFirst = std::get<NativeComparisonStrategy>(comparison.strategy) == NativeComparisonStrategy::IntegerFloat;
		const auto integer = readTyped(integerFirst ? comparison.left : comparison.right, ValueTag::Integer, SLJIT_R0);
		const auto floating = readTyped(integerFirst ? comparison.right : comparison.left, ValueTag::Float, SLJIT_R1, SLJIT_FR1);
		// Both representations widen exactly to binary64. Do not round the
		// integer to Float before comparing it to the original Float.
		sljit_emit_fop1(m_compiler, SLJIT_CONV_F64_FROM_S32, SLJIT_FR0, 0, integer.reg, 0);
		sljit_emit_fop1(m_compiler, SLJIT_CONV_F64_FROM_F32, SLJIT_FR1, 0, floating.reg, 0);
		matched = sljit_emit_fcmp(m_compiler, fcmp, integerFirst ? SLJIT_FR0 : SLJIT_FR1, 0,
			integerFirst ? SLJIT_FR1 : SLJIT_FR0, 0);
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
		const auto kernel = op == OpCode::EQ ? &testValueComparison<OpCode::EQ>
			: op == OpCode::LT ? &testValueComparison<OpCode::LT> : &testValueComparison<OpCode::LE>;
		sljit_emit_icall(m_compiler, SLJIT_CALL, SLJIT_ARGS1(32, P), SLJIT_IMM, SLJIT_FUNC_ADDR(kernel));
		m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::Unchanged);
		matched = sljit_emit_cmp(m_compiler, (SLJIT_NOT_EQUAL ^ int(invert)) | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0);
		break;
	}
	default: BMSX_UNREACHABLE();
	}
	if (typeMiss) {
		auto* miss = sljit_emit_label(m_compiler);
		if (integerMiss) sljit_set_label(integerMiss, miss);
		sljit_set_label(typeMiss, miss);
	}
	const auto state = m_cache.state();
	outcome(!skipOnBranch, EdgePosition::BeforeAlternate);
	auto* match = sljit_emit_label(m_compiler);
	sljit_set_label(matched, match);
	if (integerMatch) sljit_set_label(integerMatch, match);
	m_cache.setState(state);
	outcome(skipOnBranch, EdgePosition::Tail);
}
} // namespace bmsx
