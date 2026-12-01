import { MAIN_RAM_SIZE, RAM_RECORD_WORD_MASK, RAM_REFERENCE_MASK } from '../../../machine/ts/spec/bmsx/memory_map';
import type { Memory } from '../../../machine/ts/machine/memory/memory';
import { StockThreadField } from './stock_thread';
import { type Value, type ValueTag, valueFromTag } from '../../../machine/ts/machine/cpu/value';

export const STOCK_FRAME_OPEN_HEAD = 8;
export const UPVALUE_HEAP_BYTES = 16;
export const UPVALUE_ADDRESS_MASK = RAM_REFERENCE_MASK;
export const UPVALUE_RECORD_KIND = 11;
export const UPVALUE_FLAGS = 2;
export const UPVALUE_OPEN = 1;
export const UPVALUE_OPEN_SLOT = 4;
export const UPVALUE_CLOSED_LINK = 4;
export const UPVALUE_CLOSED_WORD = 8;
export const UPVALUE_CLOSED_TAG = 12;
export const UPVALUE_OWNER = 8;
export const UPVALUE_NEXT = 12;
export const UPVALUE_CHAIN_LIMIT = MAIN_RAM_SIZE / UPVALUE_HEAP_BYTES;

export function isOpen(memory: Memory, address: number): boolean {
	return (memory.readRamRecordByte((address & UPVALUE_ADDRESS_MASK) + UPVALUE_FLAGS) & UPVALUE_OPEN) !== 0;
}

export function load(memory: Memory, address: number): Value {
	const cell = address & UPVALUE_ADDRESS_MASK;
	if (!isOpen(memory, cell))
		return valueFromTag(memory.readRamRecordWord(cell + UPVALUE_CLOSED_TAG) as ValueTag, memory.readRamRecordWord(cell + UPVALUE_CLOSED_WORD));
	const word = memory.readRamRecordWord(cell + UPVALUE_OPEN_SLOT);
	const owner = memory.readRamRecordWord(cell + UPVALUE_OWNER);
	const block = memory.readRamRecordWord(owner + StockThreadField.Backing) & RAM_RECORD_WORD_MASK;
	const capacity = memory.readRamRecordWord(owner + StockThreadField.Capacity);
	return valueFromTag(memory.readRamRecordByte(block + capacity * 4 + word), memory.readRamRecordWord(block + word * 4));
}

/** Typed scalar capture payload, decoded from its lexical declaration rather than a guest tag. */
export function loadWord(memory: Memory, address: number): number {
	const cell = address & UPVALUE_ADDRESS_MASK;
	if (!isOpen(memory, cell)) return memory.readRamRecordWord(cell + UPVALUE_CLOSED_WORD);
	const word = memory.readRamRecordWord(cell + UPVALUE_OPEN_SLOT);
	const owner = memory.readRamRecordWord(cell + UPVALUE_OWNER);
	const block = memory.readRamRecordWord(owner + StockThreadField.Backing) & RAM_RECORD_WORD_MASK;
	return memory.readRamRecordWord(block + word * 4);
}
