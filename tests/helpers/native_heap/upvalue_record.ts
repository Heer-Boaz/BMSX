import { RAM_RECORD_WORD_MASK } from '../../../machine/ts/spec/bmsx/memory_map';
import { ThreadField } from '../../../machine/ts/machine/cpu/thread_record';
import { type Value, type ValueTag, valuePayload, valueTag, valueTagIsStorageReference } from '../../../machine/ts/machine/cpu/value';
import { writeLE32 } from '../../../machine/ts/common/endian';
import {
	UPVALUE_ADDRESS_MASK, UPVALUE_FLAGS, UPVALUE_HEAP_BYTES, UPVALUE_NEXT, UPVALUE_OPEN,
	UPVALUE_OWNER, UPVALUE_RECORD_KIND, UPVALUE_OPEN_SLOT, UPVALUE_CLOSED_TAG, UPVALUE_CLOSED_WORD, UPVALUE_CLOSED_LINK, load,
} from '../../../toolchain/ts/firmware/stock_upvalue';
import type { Memory } from '../../../machine/ts/machine/memory/memory';

export function initialize(memory: Memory, address: number, white: number): void {
	memory.writeRamRecordPair(address, UPVALUE_RECORD_KIND | (white << 8), 0);
	memory.writeRamRecordPair(address + UPVALUE_OWNER, 0, 0);
}

export function bindOpen(memory: Memory, address: number, owner: number, slot: number, next: number): void {
	const offset = address & UPVALUE_ADDRESS_MASK;
	const ram = memory.ramData();
	ram[offset + UPVALUE_FLAGS] = UPVALUE_OPEN;
	writeLE32(ram, offset + UPVALUE_OPEN_SLOT, slot);
	writeLE32(ram, offset + UPVALUE_OWNER, owner);
	writeLE32(ram, offset + UPVALUE_NEXT, next);
	memory.invalidateRamWrite(offset, UPVALUE_HEAP_BYTES);
}

export function close(memory: Memory, address: number): void {
	const captured = load(memory, address);
	const offset = address & UPVALUE_ADDRESS_MASK;
	const ram = memory.ramData();
	ram[offset + UPVALUE_FLAGS] &= ~UPVALUE_OPEN;
	writeLE32(ram, offset + UPVALUE_CLOSED_LINK, 0);
	writeLE32(ram, offset + UPVALUE_CLOSED_WORD, valuePayload(captured));
	writeLE32(ram, offset + UPVALUE_CLOSED_TAG, valueTag(captured));
	memory.invalidateRamWrite(offset, UPVALUE_HEAP_BYTES);
}

export function tryStoreDirect(memory: Memory, cell: number, tag: ValueTag, word: number): boolean {
	if ((memory.readRamRecordByte(cell + UPVALUE_FLAGS) & UPVALUE_OPEN) === 0) {
		if (valueTagIsStorageReference(tag)) return false;
		memory.writeRamRecordWord(cell + UPVALUE_CLOSED_WORD, word);
		memory.writeRamRecordWord(cell + UPVALUE_CLOSED_TAG, tag);
		return true;
	}
	const owner = memory.readRamRecordWord(cell + UPVALUE_OWNER);
	const slot = memory.readRamRecordWord(cell + UPVALUE_OPEN_SLOT);
	const block = memory.readRamRecordWord(owner + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK;
	const capacity = memory.readRamRecordWord(owner + ThreadField.StackCapacity);
	memory.writeRamRecordWord(block + slot * 4, word);
	memory.writeRamRecordByte(block + capacity * 4 + slot, tag);
	return true;
}
