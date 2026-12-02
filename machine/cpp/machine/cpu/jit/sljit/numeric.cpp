#include "spec/blua32/pow.h"

#include "machine/cpu/jit/sljit/lowering.h"
#include "machine/common/numeric.h"
#include "machine/cpu/jit/sljit/value_transport.h"
#include "machine/cpu/jit/runtime/numeric_kernel.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/memory/mapped_page.h"

namespace bmsx {

namespace {
constexpr sljit_sw numericArgs = NativeBlockAbi::helperResultOffset;
constexpr sljit_sw numericResult = numericArgs + 2 * sizeof(Value);

constexpr sljit_s32 binaryFloatOpcode(OpCode op) {
	switch (op) {
		case OpCode::ADD: return SLJIT_ADD_F32;
		case OpCode::SUB: return SLJIT_SUB_F32;
		case OpCode::MUL: return SLJIT_MUL_F32;
		case OpCode::DIV: return SLJIT_DIV_F32;
		default: BMSX_UNREACHABLE();
	}
}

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

void NativeLowering::emitWordOperand(int selector, NativeWordSource source, NativeBlockExitSite& invalid) {
	emitPayload(selector, SLJIT_R0);
	if (source == NativeWordSource::Integer) return;

	sljit_jump* integer = nullptr;
	if (source == NativeWordSource::Dynamic) {
		emitTag(selector, SLJIT_R1);
		integer = sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, SLJIT_R1, 0,
			SLJIT_IMM, static_cast<u8>(ValueTag::Integer));
	} else {
		sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, static_cast<u8>(ValueTag::Float));
	}
	constexpr sljit_sw input = NativeBlockAbi::helperResultOffset, output = input + sizeof(Value);
	emitValueTransportStore(m_compiler, SLJIT_SP, input, SLJIT_R0, SLJIT_R1);
	const auto state = m_cache.state();
	m_cache.spillCall(false, 0, NativeRegisterCache::FrameSlots::Unchanged);
	sljit_get_local_base(m_compiler, SLJIT_R0, 0, input);
	sljit_get_local_base(m_compiler, SLJIT_R1, 0, output);
	sljit_emit_icall(m_compiler, SLJIT_CALL, SLJIT_ARGS2(32, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(nativeWordOperandKernel));
	m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::Unchanged);
	fault(sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM, 0), invalid, state);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), output);
	if (integer) sljit_set_label(integer, sljit_emit_label(m_compiler));
}

void NativeLowering::callNumericKernel(
	const NativeArithmetic& arithmetic, NativeBlockExitSite& invalid, DecodedInstruction* sampleSource) {
	const auto op = arithmetic.operation;
	emitRawLoad(arithmetic.left, SLJIT_R0, SLJIT_R1);
	emitValueTransportStore(m_compiler, SLJIT_SP, numericArgs, SLJIT_R0, SLJIT_R1);
	if (!arithmetic.unary()) {
		emitRawLoad(arithmetic.right, SLJIT_R0, SLJIT_R1);
		emitValueTransportStore(m_compiler, SLJIT_SP, numericArgs + sizeof(Value), SLJIT_R0, SLJIT_R1);
	}
	const auto prefix = m_cache.state();
	m_cache.spillCall(false, 0, NativeRegisterCache::FrameSlots::Unchanged);
	sljit_get_local_base(m_compiler, SLJIT_R0, 0, numericArgs);
	sljit_get_local_base(m_compiler, SLJIT_R1, 0, numericResult);
	if (sampleSource) {
		sljit_emit_op1(m_compiler, SLJIT_MOV_P, SLJIT_R2, 0, SLJIT_IMM,
			reinterpret_cast<sljit_sw>(sampleSource));
		sljit_emit_icall(m_compiler, SLJIT_CALL, SLJIT_ARGS3(32, P, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(nativeSamplingKernel(op)));
	} else
		sljit_emit_icall(m_compiler, SLJIT_CALL, SLJIT_ARGS2(32, P, P), SLJIT_IMM, SLJIT_FUNC_ADDR(nativeNumericKernel(op)));
	m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::Unchanged);
	fault(sljit_emit_cmp(m_compiler, SLJIT_EQUAL | SLJIT_32, SLJIT_R0, 0, SLJIT_IMM,
		static_cast<u32>(NativeNumericCompletion::InvalidOperand)), invalid, prefix);
}

void NativeLowering::emitNumericKernel(
	const NativeArithmetic& arithmetic, const NativeInstruction& instruction, const NativeNumericPlan& plan) {
	const u32 word = (instruction.pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
	callNumericKernel(arithmetic, *sideExit(instruction.slow), plan.sampleOperands ? &m_decodedPage[word] : nullptr);
	if (!plan.result) {
		emitValueTransportLoad(m_compiler, SLJIT_SP, numericResult, SLJIT_R0, SLJIT_R1);
		emitRawStore(arithmetic.result, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, arithmetic.result));
	} else {
		const auto target = m_cache.write(arithmetic.result, *plan.result);
		if (target.tag == ValueTag::Float)
			sljit_emit_fop1(m_compiler, SLJIT_MOV_F32, target.reg, 0, SLJIT_MEM1(SLJIT_SP), numericResult + VALUE_LOW_WORD_BYTE_OFFSET);
		else
			sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, SLJIT_MEM1(SLJIT_SP), numericResult + VALUE_LOW_WORD_BYTE_OFFSET);
	}
}

void NativeLowering::emitDynamicWord(const NativeArithmetic& arithmetic,
	const NativeInstruction& instruction, const NativeNumericPlan& plan) {
	constexpr auto integer = ValueTag::Integer;
	const bool same = arithmetic.left == arithmetic.right;
	auto* leftMiss = plan.left ? nullptr : guardTag(arithmetic.left, integer, SLJIT_R0);
	auto* rightMiss = same || plan.right ? nullptr : guardTag(arithmetic.right, integer, SLJIT_R0);
	const auto operand = [&](int selector, sljit_s32 scratch) -> std::pair<sljit_s32, sljit_sw> {
		if (selector >= 0) return m_cache.wordOperand(selector, scratch);
		if (const auto constant = nativeImageConstant(m_constants, -selector - 1))
			return {SLJIT_IMM, toSignedWord(valuePayload(*constant))};
		emitPoolWord(-selector - 1, scratch);
		return {scratch, 0};
	};
	if (same) {
		if (arithmetic.operation == OpCode::BXOR)
			sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, 0);
		else emitPayload(arithmetic.left, SLJIT_R0);
	} else {
		const auto [a, aArg] = operand(arithmetic.left, SLJIT_R0);
		const auto [b, bArg] = operand(arithmetic.right, SLJIT_R1);
		sljit_emit_op2(m_compiler, binaryWordOpcode(arithmetic.operation), SLJIT_R0, 0, a, aArg, b, bArg);
	}
	// Only the result is Integer on both paths. The cold conversion may have
	// read a Float, so don't specialize or replace either live input binding.
	if (leftMiss || rightMiss)
		m_workspace.numericWordMisses.push_back({&arithmetic, sideExit(instruction.slow),
			{leftMiss, rightMiss}, sljit_emit_label(m_compiler), m_cache.state()});
	const auto target = m_cache.write(arithmetic.result, integer);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, SLJIT_R0, 0);
}

void NativeLowering::emitNumericWordMisses() {
	for (const auto& miss : m_workspace.numericWordMisses) {
		auto* entry = sljit_emit_label(m_compiler);
		for (auto* branch : miss.branches)
			if (branch) sljit_set_label(branch, entry);
		m_cache.setState(miss.registers);
		callNumericKernel(*miss.arithmetic, *miss.invalid, nullptr);
		sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_MEM1(SLJIT_SP), numericResult + VALUE_LOW_WORD_BYTE_OFFSET);
		sljit_set_label(sljit_emit_jump(m_compiler, SLJIT_JUMP), miss.result);
	}
}
sljit_s32 NativeLowering::readFloatOperand(int selector, ValueTag tag, sljit_s32 scratch) {
	const auto source = readTyped(selector, tag, SLJIT_R0, scratch);
	if (tag == ValueTag::Float) return source.reg;
	sljit_emit_fop1(m_compiler, SLJIT_CONV_F32_FROM_S32, scratch, 0, source.reg, 0);
	return scratch;
}
void NativeLowering::emitFloatCanonicalization(sljit_s32 reg) {
	// The shared ARM gate establishes DN before any arithmetic/conversion
	// and restores the host environment on return. Copies and unary negation
	// never enter this path: their raw NaN payload/sign remain observable.
	if constexpr (NativeBlockAbi::defaultNaN) return;
	auto* ordinary = sljit_emit_fcmp(m_compiler, SLJIT_ORDERED | SLJIT_32, reg, 0, reg, 0);
	sljit_emit_op1(m_compiler, SLJIT_MOV32, SLJIT_R0, 0, SLJIT_IMM, BLUA32_FLOAT_NAN);
	sljit_emit_fcopy(m_compiler, SLJIT_COPY32_TO_F32, reg, SLJIT_R0);
	sljit_set_label(ordinary, sljit_emit_label(m_compiler));
}
void NativeLowering::emitCheckedFloat(sljit_s32 word, sljit_s32 tag, sljit_s32 dest, bool allowInteger,
	NativeBlockExitSite& invalid, const State& prefix) {
	auto* c = m_compiler;
	constexpr auto integerTag = static_cast<u8>(ValueTag::Integer), floatTag = static_cast<u8>(ValueTag::Float);
	auto* integer = allowInteger ? sljit_emit_cmp(c, SLJIT_EQUAL | SLJIT_32, tag, 0, SLJIT_IMM, integerTag) : nullptr;
	fault(sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, tag, 0, SLJIT_IMM, floatTag), invalid, prefix);
	sljit_emit_fcopy(c, SLJIT_COPY32_TO_F32, dest, word);
	if (integer) {
		auto* done = sljit_emit_jump(c, SLJIT_JUMP);
		sljit_set_label(integer, sljit_emit_label(c));
		sljit_emit_fop1(c, SLJIT_CONV_F32_FROM_S32, dest, 0, word, 0);
		sljit_set_label(done, sljit_emit_label(c));
	}
}
void NativeLowering::emitDynamicNumeric(const NativeArithmetic& arithmetic,
	const NativeInstruction& instruction, const NativeNumericPlan& plan) {
	auto* c = m_compiler;
	const auto prefix = m_cache.state();
	auto& invalid = *sideExit(instruction.slow);
	constexpr auto integerTag = static_cast<u8>(ValueTag::Integer), floatTag = static_cast<u8>(ValueTag::Float);

	// A proven Float always selects the float route. Keep that operand and
	// the success result in the typed cache rather than joining a word arm.
	if (plan.result == ValueTag::Float) {
		const bool leftFloat = plan.left == ValueTag::Float;
		emitRawLoad(leftFloat ? arithmetic.right : arithmetic.left, SLJIT_R0, SLJIT_R1);
		emitCheckedFloat(SLJIT_R0, SLJIT_R1, leftFloat ? SLJIT_FR1 : SLJIT_FR0, true, invalid, prefix);
		const auto known = readFloatOperand(leftFloat ? arithmetic.left : arithmetic.right, ValueTag::Float, leftFloat ? SLJIT_FR0 : SLJIT_FR1);
		const auto target = m_cache.write(arithmetic.result, ValueTag::Float);
		sljit_emit_fop2(c, binaryFloatOpcode(arithmetic.operation), target.reg, 0,
			leftFloat ? known : SLJIT_FR0, 0, leftFloat ? SLJIT_FR1 : known, 0);
		emitFloatCanonicalization(target.reg);
		return;
	}

	const bool same = arithmetic.left == arithmetic.right;
	const bool leftDynamic = !plan.left, rightDynamic = !same && !plan.right;
	emitPayload(arithmetic.left, SLJIT_R0);
	if (!same) emitPayload(arithmetic.right, SLJIT_R1);
	if (leftDynamic) emitTag(arithmetic.left, SLJIT_R2);
	if (rightDynamic) emitTag(arithmetic.right, SLJIT_R3);
	auto* leftNotInteger = leftDynamic ? sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R2, 0, SLJIT_IMM, integerTag) : nullptr;
	auto* rightNotInteger = rightDynamic ? sljit_emit_cmp(c, SLJIT_NOT_EQUAL | SLJIT_32, SLJIT_R3, 0, SLJIT_IMM, integerTag) : nullptr;
	sljit_emit_op2(c, binaryWordOpcode(arithmetic.operation), SLJIT_R0, 0, SLJIT_R0, 0, same ? SLJIT_R0 : SLJIT_R1, 0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, integerTag);
	auto* integerDone = sljit_emit_jump(c, SLJIT_JUMP);

	auto* floating = sljit_emit_label(c);
	if (leftNotInteger) sljit_set_label(leftNotInteger, floating);
	if (rightNotInteger) sljit_set_label(rightNotInteger, floating);
	// If only one tag is dynamic, reaching this arm already rules out
	// Integer for that tag. Invalid operands leave both guest lanes intact.
	const bool twoDynamic = leftDynamic && rightDynamic;
	if (leftDynamic) emitCheckedFloat(SLJIT_R0, SLJIT_R2, SLJIT_FR0, twoDynamic, invalid, prefix);
	else sljit_emit_fop1(c, SLJIT_CONV_F32_FROM_S32, SLJIT_FR0, 0, SLJIT_R0, 0);
	if (!same) {
		if (rightDynamic) emitCheckedFloat(SLJIT_R1, SLJIT_R3, SLJIT_FR1, twoDynamic, invalid, prefix);
		else sljit_emit_fop1(c, SLJIT_CONV_F32_FROM_S32, SLJIT_FR1, 0, SLJIT_R1, 0);
	}
	sljit_emit_fop2(c, binaryFloatOpcode(arithmetic.operation), SLJIT_FR0, 0, SLJIT_FR0, 0, same ? SLJIT_FR0 : SLJIT_FR1, 0);
	emitFloatCanonicalization(SLJIT_FR0);
	sljit_emit_fcopy(c, SLJIT_COPY32_FROM_F32, SLJIT_FR0, SLJIT_R0);
	sljit_emit_op1(c, SLJIT_MOV32, SLJIT_R1, 0, SLJIT_IMM, floatTag);
	sljit_set_label(integerDone, sljit_emit_label(c));
	emitRawStore(arithmetic.result, SLJIT_R0, SLJIT_R1, m_uses.nextOperandDemand(m_instruction, arithmetic.result));
}

void NativeLowering::lowerOperation(const NativeArithmetic& arithmetic, const NativeInstruction& instruction) {
	const auto op = arithmetic.operation;
	const bool unary = arithmetic.unary();
	const auto& plan = std::get<NativeNumericPlan>(arithmetic.strategy);
	const auto guard = [&](i16 operand, ValueTag tag) {
		fault(guardTag(operand, tag, SLJIT_R0), *sideExit(instruction.replay), m_cache.state());
	};
	if (plan.guardLeft) guard(arithmetic.left, *plan.left);
	if (plan.guardRight) guard(arithmetic.right, *plan.right);
	switch (plan.action) {
	case NativeNumericAction::Fault:
		BMSX_UNREACHABLE();
	case NativeNumericAction::Power: {
		auto* c = m_compiler;
		const auto operand = [&](int selector, std::optional<ValueTag> tag, sljit_s32 dest) {
			auto src = dest;
			if (tag) src = readFloatOperand(selector, *tag, dest);
			else {
				emitRawLoad(selector, SLJIT_R0, SLJIT_R1);
				emitCheckedFloat(SLJIT_R0, SLJIT_R1, dest, true, *sideExit(instruction.slow), m_cache.state());
			}
			sljit_emit_fop1(c, SLJIT_CONV_F64_FROM_F32, dest, 0, src, 0);
		};
		operand(arithmetic.left, plan.left, SLJIT_FR0);
		if (arithmetic.left == arithmetic.right)
			sljit_emit_fop1(c, SLJIT_MOV_F64, SLJIT_FR1, 0, SLJIT_FR0, 0);
		else operand(arithmetic.right, plan.right, SLJIT_FR1);
		m_cache.spillCall(false, 0, NativeRegisterCache::FrameSlots::Unchanged);
		sljit_emit_icall(c, SLJIT_CALL, SLJIT_ARGS2(F64, F64, F64), SLJIT_IMM, SLJIT_FUNC_ADDR(luaPow));
		m_cache.spillCall(true, 0, NativeRegisterCache::FrameSlots::Unchanged);
		const auto target = m_cache.write(arithmetic.result, ValueTag::Float);
		sljit_emit_fop1(c, SLJIT_CONV_F32_FROM_F64, target.reg, 0, SLJIT_RETURN_FREG, 0);
		emitFloatCanonicalization(target.reg);
		return;
	}
	case NativeNumericAction::Kernel:
		emitNumericKernel(arithmetic, instruction, plan);
		return;
	case NativeNumericAction::IntegerDivMod: {
		// DIVMOD truncates toward zero. BLua rounds toward minus infinity
		// and gives a nonzero remainder the sign of the divisor.
		const bool mod = op == OpCode::MOD;
		const auto result = mod ? SLJIT_R1 : SLJIT_R0;
		emitPayload(arithmetic.left, SLJIT_R0);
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
		const auto target = m_cache.write(arithmetic.result, ValueTag::Integer);
		sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, result, 0);
		return;
	}
	case NativeNumericAction::DynamicNumber:
		emitDynamicNumeric(arithmetic, instruction, plan);
		return;
	case NativeNumericAction::DynamicWord:
		emitDynamicWord(arithmetic, instruction, plan);
		return;
	case NativeNumericAction::Word:
		break;
	case NativeNumericAction::Float:
		if (op == OpCode::UNM) {
			const auto source = readTyped(arithmetic.left, ValueTag::Float);
			const auto target = m_cache.write(arithmetic.result, ValueTag::Float);
			sljit_emit_fop1(m_compiler, SLJIT_NEG_F32, target.reg, 0, source.reg, 0);
			return;
		}
		const auto left = readFloatOperand(arithmetic.left, *plan.left, SLJIT_FR0);
		// POW enters this path only for an immutable exponent of two.
		const auto right = op == OpCode::POW || arithmetic.left == arithmetic.right ? left
			: readFloatOperand(arithmetic.right, *plan.right, SLJIT_FR1);
		const auto target = m_cache.write(arithmetic.result, ValueTag::Float);
		sljit_emit_fop2(m_compiler, op == OpCode::POW ? SLJIT_MUL_F32 : binaryFloatOpcode(op), target.reg, 0, left, 0, right, 0);
		emitFloatCanonicalization(target.reg);
		return;
	}
	if (op == OpCode::MOD || op == OpCode::FLOORDIV) {
		const auto [source, arg] = readIntegerOperand(arithmetic.left, SLJIT_R0);
		const auto target = m_cache.write(arithmetic.result, ValueTag::Integer);
		const bool mod = op == OpCode::MOD;
		sljit_emit_op2(m_compiler, mod ? SLJIT_AND32 : SLJIT_ASHR32, target.reg, 0, source, arg,
			SLJIT_IMM, mod ? (1u << plan.divisorShift) - 1u : plan.divisorShift);
		return;
	}
	const bool shift = op == OpCode::SHL || op == OpCode::SHR;
	if (shift && arithmetic.right < 0) {
		if (const auto count = nativeImageConstant(m_constants, -1 - arithmetic.right)) {
			const auto bits = toSignedWord(valuePayload(*count));
			if (bits <= -32 || bits >= 32) {
				emitConstant(arithmetic.result, valueInteger(0));
			} else {
				const auto [source, arg] = readIntegerOperand(arithmetic.left, SLJIT_R0);
				const auto target = m_cache.write(arithmetic.result, ValueTag::Integer);
				const bool reverse = bits < 0;
				const bool left = (op == OpCode::SHL) != reverse;
				sljit_emit_op2(m_compiler, left ? SLJIT_SHL32 : SLJIT_LSHR32, target.reg, 0,
					source, arg, SLJIT_IMM, reverse ? -bits : bits);
			}
			return;
		}
	}
	const auto shiftCount = shift ? m_cache.acquireScratch() : 0;
	const auto [a, aArg] = readIntegerOperand(arithmetic.left, SLJIT_R0);
	if (unary) {
		const auto target = m_cache.write(arithmetic.result, ValueTag::Integer);
		if (op == OpCode::UNM)
			sljit_emit_op2(m_compiler, SLJIT_SUB32, target.reg, 0, SLJIT_IMM, 0, a, aArg);
		else
			sljit_emit_op2(m_compiler, SLJIT_XOR32, target.reg, 0, a, aArg, SLJIT_IMM, -1);
		return;
	}
	const auto [b, bArg] = readIntegerOperand(arithmetic.right, SLJIT_R1);
	const auto target = m_cache.write(arithmetic.result, ValueTag::Integer);
	if (shift) {
		auto* negative = sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS | SLJIT_32, b, 0, SLJIT_IMM, 0);
		auto* zeroPositive = sljit_emit_cmp(m_compiler, SLJIT_SIG_GREATER_EQUAL | SLJIT_32, b, 0, SLJIT_IMM, 32);
		sljit_emit_op2(m_compiler, op == OpCode::SHL ? SLJIT_SHL32 : SLJIT_LSHR32, target.reg, 0, a, aArg, b, 0);
		auto* positiveDone = sljit_emit_jump(m_compiler, SLJIT_JUMP);
		sljit_set_label(negative, sljit_emit_label(m_compiler));
		auto* zeroNegative = sljit_emit_cmp(m_compiler, SLJIT_SIG_LESS_EQUAL | SLJIT_32, b, 0, SLJIT_IMM, -32);
		sljit_emit_op2(m_compiler, SLJIT_SUB32, shiftCount, 0, SLJIT_IMM, 0, b, 0);
		sljit_emit_op2(
			m_compiler, op == OpCode::SHL ? SLJIT_LSHR32 : SLJIT_SHL32, target.reg, 0, a, aArg, shiftCount, 0);
		auto* negativeDone = sljit_emit_jump(m_compiler, SLJIT_JUMP);
		auto* zero = sljit_emit_label(m_compiler);
		sljit_set_label(zeroPositive, zero);
		sljit_set_label(zeroNegative, zero);
		sljit_emit_op1(m_compiler, SLJIT_MOV32, target.reg, 0, SLJIT_IMM, 0);
		auto* done = sljit_emit_label(m_compiler);
		sljit_set_label(positiveDone, done);
		sljit_set_label(negativeDone, done);
		return;
	}
	sljit_emit_op2(m_compiler, binaryWordOpcode(op), target.reg, 0, a, aArg, b, bArg);
}
} // namespace bmsx
