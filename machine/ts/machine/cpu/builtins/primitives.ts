import { allocateTemplateTable } from '../interpreter/table_ops';
import type { CPU } from '../cpu';
import {
	EMPTY_STRING, METATABLE_KEY, MachineString, NAME_KEY, PACK_COUNT_KEY, TO_STRING_KEY, luaTypeName, machineString,
} from '../../../spec/blua32/machine_strings';
import { HASH_NODE_BYTES } from '../../../spec/blua32/table_format';
import {
	VALUE_BYTES, ValueTag, canonicalTableKey, valuePayload, valueTag, valueTagIsFunction, valueTagIsLuaFunction,
} from '../../../spec/blua32/value';
import { formatFloatLiteral } from '../../../common/number_format';
import { drawRandom, seedRandom, LUA_RANDOM_STATE_BYTES } from './lua_random';
import { integerOperand, valueUnaryMath } from '../values/value_arithmetic';
import { MAIN_RAM_SIZE, RAM_BASE } from '../../../spec/bmsx/memory_map';
import { libraryString, libraryInteger, libraryToInteger } from './string_library';
import { putTable } from './join_buffer';
import { LUA_FAULT_REASON_READ_ONLY_TABLE, LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_ITERATE_NON_TABLE } from '../../../spec/blua32/cop0';
import { BuiltinFunctionId, unaryMathOperation } from '../../../spec/blua32/builtin';
import {
	valueTable, valueNil, valueInteger, valueToByteString, valuesEqual, valueString, valueBool, valueThread, isNil,
	valueIsNaN, valueToInteger, valueTypeNameForLuaTag,
} from '../values/value';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError, LuaThrownValueError } from '../errors';
import type { BuiltinArgsView, BuiltinResults } from './builtin_values';

// Synchronous library primitives. The call site owns charging, transfers to
// other activations and placement of results into the caller's window.
export function callBuiltinFunction(cpu: CPU, id: BuiltinFunctionId, args: BuiltinArgsView, out: BuiltinResults, resultLimit: number): void {
	switch (id) {
		case BuiltinFunctionId.Next:
			runBuiltinNextValue(cpu, args, out);
			break;
		case BuiltinFunctionId.Type:
			out.push(valueString(machineString(luaTypeName(args.length > 0 ? args.registers.getTag(args.base) : ValueTag.Nil))));
			break;
		case BuiltinFunctionId.Abs:
		case BuiltinFunctionId.Floor:
		case BuiltinFunctionId.Ceil:
		case BuiltinFunctionId.Round:
			out.push(valueUnaryMath(unaryMathOperation(id)!, args.length ? args.registers.get(args.base) : valueNil(), cpu.stringPool));
			break;
		case BuiltinFunctionId.NumberType: {
			if (!args.length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const tag = args.registers.getTag(args.base);
			out.push(tag === ValueTag.Integer || tag === ValueTag.Float
				? valueString(machineString(tag === ValueTag.Integer ? MachineString.TypeInteger : MachineString.TypeFloat)) : valueNil());
			break;
		}
		case BuiltinFunctionId.ToInteger: {
			if (!args.length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const v = args.registers.get(args.base);
			const integer = libraryToInteger(v, cpu.stringPool);
			out.push(integer === null ? valueNil() : valueInteger(integer));
			break;
		}
		case BuiltinFunctionId.SetMetatable: {
			const { registers, base, length } = args;
			if (length !== 0 && registers.getTag(base) === ValueTag.RomTable) throw new LuaExecutionError(LUA_FAULT_REASON_READ_ONLY_TABLE);
			if (length < 2 || registers.getTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const tag = registers.getTag(base + 1);
			if (tag !== ValueTag.Table && tag !== ValueTag.Nil) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const address = registers.getPayload(base), tables = cpu.gc.tables;
			if (!isNil(tables.metafield(address, METATABLE_KEY))) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			tables.setMetatableAddress(address, tag === ValueTag.Table ? registers.getPayload(base + 1) : 0);
			out.push(valueTable(address));
			break;
		}
		case BuiltinFunctionId.GetMetatable: {
			const { registers, base, length } = args;
			if (!length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const tables = cpu.gc.tables;
			const mt = registers.getTag(base) === ValueTag.Table ? tables.metatableAddress(registers.getPayload(base)) : 0;
			if (!mt) { out.push(valueNil()); break; }
			const protectedValue = tables.getStringKey(mt, METATABLE_KEY);
			out.push(isNil(protectedValue) ? valueTable(mt) : protectedValue);
			break;
		}
		case BuiltinFunctionId.Metafield: {
			const { registers, base, length } = args;
			if (length < 2 || registers.getTag(base) !== ValueTag.String) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push(registers.getTag(base + 1) === ValueTag.Table
				? cpu.gc.tables.metafield(registers.getPayload(base + 1), registers.getStringId(base)) : valueNil());
			break;
		}
		case BuiltinFunctionId.RawGet:
			runBuiltinRawGet(cpu, args, out);
			break;
		case BuiltinFunctionId.RawSet:
			runBuiltinRawSet(cpu, args, out);
			break;
		case BuiltinFunctionId.TableJoin:
			putTable(cpu.gc, cpu.stringPool, cpu.concatBuffer, args, out); break;
		case BuiltinFunctionId.TablePack: {
			const n = args.length, tables = cpu.gc.tables, record = cpu.createTable(n, 1);
			// Fresh, current-white and sized for the complete argument list.
			if (n) tables.writeArrayRange(record, 0, args.registers, args.base, n);
			tables.setStringKey(record, PACK_COUNT_KEY, valueInteger(n));
			out.push(valueTable(record));
			break;
		}
		case BuiltinFunctionId.TableCreate: {
			// Lua 5.5 table.create(nseq [, nrec]); LuaJIT table.new (lib_table.c
			// lj_tab_new). Presizes both parts so filling the table never rehashes.
			// A size no RAM could hold is refused before the byte count can wrap.
			const { registers, base } = args;
			const nseq = args.length > 0 ? valueToInteger(registers.get(base)) : null;
			const nrecValue = args.length > 1 ? registers.get(base + 1) : valueNil();
			const nrec = isNil(nrecValue) ? 0 : valueToInteger(nrecValue);
			if (nseq === null || nseq < 0 || nrec === null || nrec < 0) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			if (nseq > MAIN_RAM_SIZE / VALUE_BYTES || nrec > MAIN_RAM_SIZE / HASH_NODE_BYTES) throw LUA_OUT_OF_MEMORY_SIGNAL;
			out.push(valueTable(cpu.createTable(nseq, nrec)));
			break;
		}
		case BuiltinFunctionId.TableCopy: {
			const { registers, base } = args;
			const tag = args.length === 0 ? ValueTag.Nil : registers.getTag(base);
			if (tag === ValueTag.RomTable) {
				out.push(valueTable(allocateTemplateTable(cpu, cpu.gc.tables.rom.template(registers.getPayload(base)))));
				break;
			}
			if (tag !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push(valueTable(cpu.gc.tables.copyOwn(registers.getPayload(base))));
			break;
		}
		case BuiltinFunctionId.GetGlobal: {
			if (args.length === 0 || args.registers.getTag(args.base) !== ValueTag.String) {
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			}
			out.push(cpu.getGlobalByKey(args.registers.getPayload(args.base)));
			break;
		}
		case BuiltinFunctionId.SetGlobal: {
			if (args.length === 0 || args.registers.getTag(args.base) !== ValueTag.String) {
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			}
			const key = args.registers.getPayload(args.base);
			cpu.setGuestGlobal(key, args.length < 2 ? valueNil() : args.registers.get(args.base + 1));
			break;
		}
		case BuiltinFunctionId.Select:
			runBuiltinSelect(cpu, args, out, resultLimit);
			break;
		case BuiltinFunctionId.FrameCount:
		case BuiltinFunctionId.FrameHeader:
		case BuiltinFunctionId.GetFrameRegister:
		case BuiltinFunctionId.SetFrameRegister:
		case BuiltinFunctionId.GetFrameUpvalue:
		case BuiltinFunctionId.SetFrameUpvalue:
			cpu.gc.threads.invokeDiagnostic(cpu.gc, cpu.framePositions, id, args, out);
			break;
		case BuiltinFunctionId.StringChar:
			runBuiltinStringChar(cpu, args, out);
			break;
		case BuiltinFunctionId.ScalarLiteral: {
			const v = args.length ? args.registers.get(args.base) : valueNil(), tag = valueTag(v);
			if (tag >= ValueTag.String) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const text = tag === ValueTag.Float ? formatFloatLiteral(valuePayload(v))
				: tag === ValueTag.Integer && valuePayload(v) === 0x80000000 ? '0x80000000' : valueToByteString(v, cpu.stringPool);
			out.push(valueString(cpu.stringPool.intern(text)));
			break;
		}
		case BuiltinFunctionId.Presentation: {
			if (!args.length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const v = args.registers.get(args.base), tag = valueTag(v);
			if (tag === ValueTag.String) { out.push(v); break; }
			if (tag < ValueTag.String) {
				const text = valueToByteString(v, cpu.stringPool);
				out.push(valueString(cpu.stringPool.intern(text)));
				break;
			}
			let name = valueNil();
			if (tag === ValueTag.Table) {
				const tables = cpu.gc.tables, meta = tables.metatableAddress(valuePayload(v));
				if (meta) {
					const method = tables.getStringKey(meta, TO_STRING_KEY);
					if (!isNil(method)) { out.push(valueNil()); out.push(method); break; }
					name = tables.getStringKey(meta, NAME_KEY);
				}
			}
			const named = valueTag(name) === ValueTag.String;
			const text = (named ? '0x' : valueTypeNameForLuaTag(tag) + ': 0x') + valuePayload(v).toString(16);
			out.push(valueString(cpu.stringPool.intern(text)));
			if (named) out.push(name);
			break;
		}
		case BuiltinFunctionId.ParseNumber: {
			const v = args.length ? args.registers.get(args.base) : valueNil();
			out.push(valueTag(v) === ValueTag.String ? cpu.stringPool.number(valuePayload(v)) : valueNil());
			break;
		}
		case BuiltinFunctionId.RawEqual:
			if (args.length < 2) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push(valueBool(valuesEqual(args.registers.get(args.base), args.registers.get(args.base + 1))));
			break;
		case BuiltinFunctionId.RawLen: {
			const tag = args.length ? args.registers.getTag(args.base) : ValueTag.Nil;
			if (tag === ValueTag.String) out.push(valueInteger(cpu.stringPool.byteLength(args.registers.getStringId(args.base))));
			else if (tag === ValueTag.Table) out.push(valueInteger(cpu.gc.tables.length(args.registers.getPayload(args.base))));
			else if (tag === ValueTag.RomTable) out.push(valueInteger(cpu.gc.tables.rom.length(args.registers.getPayload(args.base))));
			else throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			break;
		}
		case BuiltinFunctionId.AsString:
			out.push(args.length && args.registers.getTag(args.base) === ValueTag.String ? args.registers.get(args.base) : valueNil());
			break;
		case BuiltinFunctionId.RandomSeed:
		case BuiltinFunctionId.RandomDraw: {
			const { registers, base, length } = args;
			const address = integerOperand(length ? registers.get(base) : valueNil()) >>> 0;
			if ((address & 3) || !cpu.memory.isRamRange(address, LUA_RANDOM_STATE_BYTES))
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const offset = address - RAM_BASE, word = offset >>> 2;
			if (id === BuiltinFunctionId.RandomSeed) {
				if (length < 3) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				seedRandom(cpu.memory.ramWords, word, integerOperand(registers.get(base + 1)), integerOperand(registers.get(base + 2)));
			} else out.push(drawRandom(cpu.memory.ramWords, word, length > 1 && registers.isTruthy(base + 1)));
			cpu.memory.invalidateRamWrite(offset, LUA_RANDOM_STATE_BYTES);
			break;
		}
		case BuiltinFunctionId.StringReplacement: {
			const repl = args.length ? args.registers.get(args.base) : valueNil();
			const tag = valueTag(repl);
			if (tag === ValueTag.Table || tag === ValueTag.RomTable) {
				out.push(valueNil());
				out.push(repl);
			} else if (!valueTagIsFunction(tag)) {
				out.push(valueString(libraryString(repl, cpu.stringPool)));
			}
			break;
		}
		case BuiltinFunctionId.CheckString:
			out.push(valueString(libraryString(args.length ? args.registers.get(args.base) : valueNil(), cpu.stringPool)));
			break;
		case BuiltinFunctionId.StringFromBytes: {
			if (args.length < 2) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const { registers, base } = args;
			const address = valueToInteger(registers.get(base)), count = valueToInteger(registers.get(base + 1));
			if (address === null || count === null || count < 0) {
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			}
			if (count === 0) {
				out.push(valueString(EMPTY_STRING));
				break;
			}
			const span = cpu.executionReadView;
			if (!cpu.memory.bindMappedReadView(address >>> 0, count, span)) {
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			}
			out.push(valueString(cpu.stringPool.internBytes(span)));
			break;
		}
		case BuiltinFunctionId.StringSub: {
			const range = cpu.stringRange;
			range.select(args.registers, args.base, args.length, false);
			out.push(valueString(range.count === range.length ? range.id : cpu.stringPool.internSlice(range.id, range.first, range.count)));
			break;
		}
		case BuiltinFunctionId.CoroutineCreate: {
			if (args.length === 0 || !valueTagIsLuaFunction(args.registers.getTag(args.base))) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push(valueThread(cpu.createThread(args.registers.get(args.base))));
			break;
		}
		case BuiltinFunctionId.CoroutineRunning:
			out.push(valueThread(cpu.activeThread.address));
			out.push(valueBool(cpu.activeThread === cpu.rootThread));
			break;
		case BuiltinFunctionId.CoroutineStatus:
		case BuiltinFunctionId.CoroutineIsYieldable: {
			const address = args.length === 0 && id === BuiltinFunctionId.CoroutineIsYieldable ? cpu.activeThread.address
				: args.length > 0 && args.registers.getTag(args.base) === ValueTag.Thread ? args.registers.getThread(args.base, cpu.gc) : 0;
			if (address === 0) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			if (id === BuiltinFunctionId.CoroutineIsYieldable) out.push(valueBool(cpu.coroutineYieldable(address)));
			else out.push(valueInteger(cpu.readThreadStatus(address)));
			break;
		}
		case BuiltinFunctionId.CoroutineClose:
		case BuiltinFunctionId.CoroutineResume:
		case BuiltinFunctionId.CoroutineYield:
			throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		case BuiltinFunctionId.Error:
			throw new LuaThrownValueError(args.length ? args.registers.get(args.base) : valueNil());
	}
}

function runBuiltinNextValue(cpu: CPU, args: BuiltinArgsView, out: BuiltinResults): void {
	const registers = args.registers, base = args.base;
	const tag = args.length === 0 ? ValueTag.Nil : registers.getTag(base);
	const after = args.length > 1 ? registers.get(base + 1) : valueNil();
	if (tag === ValueTag.RomTable) cpu.gc.tables.rom.next(registers.getPayload(base), after, out, 0);
	else if (tag === ValueTag.Table) cpu.gc.tables.next(registers.getPayload(base), after, out, 0);
	else throw new LuaExecutionError(LUA_FAULT_REASON_ITERATE_NON_TABLE);
}

function runBuiltinRawGet(cpu: CPU, args: BuiltinArgsView, out: BuiltinResults): void {
	const registers = args.registers, base = args.base;
	if (args.length >= 2 && registers.getTag(base) === ValueTag.RomTable) {
		const key = canonicalTableKey(registers.get(base + 1));
		out.push(isNil(key) || valueIsNaN(key) ? valueNil() : cpu.gc.tables.rom.get(registers.getPayload(base), key));
		return;
	}
	if (args.length < 2 || registers.getTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const address = registers.getPayload(base);
	cpu.gc.tables.load(address, registers.getTag(base + 1), registers.getPayload(base + 1), out, 0);
}
function runBuiltinRawSet(cpu: CPU, args: BuiltinArgsView, out: BuiltinResults): void {
	const registers = args.registers, base = args.base;
	if (args.length !== 0 && registers.getTag(base) === ValueTag.RomTable) throw new LuaExecutionError(LUA_FAULT_REASON_READ_ONLY_TABLE);
	if (args.length < 3 || registers.getTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const receiver = registers.getPayload(base);
	cpu.gc.tables.set(receiver, registers.get(base + 1), registers.get(base + 2));
	out.push(valueTable(receiver));
}

function runBuiltinSelect(cpu: CPU, args: BuiltinArgsView, out: BuiltinResults, resultLimit: number): void {
	const registers = args.registers;
	const base = args.base;
	const count = args.length - 1;
	let selector = args.length > 0 ? registers.get(base) : valueNil();
	if (valueTag(selector) === ValueTag.String) {
		const id = valuePayload(selector), length = cpu.stringPool.byteLength(id);
		if (length === 1 && cpu.stringPool.byteAt(id, 0) === 35) {
			out.push(valueInteger(count)); return;
		}
		selector = cpu.stringPool.number(id, length);
	}
	const startSelector = integerOperand(selector);
	const start = startSelector < 0 ? count + startSelector + 1 : startSelector;
	if (start < 1) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const available = Math.max(count - start + 1, 0);
	const produced = resultLimit < 0 ? available : Math.min(available, resultLimit);
	for (let index = 0; index < produced; index += 1) {
		const valueIndex = base + start + index;
		out.push(registers.get(valueIndex));
	}
}

function runBuiltinStringChar(cpu: CPU, args: BuiltinArgsView, out: BuiltinResults): void {
	const { registers, base, length } = args;
	const buffer = cpu.concatBuffer;
	buffer.reserve(length);
	for (let i = 0; i < length; ++i) {
		const byte = libraryInteger(registers.get(base + i), cpu.stringPool);
		if ((byte >>> 0) > 0xff) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		buffer.bytes[i] = byte;
	}
	buffer.byteLength = length;
	out.push(valueString(cpu.stringPool.internBytes(buffer)));
}
