import { byteStringFromBytes, byteStringToText } from '../../../machine/ts/common/byte_string';
import type { ProgramConstant, ProgramLinkedReference } from '../lua/compiler/program';
import { integerConstant } from '../lua/number';
import { readLE32 } from '../../../machine/ts/common/endian';
import { VALUE_TAG_OFFSET, ValueTag } from '../../../machine/ts/spec/blua32/value';
import { HASH_NODE_KEY_TAG, HASH_NODE_KEY_WORD } from '../../../machine/ts/spec/blua32/table_format';
import {
	BLUA32_KGC_SIZE, BLUA32_KN_SIZE,
	BLUA32_PROTO_ALIGNMENT, BLUA32_PROTO_FLAGS_OFFSET, BLUA32_PROTO_FRAMESIZE_OFFSET, BLUA32_PROTO_K_OFFSET,
	BLUA32_PROTO_NUMPARAMS_OFFSET, BLUA32_PROTO_PROGRAM_ENTRY, BLUA32_PROTO_SIZE, BLUA32_PROTO_SIZEBC_OFFSET,
	BLUA32_PROTO_SIZEKGC_OFFSET, BLUA32_PROTO_SIZEKN_OFFSET, BLUA32_PROTO_SIZEPT_OFFSET, BLUA32_PROTO_SIZEUV_OFFSET,
	BLUA32_PROTO_UV_OFFSET, BLUA32_PROTO_VARARG, BLUA32_UV_IMMUTABLE, BLUA32_UV_INDEX_MASK, BLUA32_UV_LOCAL, BLUA32_UV_SIZE,
	BLUA32_GLOBAL_CONST,
	BLUA32_GLOBAL_LINKED,
	BLUA32_GLOBAL_NAME_ADDRESS_OFFSET,
	BLUA32_GLOBAL_NAME_FLAGS_OFFSET,
	BLUA32_GLOBAL_NAME_RECORD_SIZE,
	BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET,
	BLUA32_IMAGE_BSS_ADDRESS_OFFSET,
	BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_DATA_ADDRESS_OFFSET,
	BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET,
	BLUA32_IMAGE_FLAGS_OFFSET,
	BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET,
	BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_HEADER_SIZE,
	BLUA32_IMAGE_MAGIC,
	BLUA32_IMAGE_MAGIC_OFFSET,
	BLUA32_IMAGE_RODATA_ADDRESS_OFFSET,
	BLUA32_IMAGE_RODATA_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET,
	BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET,
	BLUA32_STRING_RECORD_ALIGNMENT,
	BLUA32_STRING_RECORD_HEADER_SIZE,
	BLUA32_STRING_RECORD_KIND,
	BLUA32_STRING_RECORD_ROM_FLAG,
	BLUA32_STRING_LENGTH_OFFSET,
	BLUA32_STRING_NEXT_OFFSET,
	BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET,
	BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET,
	BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TEXT_ADDRESS_OFFSET,
	BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET,
	BLUA32_TABLE_TEMPLATE_ALIGNMENT,
	BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET,
	BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET,
	BLUA32_TABLE_TEMPLATE_HEADER_SIZE,
	BLUA32_TABLE_TEMPLATE_NODE_SIZE,
	BLUA32_TABLE_TEMPLATE_VALUE_SIZE,
	blua32TableTemplateBytes,
	type UpvalueDesc,
} from '../../../machine/ts/spec/blua32/image_format';
import {
	BMSX_ROM_BOOT_HEADER_SIZE,
	BMSX_ROM_HEADER_BLUA32_EXCEPTION_FUNCTION_ADDRESS_OFFSET,
	BMSX_ROM_HEADER_BLUA32_IMAGE_BYTE_COUNT_OFFSET,
	BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET,
	BMSX_ROM_HEADER_BLUA32_IRQ_FUNCTION_ADDRESS_OFFSET,
	BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET,
} from '../../../machine/ts/spec/bmsx/rom_header';

export const BLUA32_IMAGE_ID = '__blua32__';

export type Blua32BootHeader = {
	imageOffset: number;
	imageByteCount: number;
	startupFunctionAddress: number;
	irqFunctionAddress: number;
	exceptionFunctionAddress: number;
};

export function decodeBlua32BootHeader(payload: Uint8Array): Blua32BootHeader {
	const view = new DataView(
		payload.buffer,
		payload.byteOffset,
		BMSX_ROM_BOOT_HEADER_SIZE,
	);
	return {
		imageOffset: view.getUint32(BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET, true),
		imageByteCount: view.getUint32(BMSX_ROM_HEADER_BLUA32_IMAGE_BYTE_COUNT_OFFSET, true),
		startupFunctionAddress: view.getUint32(BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET, true),
		irqFunctionAddress: view.getUint32(BMSX_ROM_HEADER_BLUA32_IRQ_FUNCTION_ADDRESS_OFFSET, true),
		exceptionFunctionAddress: view.getUint32(BMSX_ROM_HEADER_BLUA32_EXCEPTION_FUNCTION_ADDRESS_OFFSET, true),
	};
}

export function decodeBlua32RomImage(payload: Uint8Array, romBaseAddress: number, base: Blua32ImageBase = BLUA32_SYSTEM_IMAGE_BASE): Blua32ImageLayout | null {
	const boot = decodeBlua32BootHeader(payload);
	if (boot.imageOffset === 0) {
		return null;
	}
	return decodeBlua32Image(
		payload.subarray(boot.imageOffset, boot.imageOffset + boot.imageByteCount),
		romBaseAddress + boot.imageOffset,
		base,
	);
}

/**
 * What an image links against: the Strings it uses without owning them and the
 * bank names before its own. A cart is linked against its BIOS; the system image
 * links against nothing.
 */
export type Blua32ImageBase = {
	readonly globalNames: readonly string[];
	readonly systemGlobalNames: readonly string[];
	/** The id of a String the image can use without a record of its own. */
	findString(value: string): number | undefined;
	/** The bytes of such a String. */
	stringAt(id: number): string;
};

export const BLUA32_SYSTEM_IMAGE_BASE: Blua32ImageBase = {
	globalNames: [],
	systemGlobalNames: [],
	findString: () => undefined,
	stringAt: id => { throw new Error(`BLua32 String ${id.toString(16)} is not part of the system image.`); },
};

/**
 * `base` with an image linked against it: the image's names follow the
 * base's, and its own Strings join the base's.
 */
export function extendBlua32ImageBase(base: Blua32ImageBase, image: Blua32ImageLayout): Blua32ImageBase {
	const ids = new Map<string, number>();
	for (const [id, value] of image.strings) ids.set(value, id);
	return {
		globalNames: image.globalNames,
		systemGlobalNames: image.systemGlobalNames,
		findString: value => ids.get(value) ?? base.findString(value),
		stringAt: id => image.strings.get(id) ?? base.stringAt(id),
	};
}

/** The base of a cart linked against this system image. */
export function blua32ImageBase(system: Blua32ImageLayout): Blua32ImageBase {
	return extendBlua32ImageBase(BLUA32_SYSTEM_IMAGE_BASE, system);
}

export type Blua32ImageHeader = {
	imageByteCount: number;
	flags: number;
	globalNameTableAddress: number;
	globalNameCount: number;
	systemGlobalNameTableAddress: number;
	systemGlobalNameCount: number;
	stringBucketAddress: number;
	stringBucketCount: number;
	rodataAddress: number;
	rodataByteCount: number;
	dataLoadAddress: number;
	dataByteCount: number;
	dataAddress: number;
	bssAddress: number;
	bssByteCount: number;
	textAddress: number;
	textByteCount: number;
	tableTemplateAddress: number;
	tableTemplateCount: number;
	moduleTableAddress: number;
};

/** A prototype of the image's TEXT. */
export type Blua32FunctionRecord = {
	/** The address of bc[0]: what a function value holds. */
	address: number;
	/** Bytes of bytecode, the header word included. */
	codeByteCount: number;
	numParams: number;
	maxStack: number;
	flags: number;
	isVararg: boolean;
	programEntry: boolean;
	/** Collectable constants as their words: a String id, a prototype or a static table record address. */
	kgc: number[];
	kn: Blua32EncodedConstant[];
	upvalues: UpvalueDesc[];
};

export type Blua32EncodedConstant = ProgramConstant | ProgramLinkedReference;

/** A static table record (a TDUP template or a ROM table): positions 1..n, then
 * the key/value pairs of its occupied nodes in node order. */
export type Blua32TableTemplate = {
	address: number;
	array: Blua32EncodedConstant[];
	entries: Blua32EncodedConstant[];
	hashSize: number;
};

export type Blua32ConstGlobal = { name: string; linked: boolean; value: Blua32EncodedConstant };

export type Blua32ImageLayout = {
	address: number;
	bytes: Uint8Array;
	header: Blua32ImageHeader;
	/** In address order. */
	functions: Blua32FunctionRecord[];
	tableTemplates: Blua32TableTemplate[];
	/** The image's own String records by id. */
	strings: Map<number, string>;
	/** Bank names by slot, those of the image's base first. */
	globalNames: string[];
	systemGlobalNames: string[];
	/** The image's own const global names, with their value when it is linked. */
	constGlobals: Blua32ConstGlobal[];
	rodataBytes: Uint8Array;
	dataLoadBytes: Uint8Array;
	textBytes: Uint8Array;
};

// The index of the image's function at this address, or -1: a function
// compiled at run time lives in the heap.
export function blua32FunctionIndexAtAddress(image: Blua32ImageLayout, functionAddress: number): number {
	const functions = image.functions;
	let low = 0, high = functions.length - 1;
	while (low <= high) {
		const mid = (low + high) >>> 1, address = functions[mid].address;
		if (address === functionAddress) return mid;
		if (address < functionAddress) low = mid + 1; else high = mid - 1;
	}
	return -1;
}

export function alignBlua32ImageOffset(offset: number, baseAddress: number, alignment: number): number {
	return ((baseAddress + offset + alignment - 1) & ~(alignment - 1)) - baseAddress;
}

function imageOffset(address: number, byteCount: number, imageAddress: number, imageByteCount: number): number {
	if (address < imageAddress || byteCount > imageByteCount - (address - imageAddress)) {
		throw new Error('BLua32 image record points outside the executable image.');
	}
	return address - imageAddress;
}

export function decodeBlua32Image(bytes: Uint8Array, imageAddress: number, base: Blua32ImageBase = BLUA32_SYSTEM_IMAGE_BASE): Blua32ImageLayout {
	if (bytes.byteLength < BLUA32_IMAGE_HEADER_SIZE) {
		throw new Error('BLua32 image is smaller than its header.');
	}
	if (readLE32(bytes, BLUA32_IMAGE_MAGIC_OFFSET) !== BLUA32_IMAGE_MAGIC) {
		throw new Error('BLua32 image magic is invalid.');
	}
	const header: Blua32ImageHeader = {
		imageByteCount: readLE32(bytes, BLUA32_IMAGE_BYTE_COUNT_OFFSET),
		flags: readLE32(bytes, BLUA32_IMAGE_FLAGS_OFFSET),
		globalNameTableAddress: readLE32(bytes, BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET),
		globalNameCount: readLE32(bytes, BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET),
		systemGlobalNameTableAddress: readLE32(bytes, BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET),
		systemGlobalNameCount: readLE32(bytes, BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET),
		stringBucketAddress: readLE32(bytes, BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET),
		stringBucketCount: readLE32(bytes, BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET),
		rodataAddress: readLE32(bytes, BLUA32_IMAGE_RODATA_ADDRESS_OFFSET),
		rodataByteCount: readLE32(bytes, BLUA32_IMAGE_RODATA_BYTE_COUNT_OFFSET),
		dataLoadAddress: readLE32(bytes, BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET),
		dataByteCount: readLE32(bytes, BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET),
		dataAddress: readLE32(bytes, BLUA32_IMAGE_DATA_ADDRESS_OFFSET),
		bssAddress: readLE32(bytes, BLUA32_IMAGE_BSS_ADDRESS_OFFSET),
		bssByteCount: readLE32(bytes, BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET),
		textAddress: readLE32(bytes, BLUA32_IMAGE_TEXT_ADDRESS_OFFSET),
		textByteCount: readLE32(bytes, BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET),
		tableTemplateAddress: readLE32(bytes, BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET),
		tableTemplateCount: readLE32(bytes, BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET),
		moduleTableAddress: readLE32(bytes, BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET),
	};
	if (header.imageByteCount !== bytes.byteLength) {
		throw new Error('BLua32 image byte count does not match its ROM record.');
	}
	if ((header.textAddress & (BLUA32_PROTO_ALIGNMENT - 1)) !== 0 || (header.textByteCount & (BLUA32_PROTO_ALIGNMENT - 1)) !== 0) {
		throw new Error('BLua32 text is not aligned.');
	}
	if ((header.tableTemplateAddress & (BLUA32_TABLE_TEMPLATE_ALIGNMENT - 1)) !== 0) {
		throw new Error('BLua32 template table is not aligned.');
	}
	imageOffset(header.globalNameTableAddress, header.globalNameCount * BLUA32_GLOBAL_NAME_RECORD_SIZE, imageAddress, header.imageByteCount);
	imageOffset(header.systemGlobalNameTableAddress, header.systemGlobalNameCount * BLUA32_GLOBAL_NAME_RECORD_SIZE, imageAddress, header.imageByteCount);
	if ((header.stringBucketAddress & 3) !== 0 || header.stringBucketCount === 0
		|| (header.stringBucketCount & (header.stringBucketCount - 1)) !== 0) {
		throw new Error('BLua32 String bucket table is invalid.');
	}
	imageOffset(header.stringBucketAddress, 4 * header.stringBucketCount, imageAddress, header.imageByteCount);
	const rodataOffset = imageOffset(header.rodataAddress, header.rodataByteCount, imageAddress, header.imageByteCount);
	const dataLoadOffset = imageOffset(header.dataLoadAddress, header.dataByteCount, imageAddress, header.imageByteCount);
	const textOffset = imageOffset(header.textAddress, header.textByteCount, imageAddress, header.imageByteCount);

	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const strings = new Map<number, string>();
	const bucketOffset = header.stringBucketAddress - imageAddress;
	for (let bucket = 0; bucket < header.stringBucketCount; bucket += 1) {
		for (let address = readLE32(bytes, bucketOffset + 4 * bucket); address !== 0;) {
			const offset = imageOffset(address, BLUA32_STRING_RECORD_HEADER_SIZE, imageAddress, header.imageByteCount);
			if ((address & (BLUA32_STRING_RECORD_ALIGNMENT - 1)) !== 0
				|| readLE32(bytes, offset) !== (BLUA32_STRING_RECORD_KIND | BLUA32_STRING_RECORD_ROM_FLAG)) {
				throw new Error('BLua32 ROM String header is invalid.');
			}
			const count = readLE32(bytes, offset + BLUA32_STRING_LENGTH_OFFSET);
			imageOffset(address, BLUA32_STRING_RECORD_HEADER_SIZE + count, imageAddress, header.imageByteCount);
			strings.set(address, byteStringFromBytes(bytes, offset + BLUA32_STRING_RECORD_HEADER_SIZE, count));
			const next = readLE32(bytes, offset + BLUA32_STRING_NEXT_OFFSET);
			if (next >= address) throw new Error('BLua32 String chain does not run toward lower addresses.');
			address = next;
		}
	}
	const decodeString = (id: number): string => strings.get(id) ?? base.stringAt(id);

	const decodeConstant = (offset: number): Blua32EncodedConstant => {
		const payload = view.getUint32(offset, true);
		switch (view.getUint32(offset + VALUE_TAG_OFFSET, true)) {
			case ValueTag.Nil: return null;
			case ValueTag.False: return false;
			case ValueTag.True: return true;
			case ValueTag.Integer: return integerConstant(payload);
			case ValueTag.Float: return { kind: 'float', word: payload };
			case ValueTag.String: return decodeString(payload);
			case ValueTag.BuiltinFunction: return { kind: 'builtin', id: payload };
			case ValueTag.RomFunction: return { kind: 'rom_function', address: payload };
			case ValueTag.RomTable: return { kind: 'rom_table', address: payload };
		}
		throw new Error('BLua32 constant tag is invalid.');
	};

	const functions: Blua32FunctionRecord[] = [];
	for (let offset = textOffset; offset < textOffset + header.textByteCount;) {
		const sizebc = view.getUint32(offset + BLUA32_PROTO_SIZEBC_OFFSET, true);
		const sizekgc = view.getUint32(offset + BLUA32_PROTO_SIZEKGC_OFFSET, true);
		const sizekn = view.getUint32(offset + BLUA32_PROTO_SIZEKN_OFFSET, true);
		const sizeuv = view.getUint8(offset + BLUA32_PROTO_SIZEUV_OFFSET);
		const flags = view.getUint8(offset + BLUA32_PROTO_FLAGS_OFFSET);
		const k = view.getUint32(offset + BLUA32_PROTO_K_OFFSET, true) - imageAddress;
		const uv = view.getUint32(offset + BLUA32_PROTO_UV_OFFSET, true) - imageAddress;
		const kgc = new Array<number>(sizekgc);
		for (let index = 0; index < sizekgc; index += 1) kgc[index] = view.getUint32(k - BLUA32_KGC_SIZE * (index + 1), true);
		const kn = new Array<Blua32EncodedConstant>(sizekn);
		for (let index = 0; index < sizekn; index += 1) kn[index] = decodeConstant(k + BLUA32_KN_SIZE * index);
		const upvalues = new Array<UpvalueDesc>(sizeuv);
		for (let index = 0; index < sizeuv; index += 1) {
			const word = view.getUint16(uv + BLUA32_UV_SIZE * index, true);
			upvalues[index] = {
				inStack: (word & BLUA32_UV_LOCAL) !== 0,
				immutable: (word & BLUA32_UV_IMMUTABLE) !== 0,
				index: word & BLUA32_UV_INDEX_MASK,
			};
		}
		functions.push({
			address: imageAddress + offset + BLUA32_PROTO_SIZE,
			codeByteCount: 4 * sizebc,
			numParams: view.getUint8(offset + BLUA32_PROTO_NUMPARAMS_OFFSET),
			maxStack: view.getUint8(offset + BLUA32_PROTO_FRAMESIZE_OFFSET),
			flags,
			isVararg: (flags & BLUA32_PROTO_VARARG) !== 0,
			programEntry: (flags & BLUA32_PROTO_PROGRAM_ENTRY) !== 0,
			kgc,
			kn,
			upvalues,
		});
		offset += view.getUint32(offset + BLUA32_PROTO_SIZEPT_OFFSET, true);
	}

	const tableTemplates = new Array<Blua32TableTemplate>(header.tableTemplateCount);
	let templateAddress = header.tableTemplateAddress;
	for (let index = 0; index < tableTemplates.length; index += 1) {
		const headerOffset = imageOffset(templateAddress, BLUA32_TABLE_TEMPLATE_HEADER_SIZE, imageAddress, header.imageByteCount);
		const arraySize = readLE32(bytes, headerOffset + BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET);
		const hashSize = readLE32(bytes, headerOffset + BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET);
		const byteCount = blua32TableTemplateBytes(arraySize, hashSize);
		let offset = imageOffset(templateAddress, byteCount, imageAddress, header.imageByteCount) + BLUA32_TABLE_TEMPLATE_HEADER_SIZE;
		const array = new Array<Blua32EncodedConstant>(arraySize);
		for (let slot = 0; slot < arraySize; slot += 1, offset += BLUA32_TABLE_TEMPLATE_VALUE_SIZE) array[slot] = decodeConstant(offset);
		const entries: Blua32EncodedConstant[] = [];
		for (let node = 0; node < hashSize; node += 1, offset += BLUA32_TABLE_TEMPLATE_NODE_SIZE) {
			if (view.getUint32(offset + HASH_NODE_KEY_TAG, true) === ValueTag.Nil) continue;
			entries.push(decodeConstant(offset + HASH_NODE_KEY_WORD), decodeConstant(offset));
		}
		tableTemplates[index] = { address: templateAddress, array, entries, hashSize };
		templateAddress += byteCount;
	}

	const decodeNames = (tableAddress: number, count: number, baseNames: readonly string[]): string[] => {
		const tableOffset = imageOffset(tableAddress, count * BLUA32_GLOBAL_NAME_RECORD_SIZE, imageAddress, header.imageByteCount);
		const names = baseNames.slice();
		for (let index = 0; index < count; index += 1) {
			const offset = tableOffset + index * BLUA32_GLOBAL_NAME_RECORD_SIZE;
			names.push(byteStringToText(decodeString(view.getUint32(offset + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET, true))));
		}
		return names;
	};

	const globalTableOffset = imageOffset(header.globalNameTableAddress, header.globalNameCount * BLUA32_GLOBAL_NAME_RECORD_SIZE, imageAddress, header.imageByteCount);
	const constGlobals: Blua32ConstGlobal[] = [];
	for (let index = 0; index < header.globalNameCount; index += 1) {
		const offset = globalTableOffset + index * BLUA32_GLOBAL_NAME_RECORD_SIZE;
		const flags = view.getUint32(offset + BLUA32_GLOBAL_NAME_FLAGS_OFFSET, true);
		if ((flags & BLUA32_GLOBAL_CONST) === 0) continue;
		constGlobals.push({
			name: byteStringToText(decodeString(view.getUint32(offset + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET, true))),
			linked: (flags & BLUA32_GLOBAL_LINKED) !== 0,
			value: decodeConstant(offset + BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET),
		});
	}

	return {
		address: imageAddress,
		bytes,
		header,
		functions,
		tableTemplates,
		strings,
		globalNames: decodeNames(header.globalNameTableAddress, header.globalNameCount, base.globalNames),
		systemGlobalNames: decodeNames(header.systemGlobalNameTableAddress, header.systemGlobalNameCount, base.systemGlobalNames),
		constGlobals,
		rodataBytes: bytes.subarray(rodataOffset, rodataOffset + header.rodataByteCount),
		dataLoadBytes: bytes.subarray(dataLoadOffset, dataLoadOffset + header.dataByteCount),
		textBytes: bytes.subarray(textOffset, textOffset + header.textByteCount),
	};
}
