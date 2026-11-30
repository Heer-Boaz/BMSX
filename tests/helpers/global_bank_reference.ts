import { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import { THREAD_RECORD_KIND } from '../../toolchain/ts/firmware/stock_thread';
import { nativeHeapReference } from './native_heap/reference';
import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { GC_CHANGED_HEAD, GC_TRACE_HEAD, GcPhase, RemarkStage, type GcHeap } from './native_heap/gc_heap';
import type { StringId } from '../../machine/ts/machine/cpu/string_pool';
import { valueNil, valuePayload, valueString, valueTag, valueTagIsStorageReference, ValueTag, type Value } from '../../machine/ts/machine/cpu/value';
import { CPU_FIXED_STACK_BASE, RAM_RECORD_WORD_MASK } from '../../machine/ts/spec/bmsx/memory_map';
import { GlobalBankField, GLOBAL_BANK_OFFSET, SYSTEM_GLOBAL_BANK_OFFSET } from '../../machine/ts/spec/blua32/execution_domain';
import { findStockGlobalName, findStockGlobalSlot, stockGlobalNameBucket, STOCK_GLOBAL_NAME_BYTES_PER_SLOT } from '../../toolchain/ts/firmware/stock_global_bank';

import { VALUE_MEMORY_SIZE } from '../../machine/ts/spec/blua32/memory_access_kind';

const GLOBAL_NAME_BUDGET_BYTES = 4 + VALUE_MEMORY_SIZE;

// A GlobalBank has no weak lanes. Admission already classified this
// pair as a collector edge; only a marking epoch needs the insertion.
export function writeReferenceGlobalRoot(gc: GcHeap, tag: ValueTag, word: number): void {
	const phase = gc.phase();
	if (phase < GcPhase.Mark || phase > GcPhase.Atomic) return;
	if (tag === ValueTag.String) {
		gc.markString(word);
		gc['creditBarrierMarks']();
		return;
	}
	// Before the remark detaches Changed, it replaces (not merges) Trace.
	const stage = phase === GcPhase.MarkAgain ? RemarkStage.Roots : gc['remarkStage']();
	const beforeDetach = stage <= RemarkStage.Weak && (stage !== RemarkStage.None || phase === GcPhase.Atomic);
	gc['markRecord'](word, tag === ValueTag.Thread ? THREAD_RECORD_KIND : tag,
		beforeDetach ? GC_CHANGED_HEAD : GC_TRACE_HEAD);
}

// The fixture publishes the same name index and payload/tag words as BIOS.
export function writeReferenceGlobalSlot(gc: GcHeap, descriptor: number, slot: number, value: Value): void {
	const memory = gc.memory;
	const tag = valueTag(value), word = valuePayload(value);
	const values = memory.readRamRecordWord(descriptor + GlobalBankField.Values);
	memory.writeRamRecordPair(values + VALUE_MEMORY_SIZE * slot, word, tag);
	if (valueTagIsStorageReference(tag)) writeReferenceGlobalRoot(gc, tag, word);
}

export function clearReferenceGlobalBank(gc: GcHeap, descriptor: number): void {
	const memory = gc.memory;
	const base = memory.readRamRecordWord(descriptor + GlobalBankField.Values)
		- STOCK_GLOBAL_NAME_BYTES_PER_SLOT * memory.readRamRecordWord(descriptor + GlobalBankField.Capacity);
	if (base !== 0) gc.budget.releaseRecord(base, GLOBAL_NAME_BUDGET_BYTES * memory.readRamRecordWord(descriptor + GlobalBankField.Count));
	memory.writeRamRecordPair(descriptor + GlobalBankField.Values, 0, 0);
	memory.writeRamRecordWord(descriptor + GlobalBankField.Count, 0);
}

export function registerReferenceGlobalName(gc: GcHeap, descriptor: number, key: StringId, pending: Value = valueNil()): number {
	const memory = gc.memory;
	let capacity = memory.readRamRecordWord(descriptor + GlobalBankField.Capacity);
	let values = memory.readRamRecordWord(descriptor + GlobalBankField.Values);
	let base = values - STOCK_GLOBAL_NAME_BYTES_PER_SLOT * capacity;
	const prior = findStockGlobalName(memory, base, capacity, key);
	if (prior !== undefined) return prior;
	const slot = memory.readRamRecordWord(descriptor + GlobalBankField.Count);
	let oldBase = 0;
	if (slot === capacity) {
		capacity = capacity === 0 ? 8 : 2 * capacity;
		const size = (STOCK_GLOBAL_NAME_BYTES_PER_SLOT + VALUE_MEMORY_SIZE) * capacity;
		const backing = gc.budget.reserveBacking(size, GLOBAL_NAME_BUDGET_BYTES, valueString(key), pending);
		oldBase = base;
		const offset = backing & RAM_RECORD_WORD_MASK, source = oldBase & RAM_RECORD_WORD_MASK;
		const newValues = backing + STOCK_GLOBAL_NAME_BYTES_PER_SLOT * capacity;
		const oldValues = values & RAM_RECORD_WORD_MASK, newOffset = newValues & RAM_RECORD_WORD_MASK;
		const ram = memory.ramData();
		ram.fill(0, offset, offset + size);
		ram.copyWithin(offset, source, source + 4 * slot);
		ram.copyWithin(newOffset, oldValues, oldValues + VALUE_MEMORY_SIZE * slot);
		memory.invalidateRamWrite(offset, size);
		for (let i = 0; i < slot; ++i) {
			const name = memory.readRamRecordWord(backing + 4 * i);
			memory.writeRamRecordWord(backing + 4 * (capacity + stockGlobalNameBucket(memory, backing, capacity, name)), i + 1);
		}
		memory.writeRamRecordPair(descriptor + GlobalBankField.Values, newValues, capacity);
		base = backing;
		values = newValues;
	} else {
		gc.budget.admit(GLOBAL_NAME_BUDGET_BYTES, valueString(key), pending);
	}
	const bucket = stockGlobalNameBucket(memory, base, capacity, key);
	memory.writeRamRecordWord(base + 4 * slot, key);
	memory.writeRamRecordPair(values + VALUE_MEMORY_SIZE * slot, 0, 0);
	memory.writeRamRecordWord(base + 4 * (capacity + bucket), slot + 1);
	memory.writeRamRecordWord(descriptor + GlobalBankField.Count, slot + 1);
	gc.budget.replaceRecord(oldBase, 0, GLOBAL_NAME_BUDGET_BYTES);
	writeReferenceGlobalRoot(gc, ValueTag.String, key);
	return slot;
}

export function setReferenceGlobal(cpu: CPU, key: StringId, value: Value): void {
	const descriptor = CPU_FIXED_STACK_BASE + GLOBAL_BANK_OFFSET;
	const { gc } = nativeHeapReference(cpu);
	const slot = registerReferenceGlobalName(gc, descriptor, key, value);
	writeReferenceGlobalSlot(gc, descriptor, slot, value);
}

export function setReferenceSystemGlobal(cpu: CPU, key: StringId, value: Value): void {
	const descriptor = CPU_FIXED_STACK_BASE + SYSTEM_GLOBAL_BANK_OFFSET;
	const slot = findStockGlobalSlot(cpu.memory, descriptor, key);
	if (slot === undefined)
		throw new Error(`System global '${new StringPool(cpu.memory).toString(key)}' has no register slot.`);
	writeReferenceGlobalSlot(nativeHeapReference(cpu).gc, descriptor, slot, value);
}
