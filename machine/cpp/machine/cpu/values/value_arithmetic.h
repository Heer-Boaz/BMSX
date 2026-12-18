#pragma once

#include "machine/cpu/errors.h"
#include "machine/cpu/values/string_pool.h"
#include "spec/blua32/builtin.h"
#include "spec/blua32/numeric.h"
#include "spec/blua32/opcode.h"
#include "spec/blua32/pow.h"

namespace bmsx {
// Language operand admission is distinct from raw-word conversion. Bitwise
// instructions require an exact signed Integer; memory operands accept finite
// Float truncation modulo 2^32. A failed admission is a guest fault, never 0.
inline i32 integerOperand(Value value) {
	i32 integer;
	if (!valueToInteger(value, integer)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return integer;
}
inline u32 wordOperand(Value value) {
	u32 word;
	if (!valueToWord(value, word)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return word;
}
// Arithmetic operands are Numbers: the CPU sends every other operand to
// coercion or its event metamethod first (lvm.c luaT_trybinTM).
inline Value valueAdd(Value a, Value b) {
	if (valueIsInteger(a) && valueIsInteger(b)) return valueInteger(static_cast<i32>(valuePayload(a) + valuePayload(b)));
	return valueFloat(numberAsFloat(a) + numberAsFloat(b));
}
inline Value valueSubtract(Value a, Value b) {
	if (valueIsInteger(a) && valueIsInteger(b)) return valueInteger(static_cast<i32>(valuePayload(a) - valuePayload(b)));
	return valueFloat(numberAsFloat(a) - numberAsFloat(b));
}
inline Value valueMultiply(Value a, Value b) {
	if (valueIsInteger(a) && valueIsInteger(b)) return valueInteger(static_cast<i32>(valuePayload(a) * valuePayload(b)));
	return valueFloat(numberAsFloat(a) * numberAsFloat(b));
}
inline Value valueDivide(Value a, Value b) { return valueFloat(numberAsFloat(a) / numberAsFloat(b)); }
inline Value valueFloorDivide(Value a, Value b) {
	if (valueIsInteger(a) && valueIsInteger(b)) {
		if (asInteger(b) == 0) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return valueInteger(luaIntegerFloorDivide(asInteger(a), asInteger(b)));
	}
	const float left = numberAsFloat(a), right = numberAsFloat(b);
	return valueFloatBits(luaFloatFloorDivideBits(numberToF32Bits(left), numberToF32Bits(right)));
}
inline Value valueModulo(Value a, Value b) {
	if (valueIsInteger(a) && valueIsInteger(b)) {
		if (asInteger(b) == 0) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return valueInteger(luaIntegerModulo(asInteger(a), asInteger(b)));
	}
	const float left = numberAsFloat(a), right = numberAsFloat(b);
	return valueFloatBits(luaFloatModuloBits(numberToF32Bits(left), numberToF32Bits(right)));
}
inline Value valuePower(Value a, Value b) { return valueFloat(static_cast<float>(luaPow(numberAsFloat(a), numberAsFloat(b)))); }
inline Value valueNegate(Value value) {
	if (valueIsInteger(value)) return valueInteger(static_cast<i32>(0u - valuePayload(value)));
	return valueFloatBits(luaFloatNegateBits(valuePayload(value)));
}
// lib_math.c math_abs, math_floor, math_ceil; BLua32 math.round.
template<BuiltinFunctionId operation>
inline Value valueUnaryMath(Value value, const StringPool& strings) {
	if (valueIsInteger(value)) return operation == BuiltinFunctionId::Abs && asInteger(value) < 0 ? valueNegate(value) : value;
	if (!valueIsFloat(value)) value = checkMathNumber(value, strings);
	if constexpr (operation == BuiltinFunctionId::Abs) return valueFloatBits(valuePayload(value) & 0x7fffffffu);
	const float x = asFloat(value);
	// A binary32 outside the signed word range is already integral, infinite or NaN.
	if (!(x >= -2147483648.0f && x < 2147483648.0f)) return value;
	const i32 whole = static_cast<i32>(x);
	if constexpr (operation == BuiltinFunctionId::Floor) return valueInteger(x < whole ? whole - 1 : whole);
	if constexpr (operation == BuiltinFunctionId::Ceil) return valueInteger(x > whole ? whole + 1 : whole);
	const float fraction = x - whole;
	return valueInteger(fraction >= 0.5f ? whole + 1 : fraction <= -0.5f ? whole - 1 : whole);
}

// One arithmetic or bitwise operation on Numbers; a unary one reads a.
inline Value valueArithmetic(OpCode operation, Value a, Value b) {
	switch (operation) {
		case OpCode::ADD: return valueAdd(a, b);
		case OpCode::SUB: return valueSubtract(a, b);
		case OpCode::MUL: return valueMultiply(a, b);
		case OpCode::DIV: return valueDivide(a, b);
		case OpCode::MOD: return valueModulo(a, b);
		case OpCode::FLOORDIV: return valueFloorDivide(a, b);
		case OpCode::POW: return valuePower(a, b);
		case OpCode::BAND: return valueInteger(integerOperand(a) & integerOperand(b));
		case OpCode::BOR: return valueInteger(integerOperand(a) | integerOperand(b));
		case OpCode::BXOR: return valueInteger(integerOperand(a) ^ integerOperand(b));
		case OpCode::SHL: return valueInteger(luaShiftLeft(integerOperand(a), integerOperand(b)));
		case OpCode::SHR: return valueInteger(luaShiftRight(integerOperand(a), integerOperand(b)));
		case OpCode::SAL: return valueInteger(luaArithmeticShiftLeft(integerOperand(a), integerOperand(b)));
		case OpCode::SAR: return valueInteger(luaArithmeticShiftRight(integerOperand(a), integerOperand(b)));
		case OpCode::UNM: return valueNegate(a);
		default: return valueInteger(static_cast<i32>(~static_cast<u32>(integerOperand(a))));
	}
}
} // namespace bmsx
