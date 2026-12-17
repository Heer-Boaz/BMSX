import type { CPU } from '../cpu';
import type { ValueSlots } from '../values/value_slots';
import { type Value, ValueTag, canonicalTableKey, valueFromTag } from '../../../spec/blua32/value';
import { MachineString, METATABLE_KEY, luaTypeName, machineString } from '../../../spec/blua32/machine_strings';
import { BuiltinFunctionId as Id, BUILTIN_FUNCTION_COUNT } from '../../../spec/blua32/builtin';
import { LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_READ_ONLY_TABLE } from '../../../spec/blua32/cop0';
import { LuaExecutionError } from '../errors';
import { asInteger, valueIsInteger, valueFloat, isNil, valueTable, valueIsNaN, valueBool, valueInteger, valueNil, valuesEqual, valueString } from '../values/value';
import { luaSin, luaCos, luaTan } from '../../../spec/blua32/trig';
import { luaAsin, luaAcos, luaAtan, luaAtan2 } from '../../../spec/blua32/inverse_trig';
import { luaExp, luaLog, luaLog2, luaLog10 } from '../../../spec/blua32/exp_log';
import { valueUnaryMath } from '../values/value_arithmetic';
import { libraryInteger, libraryNumber, libraryToInteger } from './string_library';

// LuaJIT fff_restv: a single value without growing the stack, allocating
// guest objects or transferring control. BASE and PC can remain live.
type ScalarBuiltin = (cpu: CPU, registers: ValueSlots, base: number, length: number) => Value;
export const SCALAR_BUILTINS = new Array<ScalarBuiltin | undefined>(BUILTIN_FUNCTION_COUNT);

SCALAR_BUILTINS[Id.SetMetatable] = (cpu, registers, base, length) => {
	if (length !== 0 && registers.getTag(base) === ValueTag.RomTable) throw new LuaExecutionError(LUA_FAULT_REASON_READ_ONLY_TABLE);
	if (length < 2 || registers.getTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const tag = registers.getTag(base + 1);
	if (tag !== ValueTag.Table && tag !== ValueTag.Nil) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const address = registers.getPayload(base), tables = cpu.gc.tables;
	if (!isNil(tables.metafield(address, METATABLE_KEY))) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	tables.setMetatableAddress(address, tag === ValueTag.Table ? registers.getPayload(base + 1) : 0);
	return valueTable(address);
};
SCALAR_BUILTINS[Id.GetMetatable] = (cpu, registers, base, length) => {
	if (!length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const tables = cpu.gc.tables;
	const mt = registers.getTag(base) === ValueTag.Table ? tables.metatableAddress(registers.getPayload(base)) : 0;
	if (!mt) return valueNil();
	const protectedValue = tables.getStringKey(mt, METATABLE_KEY);
	return isNil(protectedValue) ? valueTable(mt) : protectedValue;
};
SCALAR_BUILTINS[Id.Metafield] = (cpu, registers, base, length) => {
	if (length < 2 || registers.getTag(base) !== ValueTag.String) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return registers.getTag(base + 1) === ValueTag.Table
		? cpu.gc.tables.metafield(registers.getPayload(base + 1), registers.getStringId(base)) : valueNil();
};
SCALAR_BUILTINS[Id.RawGet] = (cpu, registers, base, length) => {
	if (length < 2) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const tag = registers.getTag(base), address = registers.getPayload(base);
	if (tag === ValueTag.RomTable) {
		const key = canonicalTableKey(registers.get(base + 1));
		return isNil(key) || valueIsNaN(key) ? valueNil() : cpu.gc.tables.rom.get(address, key);
	}
	if (tag !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return cpu.gc.tables.get(address, registers.get(base + 1));
};
SCALAR_BUILTINS[Id.GetGlobal] = (cpu, registers, base, length) => {
	if (!length || registers.getTag(base) !== ValueTag.String) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return cpu.getGlobalByKey(registers.getPayload(base));
};
SCALAR_BUILTINS[Id.Type] = (_cpu, registers, base, length) =>
	valueString(machineString(luaTypeName(length ? registers.getTag(base) : ValueTag.Nil)));
SCALAR_BUILTINS[Id.NumberType] = (_cpu, registers, base, length) => {
	if (!length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const tag = registers.getTag(base);
	return tag === ValueTag.Integer || tag === ValueTag.Float
		? valueString(machineString(tag === ValueTag.Integer ? MachineString.TypeInteger : MachineString.TypeFloat)) : valueNil();
};
SCALAR_BUILTINS[Id.ToInteger] = (cpu, registers, base, length) => {
	if (!length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const integer = libraryToInteger(registers.get(base), cpu.stringPool);
	return integer === null ? valueNil() : valueInteger(integer);
};
function mathExtern(fn: (x: number) => number): ScalarBuiltin {
	return (cpu, registers, base, length) =>
		valueFloat(fn(libraryNumber(length ? registers.get(base) : valueNil(), cpu.stringPool)));
}
SCALAR_BUILTINS[Id.Sin] = mathExtern(luaSin);
SCALAR_BUILTINS[Id.Cos] = mathExtern(luaCos);
SCALAR_BUILTINS[Id.Tan] = mathExtern(luaTan);
SCALAR_BUILTINS[Id.Asin] = mathExtern(luaAsin);
SCALAR_BUILTINS[Id.Acos] = mathExtern(luaAcos);
SCALAR_BUILTINS[Id.Exp] = mathExtern(luaExp);
SCALAR_BUILTINS[Id.Atan] = (cpu, registers, base, length) => {
	const y = libraryNumber(length ? registers.get(base) : valueNil(), cpu.stringPool);
	const x = length > 1 ? registers.get(base + 1) : valueNil();
	return valueFloat(isNil(x) ? luaAtan(y) : luaAtan2(y, libraryNumber(x, cpu.stringPool)));
};
SCALAR_BUILTINS[Id.Log] = (cpu, registers, base, length) => {
	const x = libraryNumber(length ? registers.get(base) : valueNil(), cpu.stringPool);
	if (length < 2 || registers.getTag(base + 1) === ValueTag.Nil) return valueFloat(luaLog(x));
	const b = libraryNumber(registers.get(base + 1), cpu.stringPool);
	if (b === 2) return valueFloat(luaLog2(x));
	if (b === 10) return valueFloat(luaLog10(x));
	return valueFloat(Math.fround(luaLog(x)) / Math.fround(luaLog(b)));
};
SCALAR_BUILTINS[Id.Sqrt] = mathExtern(Math.sqrt);
// The word of a Float as an Integer, and back: no conversion.
function wordCast(from: ValueTag, to: ValueTag): ScalarBuiltin {
	return (_cpu, registers, base, length) => {
		if (!length || registers.getTag(base) !== from) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return valueFromTag(to, registers.getPayload(base));
	};
}
SCALAR_BUILTINS[Id.FloatBits] = wordCast(ValueTag.Float, ValueTag.Integer);
SCALAR_BUILTINS[Id.FloatFromBits] = wordCast(ValueTag.Integer, ValueTag.Float);
SCALAR_BUILTINS[Id.Ldexp] = (cpu, registers, base, length) => {
	const x = libraryNumber(length ? registers.get(base) : valueNil(), cpu.stringPool);
	const exponent = libraryInteger(length > 1 ? registers.get(base + 1) : valueNil(), cpu.stringPool);
	// A power outside binary64 must not turn zero or infinity into NaN.
	return valueFloat(x === 0 || Math.abs(x) === Infinity ? x : x * 2 ** exponent);
};
SCALAR_BUILTINS[Id.Fmod] = (cpu, registers, base, length) => {
	const a = length ? registers.get(base) : valueNil();
	const b = length > 1 ? registers.get(base + 1) : valueNil();
	if (valueIsInteger(a) && valueIsInteger(b)) {
		const d = asInteger(b);
		if (d === 0) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return valueInteger(asInteger(a) % d);
	}
	const x = libraryNumber(a, cpu.stringPool);
	const y = libraryNumber(b, cpu.stringPool);
	return valueFloat(x % y);
};
SCALAR_BUILTINS[Id.RawEqual] = (_cpu, registers, base, length) => {
	if (length < 2) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return valueBool(valuesEqual(registers.get(base), registers.get(base + 1)));
};
SCALAR_BUILTINS[Id.RawLen] = (cpu, registers, base, length) => {
	const tag = length ? registers.getTag(base) : ValueTag.Nil;
	if (tag === ValueTag.String) return valueInteger(cpu.stringPool.byteLength(registers.getStringId(base)));
	if (tag === ValueTag.Table) return valueInteger(cpu.gc.tables.length(registers.getPayload(base)));
	if (tag === ValueTag.RomTable) return valueInteger(cpu.gc.tables.rom.length(registers.getPayload(base)));
	throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
};
SCALAR_BUILTINS[Id.AsString] = (_cpu, registers, base, length) =>
	length && registers.getTag(base) === ValueTag.String ? registers.get(base) : valueNil();
SCALAR_BUILTINS[Id.Abs] = (cpu, registers, base, length) =>
	valueUnaryMath(Id.Abs, length ? registers.get(base) : valueNil(), cpu.stringPool);
SCALAR_BUILTINS[Id.Floor] = (cpu, registers, base, length) =>
	valueUnaryMath(Id.Floor, length ? registers.get(base) : valueNil(), cpu.stringPool);
SCALAR_BUILTINS[Id.Ceil] = (cpu, registers, base, length) =>
	valueUnaryMath(Id.Ceil, length ? registers.get(base) : valueNil(), cpu.stringPool);
SCALAR_BUILTINS[Id.Round] = (cpu, registers, base, length) =>
	valueUnaryMath(Id.Round, length ? registers.get(base) : valueNil(), cpu.stringPool);
