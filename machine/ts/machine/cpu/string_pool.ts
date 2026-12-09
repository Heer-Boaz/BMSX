import { byteStringFromBytes, byteStringToText, writeByteString } from '../../common/byte_string';
import { readLE32 } from '../../common/endian';
import { hashBytes, hashText } from '../../common/hash';
import type { ExecutionDomainId } from '../../spec/blua32/execution_domain';
import {
	BLUA32_STRING_HASH_OFFSET, BLUA32_STRING_LENGTH_OFFSET, BLUA32_STRING_NEXT_OFFSET,
	BLUA32_STRING_RECORD_ALIGNMENT, BLUA32_STRING_RECORD_HEADER_SIZE,
	BLUA32_STRING_RECORD_KIND, BLUA32_STRING_RECORD_ROM_FLAG,
} from '../../spec/blua32/image_format';
import { CART_ROM_BASE, CART_ROM_SIZE, HEAP_PAGE_SIZE, MAIN_RAM_SIZE, RAM_BASE } from '../../spec/bmsx/memory_map';
import type { Memory, MemoryByteView } from '../memory/memory';
import { HEAP_STRING_METADATA_OFFSET, type HeapAllocator } from './heap_allocator';
import type { ValueSlots } from './value_slots';
import type { LuaHeap } from './lua_heap';
import { scanNumeral } from './numeral';
import { type Value, valueNil, valueString } from './value';

export type StringId = number;
export const STRING_GC_EPOCH_MASK = 1;

const BUCKETS = 0x00, CAPACITY = 0x04, USED = 0x08, EPOCH = 0x0c, SWEEP = 0x10;
const FIRST_CART = 0x14, ROM_TABLES = 0x18;
const SWEEP_LINK = 0x30, SWEEP_LEFT = 0x34, REHASH_BASE = 0x38, REHASH_READY = 0x3c;
const SWEEP_REHASH = 0x80000000;
const SWEEP_SHRINK = 0xc0000000;
const INITIAL_BUCKETS = 16;
const MIN_SHRINK_BUCKETS = 2 * HEAP_PAGE_SIZE / 4;
const INTERN_REHASH_WORK = 64;
const MAX_RAM_RECORDS = MAIN_RAM_SIZE / BLUA32_STRING_RECORD_HEADER_SIZE;
const RAM_BUCKET_EXTENT_MASK = 2 * MAX_RAM_RECORDS - 1;
const RAM_BUCKET_REHASH = 0x80000000;
const RAM_BUCKET_SHRINK = 0x40000000;
const SLOT_BIT = 0x80000000;

export function isRamStringId(address: StringId): boolean { return address >= RAM_BASE && address < CART_ROM_BASE; }
function storageOffset(address: number): number {
	if (address < RAM_BASE) return address;
	if (address < CART_ROM_BASE) return address - RAM_BASE;
	return (address & (SLOT_BIT - 1)) - CART_ROM_BASE;
}
function romStringId(address: number, cartridgeSlot: number): number {
	return address >= CART_ROM_BASE ? (address | (cartridgeSlot << 31)) >>> 0 : address;
}

type InternSource = string | Uint8Array;

function matchesBytes(candidate: Uint8Array, start: number, source: InternSource, offset: number, length: number): boolean {
	if (typeof source === 'string') {
		for (let i = 0; i < length; ++i) if (candidate[start + i] !== source.charCodeAt(i)) return false;
	} else {
		for (let i = 0; i < length; ++i) if (candidate[start + i] !== source[offset + i]) return false;
	}
	return true;
}

// All persistent interning and collection state is in the raw machine RAM.
export class StringPool {
	private readonly localRoots: StringId[] = [];
	private readonly localRootBases: number[] = [];
	private readonly metadataOffset: number;
	private readonly romView: MemoryByteView;
	private markWork = 0;

	public constructor(private readonly heap: LuaHeap, private readonly memory: Memory, private readonly arena: HeapAllocator) {
		this.metadataOffset = arena.managementOffset() + HEAP_STRING_METADATA_OFFSET;
		this.romView = { bytes: memory.systemRomStorage().bytes, byteOffset: 0, byteLength: 0 };
	}

	private metadata(field: number): number { return this.memory.readRamRecordWord(this.metadataOffset + field); }
	private writeMetadata(field: number, word: number): void { this.memory.writeRamRecordWord(this.metadataOffset + field, word); }
	private storage(address: number): Uint8Array {
		if (address < RAM_BASE) return this.memory.systemRomStorage().bytes;
		if (address < CART_ROM_BASE) return this.memory.ramData();
		return this.memory.cartridgeController.romStorage(address >>> 31)!.bytes;
	}
	private readWord(base: number, displacement = 0): number {
		if (isRamStringId(base)) return this.memory.readRamRecordWord(base + displacement);
		return readLE32(this.storage(base), storageOffset(base) + displacement);
	}

	public byteLength(id: StringId): number {
		return this.readWord(id, BLUA32_STRING_LENGTH_OFFSET);
	}
	public byteAt(id: StringId, index: number): number {
		return this.storage(id)[storageOffset(id) + BLUA32_STRING_RECORD_HEADER_SIZE + index];
	}

	/** The record's bytes, valid while no string is released. */
	public bindView(id: StringId, out: MemoryByteView): void {
		out.bytes = this.storage(id);
		out.byteOffset = storageOffset(id) + BLUA32_STRING_RECORD_HEADER_SIZE;
		out.byteLength = this.byteLength(id);
	}

	public bytes(id: StringId, length = this.byteLength(id)): string {
		return byteStringFromBytes(this.storage(id), storageOffset(id) + BLUA32_STRING_RECORD_HEADER_SIZE, length);
	}
	public number(id: StringId, length = this.byteLength(id)): Value {
		const start = storageOffset(id) + BLUA32_STRING_RECORD_HEADER_SIZE;
		return scanNumeral(this.storage(id), start, start + length);
	}
	public toString(id: StringId): string { return byteStringToText(this.bytes(id)); }

	public compare(left: StringId, right: StringId): number {
		if (left === right) return 0;
		const ln = this.byteLength(left), rn = this.byteLength(right), count = Math.min(ln, rn);
		const a = this.storage(left), b = this.storage(right);
		const ai = storageOffset(left) + BLUA32_STRING_RECORD_HEADER_SIZE;
		const bi = storageOffset(right) + BLUA32_STRING_RECORD_HEADER_SIZE;
		for (let i = 0; i < count; ++i) {
			const delta = a[ai + i] - b[bi + i];
			if (delta !== 0) return delta;
		}
		return ln - rn;
	}

	public clearRomTables(): void {
		this.writeMetadata(FIRST_CART, 0);
		for (let field = ROM_TABLES; field < ROM_TABLES + 24; field += 4) this.writeMetadata(field, 0);
	}
	public activateRomTable(domain: ExecutionDomainId, address: number, count: number): void {
		const cartridgeSlot = domain === 1 ? 1 : 0;
		if ((address & 3) !== 0 || count === 0 || (count & (count - 1)) !== 0
			|| count > CART_ROM_SIZE / 4 || !this.memory.bindRomByteView(address, 4 * count, cartridgeSlot, this.romView)) {
			throw new Error('BLua32 String bucket table is invalid.');
		}
		const index = domain + 1;
		this.writeMetadata(ROM_TABLES + 8 * index, romStringId(address, cartridgeSlot));
		this.writeMetadata(ROM_TABLES + 8 * index + 4, count);
		if (index !== 0 && this.metadata(FIRST_CART) === 0) this.writeMetadata(FIRST_CART, index);
	}

	private bindRomStringHeader(address: number, cartridgeSlot: number): void {
		const view = this.romView;
		if ((address & (BLUA32_STRING_RECORD_ALIGNMENT - 1)) !== 0
			|| !this.memory.bindRomByteView(address, BLUA32_STRING_RECORD_HEADER_SIZE, cartridgeSlot, view)
			|| readLE32(view.bytes, view.byteOffset) !== (BLUA32_STRING_RECORD_KIND | BLUA32_STRING_RECORD_ROM_FLAG)) {
			throw new Error('BLua32 ROM String header is invalid.');
		}
	}

	private bindRomStringBytes(address: number, cartridgeSlot: number, length: number): void {
		const view = this.romView;
		if (length > CART_ROM_SIZE - BLUA32_STRING_RECORD_HEADER_SIZE
			|| (length !== 0 && !this.memory.bindRomByteView(address, BLUA32_STRING_RECORD_HEADER_SIZE + length, cartridgeSlot, view))) {
			throw new Error('BLua32 ROM String is truncated.');
		}
		view.byteOffset += BLUA32_STRING_RECORD_HEADER_SIZE;
		view.byteLength = length;
	}

	private lookupRamChain(bucket: number, hash: number, source: InternSource, offset: number, length: number): number {
		const memory = this.memory;
		const ram = memory.ramData();
		let record = memory.readRamRecordWord(bucket);
		while (record !== 0) {
			if (memory.readRamRecordWord(record + BLUA32_STRING_HASH_OFFSET) === hash
				&& memory.readRamRecordWord(record + BLUA32_STRING_LENGTH_OFFSET) === length) {
				const start = record - RAM_BASE + BLUA32_STRING_RECORD_HEADER_SIZE;
				if (matchesBytes(ram, start, source, offset, length)) return record;
			}
			record = memory.readRamRecordWord(record + BLUA32_STRING_NEXT_OFFSET);
		}
		return 0;
	}

	private lookupRam(hash: number, source: InternSource, offset: number, length: number): number {
		const control = this.metadata(CAPACITY), count = control & RAM_BUCKET_EXTENT_MASK;
		if (count === 0) return 0;
		const index = hash & (count - 1);
		if ((control & (RAM_BUCKET_REHASH | RAM_BUCKET_SHRINK)) !== 0) {
			const ready = this.metadata(REHASH_READY);
			if ((control & RAM_BUCKET_REHASH) !== 0) {
				if (index < ready) {
					const bucket = this.metadata(REHASH_BASE) + 4 * (hash & (2 * count - 1));
					const found = this.lookupRamChain(bucket, hash, source, offset, length);
					if (found !== 0) return found;
					if (index + 1 < ready) return 0;
				}
			} else {
				const lower = index - (count >>> 1);
				if (lower >= 0 && lower <= ready) {
					const base = this.metadata(BUCKETS);
					const found = this.lookupRamChain(base + 4 * lower, hash, source, offset, length);
					if (found !== 0 || lower < ready) return found;
					return this.lookupRamChain(base + 4 * index, hash, source, offset, length);
				}
			}
		}
		return this.lookupRamChain(this.metadata(BUCKETS) + 4 * index, hash, source, offset, length);
	}

	// `self` is a record of this directory known to hold the bytes: reaching it
	// ends the walk without reading it. An earlier record with the same bytes still wins.
	private lookupRom(directory: number, hash: number, source: InternSource, offset: number, length: number, self = 0): number {
		const table = ROM_TABLES + 8 * directory;
		const count = this.metadata(table + 4);
		if (count === 0) return 0;
		let record = this.readWord(this.metadata(table), (hash & (count - 1)) * 4);
		if (record === 0) return 0;
		// Every absolute cartridge reference uses the directory owner's socket.
		const cartridgeSlot = directory === 2 ? 1 : 0;
		const cart = this.memory.cartridgeController.romStorage(cartridgeSlot);
		const available = this.memory.systemRomStorage().bytes.length + (cart === null ? 0 : cart.bytes.length);
		let remaining = (available / BLUA32_STRING_RECORD_HEADER_SIZE) >>> 0;
		while (record !== 0) {
			if (remaining-- === 0) throw new Error('BLua32 ROM String chain is invalid.');
			if (record === self) return romStringId(record, cartridgeSlot);
			this.bindRomStringHeader(record, cartridgeSlot);
			const { bytes, byteOffset } = this.romView;
			if (readLE32(bytes, byteOffset + BLUA32_STRING_HASH_OFFSET) === hash
				&& readLE32(bytes, byteOffset + BLUA32_STRING_LENGTH_OFFSET) === length) {
				this.bindRomStringBytes(record, cartridgeSlot, length);
				if (matchesBytes(this.romView.bytes, this.romView.byteOffset, source, offset, length)) {
					return romStringId(record, cartridgeSlot);
				}
			}
			record = readLE32(bytes, byteOffset + BLUA32_STRING_NEXT_OFFSET);
		}
		return 0;
	}

	private lookup(hash: number, source: InternSource, offset: number, length: number): number {
		let match = this.lookupRam(hash, source, offset, length);
		if (match !== 0) return match;
		match = this.lookupRom(0, hash, source, offset, length);
		if (match !== 0) return match;
		const first = this.metadata(FIRST_CART);
		if (first === 0) return 0;
		match = this.lookupRom(first, hash, source, offset, length);
		if (match !== 0) return match;
		return this.lookupRom(3 - first, hash, source, offset, length);
	}

	// A ROM string record's identity. Resolving retains it while the image is
	// installed; a restore finds the identity that the saved state already holds.
	public resolveImageRecord(domain: ExecutionDomainId, address: number): StringId {
		return this.retain(this.findImageRecord(domain, address));
	}

	public findImageRecord(domain: ExecutionDomainId, address: number): StringId {
		const cartridgeSlot = domain === 1 ? 1 : 0;
		this.bindRomStringHeader(address, cartridgeSlot);
		const { bytes, byteOffset } = this.romView;
		const hash = readLE32(bytes, byteOffset + BLUA32_STRING_HASH_OFFSET);
		const length = readLE32(bytes, byteOffset + BLUA32_STRING_LENGTH_OFFSET);
		this.bindRomStringBytes(address, cartridgeSlot, length);
		const { bytes: source, byteOffset: offset } = this.romView;
		// The identity is lookup()'s first match (RAM, system ROM, first cart,
		// other cart). The record lies in its own directory, so the search ends
		// there: later pools are never consulted, and the own chain stops at the
		// record instead of comparing its bytes with themselves.
		let match = this.lookupRam(hash, source, offset, length);
		if (match !== 0) return match;
		const own = domain + 1, first = this.metadata(FIRST_CART);
		for (let step = 0; step < 3; step += 1) {
			const directory = step === 0 ? 0 : step === 1 ? first : 3 - first;
			match = this.lookupRom(directory, hash, source, offset, length, directory === own ? address : 0);
			if (match !== 0) return match;
			if (directory === own) break;
		}
		throw new Error('BLua32 ROM String is missing from its bucket.');
	}

	public find(value: string): StringId | undefined {
		const id = this.lookup(hashText(value), value, 0, value.length);
		return id === 0 ? undefined : id;
	}

	// Managed image replacement cannot change a previously exposed ROM identity.
	public shadowsResidentRomString(domain: ExecutionDomainId, value: string): boolean {
		const id = this.find(value);
		if (id === undefined || id < CART_ROM_BASE) return false;
		return domain === -1 || (domain + 1 === this.metadata(FIRST_CART) && (id >>> 31) !== domain);
	}

	private rehashStep(oldCount: number, nextBase: number, allowance: number): number {
		const oldBase = this.metadata(BUCKETS), count = 2 * oldCount;
		let ready = this.metadata(REHASH_READY), work = 0;
		const memory = this.memory;
		// Only the last prepared pair can still have records in its old bucket.
		while (work < allowance) {
			if (ready !== 0) {
				const head = oldBase + 4 * (ready - 1);
				const record = memory.readRamRecordWord(head);
				if (record !== 0) {
					const link = record + BLUA32_STRING_NEXT_OFFSET;
					const hash = memory.readRamRecordWord(record + BLUA32_STRING_HASH_OFFSET);
					const bucket = nextBase + 4 * (hash & (count - 1));
					memory.writeRamRecordWord(head, memory.readRamRecordWord(link));
					memory.writeRamRecordWord(link, memory.readRamRecordWord(bucket));
					memory.writeRamRecordWord(bucket, record);
					++work;
					continue;
				}
			}
			if (ready === oldCount) {
				this.writeMetadata(BUCKETS, nextBase);
				this.writeMetadata(CAPACITY, count);
				memory.writeRamRecordPair(this.metadataOffset + REHASH_BASE, 0, 0);
				this.heap.replaceRecord(oldBase, 0, 0);
				return work;
			}
			memory.writeRamRecordWord(nextBase + 4 * ready, 0);
			memory.writeRamRecordWord(nextBase + 4 * (ready + oldCount), 0);
			++ready;
			++work;
		}
		this.writeMetadata(REHASH_READY, ready);
		return work;
	}

	private shrinkStep(count: number, allowance: number): number {
		const base = this.metadata(BUCKETS), half = count >>> 1;
		const memory = this.memory, start = this.metadata(REHASH_READY);
		let ready = start, work = 0;
		// Only the current upper bucket may have live links in both halves.
		while (work < allowance && ready < half) {
			const upper = base + 4 * (half + ready);
			const record = memory.readRamRecordWord(upper);
			if (record !== 0) {
				const link = record + BLUA32_STRING_NEXT_OFFSET, lower = base + 4 * ready;
				memory.writeRamRecordWord(upper, memory.readRamRecordWord(link));
				memory.writeRamRecordWord(link, memory.readRamRecordWord(lower));
				memory.writeRamRecordWord(lower, record);
			} else ++ready;
			++work;
		}
		if (work === allowance) {
			if (ready !== start) this.writeMetadata(REHASH_READY, ready);
			return work;
		}
		this.arena.shrinkBacking(base, 4 * half);
		this.writeMetadata(CAPACITY, half);
		this.writeMetadata(REHASH_READY, 0);
		this.writeMetadata(SWEEP, 0);
		return work + 1;
	}

	public intern(value: string): StringId {
		return this.internSource(hashText(value), value, 0, value.length);
	}

	public copyBytes(id: StringId, first: number, count: number, target: Uint8Array, offset: number): void {
		const source = this.storage(id), start = storageOffset(id) + BLUA32_STRING_RECORD_HEADER_SIZE + first;
		for (let i = 0; i < count; ++i) target[offset + i] = source[start + i];
	}

	public placeByteIntegers(id: StringId, first: number, target: ValueSlots, destination: number, count: number, padded: number): void {
		target.placeByteIntegers(this.storage(id), storageOffset(id) + BLUA32_STRING_RECORD_HEADER_SIZE + first, destination, count, padded);
	}

	public internBytes({ bytes, byteOffset, byteLength }: MemoryByteView): StringId {
		return this.internSource(hashBytes(bytes, byteOffset, byteLength), bytes, byteOffset, byteLength);
	}

	public internSlice(id: StringId, first: number, count: number): StringId {
		const source = this.storage(id), start = storageOffset(id) + BLUA32_STRING_RECORD_HEADER_SIZE + first;
		return this.internSource(hashBytes(source, start, count), source, start, count, id);
	}

	// On success the intern table consumes this header-prefixed backing, even
	// when there is already an equal string in ROM or RAM.
	public internBuffer(record: number, length: number, capacity: number, owner: Value): StringId {
		const ram = this.memory.ramData(), start = storageOffset(record) + BLUA32_STRING_RECORD_HEADER_SIZE;
		const hash = hashBytes(ram, start, length), match = this.lookup(hash, ram, start, length);
		if (match) {
			this.heap.releaseRecord(record, capacity);
			return this.retain(match);
		}
		this.prepareInsert(owner);
		const size = BLUA32_STRING_RECORD_HEADER_SIZE + length;
		if (size !== capacity) {
			this.arena.shrinkBacking(record, size);
			this.heap.resizeRecordCharge(capacity, size);
		}
		return this.publish(record, hash, length);
	}

	private prepareInsert(root: Value): void {
		const control = this.metadata(CAPACITY), count = control & RAM_BUCKET_EXTENT_MASK;
		const memory = this.memory;
		if (count === 0) {
			const base = this.heap.reserveBacking(4 * INITIAL_BUCKETS, 0, root);
			const offset = storageOffset(base);
			memory.ramData().fill(0, offset, offset + 4 * INITIAL_BUCKETS);
			memory.invalidateRamWrite(offset, 4 * INITIAL_BUCKETS);
			memory.writeRamRecordPair(this.metadataOffset + BUCKETS, base, INITIAL_BUCKETS);
		} else if (!this.sweeping()) {
			if ((control & RAM_BUCKET_REHASH) !== 0) {
				this.rehashStep(count, this.metadata(REHASH_BASE), INTERN_REHASH_WORK);
			} else if (this.metadata(USED) >= count) {
				// Directory growth is optional. It must not collect and resize the
				// published directory underneath this growth decision.
				const nextBase = this.arena.allocate(8 * count, true);
				if (nextBase !== 0) {
					this.writeMetadata(REHASH_BASE, nextBase);
					this.writeMetadata(CAPACITY, count | RAM_BUCKET_REHASH);
					this.rehashStep(count, nextBase, INTERN_REHASH_WORK);
				}
			}
		}
	}

	private internSource(hash: number, source: InternSource, start: number, length: number, sourceId: StringId = 0): StringId {
		const existing = this.lookup(hash, source, start, length);
		if (existing !== 0) return this.retain(existing);
		// Preserve the borrowed bytes in the active sweep epoch and in any
		// new collection triggered by bucket or record admission.
		let root = valueNil();
		if (sourceId !== 0) {
			this.mark(sourceId);
			root = valueString(sourceId);
		}
		this.prepareInsert(root);
		const memory = this.memory;
		// An unrepresentable length requests the full bank and fails fixed admission.
		const id = this.heap.allocateRecord(BLUA32_STRING_RECORD_HEADER_SIZE + Math.min(length, MAIN_RAM_SIZE), false, 0, 0, root);
		if (length !== 0) {
			const offset = storageOffset(id) + BLUA32_STRING_RECORD_HEADER_SIZE;
			const ram = memory.ramData();
			if (typeof source === 'string') writeByteString(ram, offset, source);
			else if (source === ram) {
				ram.copyWithin(offset, start, start + length);
			} else {
				ram.set(start === 0 && length === source.length ? source : source.subarray(start, start + length), offset);
			}
			memory.invalidateRamWrite(offset, length);
		}
		return this.publish(id, hash, length);
	}

	private publish(id: StringId, hash: number, length: number): StringId {
		const memory = this.memory;
		const currentControl = this.metadata(CAPACITY), current = currentControl & RAM_BUCKET_EXTENT_MASK;
		let index = hash & (current - 1), base = this.metadata(BUCKETS);
		if ((currentControl & (RAM_BUCKET_REHASH | RAM_BUCKET_SHRINK)) !== 0) {
			const ready = this.metadata(REHASH_READY);
			if ((currentControl & RAM_BUCKET_REHASH) !== 0) {
				if (index < ready) {
					index = hash & (2 * current - 1);
					base = this.metadata(REHASH_BASE);
				}
			} else {
				const lower = index - (current >>> 1);
				if (lower >= 0 && lower <= ready) index = lower;
			}
		}
		const bucket = base + 4 * index;
		memory.writeRamRecordWord(id, BLUA32_STRING_RECORD_KIND | ((this.metadata(EPOCH) & STRING_GC_EPOCH_MASK) << 8));
		memory.writeRamRecordWord(id + BLUA32_STRING_HASH_OFFSET, hash);
		memory.writeRamRecordWord(id + BLUA32_STRING_LENGTH_OFFSET, length);
		memory.writeRamRecordWord(id + BLUA32_STRING_NEXT_OFFSET, memory.readRamRecordWord(bucket));
		memory.writeRamRecordWord(bucket, id);
		this.writeMetadata(USED, this.metadata(USED) + 1);
		return this.retain(id);
	}

	private mark(id: StringId): number {
		if (!isRamStringId(id)) return 0;
		const markByte = id + 1, epoch = this.metadata(EPOCH) & STRING_GC_EPOCH_MASK;
		if ((this.memory.readRamRecordByte(markByte) & STRING_GC_EPOCH_MASK) === epoch) return 0;
		this.memory.writeRamRecordByte(markByte, epoch);
		return 1;
	}

	private retain(id: StringId): StringId {
		this.mark(id);
		if (this.localRootBases.length !== 0) this.localRoots.push(id);
		return id;
	}
	public beginLocalRoots(): void { this.localRootBases.push(this.localRoots.length); }
	public endLocalRoots(): void { this.localRoots.length = this.localRootBases.pop()!; }
	public beginReachabilityEpoch(): void { this.writeMetadata(EPOCH, this.metadata(EPOCH) ^ 1); }
	public markReachable(id: StringId): void { this.markWork += this.mark(id); }
	public markLocalRoots(): void { for (const id of this.localRoots) this.markReachable(id); }
	public takeMarkWork(): number {
		const work = this.markWork;
		this.markWork = 0;
		return work;
	}

	public beginSweep(): void {
		const ready = this.metadata(REHASH_READY);
		this.writeMetadata(SWEEP, Math.max(1, ready));
		this.memory.writeRamRecordPair(this.metadataOffset + SWEEP_LINK, 0, 0);
	}
	public sweeping(): boolean { return this.metadata(SWEEP) !== 0; }
	public estimateSweepWork(): number {
		const control = this.metadata(CAPACITY);
		const count = control & RAM_BUCKET_EXTENT_MASK;
		const records = this.metadata(USED);
		// Include a possible second visit during a pending directory migration.
		if ((control & RAM_BUCKET_REHASH) !== 0) return 3 * count + 2 * records;
		return count >= MIN_SHRINK_BUCKETS ? count + (count >>> 1) + 2 * records + 1 : count + records;
	}
	public sweepStep(allowance: number): number {
		const cursor = this.metadata(SWEEP), control = this.metadata(CAPACITY), count = control & RAM_BUCKET_EXTENT_MASK;
		if (cursor === SWEEP_SHRINK) return this.shrinkStep(count, allowance);
		const nextBase = (control & RAM_BUCKET_REHASH) !== 0 ? this.metadata(REHASH_BASE) : 0;
		let work = 0;
		const memory = this.memory;
		if (cursor !== SWEEP_REHASH) {
			const base = this.metadata(BUCKETS), epoch = this.metadata(EPOCH) & STRING_GC_EPOCH_MASK;
			const ready = this.metadata(REHASH_READY), lowEnd = count + ready, end = lowEnd + ready;
			let index = cursor - 1, used = this.metadata(USED);
			let link = this.metadata(SWEEP_LINK), remaining = this.metadata(SWEEP_LEFT);
			// Freeze rehash until the remaining old buckets and the two prepared
			// prefixes have been swept. Inserts still select their owning bucket.
			while (index < end && allowance !== 0) {
				const bucket = index < count ? base + 4 * index : index < lowEnd
					? nextBase + 4 * (index - count) : nextBase + 4 * (index - ready);
				if (link === 0) { link = bucket; ++work; --allowance; }
				// A new intern can prepend before a survivor link, never after it.
				if (link === bucket) remaining = Math.min(used, MAX_RAM_RECORDS);
				let record = memory.readRamRecordWord(link);
				while (record !== 0 && remaining !== 0 && allowance !== 0
					&& memory.readRamRecordByte(record) === BLUA32_STRING_RECORD_KIND) {
					const next = memory.readRamRecordWord(record + BLUA32_STRING_NEXT_OFFSET);
					--remaining; --allowance; ++work;
					if ((memory.readRamRecordByte(record + 1) & STRING_GC_EPOCH_MASK) !== epoch) {
						memory.writeRamRecordWord(link, next);
						memory.writeRamRecordByte(record, 0);
						this.heap.releaseRecord(record, BLUA32_STRING_RECORD_HEADER_SIZE + this.byteLength(record));
						--used;
					} else link = record + BLUA32_STRING_NEXT_OFFSET;
					record = next;
				}
				if (record !== 0 && remaining !== 0 && allowance === 0) break;
				if (record !== 0) memory.writeRamRecordWord(link, 0);
				link = remaining = 0; ++index;
			}
			this.writeMetadata(USED, used);
			memory.writeRamRecordPair(this.metadataOffset + SWEEP_LINK, link, remaining);
			if (index < end) {
				this.writeMetadata(SWEEP, index + 1);
				return work;
			}
		}
		// Emergency admission can recover the old directory without waiting
		// for another distinct intern.
		if (nextBase !== 0) {
			if (allowance !== 0) work += this.rehashStep(count, nextBase, allowance);
			if (this.metadata(REHASH_BASE) !== 0) {
				this.writeMetadata(SWEEP, SWEEP_REHASH);
				return work;
			}
		} else if (count >= MIN_SHRINK_BUCKETS && this.metadata(USED) <= (count >>> 2)) {
			this.writeMetadata(CAPACITY, count | RAM_BUCKET_SHRINK);
			this.writeMetadata(SWEEP, SWEEP_SHRINK);
			return work + this.shrinkStep(count, allowance);
		}
		this.writeMetadata(SWEEP, 0);
		return work;
	}
}
