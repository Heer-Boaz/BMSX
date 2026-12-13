import { type Value } from '../../spec/blua32/value';
import { LUA_FAULT_REASON_UNKNOWN } from '../../spec/blua32/cop0';

export const LUA_OUT_OF_MEMORY_SIGNAL = Symbol('Lua out of memory');

export class LuaThrownValueError {
	public constructor(public readonly value: Value) {}
}

export class LuaExecutionError {
	public constructor(public readonly reason: number = LUA_FAULT_REASON_UNKNOWN) {}
}
