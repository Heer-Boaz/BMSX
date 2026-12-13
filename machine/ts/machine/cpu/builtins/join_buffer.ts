import { EMPTY_STRING } from '../../../spec/blua32/machine_strings';
import { valueFromTag, valuePayload, valueTag, VALUE_BYTES, ValueTag, type Value } from '../../../spec/blua32/value';
import { BLUA32_STRING_RECORD_HEADER_SIZE } from '../../../spec/blua32/image_format';
import { MAIN_RAM_SIZE, RAM_BASE } from '../../../spec/bmsx/memory_map';
import { LUA_FAULT_REASON_INDEX_NON_TABLE, LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_METATABLE_LOOP } from '../../../spec/blua32/cop0';
import type { BuiltinArgsView, BuiltinResults } from './builtin_values';
import type { ConcatBuffer } from '../interpreter/concat_buffer';
import { LuaExecutionError, LUA_OUT_OF_MEMORY_SIGNAL } from '../errors';
import type { GcHeap } from '../heap/gc_heap';
import { libraryString, libraryInteger } from './string_library';
import type { StringPool } from '../values/string_pool';
import { TableLookupStatus } from '../values/table';
import { isConcatOperand, isNil, valueInteger, valueNil, valueString, valueTable } from '../values/value';

// PUC's UBox lifetime: real bytes held across a Lua call, not a byte cursor
// or a host continuation. The common synchronous join never creates a box.
const LENGTH = 4, DATA = 8, CAPACITY = 12;
export const JOIN_BUFFER_BYTES = 16;
function appendJoinBuffer(heap: GcHeap, box: number, tail: ConcatBuffer, method: Value, receiver: Value, final = false): number {
	const n = tail.byteLength;
	if (!n) return box;
	const mem = heap.memory, ram = mem.ramData();
	const used = box ? mem.readRamRecordWord(box + LENGTH) : 0, needed = used + n;
	const required = BLUA32_STRING_RECORD_HEADER_SIZE + needed;
	if (required >= MAIN_RAM_SIZE) throw LUA_OUT_OF_MEMORY_SIGNAL;
	let data: number;
	if (!box) {
		box = heap.budget.allocateRecord(JOIN_BUFFER_BYTES, true, required, DATA, method, receiver);
		mem.writeRamRecordWord(box, ValueTag.Buffer | (heap.white() << 8));
		mem.writeRamRecordWord(box + CAPACITY, required);
		data = mem.readRamRecordWord(box + DATA);
		heap.publishObject(box);
	} else {
		const cap = mem.readRamRecordWord(box + CAPACITY);
		data = mem.readRamRecordWord(box + DATA);
		if (required > cap) {
			const size = final ? required : Math.min(MAIN_RAM_SIZE, Math.max(required, 2 * cap));
			const owner = valueFromTag(ValueTag.Buffer, box);
			const next = heap.budget.reserveBacking(size, size - cap, owner, method, receiver, data);
			heap.budget.resizeRecordCharge(cap, size);
			mem.writeRamRecordPair(box + DATA, next, size); data = next;
		}
	}
	const pos = data - RAM_BASE + BLUA32_STRING_RECORD_HEADER_SIZE + used;
	ram.set(tail.bytes.subarray(0, n), pos); mem.invalidateRamWrite(pos, n);
	mem.writeRamRecordWord(box + LENGTH, needed);
	return box;
}
export function releaseJoinBuffer(heap: GcHeap, box: number): void {
	const data = heap.memory.readRamRecordWord(box + DATA);
	if (data) heap.budget.releaseRecord(data, heap.memory.readRamRecordWord(box + CAPACITY));
}
function finishJoinBuffer(heap: GcHeap, strings: StringPool, box: number, tail: ConcatBuffer): number {
	appendJoinBuffer(heap, box, tail, valueNil(), valueNil(), true);
	const mem = heap.memory, data = mem.readRamRecordWord(box + DATA);
	if (!data) return EMPTY_STRING;
	const id = strings.internBuffer(data, mem.readRamRecordWord(box + LENGTH), mem.readRamRecordWord(box + CAPACITY), valueFromTag(ValueTag.Buffer, box));
	mem.writeRamRecordPair(box + DATA, 0, 0); mem.writeRamRecordWord(box + LENGTH, 0);
	return id;
}

export function putTable(heap: GcHeap, strings: StringPool, tail: ConcatBuffer, args: BuiltinArgsView, out: BuiltinResults): void {
	const { registers: slots, base, length } = args;
	const source = length ? slots.get(base) : valueNil(), table = valueTag(source) === ValueTag.Table, rom = valueTag(source) === ValueTag.RomTable;
	if (!table && !rom && !(valueTag(source) === ValueTag.String && heap.tables.rom.stringIndex !== 0))
		throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const sepArg = length > 1 ? slots.get(base + 1) : valueNil();
	const sep = isNil(sepArg) ? 0 : libraryString(sepArg, strings), sepLength = sep ? strings.byteLength(sep) : 0;
	const first = length > 2 ? slots.get(base + 2) : valueNil();
	let i = isNil(first) ? 1 : libraryInteger(first, strings);
	const last = libraryInteger(length > 3 ? slots.get(base + 3) : valueNil(), strings);
	const prefix = length > 4 ? slots.get(base + 4) : valueNil();
	if (!isNil(prefix) && valueTag(prefix) !== ValueTag.Buffer) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const box = isNil(prefix) ? 0 : valuePayload(prefix), record = valuePayload(source);
	const capacity = table ? heap.tables.arrayCapacity(record) : 0;
	const array = capacity ? heap.tables.arrayAddress(record) : 0;
	tail.byteLength = 0;
	let returned = length > 5;
	if (i <= last) for (;;) {
		let v: Value;
		if (returned) { v = slots.get(base + 5); returned = false; }
		else {
			const slot = (i - 1) >>> 0;
			v = slot < capacity ? heap.tables.readValue(array + slot * VALUE_BYTES) : table ? heap.tables.getHash(record, valueInteger(i))
				: rom ? heap.tables.rom.get(record, valueInteger(i)) : valueNil();
			if (isNil(v)) {
				const lookup = heap.tables.lookup;
				heap.tables.finishIndex(source, valueInteger(i), lookup);
				if (lookup.status === TableLookupStatus.Invoke) {
					const method = lookup.value, receiver = valueTable(lookup.receiver);
					const saved = appendJoinBuffer(heap, box, tail, method, receiver);
					out.push(saved ? valueFromTag(ValueTag.Buffer, saved) : valueNil());
					out.push(method); out.push(receiver); out.push(valueInteger(i));
					return;
				}
				if (lookup.status === TableLookupStatus.ChainExhausted) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
				if (lookup.status !== TableLookupStatus.Resolved) throw new LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
				v = lookup.value;
			}
		}
		if (!isConcatOperand(v)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		tail.putElement(strings, v, sep, i === last ? 0 : sepLength);
		if (i === last) break;
		++i;
	}
	out.push(valueString(box ? finishJoinBuffer(heap, strings, box, tail) : strings.internBytes(tail)));
}
