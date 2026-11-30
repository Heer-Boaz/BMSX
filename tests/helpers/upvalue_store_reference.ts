import { nativeHeapReference } from './native_heap/reference';
import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { GC_COLOR_MASK, GC_COLOR_OFFSET, GC_GRAY_INDEX_MASK, GC_RECORD_MASK, GC_RECORD_SHIFT } from '../../toolchain/ts/firmware/stock_object_layout';
import { close, tryStoreDirect } from './native_heap/upvalue_record';
import { UPVALUE_ADDRESS_MASK, UPVALUE_CLOSED_LINK, UPVALUE_CLOSED_TAG, UPVALUE_CLOSED_WORD } from '../../toolchain/ts/firmware/stock_upvalue';
import { type ValueTag, valueFromTag, valueTagIsStorageReference } from '../../machine/ts/machine/cpu/value';
import { GC_LAST_EPOCH_WORK, GcPhase } from './native_heap/gc_heap';
import { HEAP_GC_CONTROL_OFFSET } from './firmware_heap_layout';

// The former native SETUP/debug closed-cell policy, retained only for differential tests.
export function writeBlackClosedValueReference(cpu: CPU, cell: number, tag: ValueTag, word: number): void {
	const { memory } = cpu, { gc, stringPool } = nativeHeapReference(cpu);
	if (gc.phase() === GcPhase.MarkAgain) {
		gc.markValue(valueFromTag(tag, word));
		const work = stringPool.takeMarkWork();
		// MarkAgain is an active epoch, so this credits only the current-work word.
		if (work !== 0) {
			const offset = nativeHeapReference(cpu).heapAllocator.managementOffset() + HEAP_GC_CONTROL_OFFSET + GC_LAST_EPOCH_WORK - 4;
			memory.writeRamRecordWord(offset, gc.epochWork() + work);
		}
	} else {
		const queue = gc.changedHeadOffset();
		memory.writeRamRecordWord(cell + UPVALUE_CLOSED_LINK, memory.readRamRecordWord(queue) & GC_GRAY_INDEX_MASK);
		const color = cell + GC_COLOR_OFFSET;
		memory.writeRamRecordByte(color, (memory.readRamRecordByte(color) & ~GC_COLOR_MASK) | 2);
		memory.writeRamRecordWord(queue, (cell & GC_RECORD_MASK) >>> GC_RECORD_SHIFT);
	}
}

export function writeClosedValueReference(cpu: CPU, cell: number, tag: ValueTag, word: number): void {
	if (!valueTagIsStorageReference(tag) || (cpu.memory.readRamRecordByte(cell + GC_COLOR_OFFSET) & GC_COLOR_MASK) !== 3) return;
	writeBlackClosedValueReference(cpu, cell, tag, word);
}

export function storeUpvalueReference(cpu: CPU, address: number, tag: ValueTag, word: number): void {
	const { memory } = cpu;
	const cell = address & UPVALUE_ADDRESS_MASK;
	if (tryStoreDirect(memory, cell, tag, word)) return;
	writeClosedValueReference(cpu, cell, tag, word);
	memory.writeRamRecordWord(cell + UPVALUE_CLOSED_WORD, word);
	memory.writeRamRecordWord(cell + UPVALUE_CLOSED_TAG, tag);
}

export function closeUpvalueReference(cpu: CPU, address: number): void {
	const cell = address & UPVALUE_ADDRESS_MASK;
	close(cpu.memory, cell);
	if (valueTagIsStorageReference(cpu.memory.readRamRecordWord(cell + UPVALUE_CLOSED_TAG))) nativeHeapReference(cpu).gc.writeBarrier(cell, UPVALUE_CLOSED_LINK);
}
