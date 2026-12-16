import { NumericOrder } from '../../../spec/blua32/numeric';
import { runBuiltinClosure } from './prototype';
import { SCALAR_BUILTINS } from './scalar';
import type { CPU } from '../cpu';
import {
	EMPTY_STRING, NAME_KEY, PACK_COUNT_KEY, TO_STRING_KEY,
} from '../../../spec/blua32/machine_strings';
import { HASH_NODE_BYTES } from '../../../spec/blua32/table_format';
import {
	VALUE_BYTES, ValueTag, valuePayload, valueTag, valueTagIsFunction,
} from '../../../spec/blua32/value';
import { numberHighWord } from '../../../common/float64';
import { formatFloatLiteral } from '../../../common/number_format';
import { drawRandom, seedRandom, LUA_RANDOM_STATE_BYTES } from './lua_random';
import { checkMathNumber, integerOperand } from '../values/value_arithmetic';
import { MAIN_RAM_SIZE, RAM_BASE } from '../../../spec/bmsx/memory_map';
import type { StringId } from '../values/string_pool';
import { libraryString, libraryInteger, libraryNumber } from './string_library';
import { putTable } from './join_buffer';
import { LUA_FAULT_REASON_READ_ONLY_TABLE, LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_ITERATE_NON_TABLE } from '../../../spec/blua32/cop0';
import { BuiltinFunctionId } from '../../../spec/blua32/builtin';
import {
	valueTable, valueNil, valueInteger, valueToByteString, valueString, valueBool, valueThread, isNil,
	valueFloat, asFloat, valueIsInteger, valueIsFloat, valueToInteger, valueIsNumber, compareNumbers, valueBuiltinFunction, valueTypeNameForLuaTag,
} from '../values/value';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError, LuaThrownValueError } from '../errors';
import { FFH_TAILCALL, type BuiltinArgsView, type BuiltinResults } from './builtin_values';

// Synchronous library primitives. The call site owns charging, transfers to
// other activations and placement of results into the caller's window.
// As in LuaJIT lib_base.c, assert/select return the number of trailing arguments
// already on the stack. Newly computed values go in out instead.
export function callBuiltinFunction(cpu: CPU, id: BuiltinFunctionId, args: BuiltinArgsView, out: BuiltinResults): number {
	const scalar = SCALAR_BUILTINS[id];
	if (scalar) {
		out.push(scalar(cpu, args.registers, args.base, args.length));
		return 0;
	}
	switch (id) {
		case BuiltinFunctionId.Assert:
			if (args.length && args.registers.isTruthy(args.base)) return args.length;
			if (args.length > 1) throw new LuaThrownValueError(args.registers.get(args.base + 1));
			throw new LuaThrownValueError(valueString(cpu.stringPool.intern(args.length
				? 'assertion failed!' : "bad argument #1 to 'assert' (value expected)")));
		case BuiltinFunctionId.ToNumber: {
			if (!args.length) throw new LuaThrownValueError(valueString(cpu.stringPool.intern("bad argument #1 to 'tonumber' (value expected)")));
			const v = args.registers.get(args.base);
			if (args.length < 2 || args.registers.getTag(args.base + 1) === ValueTag.Nil) {
				out.push(valueIsNumber(v) ? v : valueTag(v) === ValueTag.String ? cpu.stringPool.number(valuePayload(v)) : valueNil());
			} else {
				if (valueTag(v) !== ValueTag.String) throw new LuaThrownValueError(valueString(cpu.stringPool.intern('bad argument #1 to tonumber (string expected)')));
				const radix = libraryInteger(args.registers.get(args.base + 1), cpu.stringPool);
				if (radix < 2 || radix > 36) throw new LuaThrownValueError(valueString(cpu.stringPool.intern('bad argument #2 to tonumber (base out of range)')));
				out.push(cpu.stringPool.number(valuePayload(v), undefined, radix));
			}
			break;
		}
		case BuiltinFunctionId.Frexp: {
			const x = libraryNumber(args.length ? args.registers.get(args.base) : valueNil(), cpu.stringPool);
			// Even a binary32 subnormal has a normal exponent in binary64.
			const biased = (numberHighWord(x) >>> 20) & 0x7ff;
			const exponent = biased === 0 || biased === 0x7ff ? 0 : biased - 1022;
			out.push(valueFloat(x * 2 ** -exponent));
			out.push(valueInteger(exponent));
			break;
		}
		case BuiltinFunctionId.Modf: {
			const v = args.length ? args.registers.get(args.base) : valueNil();
			if (valueIsInteger(v)) {
				out.push(v);
				out.push(valueFloat(0));
			} else {
				const n = asFloat(valueIsFloat(v) ? v : checkMathNumber(v, cpu.stringPool));
				const ip = Math.trunc(n);
				out.push(ip >= -2147483648 && ip < 2147483648 ? valueInteger(ip) : valueFloat(ip));
				out.push(valueFloat(n === ip ? 0 : n - ip));
			}
			break;
		}
		case BuiltinFunctionId.Min:
		case BuiltinFunctionId.Max: {
			if (!args.length) return FFH_TAILCALL;
			let best = args.registers.get(args.base);
			const order = id === BuiltinFunctionId.Min ? NumericOrder.Less : NumericOrder.Greater;
			for (let i = 1; i < args.length; ++i) {
				const other = args.registers.get(args.base + i);
				if (!valueIsNumber(best) || !valueIsNumber(other)) return FFH_TAILCALL;
				if (compareNumbers(other, best) === order) best = other;
			}
			out.push(best);
			break;
		}
		case BuiltinFunctionId.Pairs:
		case BuiltinFunctionId.IPairs: {
			if (!args.length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const target = args.registers.get(args.base);
			const pairs = id === BuiltinFunctionId.Pairs;
			if (pairs && valueTag(target) === ValueTag.Table && cpu.gc.tables.metatableAddress(valuePayload(target)))
				return FFH_TAILCALL;
			out.push(valueBuiltinFunction(pairs ? BuiltinFunctionId.Next : BuiltinFunctionId.IPairsAux));
			out.push(target);
			out.push(pairs ? valueNil() : valueInteger(0));
			if (pairs) out.push(valueNil()); // Lua 5.5 closing value
			break;
		}
		case BuiltinFunctionId.IPairsAux: {
			if (args.length < 2) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const target = args.registers.get(args.base), record = valuePayload(target), tables = cpu.gc.tables;
			const index = (libraryInteger(args.registers.get(args.base + 1), cpu.stringPool) + 1) | 0;
			let item;
			if (valueTag(target) === ValueTag.Table) {
				item = tables.getInteger(record, index);
				if (isNil(item) && tables.metatableAddress(record)) return FFH_TAILCALL;
			} else if (valueTag(target) === ValueTag.RomTable) {
				item = tables.rom.get(record, valueInteger(index));
			} else return FFH_TAILCALL;
			if (!isNil(item)) out.push(valueInteger(index));
			out.push(item);
			break;
		}
		case BuiltinFunctionId.Next:
			runBuiltinNextValue(cpu, args, out);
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
				out.push(valueTable(cpu.gc.tables.duplicate(cpu.gc.tables.rom.template(registers.getPayload(base)))));
				break;
			}
			if (tag !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push(valueTable(cpu.gc.tables.copyOwn(registers.getPayload(base))));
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
		case BuiltinFunctionId.Select: {
			const n = args.length;
			let selector = n ? args.registers.get(args.base) : valueNil();
			if (valueTag(selector) === ValueTag.String) {
				const id = valuePayload(selector), length = cpu.stringPool.byteLength(id);
				if (length && cpu.stringPool.byteAt(id, 0) === 35) {
					out.push(valueInteger(n - 1));
					break;
				}
				selector = cpu.stringPool.number(id, length);
			}
			let i = integerOperand(selector);
			if (i < 0) i += n;
			else if (i > n) i = n;
			if (i < 1) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			return n - i;
		}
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
		case BuiltinFunctionId.Closure:
			runBuiltinClosure(cpu, args, out);
			break;
		case BuiltinFunctionId.ScalarLiteral: {
			const v = args.length ? args.registers.get(args.base) : valueNil(), tag = valueTag(v);
			if (tag >= ValueTag.String) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const text = tag === ValueTag.Float ? formatFloatLiteral(valuePayload(v))
				: tag === ValueTag.Integer && valuePayload(v) === 0x80000000 ? '0x80000000' : valueToByteString(v, cpu.stringPool);
			out.push(valueString(cpu.stringPool.intern(text)));
			break;
		}
		case BuiltinFunctionId.ToString:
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
					if (id === BuiltinFunctionId.ToString) return FFH_TAILCALL;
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
		case BuiltinFunctionId.StringReverse: case BuiltinFunctionId.StringLower: case BuiltinFunctionId.StringUpper:
			out.push(valueString(putString(cpu, id, libraryString(args.length ? args.registers.get(args.base) : valueNil(), cpu.stringPool))));
			break;
		case BuiltinFunctionId.StringSub: {
			const range = cpu.stringRange;
			range.select(args.registers, args.base, args.length, false);
			out.push(valueString(range.count === range.length ? range.id : cpu.stringPool.internSlice(range.id, range.first, range.count)));
			break;
		}
		case BuiltinFunctionId.CoroutineCreate: {
			if (args.length === 0 || !valueTagIsFunction(args.registers.getTag(args.base))) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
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
		case BuiltinFunctionId.Error:
			throw new LuaThrownValueError(args.length ? args.registers.get(args.base) : valueNil());
	}
	return 0;
}

function runBuiltinNextValue(cpu: CPU, args: BuiltinArgsView, out: BuiltinResults): void {
	const registers = args.registers, base = args.base;
	const tag = args.length === 0 ? ValueTag.Nil : registers.getTag(base);
	const after = args.length > 1 ? registers.get(base + 1) : valueNil();
	if (tag === ValueTag.RomTable) cpu.gc.tables.rom.next(registers.getPayload(base), after, out, 0);
	else if (tag === ValueTag.Table) cpu.gc.tables.next(registers.getPayload(base), after, out, 0);
	else throw new LuaExecutionError(LUA_FAULT_REASON_ITERATE_NON_TABLE);
}

function runBuiltinRawSet(cpu: CPU, args: BuiltinArgsView, out: BuiltinResults): void {
	const registers = args.registers, base = args.base;
	if (args.length !== 0 && registers.getTag(base) === ValueTag.RomTable) throw new LuaExecutionError(LUA_FAULT_REASON_READ_ONLY_TABLE);
	if (args.length < 3 || registers.getTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const receiver = registers.getPayload(base);
	cpu.gc.tables.set(receiver, registers.get(base + 1), registers.get(base + 2));
	out.push(valueTable(receiver));
}

// LuaJIT lj_buf.c: lj_buf_putstr_reverse/lower/upper + lj_buf_tostr.
function putString(cpu: CPU, op: BuiltinFunctionId, id: StringId): StringId {
	const input = cpu.executionReadView, buffer = cpu.concatBuffer;
	cpu.stringPool.bindBytes(id, input);
	const { bytes, byteOffset: start, byteLength: len } = input;
	if (len >= MAIN_RAM_SIZE) throw LUA_OUT_OF_MEMORY_SIGNAL;
	buffer.reserve(len);
	buffer.byteLength = len;
	const target = buffer.bytes;
	if (op === BuiltinFunctionId.StringReverse) {
		for (let i = 0, q = start + len; i < len; ++i) target[i] = bytes[--q];
	} else if (op === BuiltinFunctionId.StringLower) {
		for (let i = 0; i < len; ++i) {
			const c = bytes[start + i];
			target[i] = c >= 65 && c <= 90 ? c + 0x20 : c;
		}
	} else {
		for (let i = 0; i < len; ++i) {
			const c = bytes[start + i];
			target[i] = c >= 97 && c <= 122 ? c - 0x20 : c;
		}
	}
	return cpu.stringPool.internBytes(buffer);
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
