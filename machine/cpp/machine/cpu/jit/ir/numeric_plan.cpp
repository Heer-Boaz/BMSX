#include "machine/cpu/jit/ir/numeric_plan.h"

#include <bit>

namespace bmsx {

NativeNumericPlan planNativeNumeric(OpCode op, std::optional<ValueTag> left,
	std::optional<ValueTag> right, std::optional<NativeArithmeticFeedback> stableFeedback,
	bool sameOperand, NativeNumericFeedbackMode mode, std::optional<Value> rightConstant) {
	constexpr auto integer = ValueTag::Integer, floating = ValueTag::Float;
	if (op == OpCode::UNM || op == OpCode::BNOT)
		right = left;
	if ((left && left != integer && left != floating) || (right && right != integer && right != floating))
		return {NativeNumericAction::Fault, left, right, std::nullopt};

	bool guardLeft = false, guardRight = false;
	if (stableFeedback) {
		if (!left) {
			left = stableFeedback->left;
			guardLeft = true;
		}
		if (!right) {
			right = sameOperand ? *left : stableFeedback->right;
			guardRight = !sameOperand;
		}
	}

	const bool logical = op == OpCode::BAND || op == OpCode::BOR || op == OpCode::BXOR;
	const bool bitwise = logical || op == OpCode::SHL || op == OpCode::SHR || op == OpCode::BNOT;
	const bool bothIntegers = left == integer && right == integer;
	const bool forcedFloat = op == OpCode::DIV || op == OpCode::POW;
	const bool producesFloat = !bitwise && (forcedFloat || left == floating || right == floating);
	std::optional<ValueTag> result;
	if (producesFloat)
		result = floating;
	else if (bitwise || bothIntegers)
		result = integer;

	auto action = producesFloat ? NativeNumericAction::Float : NativeNumericAction::Word;
	if ((!left || !right) && mode == NativeNumericFeedbackMode::Polymorphic
		&& (op == OpCode::ADD || op == OpCode::SUB || op == OpCode::MUL))
		action = NativeNumericAction::DynamicNumber;
	else if (logical && !bothIntegers && left != floating && right != floating)
		action = NativeNumericAction::DynamicWord;
	else if (bothIntegers && (op == OpCode::FLOORDIV || op == OpCode::MOD))
		action = NativeNumericAction::IntegerDivMod;
	else if (op == OpCode::POW) action = NativeNumericAction::Power;
	else if (!left || !right || op == OpCode::MOD || op == OpCode::FLOORDIV || (bitwise && !bothIntegers))
		action = NativeNumericAction::Kernel;
	NativeNumericPlan plan{action, left, right, result, guardLeft, guardRight, result.has_value() && !bitwise && !forcedFloat};
	if (action == NativeNumericAction::IntegerDivMod && rightConstant && asInteger(*rightConstant) > 0
		&& std::has_single_bit(valuePayload(*rightConstant))) {
		plan.action = NativeNumericAction::Word;
		plan.divisorShift = static_cast<u8>(std::countr_zero(valuePayload(*rightConstant)));
	} else if (op == OpCode::POW && left && rightConstant && numberAsFloat(*rightConstant) == 2.0f) {
		plan.action = NativeNumericAction::Float;
	}
	return plan;
}

} // namespace bmsx
