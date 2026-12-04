import { writeLE32 } from '../../common/endian';
import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';
import type { Memory } from '../memory/memory';
import type { GcHeap } from './gc_heap';
import { GC_RECORD_MASK } from './gc_object';
import { FrameField, type CallFrame } from './call_state';
import { ThreadField } from './thread_record';
import { type Value, type ValueTag, valueClosure, valueFromTag, valuePayload, valueTag, valueTagHasGcEdge } from './value';

export const UPVALUE_HEAP_BYTES = 16;
export const UPVALUE_ADDRESS_MASK = GC_RECORD_MASK;
export const UPVALUE_RECORD_KIND = 11;
export const UPVALUE_FLAGS = 2;
export const UPVALUE_OPEN = 1;
export const UPVALUE_IMMUTABLE = 2;
export const UPVALUE_VALUE_TAG = 3;
export const UPVALUE_VALUE_WORD = 4;
export const UPVALUE_OWNER = 8;
export const UPVALUE_NEXT = 12;

export function capture(heap: GcHeap, frame: CallFrame, slot: number, immutable: boolean, closure: number): number {
	const memory = heap.memory;
	let link = frame.controlOffset + FrameField.OpenHead;
	let next = memory.readRamRecordWord(link);
	while (next !== 0) {
		const open = memory.readRamRecordWord(next + UPVALUE_VALUE_WORD);
		if (slot === open) return next;
		if (open < slot) break;
		link = next + UPVALUE_NEXT;
		next = memory.readRamRecordWord(link);
	}
	const cell = heap.budget.allocateChildObject(UPVALUE_HEAP_BYTES, valueClosure(closure));
	const flags = UPVALUE_OPEN | (immutable ? UPVALUE_IMMUTABLE : 0);
	memory.writeRamRecordPair(cell, UPVALUE_RECORD_KIND | (heap.white() << 8) | (flags << 16), slot);
	memory.writeRamRecordPair(cell + UPVALUE_OWNER, frame.thread.address, next);
	heap.publishObject(cell);
	memory.writeRamRecordWord(link, cell);
	return cell;
}

export function isOpen(memory: Memory, address: number): boolean {
	return (memory.readRamRecordByte((address & UPVALUE_ADDRESS_MASK) + UPVALUE_FLAGS) & UPVALUE_OPEN) !== 0;
}

export function forgetImmutable(memory: Memory, address: number): void {
	const field = (address & UPVALUE_ADDRESS_MASK) + UPVALUE_FLAGS;
	const flags = memory.readRamRecordByte(field);
	if (flags & UPVALUE_IMMUTABLE) memory.writeRamRecordByte(field, flags & ~UPVALUE_IMMUTABLE);
}

export function close(heap: GcHeap, address: number, captured: Value): void {
	const memory = heap.memory;
	const tag = valueTag(captured);
	const offset = address & UPVALUE_ADDRESS_MASK;
	const ram = memory.ramData();
	ram[offset + UPVALUE_FLAGS] &= ~UPVALUE_OPEN;
	ram[offset + UPVALUE_VALUE_TAG] = tag;
	writeLE32(ram, offset + UPVALUE_VALUE_WORD, valuePayload(captured));
	writeLE32(ram, offset + UPVALUE_OWNER, 0);
	writeLE32(ram, offset + UPVALUE_NEXT, 0);
	memory.invalidateRamWrite(offset, UPVALUE_HEAP_BYTES);
	if (valueTagHasGcEdge(tag)) heap.writeBarrier(offset, UPVALUE_NEXT);
}

export function load(memory: Memory, address: number): Value {
	const cell = address & UPVALUE_ADDRESS_MASK;
	const word = memory.readRamRecordWord(cell + UPVALUE_VALUE_WORD);
	if (!isOpen(memory, cell)) return valueFromTag(memory.readRamRecordByte(cell + UPVALUE_VALUE_TAG), word);
	const owner = memory.readRamRecordWord(cell + UPVALUE_OWNER);
	const block = memory.readRamRecordWord(owner + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK;
	const capacity = memory.readRamRecordWord(owner + ThreadField.StackCapacity);
	return valueFromTag(memory.readRamRecordByte(block + capacity * 4 + word), memory.readRamRecordWord(block + word * 4));
}

export function store(heap: GcHeap, address: number, tag: ValueTag, word: number): void {
	const memory = heap.memory;
	const cell = address & UPVALUE_ADDRESS_MASK;
	if (!isOpen(memory, cell)) {
		heap.writeClosedValue(cell, tag, word);
		memory.writeRamRecordWord(cell + UPVALUE_VALUE_WORD, word);
		memory.writeRamRecordByte(cell + UPVALUE_VALUE_TAG, tag);
		return;
	}
	const owner = memory.readRamRecordWord(cell + UPVALUE_OWNER);
	const slot = memory.readRamRecordWord(cell + UPVALUE_VALUE_WORD);
	const block = memory.readRamRecordWord(owner + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK;
	const capacity = memory.readRamRecordWord(owner + ThreadField.StackCapacity);
	memory.writeRamRecordWord(block + slot * 4, word);
	memory.writeRamRecordByte(block + capacity * 4 + slot, tag);
}
