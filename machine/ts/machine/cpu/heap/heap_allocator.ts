import { HEAP_PAGE_SIZE, RAM_BASE, RUNTIME_MANAGEMENT_SIZE } from '../../../spec/bmsx/memory_map';
import { HASH_NODE_LINK } from '../../../spec/blua32/table_format';
import type { DlmallocArena } from '../../memory/dlmalloc_wasm';
import type { Memory } from '../../memory/memory';

// RAM management ranges owned by the runtime, independent of allocator bins.
export const HEAP_STRING_METADATA_OFFSET = 0x300;
export const HEAP_COLLECTION_TARGET_OFFSET = 0x340;
export const HEAP_GC_CONTROL_OFFSET = 0x344;
// lj_obj.h g->nilnode: the one node of every table without a hash part.
export const HEAP_NIL_NODE_OFFSET = 0x398;
export const HEAP_LOGICAL_OCCUPIED_OFFSET = 0x3f0;

const PAGE_MASK = HEAP_PAGE_SIZE - 1;

export class HeapAllocator {
	private readonly management: number;
	private readonly arena: DlmallocArena;

	public constructor(private readonly memory: Memory) {
		this.management = (memory.ramByteCount() & ~PAGE_MASK) - RUNTIME_MANAGEMENT_SIZE;
		this.arena = memory.bindDlmalloc(this.management + 0x400);
		this.reset(RAM_BASE);
	}

	public managementOffset(): number { return this.management; }
	private floorOffset(address: number): number {
		const offset = Math.min(Math.max(address, RAM_BASE) - RAM_BASE, this.management);
		return (offset + PAGE_MASK) & ~PAGE_MASK;
	}

	public reset(floorAddress: number): void {
		this.memory.ramData().fill(0, this.management, this.management + RUNTIME_MANAGEMENT_SIZE);
		this.memory.ramWords[(this.management + HEAP_NIL_NODE_OFFSET + HASH_NODE_LINK) >>> 2] = -1;
		this.memory.invalidateRamWrite(this.management, RUNTIME_MANAGEMENT_SIZE);
		const floor = this.floorOffset(floorAddress);
		this.arena.reset(floor, this.management);
		this.memory.setRamBusEnd(RAM_BASE + floor);
	}

	public setFloor(floorAddress: number): boolean {
		const floor = this.floorOffset(floorAddress);
		if (this.arena.setFloor(floor) === 0) return false;
		this.memory.setRamBusEnd(RAM_BASE + floor);
		return true;
	}

	public floorAddress(): number { return this.memory.ramBusEnd(); }
	public capacityBytes(): number { return RAM_BASE + this.management - this.floorAddress(); }
	public occupiedBytes(): number { return this.arena.occupiedBytes(); }
	public unoccupiedBytes(): number { return this.capacityBytes() - this.occupiedBytes(); }
	public allocationBytes(address: number): number { return this.arena.allocationBytes(address - RAM_BASE); }
	public issuedObjectStart(offset: number): boolean { return this.arena.isObject(offset) !== 0; }

	public allocate(byteCount: number, owned: boolean): number {
		const offset = this.arena.allocate(byteCount, +!owned);
		return offset !== 0 ? RAM_BASE + offset : 0;
	}

	public free(address: number): void { this.arena.free(address - RAM_BASE); }
	public resizeBacking(address: number, bytes: number): number {
		const offset = this.arena.resizeBacking(address - RAM_BASE, bytes);
		return offset !== 0 ? RAM_BASE + offset : 0;
	}
	public shrinkInPlace(address: number, retainedBytes: number): void {
		this.arena.shrink(address - RAM_BASE, retainedBytes);
	}
}
