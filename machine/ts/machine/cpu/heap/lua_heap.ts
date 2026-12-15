import { type Value } from '../../../spec/blua32/value';
import { LUA_OUT_OF_MEMORY_SIGNAL } from '../errors';
import { HEAP_COLLECTION_TARGET_OFFSET, HEAP_GC_CONTROL_OFFSET, HEAP_LOGICAL_OCCUPIED_OFFSET } from './heap_allocator';
import { GC_PACE_PAY_AT, GcPhase } from './gc_heap';
import { GC_OBJECT_PREFIX } from './gc_object';
import type { CPU } from '../cpu';
import { valueNil } from '../values/value';
import { PROTECTED_CALL_BYTES } from '../frames/call_state';
import { THREAD_HEAP_BYTES, THREAD_INITIAL_VALUES, THREAD_STACK_SLOT_BYTES, ThreadField } from '../frames/thread_record';

const MIN_COLLECTION_BYTES = 1024 * 1024;
const MIN_GROWTH_BYTES = 256;
export const enum LuaAllocationRecovery { CurrentOrFresh, Fresh, Exhausted }

export class LuaHeap {
	private readonly targetAddress: number;
	private readonly occupiedAddress: number;
	private readonly gcControlAddress: number;

	public constructor(private readonly cpu: CPU) {
		const management = cpu.heapAllocator.managementOffset();
		this.targetAddress = management + HEAP_COLLECTION_TARGET_OFFSET;
		this.occupiedAddress = management + HEAP_LOGICAL_OCCUPIED_OFFSET;
		this.gcControlAddress = management + HEAP_GC_CONTROL_OFFSET;
		this.setCollectionTarget(MIN_COLLECTION_BYTES);
	}

	public collectionTarget(): number {
		return this.cpu.memory.readRamRecordWord(this.targetAddress);
	}

	public setCollectionTarget(bytes: number): void {
		this.cpu.memory.writeRamRecordWord(this.targetAddress, bytes);
	}

	public prepareAllocation(byteCount: number, reservation: number, root0: Value, root1: Value,
		root2: Value, growingThread = 0): boolean {
		const capacity = this.capacity();
		const nextBytes = this.usedBytes() + byteCount;
		if (nextBytes > capacity) return false;
		if (this.needsAssist(nextBytes, capacity, reservation)) this.cpu.gc.step(root0, root1, root2, growingThread);
		return true;
	}

	private needsAssist(nextBytes: number, capacity: number, reservation: number): boolean {
		// The phase latch exists before the BIOS creates its first string keys.
		const memory = this.cpu.memory, phase = memory.readRamRecordByte(this.gcControlAddress);
		if (phase === GcPhase.Atomic) return false;
		if (phase <= GcPhase.MarkAgain && nextBytes > this.collectionTarget()) return true;
		if (phase === GcPhase.Pause || !reservation) return false;
		const occupied = this.cpu.heapAllocator.occupiedBytes() + reservation;
		return occupied > memory.readRamRecordWord(this.gcControlAddress + GC_PACE_PAY_AT) || occupied >= capacity;
	}

	public admit(byteCount: number, reservation: number, root0: Value = valueNil(), root1: Value = valueNil(),
		root2: Value = valueNil(), growingThread = 0): LuaAllocationRecovery {
		let recovery = LuaAllocationRecovery.CurrentOrFresh;
		if (this.prepareAllocation(byteCount, reservation, root0, root1, root2, growingThread)) return recovery;
		if (byteCount > this.capacity()) throw LUA_OUT_OF_MEMORY_SIGNAL;
		do {
			recovery = this.cpu.gc.recoverAllocation(recovery, root0, root1, root2, growingThread);
		} while (this.usedBytes() + byteCount > this.capacity());
		return recovery;
	}

	private reserveRecord(bytes: number, object: boolean, backingBytes: number, backingField: number, charged: number, secondBytes: number, secondField: number): number {
		const prefix = object ? GC_OBJECT_PREFIX : 0;
		const arena = this.cpu.heapAllocator;
		const base = arena.allocate(bytes + prefix, !object);
		if (base === 0) return 0;
		const backing = backingBytes === 0 ? 0 : arena.allocate(backingBytes, true);
		if (backingBytes !== 0 && backing === 0) {
			arena.free(base);
			return 0;
		}
		const second = secondBytes === 0 ? 0 : arena.allocate(secondBytes, true);
		if (secondBytes !== 0 && second === 0) {
			if (backing !== 0) arena.free(backing);
			arena.free(base);
			return 0;
		}
		const address = base + prefix;
		if (backingField !== 0) this.cpu.memory.writeRamRecordWord(address + backingField, backing);
		if (secondField !== 0) this.cpu.memory.writeRamRecordWord(address + secondField, second);
		this.accountAllocation(charged);
		return address;
	}

	public allocateRecord(bytes: number, object: boolean, backingBytes: number, backingField: number,
		root0: Value = valueNil(), root1: Value = valueNil(), root2: Value = valueNil(), recordCharge: number | undefined = undefined,
		secondBytes = 0, secondField = 0): number {
		const charged = recordCharge ?? (bytes + backingBytes + secondBytes);
		let recovery = this.admit(charged, bytes + (object ? GC_OBJECT_PREFIX : 0) + backingBytes + secondBytes, root0, root1, root2);
		for (;;) {
			const address = this.reserveRecord(bytes, object, backingBytes, backingField, charged, secondBytes, secondField);
			if (address !== 0) return address;
			recovery = this.cpu.gc.recoverAllocation(recovery, root0, root1, root2);
		}
	}

	/** The parent already took the ordinary GC check; collect only on refusal. */
	public tryAllocateChildObject(bytes: number, charge: number): number {
		return this.usedBytes() + charge <= this.capacity() ? this.reserveRecord(bytes, true, 0, 0, charge, 0, 0) : 0;
	}

	/** Admit the owner's logical increase, then reserve backing without committing occupancy. */
	public reserveBacking(bytes: number, logicalBytes: number, root0 = valueNil(), root1 = valueNil(), root2 = valueNil(), previous = 0): number {
		let recovery = this.admit(logicalBytes, bytes, root0, root1, root2);
		for (;;) {
			const block = previous ? this.cpu.heapAllocator.resizeBacking(previous, bytes) : this.cpu.heapAllocator.allocate(bytes, true);
			if (block !== 0) return block;
			recovery = this.cpu.gc.recoverAllocation(recovery, root0, root1, root2);
		}
	}

	public allocateThreadRecord(entry: Value): number {
		const valueBytes = THREAD_INITIAL_VALUES * THREAD_STACK_SLOT_BYTES;
		const charged = THREAD_HEAP_BYTES + valueBytes;
		let recovery = this.admit(charged, charged + GC_OBJECT_PREFIX, entry);

		const arena = this.cpu.heapAllocator;
		for (;;) {
			const base = arena.allocate(THREAD_HEAP_BYTES + GC_OBJECT_PREFIX, false);
			if (base !== 0) {
				const values = arena.allocate(valueBytes, true);
				if (values !== 0) {
					const address = base + GC_OBJECT_PREFIX;
					this.cpu.gc.threads.initializeRecord(address, values, entry, this.cpu.gc.white());
					this.cpu.gc.publishObject(address);
					this.accountAllocation(charged);
					return address;
				}
				arena.free(base);
			}
			recovery = this.cpu.gc.recoverAllocation(recovery, entry);
		}
	}

	public reserveThreadProtected(address: number, capacity: number, previous: number, root: Value): number {
		let recovery = this.admit((capacity - previous) * PROTECTED_CALL_BYTES, capacity * PROTECTED_CALL_BYTES, root, valueNil(), valueNil(), address);
		for (;;) {
			const block = this.cpu.gc.threads.growProtected(address, capacity);
			if (block !== 0) return block;
			recovery = this.cpu.gc.recoverAllocation(recovery, root, valueNil(), valueNil(), address);
		}
	}

	public reserveThreadStack(address: number, valueCapacity: number, root: Value): void {
		const requested = valueCapacity * THREAD_STACK_SLOT_BYTES;
		const previous = this.cpu.memory.readRamRecordWord(address + ThreadField.StackCapacity) * THREAD_STACK_SLOT_BYTES;
		let recovery = this.admit(Math.max(0, requested - previous), requested, root, valueNil(), valueNil(), address);
		for (;;) {
			if (this.cpu.gc.threads.resizeStackBacking(address, valueCapacity)) return;
			recovery = this.cpu.gc.recoverAllocation(recovery, root, valueNil(), valueNil(), address);
		}
	}

	private accountAllocation(bytes: number): void {
		const memory = this.cpu.memory;
		memory.writeRamRecordWord(this.occupiedAddress, memory.readRamRecordWord(this.occupiedAddress) + bytes);
	}

	public releaseRecord(address: number, bytes: number): void {
		this.cpu.heapAllocator.free(address);
		const memory = this.cpu.memory;
		memory.writeRamRecordWord(this.occupiedAddress, memory.readRamRecordWord(this.occupiedAddress) - bytes);
	}

	public releaseObject(address: number, bytes: number): void {
		this.cpu.memory.writeRamRecordByte(address, 0);
		this.releaseRecord(address - GC_OBJECT_PREFIX, bytes);
	}

	public replaceRecord(oldAddress: number, oldBytes: number, newBytes: number): void {
		if (oldAddress !== 0) this.cpu.heapAllocator.free(oldAddress);
		this.resizeRecordCharge(oldBytes, newBytes);
	}

	public resizeRecordCharge(oldBytes: number, newBytes: number): void {
		if (oldBytes !== newBytes) this.accountAllocation(newBytes - oldBytes);
	}

	/** lj_gc_step: the next threshold follows the live estimate, not the floating garbage allocated during the sweep. */
	public finishCollection(liveBytes: number): void {
		// Leave half the physical headroom for marking and reclamation.
		const growth = Math.max(MIN_GROWTH_BYTES, this.cpu.heapAllocator.unoccupiedBytes() >>> 1);
		this.setCollectionTarget(Math.min(liveBytes + growth, Math.max(MIN_COLLECTION_BYTES, liveBytes * 2)));
	}

	public usedBytes(): number {
		return this.cpu.memory.readRamRecordWord(this.occupiedAddress);
	}
	public capacity(): number { return this.cpu.heapAllocator.capacityBytes(); }

}
