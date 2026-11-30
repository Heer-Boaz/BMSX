import type { Memory } from '../memory/memory';

/** COP0-selected, contiguous register window in main RAM. */
export class RegisterWords {
	private base = 0;
	private size = 0;
	constructor(private readonly memory: Memory) {}

	bind(offset: number, capacity: number): void {
		this.base = offset >>> 2;
		this.size = capacity;
	}
	capacity(): number { return this.size; }
	ramOffset(): number { return this.base * 4; }
	get words(): Uint32Array { return this.memory.ramWords; }
	readWord(index: number): number { return this.words[this.base + index]; }
	writeWord(index: number, word: number): void {
		const slot = this.base + index;
		this.words[slot] = word;
		this.memory.invalidateRamWrite(slot * 4, 4);
	}
	writeWordPair(index: number, first: number, second: number): void {
		const slot = this.base + index;
		const words = this.words;
		words[slot] = first;
		words[slot + 1] = second;
		this.memory.invalidateRamWrite(slot * 4, 8);
	}
	clear(count: number, offset: number): void {
		const slot = this.base + offset;
		this.words.fill(0, slot, slot + count);
		this.memory.invalidateRamWrite(slot * 4, count * 4);
	}
}
