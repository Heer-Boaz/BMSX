import type { CPU } from '../cpu';
import type { ValueSlots } from '../values/value_slots';
import { type Value, ValueTag, valueTag, valuePayload } from '../../../spec/blua32/value';
import { MachineString, luaTypeName, machineString } from '../../../spec/blua32/machine_strings';
import { OpCode } from '../../../spec/blua32/opcode';
import { BuiltinFunctionId as Id, BUILTIN_FUNCTION_COUNT } from '../../../spec/blua32/builtin';
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { LuaExecutionError } from '../errors';
import { valueBool, valueInteger, valueNil, valuesEqual, valueString } from '../values/value';
import { valueUnaryMath } from '../values/value_arithmetic';
import { libraryToInteger } from './string_library';

// LuaJIT fff_restv: a single value without growing the stack, allocating
// guest objects or transferring control. BASE and PC can remain live.
type ScalarBuiltin = (cpu: CPU, registers: ValueSlots, base: number, length: number) => Value;
export const SCALAR_BUILTINS = new Array<ScalarBuiltin | undefined>(BUILTIN_FUNCTION_COUNT);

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
SCALAR_BUILTINS[Id.ParseNumber] = (cpu, registers, base, length) => {
	const v = length ? registers.get(base) : valueNil();
	return valueTag(v) === ValueTag.String ? cpu.stringPool.number(valuePayload(v)) : valueNil();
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
	valueUnaryMath(OpCode.ABS, length ? registers.get(base) : valueNil(), cpu.stringPool);
SCALAR_BUILTINS[Id.Floor] = (cpu, registers, base, length) =>
	valueUnaryMath(OpCode.FLOOR, length ? registers.get(base) : valueNil(), cpu.stringPool);
SCALAR_BUILTINS[Id.Ceil] = (cpu, registers, base, length) =>
	valueUnaryMath(OpCode.CEIL, length ? registers.get(base) : valueNil(), cpu.stringPool);
SCALAR_BUILTINS[Id.Round] = (cpu, registers, base, length) =>
	valueUnaryMath(OpCode.ROUND, length ? registers.get(base) : valueNil(), cpu.stringPool);
