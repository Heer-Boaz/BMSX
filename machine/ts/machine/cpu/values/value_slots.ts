import { ValueTag, valueTag, valuePayload, valueFromTag, type Value } from '../../../spec/blua32/value';
import type { StringId } from './string_pool';
import type { GcHeap } from '../heap/gc_heap';
import type { BuiltinFunctionId } from '../../../spec/blua32/builtin';
import { luaFloatResultBits } from '../../../spec/blua32/numeric';
import { VALUE_SLOT_BYTES, VALUE_SLOT_WORDS, ValueStorage } from './value_storage';
import type { Memory } from '../../memory/memory';

export type ValueWriteTarget = {
	setEncoded(index: number, tag: ValueTag, word: number): void;
	setInteger(index: number, value: number): void;
	setFloatBits(index: number, bits: number): void;
	setNil(index: number): void;
};
const empty = new ValueStorage();

// A borrowed logical register window: one 8-byte Value per slot (payload
// word, then tag word), the same slot layout as the C++ ValueSpan. Guest
// stacks are private heap storage in guest RAM.
export class ValueSlots implements ValueWriteTarget {
	private storage: ValueStorage | null;
	private words: Uint32Array;
	private floats: Float32Array;
	// Word index of slot 0's payload in `words`.
	private base = 0;
	private ram: Memory | null = null;
	private size: number;
	constructor(size: number) {
		this.storage = new ValueStorage(size);
		this.words = this.storage.words; this.floats = this.storage.floats; this.size = size;
	}
	public capacity(): number { return this.size; }
	/** The same slots with another extent (C++ BasicValueSpan::setSize). */
	public setSize(size: number): void { this.size = size; }
	public byteLength(): number { return this.size * VALUE_SLOT_BYTES; }
	public ramOffset(): number { return this.base * 4; }
	public bindRam(memory: Memory, offset: number, size: number, relocate = false): void {
		const base = offset >>> 2;
		if (!relocate && this.ram === memory && this.base === base && this.size === size) return;
		const words = memory.ramWords;
		if (relocate) {
			const kept = Math.min(this.size, size) * VALUE_SLOT_WORDS;
			if (this.words === words) words.copyWithin(base, this.base, this.base + kept);
			else words.set(this.words.subarray(this.base, this.base + kept), base);
			words.fill(0, base + kept, base + size * VALUE_SLOT_WORDS);
			const watches = memory.ramWriteWatches();
			if (watches.historyEpoch() & 1) watches.consumeHistoryWrites(offset, size * VALUE_SLOT_BYTES);
		}
		this.words = words; this.floats = memory.ramFloats;
		this.storage = null; this.ram = memory; this.size = size; this.base = base;
	}
	private reportWrite(first: number, count: number): void {
		if (this.ram === null) return;
		const watches = this.ram.ramWriteWatches();
		if (watches.historyEpoch() & 1) watches.consumeHistoryWrites((this.base + first * VALUE_SLOT_WORDS) * 4, count * VALUE_SLOT_BYTES);
	}
	private reportSlotWrite(index: number): void {
		if (this.ram !== null) this.ram.ramWriteWatches().recordPrivateValueWrite((this.base + index * VALUE_SLOT_WORDS) * 4);
	}
	public rebind(source: ValueSlots, base: number, size: number): void {
		this.storage = null; this.ram = source.ram;
		this.words = source.words; this.floats = source.floats;
		this.rebase(source, base, size);
	}
	/** Slide within the same backing stack without rebinding its memory. */
	public rebase(stack: ValueSlots, base: number, size: number): void {
		this.base = stack.base + base * VALUE_SLOT_WORDS; this.size = size;
	}
	public unbind(): void {
		this.storage = null; this.ram = null;
		this.words = empty.words; this.floats = empty.floats;
		this.base = 0; this.size = 0;
	}
	public clear(count: number, offset = 0): void {
		if (count === 0) return;
		const first = this.base + offset * VALUE_SLOT_WORDS;
		this.words.fill(0, first, first + count * VALUE_SLOT_WORDS);
		this.reportWrite(offset, count);
	}
	public reserveCapacity(capacity: number): void {
		if (capacity > this.size) this.resizeCapacity(Math.max(capacity, this.size * 2, 8));
	}
	public resizeCapacity(capacity: number): void {
		this.storage!.resize(capacity);
		this.words = this.storage!.words; this.floats = this.storage!.floats;
		this.base = 0; this.size = capacity;
	}
	public copyTo(target: Value[], count: number): void {
		target.length = count;
		for (let i = 0; i < count; ++i) target[i] = this.get(i);
	}
	public copySlot(destination: number, source: number): void {
		const to = this.base + destination * VALUE_SLOT_WORDS, from = this.base + source * VALUE_SLOT_WORDS;
		this.words[to] = this.words[from]; this.words[to + 1] = this.words[from + 1];
		this.reportSlotWrite(destination);
	}
	public copySlotFrom(source: ValueSlots, destination: number, first: number): void {
		const to = this.base + destination * VALUE_SLOT_WORDS, from = source.base + first * VALUE_SLOT_WORDS;
		this.words[to] = source.words[from]; this.words[to + 1] = source.words[from + 1];
		this.reportSlotWrite(destination);
	}
	public copyRangeTo(target: ValueSlots, destination: number, first: number, count: number, padded = 0): void {
		const to = target.base + destination * VALUE_SLOT_WORDS, from = this.base + first * VALUE_SLOT_WORDS;
		const copied = count * VALUE_SLOT_WORDS;
		// Distinct logical windows can overlap in physical RAM.
		if (count !== 0) {
			if (target.words === this.words) target.words.copyWithin(to, from, from + copied);
			else target.words.set(this.words.subarray(from, from + copied), to);
		}
		if (padded !== 0) target.words.fill(0, to + copied, to + copied + padded * VALUE_SLOT_WORDS);
		target.reportWrite(destination, count + padded);
	}
	public placeByteIntegers(bytes: Uint8Array, start: number, destination: number, count: number, padded: number): void {
		const to = this.base + destination * VALUE_SLOT_WORDS;
		for (let i = 0; i < count; ++i) {
			this.words[to + i * VALUE_SLOT_WORDS] = bytes[start + i];
			this.words[to + i * VALUE_SLOT_WORDS + 1] = ValueTag.Integer;
		}
		if (padded) this.words.fill(0, to + count * VALUE_SLOT_WORDS, to + (count + padded) * VALUE_SLOT_WORDS);
		this.reportWrite(destination, count + padded);
	}
	public copyWithin(destination: number, source: number, count: number): void {
		this.copyRangeTo(this, destination, source, count);
	}
	public getTag(index: number): ValueTag {
		return this.words[this.base + index * VALUE_SLOT_WORDS + 1];
	}
	public getPayload(index: number): number {
		return this.words[this.base + index * VALUE_SLOT_WORDS];
	}
	public getInteger(index: number): number { return this.getPayload(index) | 0; }
	public getFloat(index: number): number { return this.floats[this.base + index * VALUE_SLOT_WORDS]; }
	public getStringId(index: number): StringId { return this.getPayload(index); }
	public getBuiltinFunctionId(index: number): BuiltinFunctionId { return this.getPayload(index); }
	public getClosure(index: number): number { return this.getPayload(index); }
	public getThread(index: number, heap: GcHeap): number { return heap.threadRecordAddress(this.getPayload(index)); }
	public isTruthy(index: number): boolean { return this.getTag(index) > ValueTag.False; }
	public get(index: number): Value { return valueFromTag(this.getTag(index), this.getPayload(index)); }
	public set(index: number, value: Value): void { this.setEncoded(index, valueTag(value), valuePayload(value)); }
	public setEncoded(index: number, tag: ValueTag, word: number): void {
		const slot = this.base + index * VALUE_SLOT_WORDS;
		this.words[slot] = word; this.words[slot + 1] = tag;
		this.reportSlotWrite(index);
	}
	// A primitive (nil, boolean) has no payload: the whole slot is written.
	public setPrimitive(index: number, type: ValueTag): void {
		this.setEncoded(index, type, 0);
	}
	public setNil(index: number): void { this.setPrimitive(index, ValueTag.Nil); }
	public setBoolean(index: number, value: boolean): void { this.setPrimitive(index, value ? ValueTag.True : ValueTag.False); }
	public setInteger(index: number, value: number): void { this.setEncoded(index, ValueTag.Integer, value >>> 0); }
	public setFloat(index: number, value: number): void { this.setFloatBits(index, luaFloatResultBits(value)); }
	public setFloatBits(index: number, bits: number): void { this.setEncoded(index, ValueTag.Float, bits); }
	public setString(index: number, id: StringId): void { this.setEncoded(index, ValueTag.String, id); }
	public setTable(index: number, reference: number): void { this.setEncoded(index, ValueTag.Table, reference); }
	public setClosure(index: number, reference: number): void { this.setEncoded(index, ValueTag.Closure, reference); }
	public setRomFunction(index: number, record: number): void { this.setEncoded(index, ValueTag.RomFunction, record); }
	public setThread(index: number, reference: number): void { this.setEncoded(index, ValueTag.Thread, reference); }
	public setBuiltinFunction(index: number, id: BuiltinFunctionId): void { this.setEncoded(index, ValueTag.BuiltinFunction, id); }
}
