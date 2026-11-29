#pragma once

#include "machine/cpu/errors.h"
#include "spec/blua32/numeric.h"
#include "spec/blua32/pow.h"

namespace bmsx {
inline i32 integerOperand(Value value) {
	i32 integer;
	if (!valueToInteger(value, integer)) throw OperandTrap{};
	return integer;
}
inline float floatOperand(Value value) {
	if (!valueIsNumber(value)) throw OperandTrap{};
	return numberAsFloat(value);
}
inline Value valueAdd(Value a, Value b) {
	if (valueIsInteger(a) && valueIsInteger(b)) return valueInteger(static_cast<i32>(valuePayload(a) + valuePayload(b)));
	return valueFloat(floatOperand(a) + floatOperand(b));
}
inline Value valueSubtract(Value a, Value b) {
	if (valueIsInteger(a) && valueIsInteger(b)) return valueInteger(static_cast<i32>(valuePayload(a) - valuePayload(b)));
	return valueFloat(floatOperand(a) - floatOperand(b));
}
inline Value valueMultiply(Value a, Value b) {
	if (valueIsInteger(a) && valueIsInteger(b)) return valueInteger(static_cast<i32>(valuePayload(a) * valuePayload(b)));
	return valueFloat(floatOperand(a) * floatOperand(b));
}
inline Value valueDivide(Value a, Value b) { return valueFloat(floatOperand(a) / floatOperand(b)); }
inline Value valueFloorDivide(Value a, Value b) {
	if (valueIsInteger(a) && valueIsInteger(b)) {
		if (asInteger(b) == 0) throw OperandTrap{};
		return valueInteger(luaIntegerFloorDivide(asInteger(a), asInteger(b)));
	}
	const float left = floatOperand(a), right = floatOperand(b);
	return valueFloatBits(luaFloatFloorDivideBits(numberToF32Bits(left), numberToF32Bits(right)));
}
inline Value valueModulo(Value a, Value b) {
	if (valueIsInteger(a) && valueIsInteger(b)) {
		if (asInteger(b) == 0) throw OperandTrap{};
		return valueInteger(luaIntegerModulo(asInteger(a), asInteger(b)));
	}
	const float left = floatOperand(a), right = floatOperand(b);
	return valueFloatBits(luaFloatModuloBits(numberToF32Bits(left), numberToF32Bits(right)));
}
inline Value valuePower(Value a, Value b) { return valueFloat(static_cast<float>(luaPow(floatOperand(a), floatOperand(b)))); }
inline Value valueNegate(Value value) {
	if (valueIsInteger(value)) return valueInteger(static_cast<i32>(0u - valuePayload(value)));
	if (valueIsFloat(value)) return valueFloatBits(luaFloatNegateBits(valuePayload(value)));
	throw OperandTrap{};
}
} // namespace bmsx
