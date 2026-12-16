import { type Value, type ValueTag, valueFromTag } from '../../../spec/blua32/value';
import { RAM_RECORD_WORD_MASK } from '../../../spec/bmsx/memory_map';
import type { Memory } from '../../memory/memory';
import type { GcHeap } from '../heap/gc_heap';
import { GC_COLOR_OFFSET, GC_OBJECT_PREFIX, GC_RECORD_MASK } from '../heap/gc_object';
import { LuaAllocationRecovery } from '../heap/lua_heap';
import { ThreadField } from './thread_record';
import { valueClosure, valueTagHasGcEdge } from '../values/value';
import { VALUE_SLOT_BYTES } from '../values/value_storage';
import type { ValueSlots } from '../values/value_slots';

export const UPVALUE_HEAP_BYTES = 16; // logical charge
// LuaJIT's GCupval (lj_obj.h): `v` names the 8-byte value, a stack slot while
// open and the cell's own `tv` once closed. One reference, one Value.
export const UPVALUE_RECORD_BYTES = 24;
export const UPVALUE_ADDRESS_MASK = GC_RECORD_MASK;
export const UPVALUE_RECORD_KIND = 11;
export const UPVALUE_FLAGS = 2;
export const UPVALUE_OPEN = 1;
export const UPVALUE_IMMUTABLE = 2;
export const UPVALUE_OWNER = 4; // the open cell's thread
export const UPVALUE_REF = 8; // RAM offset of the Value
export const UPVALUE_NEXT = 12;
export const UPVALUE_VALUE = 16; // the closed Value (record-aligned)
export const UPVALUE_PREV_LINK_BEFORE = GC_OBJECT_PREFIX;

export function capture(heap: GcHeap, thread: number, slot: number, immutable: boolean, closure: number): number {
	const memory = heap.memory;
	let recovery = LuaAllocationRecovery.CurrentOrFresh;
	for (;;) {
		const block = memory.readRamRecordWord(thread + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK;
		const word = block + VALUE_SLOT_BYTES * slot;
		let link = thread + ThreadField.OpenHead, next = memory.readRamRecordWord(link);
		while (next !== 0) {
			const open = memory.readRamRecordWord(next + UPVALUE_REF);
			if (open === word) {
				if (heap.sweepGarbage(next)) memory.writeRamRecordByte(next + GC_COLOR_OFFSET, heap.white());
				return next;
			}
			if (open < word) break;
			link = next + UPVALUE_NEXT;
			next = memory.readRamRecordWord(link);
		}
		const cell = heap.budget.tryAllocateChildObject(UPVALUE_RECORD_BYTES, UPVALUE_HEAP_BYTES);
		if (cell !== 0) {
			const flags = UPVALUE_OPEN | (immutable ? UPVALUE_IMMUTABLE : 0);
			memory.writeRamRecordPair(cell, UPVALUE_RECORD_KIND | (heap.white() << 8) | (flags << 16), thread);
			memory.writeRamRecordPair(cell + UPVALUE_REF, word, next);
			memory.writeRamRecordWord(cell - UPVALUE_PREV_LINK_BEFORE, link);
			if (next) memory.writeRamRecordWord(next - UPVALUE_PREV_LINK_BEFORE, cell + UPVALUE_NEXT);
			memory.writeRamRecordWord(link, cell);
			heap.publishObject(cell);
			heap.trackOpenThread(thread);
			return cell;
		}
		recovery = heap.recoverAllocation(recovery, valueClosure(closure));
	}
}

// A closed cell holding a value from birth: an upvalue that was never a stack slot.
export function closed(heap: GcHeap, tag: ValueTag, word: number, root: Value): number {
	const memory = heap.memory;
	let recovery = LuaAllocationRecovery.CurrentOrFresh;
	for (;;) {
		const cell = heap.budget.tryAllocateChildObject(UPVALUE_RECORD_BYTES, UPVALUE_HEAP_BYTES);
		if (cell !== 0) {
			const offset = cell & UPVALUE_ADDRESS_MASK;
			memory.writeRamRecordPair(cell, UPVALUE_RECORD_KIND | (heap.white() << 8), 0);
			memory.writeRamRecordPair(cell + UPVALUE_REF, offset + UPVALUE_VALUE, 0);
			memory.writeRamRecordPair(cell + UPVALUE_VALUE, word, tag);
			heap.publishObject(cell);
			return cell;
		}
		recovery = heap.recoverAllocation(recovery, root);
	}
}

export function unlinkOpen(memory: Memory, cell: number): void {
	const previous = memory.readRamRecordWord(cell - UPVALUE_PREV_LINK_BEFORE), next = memory.readRamRecordWord(cell + UPVALUE_NEXT);
	memory.writeRamRecordWord(previous, next);
	if (next) memory.writeRamRecordWord(next - UPVALUE_PREV_LINK_BEFORE, previous);
}

export function isOpen(memory: Memory, address: number): boolean {
	return (memory.readRamRecordByte((address & UPVALUE_ADDRESS_MASK) + UPVALUE_FLAGS) & UPVALUE_OPEN) !== 0;
}

export function close(heap: GcHeap, address: number): void {
	const memory = heap.memory, words = memory.ramWords;
	const offset = address & UPVALUE_ADDRESS_MASK;
	const from = words[(offset + UPVALUE_REF) >>> 2] >>> 2, to = (offset + UPVALUE_VALUE) >>> 2;
	const tag: ValueTag = words[from + 1];
	memory.ramData()[offset + UPVALUE_FLAGS] &= ~UPVALUE_OPEN;
	words[to] = words[from]; words[to + 1] = tag;
	words[(offset + UPVALUE_REF) >>> 2] = offset + UPVALUE_VALUE;
	memory.invalidateRamWrite(offset, UPVALUE_RECORD_BYTES);
	if (valueTagHasGcEdge(tag)) heap.writeBarrier(offset, UPVALUE_NEXT);
}

// The reference is a RAM offset: a stack slot when open, the cell's own
// Value when closed.
export function load(memory: Memory, address: number): Value {
	const words = memory.ramWords, slot = words[((address & UPVALUE_ADDRESS_MASK) + UPVALUE_REF) >>> 2] >>> 2;
	return valueFromTag(words[slot + 1], words[slot]);
}

export function loadInto(memory: Memory, address: number, registers: ValueSlots, index: number): void {
	const words = memory.ramWords, slot = words[((address & UPVALUE_ADDRESS_MASK) + UPVALUE_REF) >>> 2] >>> 2;
	registers.setEncoded(index, words[slot + 1], words[slot]);
}

export function store(heap: GcHeap, address: number, tag: ValueTag, word: number): void {
	const memory = heap.memory, words = memory.ramWords, cell = address & UPVALUE_ADDRESS_MASK;
	heap.writeUpvalue(cell, tag, word);
	const slot = words[(cell + UPVALUE_REF) >>> 2];
	words[slot >>> 2] = word; words[(slot >>> 2) + 1] = tag;
	memory.ramHistoryPages().recordPrivateValueWrite(slot);
}
