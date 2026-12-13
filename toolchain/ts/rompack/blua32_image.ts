import { byteStringFromBytes, byteStringToText } from '../../../machine/ts/common/byte_string';
import type { ProgramConstant, ProgramLinkedReference } from '../lua/compiler/program';
import { integerConstant } from '../lua/number';
import { readLE32 } from '../../../machine/ts/common/endian';
import { ValueTag } from '../../../machine/ts/spec/blua32/value';
import { HASH_NODE_KEY_TAG, HASH_NODE_KEY_WORD } from '../../../machine/ts/spec/blua32/table_format';
import {
	BLUA32_CONSTANT_ALIGNMENT,
	BLUA32_CONSTANT_PAYLOAD_OFFSET,
	BLUA32_CONSTANT_RECORD_SIZE,
	BLUA32_CONSTANT_TAG_OFFSET,
	BLUA32_FUNCTION_ALIGNMENT,
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET,
	BLUA32_FUNCTION_CONSTANT_BASE_OFFSET,
	BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET,
	BLUA32_FUNCTION_FLAGS_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET,
	BLUA32_FUNCTION_NUM_PARAMS_OFFSET,
	BLUA32_FUNCTION_RECORD_SIZE,
	BLUA32_FUNCTION_PROGRAM_ENTRY,
	BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET,
	BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_VARARG,
	BLUA32_GLOBAL_CONST,
	BLUA32_GLOBAL_LINKED,
	BLUA32_GLOBAL_NAME_ADDRESS_OFFSET,
	BLUA32_GLOBAL_NAME_FLAGS_OFFSET,
	BLUA32_GLOBAL_NAME_RECORD_SIZE,
	BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET,
	BLUA32_IMAGE_BSS_ADDRESS_OFFSET,
	BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_CONSTANT_COUNT_OFFSET,
	BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_DATA_ADDRESS_OFFSET,
	BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET,
	BLUA32_IMAGE_FLAGS_OFFSET,
	BLUA32_IMAGE_FUNCTION_COUNT_OFFSET,
	BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET,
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
	BLUA32_UPVALUE_INDEX_MASK,
	BLUA32_UPVALUE_IN_STACK_MASK,
	BLUA32_UPVALUE_IMMUTABLE_MASK,
	type UpvalueDesc,
	BLUA32_UPVALUE_RECORD_SIZE,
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
	functionTableAddress: number;
	functionCount: number;
	constantTableAddress: number;
	constantCount: number;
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

export type Blua32FunctionRecord = {
	address: number;
	codeAddress: number;
	codeByteCount: number;
	numParams: number;
	maxStack: number;
	flags: number;
	upvalueTableAddress: number;
	/** This function's K operands index constants[constantBase + k]. */
	constantBase: number;
	constantCount: number;
	isVararg: boolean;
	programEntry: boolean;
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
	functions: Blua32FunctionRecord[];
	constants: Blua32EncodedConstant[];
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

// Runtime-compiled function records are ordinary mapped-memory records rather
// than members of the linked ROM table. Return -1 when the physical address
// therefore has no linked function index.
export function blua32FunctionIndexAtAddress(image: Blua32ImageLayout, functionAddress: number): number {
	const tableOffset = functionAddress - image.header.functionTableAddress;
	if (tableOffset < 0
		|| tableOffset >= image.header.functionCount * BLUA32_FUNCTION_RECORD_SIZE
		|| tableOffset % BLUA32_FUNCTION_RECORD_SIZE !== 0) {
		return -1;
	}
	return tableOffset / BLUA32_FUNCTION_RECORD_SIZE;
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
		functionTableAddress: readLE32(bytes, BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET),
		functionCount: readLE32(bytes, BLUA32_IMAGE_FUNCTION_COUNT_OFFSET),
		constantTableAddress: readLE32(bytes, BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET),
		constantCount: readLE32(bytes, BLUA32_IMAGE_CONSTANT_COUNT_OFFSET),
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
	if ((header.functionTableAddress & (BLUA32_FUNCTION_ALIGNMENT - 1)) !== 0) {
		throw new Error('BLua32 function table is not aligned.');
	}
	if ((header.textAddress & 3) !== 0 || (header.textByteCount & 3) !== 0) {
		throw new Error('BLua32 text is not word aligned.');
	}
	const functionTableOffset = imageOffset(
		header.functionTableAddress,
		header.functionCount * BLUA32_FUNCTION_RECORD_SIZE,
		imageAddress,
		header.imageByteCount,
	);
	if ((header.constantTableAddress & (BLUA32_CONSTANT_ALIGNMENT - 1)) !== 0
		|| (header.tableTemplateAddress & (BLUA32_TABLE_TEMPLATE_ALIGNMENT - 1)) !== 0) {
		throw new Error('BLua32 constant or template table is not aligned.');
	}
	imageOffset(header.constantTableAddress, header.constantCount * BLUA32_CONSTANT_RECORD_SIZE, imageAddress, header.imageByteCount);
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
	const functions = new Array<Blua32FunctionRecord>(header.functionCount);
	for (let index = 0; index < functions.length; index += 1) {
		const offset = functionTableOffset + index * BLUA32_FUNCTION_RECORD_SIZE;
		const address = header.functionTableAddress + index * BLUA32_FUNCTION_RECORD_SIZE;
		const codeAddress = view.getUint32(offset + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, true);
		const codeByteCount = view.getUint32(offset + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, true);
		const flags = view.getUint32(offset + BLUA32_FUNCTION_FLAGS_OFFSET, true);
		const upvalueTableAddress = view.getUint32(offset + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET, true);
		const upvalueCount = view.getUint32(offset + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, true);
		if ((codeAddress & 3) !== 0 || (codeByteCount & 3) !== 0
			|| codeAddress < header.textAddress
			|| codeAddress + codeByteCount > header.textAddress + header.textByteCount) {
			throw new Error('BLua32 function text range is invalid.');
		}
		const constantBase = view.getUint32(offset + BLUA32_FUNCTION_CONSTANT_BASE_OFFSET, true);
		const constantCount = view.getUint32(offset + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET, true);
		if (constantBase > header.constantCount || constantCount > header.constantCount - constantBase) {
			throw new Error('BLua32 function constant range is invalid.');
		}
		const upvalueTableOffset = imageOffset(
			upvalueTableAddress,
			upvalueCount * BLUA32_UPVALUE_RECORD_SIZE,
			imageAddress,
			header.imageByteCount,
		);
		const upvalues = new Array<UpvalueDesc>(upvalueCount);
		for (let upvalueIndex = 0; upvalueIndex < upvalueCount; upvalueIndex += 1) {
			const word = view.getUint32(upvalueTableOffset + upvalueIndex * BLUA32_UPVALUE_RECORD_SIZE, true);
			upvalues[upvalueIndex] = {
				inStack: (word & BLUA32_UPVALUE_IN_STACK_MASK) !== 0,
				immutable: (word & BLUA32_UPVALUE_IMMUTABLE_MASK) !== 0,
				index: word & BLUA32_UPVALUE_INDEX_MASK,
			};
		}
		functions[index] = {
			address,
			codeAddress,
			codeByteCount,
			numParams: view.getUint32(offset + BLUA32_FUNCTION_NUM_PARAMS_OFFSET, true),
			maxStack: view.getUint32(offset + BLUA32_FUNCTION_MAX_STACK_OFFSET, true),
			flags,
			upvalueTableAddress,
			constantBase,
			constantCount,
			isVararg: (flags & BLUA32_FUNCTION_VARARG) !== 0,
			programEntry: (flags & BLUA32_FUNCTION_PROGRAM_ENTRY) !== 0,
			upvalues,
		};
	}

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
		const payload = view.getUint32(offset + BLUA32_CONSTANT_PAYLOAD_OFFSET, true);
		switch (view.getUint32(offset + BLUA32_CONSTANT_TAG_OFFSET, true)) {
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

	const constantTableOffset = header.constantTableAddress - imageAddress;
	const constants = new Array<Blua32EncodedConstant>(header.constantCount);
	for (let index = 0; index < constants.length; index += 1) {
		constants[index] = decodeConstant(constantTableOffset + index * BLUA32_CONSTANT_RECORD_SIZE);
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
		constants,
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
