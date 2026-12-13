import { valuePayload, type Value } from '../../../spec/blua32/value';
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import {
	luaIntegerFloorDivide, luaIntegerModulo, luaFloatFloorDivideBits, luaFloatModuloBits, luaFloatNegateBits, luaShiftLeft, luaShiftRight,
} from '../../../spec/blua32/numeric';
import { OpCode } from '../../../spec/blua32/opcode';
import { numberToF32Bits } from '../../../common/float32';
import { luaPow } from '../../../spec/blua32/pow';
import { LuaExecutionError } from '../errors';
import {
	valueToInteger, valueToWord, numberAsFloat, valueIsInteger, asInteger, valueInteger, valueFloat, valueFloatBits,
} from './value';

export function integerOperand(value: Value): number {
	const integer = valueToInteger(value);
	if (integer === null) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return integer;
}
export function wordOperand(value: Value): number {
	const word = valueToWord(value);
	if (word === null) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return word;
}
// Arithmetic operands are Numbers: the CPU sends every other operand to
// coercion or its event metamethod first (lvm.c luaT_trybinTM).
export function valueAdd(a: Value, b: Value): Value {
	return valueIsInteger(a) && valueIsInteger(b) ? valueInteger((asInteger(a) + asInteger(b)) | 0) : valueFloat(numberAsFloat(a) + numberAsFloat(b));
}
export function valueSubtract(a: Value, b: Value): Value {
	return valueIsInteger(a) && valueIsInteger(b) ? valueInteger((asInteger(a) - asInteger(b)) | 0) : valueFloat(numberAsFloat(a) - numberAsFloat(b));
}
export function valueMultiply(a: Value, b: Value): Value {
	return valueIsInteger(a) && valueIsInteger(b) ? valueInteger(Math.imul(asInteger(a), asInteger(b))) : valueFloat(numberAsFloat(a) * numberAsFloat(b));
}
export function valueDivide(a: Value, b: Value): Value { return valueFloat(numberAsFloat(a) / numberAsFloat(b)); }
export function valueFloorDivide(a: Value, b: Value): Value {
	if (valueIsInteger(a) && valueIsInteger(b)) {
		if (asInteger(b) === 0) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return valueInteger(luaIntegerFloorDivide(asInteger(a), asInteger(b)));
	}
	return valueFloatBits(luaFloatFloorDivideBits(numberToF32Bits(numberAsFloat(a)), numberToF32Bits(numberAsFloat(b))));
}
export function valueModulo(a: Value, b: Value): Value {
	if (valueIsInteger(a) && valueIsInteger(b)) {
		if (asInteger(b) === 0) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return valueInteger(luaIntegerModulo(asInteger(a), asInteger(b)));
	}
	return valueFloatBits(luaFloatModuloBits(numberToF32Bits(numberAsFloat(a)), numberToF32Bits(numberAsFloat(b))));
}
export function valuePower(a: Value, b: Value): Value { return valueFloat(luaPow(numberAsFloat(a), numberAsFloat(b))); }
export function valueNegate(value: Value): Value {
	if (valueIsInteger(value)) return valueInteger((-asInteger(value)) | 0);
	return valueFloatBits(luaFloatNegateBits(valuePayload(value)));
}
/** One arithmetic or bitwise operation on Numbers; a unary one reads `a`. */
export function valueArithmetic(operation: OpCode, a: Value, b: Value): Value {
	switch (operation) {
		case OpCode.ADD: return valueAdd(a, b);
		case OpCode.SUB: return valueSubtract(a, b);
		case OpCode.MUL: return valueMultiply(a, b);
		case OpCode.DIV: return valueDivide(a, b);
		case OpCode.MOD: return valueModulo(a, b);
		case OpCode.FLOORDIV: return valueFloorDivide(a, b);
		case OpCode.POW: return valuePower(a, b);
		case OpCode.BAND: return valueInteger(integerOperand(a) & integerOperand(b));
		case OpCode.BOR: return valueInteger(integerOperand(a) | integerOperand(b));
		case OpCode.BXOR: return valueInteger(integerOperand(a) ^ integerOperand(b));
		case OpCode.SHL: return valueInteger(luaShiftLeft(integerOperand(a), integerOperand(b)));
		case OpCode.SHR: return valueInteger(luaShiftRight(integerOperand(a), integerOperand(b)));
		case OpCode.UNM: return valueNegate(a);
		default: return valueInteger(~integerOperand(a));
	}
}
