import { luaIntegerFloorDivide, luaIntegerModulo, luaFloatFloorDivideBits, luaFloatModuloBits, luaFloatNegateBits } from '../../spec/blua32/numeric';
import { numberToF32Bits } from '../../common/float32';
import { luaPow } from '../../spec/blua32/pow';
import { OPERAND_TRAP } from './errors';
import { valueToInteger, valueIsNumber, numberAsFloat, valueIsInteger, asInteger, valuePayload, valueInteger, valueFloat, valueFloatBits, valueIsFloat, type Value } from './value';

export function integerOperand(value: Value): number {
	const integer = valueToInteger(value);
	if (integer === null) throw OPERAND_TRAP;
	return integer;
}
export function floatOperand(value: Value): number {
	if (!valueIsNumber(value)) throw OPERAND_TRAP;
	return numberAsFloat(value);
}
export function valueAdd(a: Value, b: Value): Value {
	return valueIsInteger(a) && valueIsInteger(b) ? valueInteger((asInteger(a) + asInteger(b)) | 0) : valueFloat(floatOperand(a) + floatOperand(b));
}
export function valueSubtract(a: Value, b: Value): Value {
	return valueIsInteger(a) && valueIsInteger(b) ? valueInteger((asInteger(a) - asInteger(b)) | 0) : valueFloat(floatOperand(a) - floatOperand(b));
}
export function valueMultiply(a: Value, b: Value): Value {
	return valueIsInteger(a) && valueIsInteger(b) ? valueInteger(Math.imul(asInteger(a), asInteger(b))) : valueFloat(floatOperand(a) * floatOperand(b));
}
export function valueDivide(a: Value, b: Value): Value { return valueFloat(floatOperand(a) / floatOperand(b)); }
export function valueFloorDivide(a: Value, b: Value): Value {
	if (valueIsInteger(a) && valueIsInteger(b)) {
		if (asInteger(b) === 0) throw OPERAND_TRAP;
		return valueInteger(luaIntegerFloorDivide(asInteger(a), asInteger(b)));
	}
	return valueFloatBits(luaFloatFloorDivideBits(numberToF32Bits(floatOperand(a)), numberToF32Bits(floatOperand(b))));
}
export function valueModulo(a: Value, b: Value): Value {
	if (valueIsInteger(a) && valueIsInteger(b)) {
		if (asInteger(b) === 0) throw OPERAND_TRAP;
		return valueInteger(luaIntegerModulo(asInteger(a), asInteger(b)));
	}
	return valueFloatBits(luaFloatModuloBits(numberToF32Bits(floatOperand(a)), numberToF32Bits(floatOperand(b))));
}
export function valuePower(a: Value, b: Value): Value { return valueFloat(luaPow(floatOperand(a), floatOperand(b))); }
export function valueNegate(value: Value): Value {
	if (valueIsInteger(value)) return valueInteger((-asInteger(value)) | 0);
	if (valueIsFloat(value)) return valueFloatBits(luaFloatNegateBits(valuePayload(value)));
	throw OPERAND_TRAP;
}
