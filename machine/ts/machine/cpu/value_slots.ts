import type { StringId } from './string_pool';
import type { GcHeap } from './gc_heap';
import type { BuiltinFunctionId } from '../../spec/blua32/builtin';
import { luaFloatResultBits } from '../../spec/blua32/numeric';
import { ValueTag, valueTag, valuePayload, valueFromTag, type Value } from './value';
import { ValueStorage } from './value_storage';
import type { Memory } from '../memory/memory';

export type ValueWriteTarget = {
	setEncoded(index: number, tag: ValueTag, word: number): void;
	setInteger(index: number, value: number): void;
	setFloatBits(index: number, bits: number): void;
	setNil(index: number): void;
};
const empty = new ValueStorage();

export class ValueSlots implements ValueWriteTarget {
	private storage: ValueStorage | null;
	private words: Uint32Array;
	private floats: Float32Array;
	private tags: Uint8Array;
	private wordBase = 0;
	private tagBase = 0;
	private ram: Memory | null = null;
	private size: number;
	constructor(size: number) {
		this.storage = new ValueStorage(size);
		this.words = this.storage.words; this.floats = this.storage.floats; this.tags = this.storage.tags; this.size = size;
	}
	public capacity(): number { return this.size; }
	public byteLength(): number { return this.size * 5; }
	public ramOffset(): number { return this.wordBase * 4; }
	public bindRam(memory: Memory, offset: number, size: number, relocate = false): void {
		const wordBase = offset >>> 2;
		const tagBase = offset + size * 4;
		if (!relocate && this.ram === memory && this.wordBase === wordBase && this.size === size) return;
		const words = memory.ramWords, tags = memory.ramData();
		if (relocate) {
			const kept = Math.min(this.size, size);
			for (let i = 0; i < kept; ++i) { words[wordBase + i] = this.getPayload(i); tags[tagBase + i] = this.getTag(i); }
			words.fill(0, wordBase + kept, wordBase + size);
			tags.fill(0, tagBase + kept, tagBase + size);
			const watches = memory.ramWriteWatches();
			if (watches.historyEpoch() & 1) watches.consumeHistoryWrites(offset, size * 5);
		}
		this.words = words; this.tags = tags; this.floats = memory.ramFloats;
		this.storage = null; this.ram = memory; this.size = size;
		this.wordBase = wordBase; this.tagBase = tagBase;
	}
	private reportWrite(first: number, count: number): void {
		if (this.ram === null) return;
		this.ram.ramWriteWatches().recordPrivateValueWrites((this.wordBase + first) * 4, this.tagBase + first, count);
	}
	public rebind(source: ValueSlots, base: number, size: number): void {
		this.storage = null; this.ram = source.ram;
		this.words = source.words; this.floats = source.floats; this.tags = source.tags;
		this.wordBase = source.wordBase + base; this.tagBase = source.tagBase + base; this.size = size;
	}
	public unbind(): void {
		this.storage = null; this.ram = null;
		this.words = empty.words; this.floats = empty.floats; this.tags = empty.tags;
		this.wordBase = 0; this.tagBase = 0; this.size = 0;
	}
	public clear(count: number, offset = 0): void {
		if (count === 0) return;
		const tag = this.tagBase + offset;
		this.tags.fill(ValueTag.Nil, tag, tag + count);
		const watches = this.ram?.ramWriteWatches();
		if (watches && (watches.historyEpoch() & 1)) watches.consumeHistoryWrites(tag, count);
	}
	public reserveCapacity(capacity: number): void {
		if (capacity > this.size) this.resizeCapacity(Math.max(capacity, this.size * 2, 8));
	}
	public resizeCapacity(capacity: number): void {
		this.storage!.resize(capacity);
		this.words = this.storage!.words; this.floats = this.storage!.floats; this.tags = this.storage!.tags;
		this.wordBase = 0; this.tagBase = 0; this.size = capacity;
	}
	public copyTo(target: Value[], count: number): void {
		target.length = count;
		for (let i = 0; i < count; ++i) target[i] = this.get(i);
	}
	public copySlot(destination: number, source: number): void {
		this.words[this.wordBase + destination] = this.words[this.wordBase + source];
		this.tags[this.tagBase + destination] = this.tags[this.tagBase + source];
		this.reportWrite(destination, 1);
	}
	public copySlotFrom(source: ValueSlots, destination: number, first: number): void {
		this.words[this.wordBase + destination] = source.words[source.wordBase + first];
		this.tags[this.tagBase + destination] = source.tags[source.tagBase + first];
		this.reportWrite(destination, 1);
	}
	public copyRangeTo(target: ValueSlots, destination: number, first: number, count: number, padded = 0): void {
		if (count === 0) { target.clear(padded, destination); return; }
		const extent = count + padded;
		const dstWord = target.wordBase + destination, srcWord = this.wordBase + first;
		const dstTag = target.tagBase + destination, srcTag = this.tagBase + first;
		// Distinct logical windows can overlap in physical RAM.
		if (target.words === this.words) {
			target.words.copyWithin(dstWord, srcWord, srcWord + count);
			target.tags.copyWithin(dstTag, srcTag, srcTag + count);
		} else {
			for (let i = 0; i < count; ++i) {
				target.words[dstWord + i] = this.words[srcWord + i]; target.tags[dstTag + i] = this.tags[srcTag + i];
			}
		}
		if (padded !== 0) {
			target.tags.fill(ValueTag.Nil, dstTag + count, dstTag + extent);
		}
		if (target.ram) target.ram.ramWriteWatches().recordPrivateValueWrites(dstWord * 4, dstTag, count, extent);
	}
	public placeByteIntegers(bytes: Uint8Array, start: number, destination: number, count: number, padded: number): void {
		const word = this.wordBase + destination, tag = this.tagBase + destination;
		for (let i = 0; i < count; ++i) this.words[word + i] = bytes[start + i];
		this.tags.fill(ValueTag.Integer, tag, tag + count);
		if (padded) this.tags.fill(ValueTag.Nil, tag + count, tag + count + padded);
		if (this.ram) this.ram.ramWriteWatches().recordPrivateValueWrites(word * 4, tag, count, count + padded);
	}
	public copyWithin(destination: number, source: number, count: number): void {
		this.copyRangeTo(this, destination, source, count);
	}
	public getTag(index: number): ValueTag {
		return this.tags[this.tagBase + index];
	}
	public getPayload(index: number): number {
		return this.words[this.wordBase + index];
	}
	public getInteger(index: number): number { return this.getPayload(index) | 0; }
	public getFloat(index: number): number { return this.floats[this.wordBase + index]; }
	public getStringId(index: number): StringId { return this.getPayload(index); }
	public getBuiltinFunctionId(index: number): BuiltinFunctionId { return this.getPayload(index); }
	public getClosure(index: number, heap: GcHeap): number { return heap.closureRecordAddress(this.getPayload(index))!; }
	public getThread(index: number, heap: GcHeap): number { return heap.threadRecordAddress(this.getPayload(index)); }
	public isTruthy(index: number): boolean { return this.getTag(index) > ValueTag.False; }
	public get(index: number): Value { return valueFromTag(this.getTag(index), this.getPayload(index)); }
	public set(index: number, value: Value): void { this.setEncoded(index, valueTag(value), valuePayload(value)); }
	public setEncoded(index: number, tag: ValueTag, word: number): void {
		const wordIndex = this.wordBase + index, tagIndex = this.tagBase + index;
		this.words[wordIndex] = word; this.tags[tagIndex] = tag;
		this.reportWrite(index, 1);
	}
	public setPrimitive(index: number, type: ValueTag): void {
		const tag = this.tagBase + index;
		this.tags[tag] = type;
		const watches = this.ram?.ramWriteWatches();
		if (watches && (watches.historyEpoch() & 1)) watches.consumeHistoryWrites(tag, 1);
	}
	public setNil(index: number): void { this.setPrimitive(index, ValueTag.Nil); }
	public setBoolean(index: number, value: boolean): void { this.setPrimitive(index, value ? ValueTag.True : ValueTag.False); }
	public setInteger(index: number, value: number): void { this.setEncoded(index, ValueTag.Integer, value >>> 0); }
	public setFloat(index: number, value: number): void { this.setFloatBits(index, luaFloatResultBits(value)); }
	public setFloatBits(index: number, bits: number): void { this.setEncoded(index, ValueTag.Float, bits); }
	public setString(index: number, id: StringId): void { this.setEncoded(index, ValueTag.String, id); }
	public setTable(index: number, reference: number): void { this.setEncoded(index, ValueTag.Table, reference); }
	public setClosure(index: number, reference: number): void { this.setEncoded(index, ValueTag.Closure, reference); }
	public setThread(index: number, reference: number): void { this.setEncoded(index, ValueTag.Thread, reference); }
	public setBuiltinFunction(index: number, id: BuiltinFunctionId): void { this.setEncoded(index, ValueTag.BuiltinFunction, id); }
}
