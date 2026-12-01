import { readLE32 } from '../../../machine/ts/common/endian';
import type { Memory, MemoryByteView } from '../../../machine/ts/machine/memory/memory';
import { CART_ROM_BASE, RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';

/** Side-effect-free observation reads only the requested metadata words.
 * The backing owner remains ROM media or a live resident code allocation. */
export class StockMetadata {
	private readonly view: MemoryByteView;
	public constructor(private readonly memory: Memory) {
		this.view = { bytes: memory.ramData(), byteOffset: 0, byteLength: 0 };
	}
	public word(address: number): number {
		if (address >= RAM_BASE && address < CART_ROM_BASE) return this.memory.readRamRecordWord(address);
		const raw = address & 0x3fffffff;
		if (!this.memory.bindRomByteView(raw, 4, address >>> 31, this.view))
			throw new Error('Metadata word is outside its live owner.');
		return readLE32(this.view.bytes, this.view.byteOffset);
	}
	/** Stored references are raw mapped addresses. Only cart-local words inherit a socket. */
	public reference(owner: number, address: number): number {
		const stored = this.word(address);
		return stored < CART_ROM_BASE ? stored : (stored | (owner & 0xc0000000)) >>> 0;
	}
}
