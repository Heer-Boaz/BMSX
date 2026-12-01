
#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/cpu/jit/sljit/value_transport.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/memory/mapped_page.h"

namespace bmsx {

namespace {
constexpr sljit_s32 binaryWordOpcode(OpCode op) {
	switch (op) {
		case OpCode::ADD: return SLJIT_ADD32;
		case OpCode::SUB: return SLJIT_SUB32;
		case OpCode::MUL: return SLJIT_MUL32;
		case OpCode::BAND: return SLJIT_AND32;
		case OpCode::BOR: return SLJIT_OR32;
		case OpCode::BXOR: return SLJIT_XOR32;
		default: BMSX_UNREACHABLE();
	}
}
} // namespace

void NativeLowering::emitFloatCanonicalization(sljit_s32 reg) {
	auto* ordinary = sljit_emit_fcmp(m_compiler, SLJIT_ORDERED | SLJIT_32, reg, 0, reg, 0);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, BLUA32_FLOAT_NAN);
	sljit_emit_fcopy(m_compiler, SLJIT_COPY32_TO_F32, reg, SLJIT_R0);
	sljit_set_label(ordinary, sljit_emit_label(m_compiler));
}
void NativeLowering::lowerOperation(const NativeWordArithmetic& arithmetic, const NativeInstruction& instruction) {
	if (arithmetic.operation == OpCode::BNOT) {
		const auto [left, arg] = readWordOperand(arithmetic.left, SLJIT_R0);
		const auto result = m_cache.write(arithmetic.result);
		sljit_emit_op2(m_compiler, SLJIT_XOR32, result, 0, left, arg, SLJIT_IMM, -1);
		return;
	}
	if (arithmetic.operation == OpCode::SHL || arithmetic.operation == OpCode::SHR) {
		const auto op = arithmetic.operation;
		if (arithmetic.right < 0) {
			if (const auto count = nativeImageConstant(m_constants, -1 - arithmetic.right)) {
				const auto bits = toSignedWord(valuePayload(*count));
				if (bits <= -32 || bits >= 32) {
					emitConstant(arithmetic.result, valueInteger(0));
				} else {
					const auto [source, arg] = readWordOperand(arithmetic.left, SLJIT_R0);
					const auto target = m_cache.write(arithmetic.result);
					const bool reverse = bits < 0;
					const bool left = (op == OpCode::SHL) != reverse;
					sljit_emit_op2(m_compiler, left ? SLJIT_SHL32 : SLJIT_LSHR32, target, 0,
						source, arg, SLJIT_IMM, reverse ? -bits : bits);
				}
				return;
			}
		}
		const auto shiftCount = m_cache.acquireScratch();
		const auto [a, aArg] = readWordOperand(arithmetic.left, SLJIT_R0);

		const auto [b, bArg] = readWordOperand(arithmetic.right, SLJIT_R1);
		const auto target = m_cache.write(arithmetic.result);
		{
			auto* negative = sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS | SLJIT_32, b, bArg, SLJIT_IMM, 0);
			auto* zeroPositive = sljit_emit_cmp(m_compiler, SLJIT_SIG_GREATER_EQUAL | SLJIT_32, b, bArg, SLJIT_IMM, 32);
			sljit_emit_op2(m_compiler, op == OpCode::SHL ? SLJIT_SHL32 : SLJIT_LSHR32, target, 0, a, aArg, b, bArg);
			auto* positiveDone = sljit_emit_jump(m_compiler, SLJIT_JUMP);
			sljit_set_label(negative, sljit_emit_label(m_compiler));
			auto* zeroNegative = sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS_EQUAL | SLJIT_32, b, bArg, SLJIT_IMM, -32);
			sljit_emit_op2(m_compiler, SLJIT_SUB32, shiftCount, 0, SLJIT_IMM, 0, b, bArg);
			sljit_emit_op2(
				m_compiler, op == OpCode::SHL ? SLJIT_LSHR32 : SLJIT_SHL32, target, 0, a, aArg, shiftCount, 0);
			auto* negativeDone = sljit_emit_jump(m_compiler, SLJIT_JUMP);
			auto* zero = sljit_emit_label(m_compiler);
			sljit_set_label(zeroPositive, zero);
			sljit_set_label(zeroNegative, zero);
			sljit_emit_op1(m_compiler, SLJIT_MOV32, target, 0, SLJIT_IMM, 0);
			auto* done = sljit_emit_label(m_compiler);
			sljit_set_label(positiveDone, done);
			sljit_set_label(negativeDone, done);
			return;
		}
	}
	if (arithmetic.writesIntegerTag()) {
		const auto [left, leftArg] = readWordOperand(arithmetic.left, SLJIT_R0);
		const auto [right, rightArg] = readWordOperand(arithmetic.right, SLJIT_R1);
		const auto result = m_cache.write(arithmetic.result);
		sljit_emit_op2(m_compiler, binaryWordOpcode(arithmetic.operation), result, 0, left, leftArg, right, rightArg);
		return;
	}
	auto* c = m_compiler;
	emitPayload(arithmetic.left, SLJIT_R0);
	switch (arithmetic.operation) {
	case OpCode::UDIV: case OpCode::UMOD:
		emitPayload(arithmetic.right, SLJIT_R1);
		fault(sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0),
			*sideExit(instruction.slow), m_cache.state());
		sljit_emit_op0(c, SLJIT_DIVMOD_U32);
		m_cache.writeWord(arithmetic.result, arithmetic.operation == OpCode::UMOD ? SLJIT_R1 : SLJIT_R0);
		return;
	case OpCode::MULHU:
		emitPayload(arithmetic.right, SLJIT_R1);
#if (defined SLJIT_64BIT_ARCHITECTURE && SLJIT_64BIT_ARCHITECTURE)
		// Both operands are zero-extended before the full-width product.
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R0, 0, SLJIT_R0, 0);
		sljit_emit_op1(c, SLJIT_MOV_U32, SLJIT_R1, 0, SLJIT_R1, 0);
		sljit_emit_op2(c, SLJIT_MUL, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_R1, 0);
		sljit_emit_op2(c, SLJIT_LSHR, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, 32);
#else
		sljit_emit_op0(c, SLJIT_LMUL_UW);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_R1, 0);
#endif
		break;
	case OpCode::MOD: case OpCode::FLOORDIV: {
		// DIVMOD truncates toward zero. BLua rounds toward minus infinity
		// and gives a nonzero remainder the sign of the divisor.
		const bool mod = arithmetic.operation == OpCode::MOD;
		const auto result = mod ? SLJIT_R1 : SLJIT_R0;
		emitPayload(arithmetic.right, SLJIT_R1);
		fault(sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0),
			*sideExit(instruction.slow), m_cache.state());
		auto* ordinary = sljit_emit_cmp(m_compiler, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, -1);
		// INT_MIN / -1 must wrap rather than trap on hosts with signed DIV.
		if (mod) sljit_emit_op1(m_compiler, SLJIT_MOV32, result, 0, SLJIT_IMM, 0);
		else sljit_emit_op2(m_compiler, SLJIT_SUB32, result, 0, SLJIT_IMM, 0, SLJIT_R0, 0);
		auto* negated = sljit_emit_jump(m_compiler, SLJIT_JUMP);
		sljit_set_label(ordinary, sljit_emit_label(m_compiler));
		sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R2, 0, SLJIT_R1, 0);
		sljit_emit_op0(m_compiler, SLJIT_DIVMOD_S32);
		auto* exact = sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0, SLJIT_IMM, 0);
		const auto signs = mod ? SLJIT_R0 : SLJIT_R2;
		sljit_emit_op2(m_compiler, SLJIT_XOR32, signs, 0, SLJIT_R1, 0, SLJIT_R2, 0);
		auto* sameSign = sljit_emit_cmp(m_compiler, SLJIT_SIG_GREATER_EQUAL | SLJIT_32, signs, 0, SLJIT_IMM, 0);
		sljit_emit_op2(m_compiler, mod ? SLJIT_ADD32 : SLJIT_SUB32, result, 0, result, 0,
			mod ? SLJIT_R2 : SLJIT_IMM, mod ? 0 : 1);
		auto* done = sljit_emit_label(m_compiler);
		sljit_set_label(negated, done);
		sljit_set_label(exact, done);
		sljit_set_label(sameSign, done);
		m_cache.writeWord(arithmetic.result, result);
		return;
	}
	case OpCode::FNEG:
		// Negation is a bit operation, including for NaN payloads.
		sljit_emit_op2(c, SLJIT_XOR32, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, INT32_MIN);
		break;
	case OpCode::UTOF:
		sljit_emit_fop1(c, SLJIT_CONV_F32_FROM_U32, SLJIT_FR0, 0, SLJIT_R0, 0);
		sljit_emit_fcopy(c, SLJIT_COPY32_FROM_F32, SLJIT_FR0, SLJIT_R0);
		break;
	case OpCode::FTOU: {
		auto& trap = *sideExit(instruction.slow);
		const auto prefix = m_cache.state();
		sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR0, SLJIT_R0);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, 0x4f800000);
		sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR1, SLJIT_R0);
		fault(sljit_emit_fcmp(c, SLJIT_UNORDERED_OR_GREATER_EQUAL | SLJIT_32,
			SLJIT_FR0, 0, SLJIT_FR1, 0), trap, prefix);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, 0);
		sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR1, SLJIT_R0);
		fault(sljit_emit_fcmp(c, SLJIT_ORDERED_LESS | SLJIT_32,
			SLJIT_FR0, 0, SLJIT_FR1, 0), trap, prefix);
		// The signed conversion is available on every supported 32-bit host.
		// Values at or above 2^31 are integral binary32 multiples of 256.
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, 0x4f000000);
		sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR1, SLJIT_R0);
		auto* lower = sljit_emit_fcmp(c, SLJIT_ORDERED_LESS | SLJIT_32, SLJIT_FR0, 0, SLJIT_FR1, 0);
		sljit_emit_fop2(c, SLJIT_SUB_F32, SLJIT_FR1, 0, SLJIT_FR0, 0, SLJIT_FR1, 0);
		sljit_emit_fop1(c, SLJIT_CONV_S32_FROM_F32, SLJIT_R0, 0, SLJIT_FR1, 0);
		sljit_emit_op2(c, SLJIT_OR32, SLJIT_R0, 0, SLJIT_R0, 0, SLJIT_IMM, INT32_MIN);
		auto* converted = sljit_emit_jump(c, SLJIT_JUMP);
		sljit_set_label(lower, sljit_emit_label(c));
		sljit_emit_fop1(c, SLJIT_CONV_S32_FROM_F32, SLJIT_R0, 0, SLJIT_FR0, 0);
		sljit_set_label(converted, sljit_emit_label(c));
		sljit_emit_fop1(c, SLJIT_CONV_F32_FROM_U32, SLJIT_FR1, 0, SLJIT_R0, 0);
		fault(sljit_emit_fcmp(c, SLJIT_ORDERED_NOT_EQUAL | SLJIT_32,
			SLJIT_FR0, 0, SLJIT_FR1, 0), trap, prefix);
		break;
	}
	case OpCode::ITOF:
		sljit_emit_fop1(c, SLJIT_CONV_F32_FROM_S32, SLJIT_FR0, 0, SLJIT_R0, 0);
		sljit_emit_fcopy(c, SLJIT_COPY32_FROM_F32, SLJIT_FR0, SLJIT_R0);
		break;
	case OpCode::FTOI: {
		auto& trap = *sideExit(instruction.slow);
		const auto prefix = m_cache.state();
		// Exclude NaN and any value outside [-2^31, 2^31) before using
		// the host conversion. Rounding the result back detects fractions.
		sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR0, SLJIT_R0);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, 0x4f000000);
		sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR1, SLJIT_R0);
		fault(sljit_emit_fcmp(c, SLJIT_UNORDERED_OR_GREATER_EQUAL | SLJIT_32,
			SLJIT_FR0, 0, SLJIT_FR1, 0), trap, prefix);
		sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, toSignedWord(0xcf000000u));
		sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR1, SLJIT_R0);
		fault(sljit_emit_fcmp(c, SLJIT_ORDERED_LESS | SLJIT_32,
			SLJIT_FR0, 0, SLJIT_FR1, 0), trap, prefix);
		sljit_emit_fop1(c, SLJIT_CONV_S32_FROM_F32, SLJIT_R0, 0, SLJIT_FR0, 0);
		sljit_emit_fop1(c, SLJIT_CONV_F32_FROM_S32, SLJIT_FR1, 0, SLJIT_R0, 0);
		fault(sljit_emit_fcmp(c, SLJIT_ORDERED_NOT_EQUAL | SLJIT_32,
			SLJIT_FR0, 0, SLJIT_FR1, 0), trap, prefix);
		break;
	}
	case OpCode::FADD: case OpCode::FSUB: case OpCode::FMUL: case OpCode::FDIV: {
		sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR0, SLJIT_R0);
		emitPayload(arithmetic.right, SLJIT_R0);
		sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, SLJIT_FR1, SLJIT_R0);
		const auto op = arithmetic.operation == OpCode::FADD ? SLJIT_ADD_F32
			: arithmetic.operation == OpCode::FSUB ? SLJIT_SUB_F32
			: arithmetic.operation == OpCode::FMUL ? SLJIT_MUL_F32 : SLJIT_DIV_F32;
		sljit_emit_fop2(c, op, SLJIT_FR0, 0, SLJIT_FR0, 0, SLJIT_FR1, 0);
		emitFloatCanonicalization(SLJIT_FR0);
		sljit_emit_fcopy(c, SLJIT_COPY32_FROM_F32, SLJIT_FR0, SLJIT_R0);
		break;
	}
	default: BMSX_UNREACHABLE();
	}
	m_cache.writeWord(arithmetic.result, SLJIT_R0);
}

} // namespace bmsx
