// Dense host slot backing: one 8-byte Value per slot, the payload word below
// the tag word (LuaJIT's 32-bit TValue split, lj_obj.h), the same slot as the
// guest stack and table records use. Numeric typing and object-reference
// encoding belong to the value/heap owners, not storage.
export const VALUE_SLOT_BYTES = 8;
export const VALUE_SLOT_WORDS = 2;

const emptyBuffer = new ArrayBuffer(0);
const emptyWords = new Uint32Array(emptyBuffer);
const emptyFloats = new Float32Array(emptyBuffer);

export class ValueStorage {
	// Slot i: payload at words[2i], tag word at words[2i + 1]. Integer reads
	// use words[2i] | 0; floats[2i] is the same payload as a Float32.
	public words: Uint32Array = emptyWords;
	public floats: Float32Array = emptyFloats;

	constructor(capacity = 0) {
		this.resize(capacity);
	}

	public get capacity(): number { return this.words.length >>> 1; }
	public get byteLength(): number { return this.words.buffer.byteLength; }

	// Only resize creates buffers/views. Consumers rebind borrowed views after
	// growth. New slots are nil; retained slots copy unchanged.
	public resize(capacity: number): void {
		if (capacity === this.capacity) return;
		if (capacity === 0) {
			this.words = emptyWords;
			this.floats = emptyFloats;
			return;
		}
		const buffer = new ArrayBuffer(capacity * VALUE_SLOT_BYTES);
		const words = new Uint32Array(buffer);
		words.set(this.words.subarray(0, Math.min(this.capacity, capacity) * VALUE_SLOT_WORDS));
		this.words = words;
		this.floats = new Float32Array(buffer);
	}

	public clear(first: number, count: number): void {
		this.words.fill(0, first * VALUE_SLOT_WORDS, (first + count) * VALUE_SLOT_WORDS);
	}
}
