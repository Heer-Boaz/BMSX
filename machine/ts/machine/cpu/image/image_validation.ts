import { readLE32 } from '../../../common/endian';
import { hashBytes } from '../../../common/hash';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../../spec/blua32/execution_domain';
import {
	BLUA32_CONSTANT_ALIGNMENT, BLUA32_CONSTANT_PAYLOAD_OFFSET, BLUA32_CONSTANT_RECORD_SIZE, BLUA32_CONSTANT_TAG_OFFSET,
	BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, BLUA32_GLOBAL_CONST,
	BLUA32_GLOBAL_LINKED,
	BLUA32_GLOBAL_NAME_ALIGNMENT,
	BLUA32_GLOBAL_NAME_FLAGS_OFFSET,
	BLUA32_GLOBAL_NAME_RECORD_SIZE,
	BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET,
	BLUA32_GLOBAL_NAME_VALUE_TAG_OFFSET,
	BLUA32_IMAGE_CONSTANT_COUNT_OFFSET, BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET, BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET,
	BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET, BLUA32_IMAGE_HEADER_SIZE, BLUA32_IMAGE_MAGIC, BLUA32_IMAGE_MAGIC_OFFSET,
	BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET,
	BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET, BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET,
	BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET, BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET, BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET, BLUA32_IMAGE_STRING_INDEX_ADDRESS_OFFSET, BLUA32_STRING_HASH_OFFSET,
	BLUA32_STRING_LENGTH_OFFSET, BLUA32_STRING_NEXT_OFFSET, BLUA32_STRING_RECORD_ALIGNMENT, BLUA32_STRING_RECORD_HEADER_SIZE,
	BLUA32_STRING_RECORD_KIND, BLUA32_STRING_RECORD_ROM_FLAG, BLUA32_TABLE_TEMPLATE_ALIGNMENT,
	BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET, BLUA32_TABLE_TEMPLATE_FREE_OFFSET, BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET,
	BLUA32_TABLE_TEMPLATE_BORDER_OFFSET, BLUA32_TABLE_TEMPLATE_HEADER_SIZE, BLUA32_TABLE_TEMPLATE_NODE_SIZE,
	BLUA32_TABLE_TEMPLATE_VALUE_SIZE, blua32TableTemplateBytes,
} from '../../../spec/blua32/image_format';
import { NEW_INDEX_KEY } from '../../../spec/blua32/machine_strings';
import {
	HASH_NODE_BYTES, HASH_NODE_KEY_TAG, HASH_NODE_KEY_WORD, HASH_NODE_LINK, HASH_NODE_VALUE_TAG, HASH_NODE_VALUE_WORD,
} from '../../../spec/blua32/table_format';
import { VALUE_BYTES, ValueTag, canonicalTableKey, hashCanonicalTableKey, valueFromTag } from '../../../spec/blua32/value';
import { staticTableBorder } from '../../../spec/blua32/static_table';
import {
	CARTRIDGE_FAULT_CONSTANT, CARTRIDGE_FAULT_FUNCTION_DIRECTORY, CARTRIDGE_FAULT_GLOBAL_NAME, CARTRIDGE_FAULT_IMAGE_HEADER,
	CARTRIDGE_FAULT_NONE, CARTRIDGE_FAULT_STRING_DIRECTORY, CARTRIDGE_FAULT_TEMPLATE,
} from '../../../spec/bmsx/cartridge';
import { CART_ROM_BASE, MAIN_RAM_SIZE, RAM_BASE, SYSTEM_ROM_BASE } from '../../../spec/bmsx/memory_map';
import type { Blua32ExecutionBoot } from '../../execution_address_space';
import type { Memory, MemoryByteView } from '../../memory/memory';
import { readRomFunctionDirectory, romFunctionOffset, type Blua32RomFunctionDirectory, type ExecutionImageFault } from './execution_image';
import { BUILTIN_FUNCTION_COUNT } from '../../../spec/blua32/builtin';
import type { GlobalBank } from '../global_bank';
import type { StringPool } from '../values/string_pool';
import type { TableTemplate } from '../values/table';
import { valueIsNaN } from '../values/value';

const EMPTY_WORDS = new Uint32Array(0);
const ROM_STRING_HEADER = BLUA32_STRING_RECORD_KIND | BLUA32_STRING_RECORD_ROM_FLAG;
const NO_LINK = -1;

function bytesEqual(bytes: Uint8Array, left: number, right: number, length: number): boolean {
	for (let i = 0; i < length; ++i) if (bytes[left + i] !== bytes[right + i]) return false;
	return true;
}

/**
 * Reset checks an execution image once, before any of its tables is used:
 * afterwards the string pool, the banks and the interpreter read them without
 * a check. The checks run in the order of the cartridge fault codes; the first
 * failure names its code and the ROM address of the failing record. A
 * validated image's tables are published as views of its ROM.
 */
export class ExecutionImageValidator {
	public readonly fault: ExecutionImageFault = { address: 0, reason: '' };
	public constantTableAddress = 0;
	public constantCount = 0;
	public globalNameTableAddress = 0;
	public globalNameCount = 0;
	public systemGlobalNameTableAddress = 0;
	public systemGlobalNameCount = 0;
	public stringBucketAddress = 0;
	public stringBucketCount = 0;
	public romFunctions: Blua32RomFunctionDirectory | null = null;
	// The published system image's directory: a cart constant may name its functions.
	public systemRomFunctions: Blua32RomFunctionDirectory | null = null;
	public templates: TableTemplate[] = [];
	// Every static table record of the image, ascending: what a RomTable value may name.
	public tableAddresses: Uint32Array = EMPTY_WORDS;
	private moduleTableAddress = 0;
	/** The system image's string index record, or 0. */
	public stringIndexAddress = 0;
	// The published system image's records: a cart RomTable may name them.
	public systemTableAddresses: Uint32Array = EMPTY_WORDS;
	private templateAddress = 0;
	private templateCount = 0;
	/** The validated image's ROM. */
	public rom: Uint8Array = new Uint8Array(0);
	private romBase = 0;
	private system = true;
	private readonly headerView: MemoryByteView = { bytes: new Uint8Array(0), byteOffset: 0, byteLength: 0 };
	// Scratch of the node and name checks, kept across images.
	private link = new Int32Array(0);
	private path = new Int32Array(0);
	private depth = new Int32Array(0);
	private linked = new Uint8Array(0);
	private keys = new Float64Array(0);
	private names = new Uint32Array(0);

	public constructor(private readonly memory: Memory, private readonly strings: StringPool) {}

	/**
	 * `registered` is a restore: the image's names are already in the banks
	 * and its directory in the string pool, as the saved RAM holds them.
	 */
	public validate(boot: Blua32ExecutionBoot, globals: GlobalBank, systemGlobals: GlobalBank, registered: boolean): number {
		this.system = boot.executionDomainId === SYSTEM_EXECUTION_DOMAIN_ID;
		this.rom = this.system ? this.memory.systemRomStorage().bytes : this.memory.cartridgeController.romStorage()!.bytes;
		this.romBase = this.system ? SYSTEM_ROM_BASE : CART_ROM_BASE;
		this.romFunctions = null;
		this.templates = [];
		if (!this.readHeader(boot.imageAddress)) return CARTRIDGE_FAULT_IMAGE_HEADER;
		if (!this.checkDirectory()) return CARTRIDGE_FAULT_STRING_DIRECTORY;
		if (!this.checkNames(this.globalNameTableAddress, this.globalNameCount, globals, registered)
			|| !this.checkNames(this.systemGlobalNameTableAddress, this.systemGlobalNameCount, systemGlobals, registered)) {
			return CARTRIDGE_FAULT_GLOBAL_NAME;
		}
		this.memory.bindRomByteView(boot.imageAddress, BLUA32_IMAGE_HEADER_SIZE, this.headerView);
		this.romFunctions = readRomFunctionDirectory(this.memory, boot.executionDomainId, this.headerView,
			this.constantCount, boot.imageAddress, this.fault);
		if (this.romFunctions === null) return CARTRIDGE_FAULT_FUNCTION_DIRECTORY;
		if (!this.readTables()) return CARTRIDGE_FAULT_TEMPLATE;
		if (this.moduleTableAddress !== 0 && !((this.system || this.moduleTableAddress >= CART_ROM_BASE) && this.isRomTable(this.moduleTableAddress))) {
			this.fail(this.moduleTableAddress, 'BLua32 module table is not a table record of its image.');
			return CARTRIDGE_FAULT_TEMPLATE;
		}
		if (this.stringIndexAddress !== 0 && !(this.system && this.isRomTable(this.stringIndexAddress))) {
			this.fail(this.stringIndexAddress, 'BLua32 string index is not a table record of the system image.');
			return CARTRIDGE_FAULT_TEMPLATE;
		}
		if (!this.checkConstants() || !this.checkLinkedValues(this.globalNameTableAddress, this.globalNameCount)
			|| !this.checkLinkedValues(this.systemGlobalNameTableAddress, this.systemGlobalNameCount)) {
			return CARTRIDGE_FAULT_CONSTANT;
		}
		if (!this.checkTemplates()) return CARTRIDGE_FAULT_TEMPLATE;
		return CARTRIDGE_FAULT_NONE;
	}

	/** A view of `count` words of the validated image's ROM. */
	public romWords(address: number, count: number): Uint32Array {
		if (count === 0) return EMPTY_WORDS;
		return new Uint32Array(this.rom.buffer, this.rom.byteOffset + address - this.romBase, count);
	}

	private fail(address: number, reason: string): false {
		this.fault.address = address;
		this.fault.reason = reason;
		return false;
	}

	private inRom(address: number, length: number): boolean {
		const offset = address - this.romBase;
		return offset >= 0 && length <= this.rom.length && offset <= this.rom.length - length;
	}

	private word(address: number): number { return readLE32(this.rom, address - this.romBase); }

	private table(address: number, count: number, recordSize: number, alignment: number): boolean {
		return count === 0 || ((address & (alignment - 1)) === 0 && this.inRom(address, count * recordSize));
	}

	private readHeader(address: number): boolean {
		if (!this.inRom(address, BLUA32_IMAGE_HEADER_SIZE)) return this.fail(address, 'BLua32 image header is not backed by its ROM.');
		if (this.word(address + BLUA32_IMAGE_MAGIC_OFFSET) !== BLUA32_IMAGE_MAGIC) return this.fail(address, 'BLua32 image magic is invalid.');
		this.constantTableAddress = this.word(address + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET);
		this.constantCount = this.word(address + BLUA32_IMAGE_CONSTANT_COUNT_OFFSET);
		this.globalNameTableAddress = this.word(address + BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET);
		this.globalNameCount = this.word(address + BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET);
		this.systemGlobalNameTableAddress = this.word(address + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET);
		this.systemGlobalNameCount = this.word(address + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET);
		this.stringBucketAddress = this.word(address + BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET);
		this.stringBucketCount = this.word(address + BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET);
		this.templateAddress = this.word(address + BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET);
		this.templateCount = this.word(address + BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET);
		this.moduleTableAddress = this.word(address + BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET);
		this.stringIndexAddress = this.word(address + BLUA32_IMAGE_STRING_INDEX_ADDRESS_OFFSET);
		const buckets = this.stringBucketCount;
		if (buckets === 0 || (buckets & (buckets - 1)) !== 0 || !this.table(this.stringBucketAddress, buckets, 4, 4)
			|| !this.table(this.constantTableAddress, this.constantCount, BLUA32_CONSTANT_RECORD_SIZE, BLUA32_CONSTANT_ALIGNMENT)
			|| !this.table(this.globalNameTableAddress, this.globalNameCount, BLUA32_GLOBAL_NAME_RECORD_SIZE, BLUA32_GLOBAL_NAME_ALIGNMENT)
			|| !this.table(this.systemGlobalNameTableAddress, this.systemGlobalNameCount, BLUA32_GLOBAL_NAME_RECORD_SIZE, BLUA32_GLOBAL_NAME_ALIGNMENT)
			|| !this.table(this.templateAddress, this.templateCount, BLUA32_TABLE_TEMPLATE_HEADER_SIZE, BLUA32_TABLE_TEMPLATE_ALIGNMENT)) {
			return this.fail(address, 'BLua32 image tables are not backed by its ROM.');
		}
		return true;
	}

	// Every record of every chain: in ROM, below its predecessor, a ROM String
	// header, the hash of its bytes, in its hash's bucket and the only record of
	// its text in the image and, for a cart, in the system directory.
	private checkDirectory(): boolean {
		const rom = this.rom, base = this.romBase, mask = this.stringBucketCount - 1;
		for (let bucket = 0; bucket <= mask; ++bucket) {
			const head = this.word(this.stringBucketAddress + 4 * bucket);
			let previous = Infinity;
			for (let record = head; record !== 0; record = this.word(record + BLUA32_STRING_NEXT_OFFSET)) {
				if (record >= previous) return this.fail(record, 'BLua32 String chain does not run toward lower addresses.');
				if ((record & (BLUA32_STRING_RECORD_ALIGNMENT - 1)) !== 0 || !this.inRom(record, BLUA32_STRING_RECORD_HEADER_SIZE)) {
					return this.fail(record, 'BLua32 String record is not backed by its ROM.');
				}
				const length = this.word(record + BLUA32_STRING_LENGTH_OFFSET), hash = this.word(record + BLUA32_STRING_HASH_OFFSET);
				const start = record - base + BLUA32_STRING_RECORD_HEADER_SIZE;
				if (this.word(record) !== ROM_STRING_HEADER || !this.inRom(record, BLUA32_STRING_RECORD_HEADER_SIZE + length)
					|| hashBytes(rom, start, length) !== hash || (hash & mask) !== bucket) {
					return this.fail(record, 'BLua32 String record is invalid.');
				}
				for (let other = head; other !== record; other = this.word(other + BLUA32_STRING_NEXT_OFFSET)) {
					if (this.word(other + BLUA32_STRING_HASH_OFFSET) === hash && this.word(other + BLUA32_STRING_LENGTH_OFFSET) === length
						&& bytesEqual(rom, other - base + BLUA32_STRING_RECORD_HEADER_SIZE, start, length)) {
						return this.fail(record, 'BLua32 String directory holds a text twice.');
					}
				}
				if (!this.system && this.strings.lookupRom(0, hash, rom, start, length) !== 0) {
					return this.fail(record, 'BLua32 String record repeats a system String.');
				}
				previous = record;
			}
		}
		return true;
	}

	private checkNames(address: number, count: number, bank: GlobalBank, registered: boolean): boolean {
		if (this.names.length < count) this.names = new Uint32Array(count);
		const ids = this.names.subarray(0, count);
		for (let index = 0; index < count; ++index) {
			const at = address + BLUA32_GLOBAL_NAME_RECORD_SIZE * index, id = this.word(at);
			const flags = this.word(at + BLUA32_GLOBAL_NAME_FLAGS_OFFSET);
			if (!this.isImageString(id) || (!registered && bank.find(id) !== undefined)
				|| (flags & ~(BLUA32_GLOBAL_CONST | BLUA32_GLOBAL_LINKED)) !== 0
				|| (flags === BLUA32_GLOBAL_LINKED)) {
				return this.fail(at, 'BLua32 global name is invalid.');
			}
			ids[index] = id;
		}
		ids.sort();
		for (let index = 1; index < count; ++index) {
			if (ids[index] === ids[index - 1]) return this.fail(address, 'BLua32 global name table names a String twice.');
		}
		return true;
	}

	private checkConstants(): boolean {
		for (let index = 0; index < this.constantCount; ++index) {
			const at = this.constantTableAddress + BLUA32_CONSTANT_RECORD_SIZE * index;
			if (!this.isValue(this.word(at + BLUA32_CONSTANT_TAG_OFFSET), this.word(at + BLUA32_CONSTANT_PAYLOAD_OFFSET))) {
				return this.fail(at, 'BLua32 constant is invalid.');
			}
		}
		return true;
	}

	// A linked name's value is a constant; any other name's is nil.
	private checkLinkedValues(address: number, count: number): boolean {
		for (let index = 0; index < count; ++index) {
			const at = address + BLUA32_GLOBAL_NAME_RECORD_SIZE * index;
			const tag = this.word(at + BLUA32_GLOBAL_NAME_VALUE_TAG_OFFSET), payload = this.word(at + BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET);
			const valid = (this.word(at + BLUA32_GLOBAL_NAME_FLAGS_OFFSET) & BLUA32_GLOBAL_LINKED) !== 0
				? this.isValue(tag, payload)
				: tag === ValueTag.Nil && payload === 0;
			if (!valid) return this.fail(at, 'BLua32 linked global value is invalid.');
		}
		return true;
	}

	// The record bounds, before any value may name a record.
	private readTables(): boolean {
		const addresses = new Uint32Array(this.templateCount);
		let address = this.templateAddress;
		for (let index = 0; index < this.templateCount; ++index) {
			if (!this.inRom(address, BLUA32_TABLE_TEMPLATE_HEADER_SIZE)) return this.fail(address, 'BLua32 table template is not backed by its ROM.');
			const arraySize = this.word(address + BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET);
			const hashSize = this.word(address + BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET);
			const free = this.word(address + BLUA32_TABLE_TEMPLATE_FREE_OFFSET) | 0;
			if (arraySize > MAIN_RAM_SIZE / VALUE_BYTES || hashSize > MAIN_RAM_SIZE / HASH_NODE_BYTES
				|| (hashSize !== 0 && (hashSize < 2 || (hashSize & (hashSize - 1)) !== 0))
				|| free < NO_LINK || free >= hashSize || !this.inRom(address, blua32TableTemplateBytes(arraySize, hashSize))) {
				return this.fail(address, 'BLua32 table template is invalid.');
			}
			addresses[index] = address;
			address += blua32TableTemplateBytes(arraySize, hashSize);
		}
		this.tableAddresses = addresses;
		return true;
	}

	// A template is a table storage image that the runtime could have built:
	// valid values, canonical distinct keys outside the array part, acyclic
	// chains without merges, every key reachable from its main node, and the
	// border that `#` gives it. A copy's __newindex absence byte follows from
	// the live keys.
	private checkTemplates(): boolean {
		for (let index = 0; index < this.templateCount; ++index) {
			const address = this.tableAddresses[index];
			const arraySize = this.word(address + BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET);
			const hashSize = this.word(address + BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET);
			const free = this.word(address + BLUA32_TABLE_TEMPLATE_FREE_OFFSET) | 0;
			const array = address + BLUA32_TABLE_TEMPLATE_HEADER_SIZE, nodes = array + BLUA32_TABLE_TEMPLATE_VALUE_SIZE * arraySize;
			for (let slot = 0; slot < arraySize; ++slot) {
				const at = array + BLUA32_TABLE_TEMPLATE_VALUE_SIZE * slot;
				if (!this.isValue(this.word(at + BLUA32_CONSTANT_TAG_OFFSET), this.word(at + BLUA32_CONSTANT_PAYLOAD_OFFSET))) {
					return this.fail(address, 'BLua32 table template value is invalid.');
				}
			}
			const newIndexAbsent = this.checkNodes(nodes, arraySize, hashSize);
			if (newIndexAbsent < 0) return this.fail(address, 'BLua32 table template node is invalid.');
			const template: TableTemplate = {
				array: this.romWords(array, 2 * arraySize),
				nodes: this.romWords(nodes, (BLUA32_TABLE_TEMPLATE_NODE_SIZE >>> 2) * hashSize),
				arraySize, hashSize, free, newIndexAbsent,
			};
			if (this.word(address + BLUA32_TABLE_TEMPLATE_BORDER_OFFSET) !== staticTableBorder(template.array, 0, arraySize, template.nodes, 0, hashSize)) {
				return this.fail(address, 'BLua32 table template border is invalid.');
			}
			this.templates.push(template);
		}
		return true;
	}

	// The __newindex absence byte the nodes imply, or -1 for an invalid node.
	private checkNodes(nodes: number, arraySize: number, hashSize: number): number {
		if (hashSize === 0) return 1;
		const mask = hashSize - 1;
		if (this.link.length < hashSize) {
			this.link = new Int32Array(hashSize); this.path = new Int32Array(hashSize); this.depth = new Int32Array(hashSize);
			this.linked = new Uint8Array(hashSize); this.keys = new Float64Array(hashSize);
		}
		const { link, path, depth, linked, keys } = this;
		linked.fill(0, 0, hashSize);
		let keyCount = 0, absent = 1;
		for (let node = 0; node < hashSize; ++node) {
			const at = nodes + HASH_NODE_BYTES * node;
			const keyTag = this.word(at + HASH_NODE_KEY_TAG), keyWord = this.word(at + HASH_NODE_KEY_WORD);
			const valueTag = this.word(at + HASH_NODE_VALUE_TAG), valueWord = this.word(at + HASH_NODE_VALUE_WORD);
			const next = this.word(at + HASH_NODE_LINK) | 0;
			if (next < NO_LINK || next > mask || next === node) return -1;
			if (next !== NO_LINK && linked[next]++ !== 0) return -1;
			link[node] = next;
			if (keyTag === ValueTag.Nil) {
				if (keyWord !== 0 || valueTag !== ValueTag.Nil || valueWord !== 0 || next !== NO_LINK) return -1;
				continue;
			}
			const key = valueFromTag(keyTag, keyWord);
			if (!this.isValue(keyTag, keyWord) || canonicalTableKey(key) !== key || valueIsNaN(key)
				|| (keyTag === ValueTag.Integer && ((keyWord - 1) >>> 0) < arraySize)
				|| !this.isValue(valueTag, valueWord)) return -1;
			keys[keyCount++] = key;
			if (keyTag === ValueTag.String && keyWord === NEW_INDEX_KEY && valueTag !== ValueTag.Nil) absent = 0;
		}
		// Without merges the links are disjoint paths: number each from its head.
		let reached = 0;
		for (let head = 0; head < hashSize; ++head) {
			if (linked[head] !== 0) continue;
			for (let node = head, d = 0; node !== NO_LINK; node = link[node], ++d) {
				path[node] = head + 1;
				depth[node] = d;
				++reached;
			}
		}
		if (reached !== hashSize) return -1;
		for (let node = 0; node < hashSize; ++node) {
			const at = nodes + HASH_NODE_BYTES * node, keyTag = this.word(at + HASH_NODE_KEY_TAG);
			if (keyTag === ValueTag.Nil) continue;
			const main = hashCanonicalTableKey(valueFromTag(keyTag, this.word(at + HASH_NODE_KEY_WORD))) & mask;
			if (path[main] !== path[node] || depth[main] > depth[node]) return -1;
		}
		const sorted = keys.subarray(0, keyCount).sort();
		for (let index = 1; index < keyCount; ++index) if (sorted[index] === sorted[index - 1]) return -1;
		return absent;
	}

	private isValue(tag: number, payload: number): boolean {
		switch (tag) {
			case ValueTag.Nil: case ValueTag.False: case ValueTag.True: return payload === 0;
			case ValueTag.Integer: case ValueTag.Float: return true;
			case ValueTag.String: return this.isImageString(payload);
			case ValueTag.BuiltinFunction: return payload < BUILTIN_FUNCTION_COUNT;
			case ValueTag.RomFunction: return this.isRomFunction(payload);
			case ValueTag.RomTable: return this.isRomTable(payload);
			default: return false;
		}
	}

	// A function value the machine would make: a record without captures
	// (CPU.executeClosure) of this image's directory or, for a cart, of the
	// system directory.
	private isRomFunction(record: number): boolean {
		const directory = this.system || record >= CART_ROM_BASE ? this.romFunctions! : this.systemRomFunctions!;
		const offset = romFunctionOffset(directory, record);
		return offset >= 0 && readLE32(directory.records, offset + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET) === 0;
	}

	// A static table record of this image or, for a cart, of the system image.
	private isRomTable(record: number): boolean {
		const addresses = this.system || record >= CART_ROM_BASE ? this.tableAddresses : this.systemTableAddresses;
		let low = 0, high = addresses.length;
		while (low < high) {
			const mid = (low + high) >>> 1;
			if (addresses[mid] < record) low = mid + 1; else high = mid;
		}
		return low < addresses.length && addresses[low] === record;
	}

	// A String of this image's directory or of the system directory. A system
	// image names no cart String; no image names a RAM String.
	private isImageString(id: number): boolean {
		if (this.system) {
			return id < RAM_BASE && this.onChain(this.rom, this.romBase, this.stringBucketAddress, this.stringBucketCount, id);
		}
		if (id < RAM_BASE) {
			return this.onChain(this.memory.systemRomStorage().bytes, SYSTEM_ROM_BASE,
				this.strings.romDirectoryAddress(0), this.strings.romDirectoryCount(0), id);
		}
		return this.onChain(this.rom, this.romBase, this.stringBucketAddress, this.stringBucketCount, id);
	}

	// A checked chain descends, so the walk stops at the first record not above `id`.
	private onChain(rom: Uint8Array, romBase: number, buckets: number, count: number, id: number): boolean {
		const offset = id - romBase;
		if ((id & (BLUA32_STRING_RECORD_ALIGNMENT - 1)) !== 0 || offset < 0 || offset > rom.length - BLUA32_STRING_RECORD_HEADER_SIZE) return false;
		const hash = readLE32(rom, offset + BLUA32_STRING_HASH_OFFSET);
		let record = readLE32(rom, buckets - romBase + 4 * (hash & (count - 1)));
		while (record > id) record = readLE32(rom, record - romBase + BLUA32_STRING_NEXT_OFFSET);
		return record === id;
	}
}
