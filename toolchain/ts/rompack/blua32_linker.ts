import { textToByteString } from '../../../machine/ts/common/byte_string';
import { integerConstant, numberConstantValue, type NumberConstant } from '../lua/number';
import type { ProgramConstant } from '../lua/compiler/program';
import { inlineCallSiteChainsEqual } from '../lua/compiler/inline_debug';
import { StaticDeclarationKind } from '../lua/compiler/declaration_kind';
import {
	INSTRUCTION_BYTES,
	instructionAD,
	readInstructionWord,
	writeInstructionWord,
} from '../../../machine/ts/spec/blua32/instruction_format';
import {
	BLUA32_KGC_SIZE, BLUA32_KN_SIZE,
	BLUA32_PROTO_ALIGNMENT, BLUA32_PROTO_FLAGS_OFFSET, BLUA32_PROTO_FRAMESIZE_OFFSET, BLUA32_PROTO_K_OFFSET,
	BLUA32_PROTO_NUMPARAMS_OFFSET, BLUA32_PROTO_PROGRAM_ENTRY, BLUA32_PROTO_SIZE, BLUA32_PROTO_SIZEBC_OFFSET,
	BLUA32_PROTO_SIZEKGC_OFFSET, BLUA32_PROTO_SIZEKN_OFFSET, BLUA32_PROTO_SIZEPT_OFFSET, BLUA32_PROTO_SIZEUV_OFFSET,
	BLUA32_MAX_UPVALUES, BLUA32_PROTO_UV_OFFSET, BLUA32_PROTO_VARARG, BLUA32_STRING_RECORD_ROM_FLAG, BLUA32_UV_IMMUTABLE, BLUA32_UV_LOCAL, BLUA32_UV_SIZE,
	blua32ProtoLayout,
	BLUA32_GLOBAL_CONST,
	BLUA32_GLOBAL_LINKED,
	BLUA32_GLOBAL_NAME_ADDRESS_OFFSET,
	BLUA32_GLOBAL_NAME_ALIGNMENT,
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
	BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET,
	BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET,
	BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_STRING_INDEX_ADDRESS_OFFSET,
	BLUA32_IMAGE_TEXT_ADDRESS_OFFSET,
	BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET,
	BLUA32_TABLE_TEMPLATE_ALIGNMENT,
	BLUA32_TABLE_TEMPLATE_HEADER_SIZE,
	BLUA32_TABLE_TEMPLATE_NODE_SIZE,
	BLUA32_TABLE_TEMPLATE_VALUE_SIZE,
	blua32TableTemplateBytes,
} from '../../../machine/ts/spec/blua32/image_format';
import {
	alignBlua32ImageOffset,
	BLUA32_SYSTEM_IMAGE_BASE,
	decodeBlua32Image,
	type Blua32ImageBase,
	type Blua32ImageLayout,
} from './blua32_image';
import { TableTemplateBuilder } from './blua32_table_template';
import { VALUE_TAG_OFFSET, ValueTag, canonicalTableKey, valueFromTag, type Value } from '../../../machine/ts/spec/blua32/value';
import { staticTableNode } from '../../../machine/ts/spec/blua32/static_table';
import { tableHashCapacity } from '../../../machine/ts/spec/blua32/table_format';
import {
	type Blua32DebugMetadata,
	type Blua32InlineCallSite,
	type Blua32ModuleFunction,
	type Blua32StaticDeclarationDebug,
	type Blua32SymbolsImage,
} from './blua32_symbols';
import type {
	ProgramBssSymbol,
	ProgramConstValueReloc,
	ProgramStorageAddress,
	ProgramCartObjectImage,
	ProgramDataSymbol,
	ProgramRodataSymbol,
	ProgramGlobalSlotReloc,
	ProgramLinkValueExpression,
	ProgramSystemObjectImage,
	ProgramDataObject,
	ProgramObjectDataSection,
	ProgramStorageSymbol,
} from '../lua/compiler/program_object';
import type {
	ProgramFunctionConstant,
	ProgramLinkedReference,
	ProgramMetadata,
	ProgramRuntimeSymbols,
	ProgramTableTemplate,
	ProgramTemplateValue,
} from '../lua/compiler/program';
import { RAM_BASE, SYSTEM_BLUA32_IMAGE_ADDRESS } from '../../../machine/ts/spec/bmsx/memory_map';
import { writeLE32 } from '../../../machine/ts/common/endian';
import { fmix32, hashText } from '../../../machine/ts/common/hash';
import { Blua32RomStringLayout } from './blua32_rom_strings';
import { blua32BiosImports, type Blua32BiosImports } from './blua32_bios_imports';
import { MACHINE_STRINGS_END_ADDRESS } from '../../../machine/ts/spec/blua32/machine_strings';
import { evaluateProgramLinkValueExpression } from '../lua/compiler/compile_time_number';
import { compileError } from '../lua/errors';
import type { LuaSourceRange } from '../lua/syntax/ast';

type LinkedValueReloc =
	| { kind: 'value'; valueOffset: number; modulePath: string; expression: ProgramLinkValueExpression }
	| { kind: 'word'; valueOffset: number; modulePath: string; expression: ProgramLinkValueExpression; range: LuaSourceRange };

export type LinkedDataSymbol = { address: number; byteCount: number };

export type LinkedBlua32ImageBase = {
	bytes: Uint8Array;
	layout: Blua32ImageLayout;
	/** What the image links against. Tooling only. */
	base: Blua32ImageBase;
	symbols: Blua32SymbolsImage;
	linkValueRelocs: readonly LinkedValueReloc[];
	/** Where the link placed every data object symbol, by name. */
	dataSymbols: ReadonlyMap<string, LinkedDataSymbol>;
	startupFunctionAddress: number;
	irqFunctionAddress: number;
	exceptionFunctionAddress: number;
};

export type LinkedCartBlua32Image = LinkedBlua32ImageBase & {
	domain: 'cart';
};

export type LinkedSystemBlua32Image = LinkedBlua32ImageBase & {
	domain: 'system';
	biosImports: Blua32BiosImports;
};

export type LinkedBlua32Image = LinkedCartBlua32Image | LinkedSystemBlua32Image;

type ObjectConstant = ProgramConstant | ProgramLinkedReference;

type GlobalNameLayout = {
	/** Bank names by slot: the base's names, then the image's own. */
	names: string[];
	baseCount: number;
	slotByObjectSlot: Uint32Array;
};

type ImageBuildInputBase = {
	metadata: ProgramMetadata;
	/** Converter outputs placed after the object's rodata and data; their symbols name link values. */
	dataObjects: readonly ProgramDataObject[];
	/** Link values the image's other objects do not define, by export name. */
	linkValues: ReadonlyMap<string, number> | undefined;
	loadAddress: number;
	dataAddress: number;
	ramByteCount: number;
	globalNames: ReadonlyArray<string>;
	systemGlobalNames: ReadonlyArray<string>;
	base: Blua32ImageBase;
};

type ImageBuildInput = ImageBuildInputBase & (
	| { domain: 'system'; object: ProgramSystemObjectImage }
	| { domain: 'cart'; object: ProgramCartObjectImage }
);

function hashInlineCallSiteChain(
	chain: ReadonlyArray<Blua32InlineCallSite>,
	textHashes: Map<string, number>,
): number {
	let hash = fmix32(chain.length);
	for (let index = 0; index < chain.length; index += 1) {
		const callSite = chain[index];
		let functionHash = textHashes.get(callSite.calleeFunctionId);
		if (functionHash === undefined) {
			functionHash = hashText(callSite.calleeFunctionId);
			textHashes.set(callSite.calleeFunctionId, functionHash);
		}
		let pathHash = textHashes.get(callSite.callRange.path);
		if (pathHash === undefined) {
			pathHash = hashText(callSite.callRange.path);
			textHashes.set(callSite.callRange.path, pathHash);
		}
		hash = fmix32(hash ^ functionHash);
		hash = fmix32(hash ^ pathHash);
		hash = fmix32(hash ^ callSite.callRange.start.line);
		hash = fmix32(hash ^ callSite.callRange.start.column);
		hash = fmix32(hash ^ callSite.callRange.end.line);
		hash = fmix32(hash ^ callSite.callRange.end.column);
	}
	return hash;
}

function buildDebugInlineCallSiteTable(
	chainsByWord: ReadonlyArray<ReadonlyArray<Blua32InlineCallSite>>,
): Pick<Blua32DebugMetadata, 'debugInlineCallSiteChains' | 'debugInlineCallSiteChainIds'> {
	const rootChain: readonly [] = [];
	const debugInlineCallSiteChains: Array<ReadonlyArray<Blua32InlineCallSite>> = [rootChain];
	const debugInlineCallSiteChainIds = new Array<number>(chainsByWord.length);
	const chainIdByIdentity = new WeakMap<ReadonlyArray<Blua32InlineCallSite>, number>();
	const chainIdsByHash = new Map<number, number[]>();
	const textHashes = new Map<string, number>();
	for (let wordIndex = 0; wordIndex < chainsByWord.length; wordIndex += 1) {
		const chain = chainsByWord[wordIndex];
		if (chain.length === 0) {
			debugInlineCallSiteChainIds[wordIndex] = 0;
			continue;
		}
		let chainId = chainIdByIdentity.get(chain);
		if (chainId === undefined) {
			const hash = hashInlineCallSiteChain(chain, textHashes);
			const candidateIds = chainIdsByHash.get(hash);
			if (candidateIds !== undefined) {
				for (let index = 0; index < candidateIds.length; index += 1) {
					const candidateId = candidateIds[index];
					if (inlineCallSiteChainsEqual(chain, debugInlineCallSiteChains[candidateId])) {
						chainId = candidateId;
						break;
					}
				}
			}
			if (chainId === undefined) {
				chainId = debugInlineCallSiteChains.length;
				debugInlineCallSiteChains.push(chain);
				if (candidateIds === undefined) {
					chainIdsByHash.set(hash, [chainId]);
				} else {
					candidateIds.push(chainId);
				}
			}
			chainIdByIdentity.set(chain, chainId);
		}
		debugInlineCallSiteChainIds[wordIndex] = chainId;
	}
	return { debugInlineCallSiteChains, debugInlineCallSiteChainIds };
}

function assertStaticRamFits(baseAddress: number, byteCount: number, ramByteCount: number): void {
	const ramEndAddress = RAM_BASE + ramByteCount;
	if (baseAddress > ramEndAddress || byteCount > ramEndAddress - baseAddress) {
		throw new Error('BLua32 static storage exceeds RAM.');
	}
}

const NO_SYMBOLS: readonly ProgramBssSymbol[] = [];

/** A section starts at its strictest symbol alignment, at least a word. */
function alignDataObject(offset: number, section: { symbols: readonly ProgramStorageSymbol[] }): number {
	let alignment = 4;
	for (const symbol of section.symbols) if (symbol.alignment > alignment) alignment = symbol.alignment;
	return (offset + alignment - 1) & ~(alignment - 1);
}

function resolveConstValueRelocation(
	reloc: ProgramConstValueReloc | ProgramStorageAddress,
	dataSymbols: ReadonlyArray<ProgramDataSymbol>,
	dataAddress: number,
	dataLoadAddress: number,
	bssSymbols: ReadonlyArray<ProgramBssSymbol>,
	bssAddress: number,
	rodataSymbols: ReadonlyArray<ProgramRodataSymbol>,
	rodataAddress: number,
	values: ReadonlyMap<string, number> | undefined,
): NumberConstant {
	switch (reloc.kind) {
		case 'data_addr':
			return integerConstant(dataAddress + dataSymbols[reloc.symbolIndex].offset + reloc.addend);
		case 'data_lma_addr':
			return integerConstant(dataLoadAddress + dataSymbols[reloc.symbolIndex].offset + reloc.addend);
		case 'bss_addr':
			return integerConstant(bssAddress + bssSymbols[reloc.symbolIndex].offset + reloc.addend);
		case 'rodata_addr':
			return integerConstant(rodataAddress + rodataSymbols[reloc.symbolIndex].offset + reloc.addend);
		case 'link_value':
			return evaluateProgramLinkValueExpression(reloc.expression, values);
	}
}

function resolveConstValues(
	constants: ReadonlyArray<ObjectConstant>,
	relocs: ReadonlyArray<ProgramConstValueReloc>,
	dataSymbols: ReadonlyArray<ProgramDataSymbol>,
	dataAddress: number,
	dataLoadAddress: number,
	bssSymbols: ReadonlyArray<ProgramBssSymbol>,
	bssAddress: number,
	rodataSymbols: ReadonlyArray<ProgramRodataSymbol>,
	rodataAddress: number,
	values: ReadonlyMap<string, number> | undefined,
): ObjectConstant[] {
	const resolved = constants.slice();
	for (let index = 0; index < relocs.length; index += 1) {
		const reloc = relocs[index];
		resolved[reloc.constIndex] = resolveConstValueRelocation(
			reloc,
			dataSymbols,
			dataAddress,
			dataLoadAddress,
			bssSymbols,
			bssAddress,
			rodataSymbols,
			rodataAddress,
			values,
		);
	}
	return resolved;
}

function functionAddressesById(ids: ReadonlyArray<string>, addresses: ReadonlyArray<number>): Map<string, number> {
	const addressById = new Map<string, number>();
	for (let index = 0; index < ids.length; index += 1) {
		addressById.set(ids[index], addresses[index]);
	}
	return addressById;
}

function moduleAddressesByPath(entries: ReadonlyArray<Blua32ModuleFunction>): Map<string, number> {
	const addresses = new Map<string, number>();
	for (let index = 0; index < entries.length; index += 1) {
		addresses.set(entries[index].path, entries[index].address);
	}
	return addresses;
}

// GETGL/SETGL D names the bank slot (LuaJIT keeps globals in a table; BMSX
// keeps the link-time slot in the word).
function rewriteGlobalSlotRelocations(
	code: Uint8Array,
	relocs: ReadonlyArray<ProgramGlobalSlotReloc>,
	globalSlotByObjectSlot: Uint32Array,
	systemGlobalSlotByObjectSlot: Uint32Array,
): void {
	for (let index = 0; index < relocs.length; index += 1) {
		const reloc = relocs[index];
		const slot = reloc.kind === 'gl'
			? globalSlotByObjectSlot[reloc.objectSlot]
			: systemGlobalSlotByObjectSlot[reloc.objectSlot];
		const word = readInstructionWord(code, reloc.wordIndex);
		writeInstructionWord(code, reloc.wordIndex, instructionAD(word & 0xff, (word >>> 8) & 0xff, slot));
	}
}

type FunctionConstantAddresses = {
	functionAddressByProtoIndex: ReadonlyArray<number>;
	functionAddressByProtoId: ReadonlyMap<string, number>;
	localModuleAddressByPath: ReadonlyMap<string, number>;
	templateAddressByIndex: ReadonlyMap<number, number>;
};

// A kn constant as a linked Value.
function resolveFunctionConstant(
	constant: ProgramFunctionConstant,
	constants: ReadonlyArray<ObjectConstant>,
	addresses: FunctionConstantAddresses,
): ObjectConstant {
	switch (constant.kind) {
		case 'value':
			return constants[constant.constIndex];
		case 'integer':
			return integerConstant(constant.value);
		case 'proto': case 'module_init': case 'template':
			throw new Error('A collectable constant is not a Value.');
		case 'rom_function':
			return { kind: 'rom_function', address: addresses.functionAddressByProtoId.get(constant.protoId)! };
		case 'builtin':
			return constant;
		case 'system_function':
			return { kind: 'rom_function', address: constant.address };
		case 'rom_table':
			return { kind: 'rom_table', address: addresses.templateAddressByIndex.get(constant.templateIndex)! };
		case 'system_table':
			return { kind: 'rom_table', address: constant.address };
	}
}

// A name the base has keeps its slot; the image appends its other names after
// the base's.
const NO_CONST_GLOBALS: ProgramRuntimeSymbols['constGlobals'] = {};

function layoutGlobalNames(
	objectNames: ReadonlyArray<string>,
	baseNames: ReadonlyArray<string>,
): GlobalNameLayout {
	const names = Array.from(baseNames);
	const slotByName = new Map<string, number>();
	const slotOf = (name: string): number => {
		let slot = slotByName.get(name);
		if (slot === undefined) {
			slot = names.length;
			names.push(name);
			slotByName.set(name, slot);
		}
		return slot;
	};
	for (let slot = 0; slot < names.length; slot += 1) {
		slotByName.set(names[slot], slot);
	}
	const slotByObjectSlot = new Uint32Array(objectNames.length);
	for (let objectSlot = 0; objectSlot < objectNames.length; objectSlot += 1) {
		slotByObjectSlot[objectSlot] = slotOf(objectNames[objectSlot]);
	}
	return { names, baseCount: baseNames.length, slotByObjectSlot };
}

function buildImage(input: ImageBuildInput & { domain: 'system' }): LinkedSystemBlua32Image;
function buildImage(input: ImageBuildInput & { domain: 'cart' }): LinkedCartBlua32Image;
function buildImage(input: ImageBuildInput): LinkedBlua32Image {
	const object = input.object;
	const text = object.sections.text;
	const rodata = object.sections.rodata;
	const data = object.sections.data;
	const bss = object.sections.bss;
	const globalNameLayout = layoutGlobalNames(input.globalNames, input.base.globalNames);
	const systemGlobalNameLayout = layoutGlobalNames(input.systemGlobalNames, input.base.systemGlobalNames);
	// Prototypes in order: function n is prototype n.
	const functionCount = text.protos.length;

	// Static table records: TDUP's templates (LuaJIT KGC tables) and the ROM
	// tables the image's constants, linked names and module table reach, with
	// the ROM tables those hold, in first-reached order.
	const templateOrdinalByIndex = new Map<number, number>();
	const functionConstants: ProgramFunctionConstant[] = [];
	for (const proto of text.protos) functionConstants.push(...proto.kgc, ...proto.kn);
	const templates: ProgramTableTemplate[] = [];
	const templateIndices: number[] = [];
	const reachTemplate = (templateIndex: number): void => {
		if (templateOrdinalByIndex.has(templateIndex)) return;
		const template = rodata.tableTemplates[templateIndex];
		templateOrdinalByIndex.set(templateIndex, templates.length);
		templates.push(template);
		templateIndices.push(templateIndex);
		for (const values of [template.array, template.entries]) {
			for (const value of values) if (typeof value !== 'number' && value.kind === 'rom_table') reachTemplate(value.templateIndex);
		}
	};
	for (const entry of functionConstants) {
		if (entry.kind === 'template' || entry.kind === 'rom_table') reachTemplate(entry.templateIndex);
	}
	const constGlobals = object.link.symbols.constGlobals;
	for (const name in constGlobals) {
		const linked = constGlobals[name];
		if (linked !== null && linked.kind === 'rom_table') reachTemplate(linked.templateIndex);
	}
	const moduleTable = object.link.symbols.moduleTable;
	if (moduleTable !== null) reachTemplate(moduleTable);
	const stringIndex = object.link.symbols.stringIndex;
	if (stringIndex !== null) reachTemplate(stringIndex);

	// The system image's machine strings follow its header.
	let offset = input.domain === 'system' ? MACHINE_STRINGS_END_ADDRESS - input.loadAddress : BLUA32_IMAGE_HEADER_SIZE;
	const rodataOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
	offset = rodataOffset + rodata.bytes.byteLength;
	// Data objects extend the image's rodata and data; their symbols are link values.
	const dataObjectRodataOffsets: number[] = [];
	const dataObjectDataOffsets: number[] = [];
	const dataSymbols = new Map<string, LinkedDataSymbol>();
	// Without link values, exports resolve to their placeholders.
	let values = input.linkValues === undefined ? undefined : new Map(input.linkValues);
	const place = (section: ProgramObjectDataSection, at: number, base: number, offsets: number[]): number => {
		at = alignDataObject(at, section);
		offsets.push(at);
		for (const symbol of section.symbols) {
			const address = base + at + symbol.offset;
			dataSymbols.set(symbol.name, { address, byteCount: symbol.byteCount });
			(values ??= new Map()).set(symbol.name, address);
		}
		return at + section.bytes.byteLength;
	};
	for (const dataObject of input.dataObjects) offset = place(dataObject.rodata, offset, input.loadAddress, dataObjectRodataOffsets);
	const rodataByteCount = offset - rodataOffset;
	const dataLoadOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
	// Object data follows the program's data, at the same distance in ROM and RAM.
	let dataByteCount = data.bytes.byteLength;
	for (const dataObject of input.dataObjects) dataByteCount = place(dataObject.data, dataByteCount, input.dataAddress, dataObjectDataOffsets);
	if (dataByteCount !== data.bytes.byteLength) dataByteCount = alignDataObject(dataByteCount, bss);
	const bssAddress = input.dataAddress + dataByteCount;
	assertStaticRamFits(RAM_BASE, bssAddress + bss.byteCount - RAM_BASE, input.ramByteCount);
	offset = dataLoadOffset + dataByteCount;
	const strings = new Blua32RomStringLayout(input.loadAddress + offset, input.base, input.domain === 'system');
	for (const entry of functionConstants) {
		if (entry.kind !== 'value') continue;
		const value = rodata.constPool[entry.constIndex];
		if (typeof value === 'string') strings.add(value);
	}
	for (const reloc of object.link.storageRelocs) {
		if (reloc.kind === 'string') strings.add(rodata.constPool[reloc.constIndex] as string);
	}
	for (const template of templates) {
		for (const values of [template.array, template.entries]) {
			for (const index of values) {
				if (typeof index !== 'number') continue;
				const value = rodata.constPool[index];
				if (typeof value === 'string') strings.add(value);
			}
		}
	}
	const ownGlobalNames = globalNameLayout.names.slice(globalNameLayout.baseCount);
	const ownSystemGlobalNames = systemGlobalNameLayout.names.slice(systemGlobalNameLayout.baseCount);
	for (const name of ownGlobalNames) strings.add(textToByteString(name));
	for (const name of ownSystemGlobalNames) strings.add(textToByteString(name));
	offset = strings.endAddress - input.loadAddress;
	const constantValue = (value: ObjectConstant): Value => {
		if (value === null) return valueFromTag(ValueTag.Nil);
		if (value === false) return valueFromTag(ValueTag.False);
		if (value === true) return valueFromTag(ValueTag.True);
		if (typeof value === 'string') return valueFromTag(ValueTag.String, strings.addressOf(value));
		switch (value.kind) {
			case 'builtin': return valueFromTag(ValueTag.BuiltinFunction, value.id);
			case 'rom_function': return valueFromTag(ValueTag.RomFunction, value.address);
			case 'rom_table': return valueFromTag(ValueTag.RomTable, value.address);
			case 'integer': return valueFromTag(ValueTag.Integer, value.word);
			case 'float': return valueFromTag(ValueTag.Float, value.word);
		}
	};
	// A record's size follows from its parts; its content waits for the addresses.
	const templateOffsets = new Array<number>(templates.length);
	let templateByteCount = 0;
	for (let ordinal = 0; ordinal < templates.length; ordinal += 1) {
		templateOffsets[ordinal] = templateByteCount;
		templateByteCount += blua32TableTemplateBytes(templates[ordinal].array.length, tableHashCapacity(templates[ordinal].keyedFields));
	}
	const tableTemplateOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_TABLE_TEMPLATE_ALIGNMENT);
	offset = tableTemplateOffset + templateByteCount;
	const globalNameTableOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_GLOBAL_NAME_ALIGNMENT);
	offset = globalNameTableOffset + ownGlobalNames.length * BLUA32_GLOBAL_NAME_RECORD_SIZE;
	const systemGlobalNameTableOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_GLOBAL_NAME_ALIGNMENT);
	offset = systemGlobalNameTableOffset + ownSystemGlobalNames.length * BLUA32_GLOBAL_NAME_RECORD_SIZE;
	const stringBucketOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
	const stringBucketCount = strings.bucketCount();
	offset = stringBucketOffset + 4 * stringBucketCount;
	// TEXT: each prototype with its bytecode, constants and upvalue list (lj_parse.c fs_finish).
	const textOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_PROTO_ALIGNMENT);
	const protoOffsets = new Array<number>(functionCount);
	const protoLayouts = new Array<ReturnType<typeof blua32ProtoLayout>>(functionCount);
	const functionAddresses = new Array<number>(functionCount);
	let textByteCount = 0;
	for (let slot = 0; slot < functionCount; slot += 1) {
		const proto = text.protos[slot];
		const layout = blua32ProtoLayout(proto.codeLen / INSTRUCTION_BYTES, proto.kgc.length, proto.kn.length, proto.upvalueDescs.length);
		protoOffsets[slot] = textOffset + textByteCount;
		protoLayouts[slot] = layout;
		functionAddresses[slot] = input.loadAddress + protoOffsets[slot] + BLUA32_PROTO_SIZE;
		textByteCount += layout.sizept;
	}
	const imageByteCount = textOffset + textByteCount;

	const moduleFunctions = new Array<Blua32ModuleFunction>(rodata.moduleProtos.length);
	for (let index = 0; index < moduleFunctions.length; index += 1) {
		const entry = rodata.moduleProtos[index];
		moduleFunctions[index] = { path: entry.path, address: functionAddresses[entry.protoIndex] };
	}
	const localFunctionAddressById = functionAddressesById(
		object.link.symbols.protoIds,
		functionAddresses,
	);
	const templateAddressByIndex = new Map<number, number>();
	for (let ordinal = 0; ordinal < templates.length; ordinal += 1) {
		templateAddressByIndex.set(templateIndices[ordinal], input.loadAddress + tableTemplateOffset + templateOffsets[ordinal]);
	}
	const localModuleAddressByPath = moduleAddressesByPath(moduleFunctions);

	const code = text.code.slice();
	rewriteGlobalSlotRelocations(
		code,
		input.object.link.globalSlotRelocs,
		globalNameLayout.slotByObjectSlot,
		systemGlobalNameLayout.slotByObjectSlot,
	);

	const rodataAddress = input.loadAddress + rodataOffset;
	const dataLoadAddress = input.loadAddress + dataLoadOffset;
	const objectConstants = resolveConstValues(
		rodata.constPool,
		object.link.constValueRelocs,
		data.symbols,
		input.dataAddress,
		dataLoadAddress,
		bss.symbols,
		bssAddress,
		rodata.symbols,
		rodataAddress,
		values,
	);
	const functionConstantAddresses: FunctionConstantAddresses = {
		functionAddressByProtoIndex: functionAddresses,
		functionAddressByProtoId: localFunctionAddressById,
		localModuleAddressByPath,
		templateAddressByIndex,
	};
	const linkValueByObjectIndex = new Map<number, Extract<ProgramConstValueReloc, { kind: 'link_value' }>>();
	for (const reloc of object.link.constValueRelocs)
		if (reloc.kind === 'link_value') linkValueByObjectIndex.set(reloc.constIndex, reloc);
	const linkValueRelocs: LinkedValueReloc[] = [];
	const recordLinkValue = (objectIndex: number, valueOffset: number): void => {
		const reloc = linkValueByObjectIndex.get(objectIndex);
		if (reloc !== undefined) linkValueRelocs.push({ kind: 'value', valueOffset, modulePath: reloc.modulePath, expression: reloc.expression });
	};
	// The records in their table storage layout, with final String ids and addresses.
	const templateValue = (value: ProgramTemplateValue): Value => constantValue(typeof value === 'number'
		? objectConstants[value]
		: resolveFunctionConstant(value, objectConstants, functionConstantAddresses));
	const linkedTemplates = templates.map((template, ordinal) => {
		const linked = new TableTemplateBuilder(template.array.length, template.keyedFields);
		for (let slot = 0; slot < template.array.length; slot += 1) {
			linked.set(valueFromTag(ValueTag.Integer, slot + 1), templateValue(template.array[slot]));
		}
		for (let index = 0; index < template.entries.length; index += 2) {
			linked.set(templateValue(template.entries[index]), templateValue(template.entries[index + 1]));
		}
		linked.finish();
		const record = tableTemplateOffset + templateOffsets[ordinal] + BLUA32_TABLE_TEMPLATE_HEADER_SIZE;
		for (let slot = 0; slot < template.array.length; slot += 1) {
			const value = template.array[slot];
			if (typeof value === 'number') recordLinkValue(value, record + slot * BLUA32_TABLE_TEMPLATE_VALUE_SIZE);
		}
		for (let index = 0; index < template.entries.length; index += 2) {
			const value = template.entries[index + 1];
			if (typeof value !== 'number' || !linkValueByObjectIndex.has(value)) continue;
			const node = staticTableNode(linked.nodes, 0, linked.hashSize, canonicalTableKey(templateValue(template.entries[index])));
			recordLinkValue(value, record + template.array.length * BLUA32_TABLE_TEMPLATE_VALUE_SIZE + node * BLUA32_TABLE_TEMPLATE_NODE_SIZE);
		}
		return linked;
	});
	const bytes = new Uint8Array(imageByteCount);
	writeLE32(bytes, BLUA32_IMAGE_MAGIC_OFFSET, BLUA32_IMAGE_MAGIC);
	writeLE32(bytes, BLUA32_IMAGE_BYTE_COUNT_OFFSET, imageByteCount);
	writeLE32(bytes, BLUA32_IMAGE_FLAGS_OFFSET, 0);
	writeLE32(bytes, BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET, input.loadAddress + globalNameTableOffset);
	writeLE32(bytes, BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET, ownGlobalNames.length);
	writeLE32(bytes, BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET, input.loadAddress + systemGlobalNameTableOffset);
	writeLE32(bytes, BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET, ownSystemGlobalNames.length);
	writeLE32(bytes, BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET, input.loadAddress + stringBucketOffset);
	writeLE32(bytes, BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET, stringBucketCount);
	writeLE32(bytes, BLUA32_IMAGE_RODATA_ADDRESS_OFFSET, rodataAddress);
	writeLE32(bytes, BLUA32_IMAGE_RODATA_BYTE_COUNT_OFFSET, rodataByteCount);
	writeLE32(bytes, BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET, dataLoadAddress);
	writeLE32(bytes, BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET, dataByteCount);
	writeLE32(bytes, BLUA32_IMAGE_DATA_ADDRESS_OFFSET, input.dataAddress);
	writeLE32(bytes, BLUA32_IMAGE_BSS_ADDRESS_OFFSET, bssAddress);
	writeLE32(bytes, BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET, bss.byteCount);
	writeLE32(bytes, BLUA32_IMAGE_TEXT_ADDRESS_OFFSET, input.loadAddress + textOffset);
	writeLE32(bytes, BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET, textByteCount);
	writeLE32(bytes, BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET, input.loadAddress + tableTemplateOffset);
	writeLE32(bytes, BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET, templates.length);
	writeLE32(bytes, BLUA32_IMAGE_MODULE_TABLE_ADDRESS_OFFSET, moduleTable === null ? 0 : templateAddressByIndex.get(moduleTable)!);
	writeLE32(bytes, BLUA32_IMAGE_STRING_INDEX_ADDRESS_OFFSET, stringIndex === null ? 0 : templateAddressByIndex.get(stringIndex)!);

	const writeValue = (valueOffset: number, value: Value): void => {
		writeLE32(bytes, valueOffset, value >>> 0);
		writeLE32(bytes, valueOffset + VALUE_TAG_OFFSET, (value - (value >>> 0)) / 0x1_0000_0000);
	};
	// A collectable constant: a String id, a prototype or a static table record.
	const kgcWord = (constant: ProgramFunctionConstant): number => {
		switch (constant.kind) {
			case 'value': return strings.addressOf(objectConstants[constant.constIndex] as string);
			case 'proto': return functionAddresses[constant.protoIndex] - BLUA32_PROTO_SIZE;
			case 'module_init': {
				const address = localModuleAddressByPath.get(constant.symbol);
				if (address === undefined) {
					throw new Error(`BLua32 module initializer '${constant.symbol}' is not part of this executable image.`);
				}
				return address - BLUA32_PROTO_SIZE;
			}
			case 'template': return templateAddressByIndex.get(constant.templateIndex)!;
			default: throw new Error('A Value constant is not collectable.');
		}
	};
	const debugWords = imageByteCount / INSTRUCTION_BYTES - textOffset / INSTRUCTION_BYTES;
	const debugRanges = new Array<ProgramMetadata['debugRanges'][number]>(debugWords).fill(null);
	const debugInlineCallSites = new Array<ProgramMetadata['debugInlineCallSites'][number]>(debugWords).fill([]);
	for (let slot = 0; slot < functionCount; slot += 1) {
		const proto = text.protos[slot], layout = protoLayouts[slot], at = protoOffsets[slot];
		const sizebc = proto.codeLen / INSTRUCTION_BYTES;
		writeLE32(bytes, at, ValueTag.Proto | BLUA32_STRING_RECORD_ROM_FLAG);
		bytes[at + BLUA32_PROTO_NUMPARAMS_OFFSET] = proto.numParams;
		bytes[at + BLUA32_PROTO_FRAMESIZE_OFFSET] = proto.maxStack;
		writeLE32(bytes, at + BLUA32_PROTO_SIZEBC_OFFSET, sizebc);
		writeLE32(bytes, at + BLUA32_PROTO_K_OFFSET, input.loadAddress + at + layout.k);
		writeLE32(bytes, at + BLUA32_PROTO_UV_OFFSET, input.loadAddress + at + layout.uv);
		writeLE32(bytes, at + BLUA32_PROTO_SIZEKGC_OFFSET, proto.kgc.length);
		writeLE32(bytes, at + BLUA32_PROTO_SIZEKN_OFFSET, proto.kn.length);
		writeLE32(bytes, at + BLUA32_PROTO_SIZEPT_OFFSET, layout.sizept);
		if (proto.upvalueDescs.length > BLUA32_MAX_UPVALUES) {
			throw new Error('function has too many upvalues');
		}
		bytes[at + BLUA32_PROTO_SIZEUV_OFFSET] = proto.upvalueDescs.length;
		bytes[at + BLUA32_PROTO_FLAGS_OFFSET] = (proto.isVararg ? BLUA32_PROTO_VARARG : 0)
			| (proto.programEntry ? BLUA32_PROTO_PROGRAM_ENTRY : 0);
		bytes.set(code.subarray(proto.entryPC, proto.entryPC + proto.codeLen), at + BLUA32_PROTO_SIZE);
		for (let index = 0; index < proto.kgc.length; index += 1) {
			writeLE32(bytes, at + layout.k - BLUA32_KGC_SIZE * (index + 1), kgcWord(proto.kgc[index]));
		}
		for (let index = 0; index < proto.kn.length; index += 1) {
			const entry = proto.kn[index], valueOffset = at + layout.k + BLUA32_KN_SIZE * index;
			if (entry.kind === 'value') recordLinkValue(entry.constIndex, valueOffset);
			writeValue(valueOffset, constantValue(resolveFunctionConstant(entry, objectConstants, functionConstantAddresses)));
		}
		for (let index = 0; index < proto.upvalueDescs.length; index += 1) {
			const upvalue = proto.upvalueDescs[index], uvOffset = at + layout.uv + BLUA32_UV_SIZE * index;
			const word = (upvalue.inStack ? BLUA32_UV_LOCAL : 0) | (upvalue.immutable ? BLUA32_UV_IMMUTABLE : 0) | upvalue.index;
			bytes[uvOffset] = word & 0xff;
			bytes[uvOffset + 1] = word >>> 8;
		}
		const debugBase = (at + BLUA32_PROTO_SIZE - textOffset) / INSTRUCTION_BYTES, objectBase = proto.entryPC / INSTRUCTION_BYTES;
		for (let word = 0; word < sizebc; word += 1) {
			debugRanges[debugBase + word] = input.metadata.debugRanges[objectBase + word];
			debugInlineCallSites[debugBase + word] = input.metadata.debugInlineCallSites[objectBase + word];
		}
	}
	for (let ordinal = 0; ordinal < linkedTemplates.length; ordinal += 1) {
		linkedTemplates[ordinal].write(bytes, tableTemplateOffset + templateOffsets[ordinal]);
	}

	const writeNames = (tableOffset: number, names: ReadonlyArray<string>, consts: ProgramRuntimeSymbols['constGlobals']): void => {
		for (let index = 0; index < names.length; index += 1) {
			const recordOffset = tableOffset + index * BLUA32_GLOBAL_NAME_RECORD_SIZE, name = names[index];
			writeLE32(bytes, recordOffset + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET, strings.addressOf(textToByteString(name)));
			if (!Object.hasOwn(consts, name)) continue;
			const linked = consts[name];
			writeLE32(bytes, recordOffset + BLUA32_GLOBAL_NAME_FLAGS_OFFSET, linked === null ? BLUA32_GLOBAL_CONST : BLUA32_GLOBAL_CONST | BLUA32_GLOBAL_LINKED);
			if (linked === null) continue;
			const value = constantValue(resolveFunctionConstant(linked, objectConstants, functionConstantAddresses));
			writeValue(recordOffset + BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET, value);
		}
	};
	writeNames(globalNameTableOffset, ownGlobalNames, constGlobals);
	writeNames(systemGlobalNameTableOffset, ownSystemGlobalNames, NO_CONST_GLOBALS);
	strings.write(bytes, input.loadAddress, stringBucketOffset, stringBucketCount);
	bytes.set(rodata.bytes, rodataOffset);
	bytes.set(data.bytes, dataLoadOffset);
	for (const reloc of object.link.storageRelocs) {
		if (reloc.kind === 'string') {
			// A string field holds its String id (MOVIS).
			writeLE32(bytes, rodataOffset + reloc.byteOffset, strings.addressOf(rodata.constPool[reloc.constIndex] as string));
		} else {
			const valueOffset = (reloc.section === '.data' ? dataLoadOffset : rodataOffset) + reloc.byteOffset;
			if (reloc.kind === 'word') {
				const word: LinkedValueReloc = { kind: 'word', valueOffset, modulePath: reloc.modulePath, expression: reloc.expression, range: reloc.range };
				linkValueRelocs.push(word);
				writeLinkValue(bytes, word, values);
			} else {
				const address = resolveConstValueRelocation(reloc, data.symbols, input.dataAddress, dataLoadAddress,
					bss.symbols, bssAddress, rodata.symbols, rodataAddress, values);
				writeLE32(bytes, valueOffset, address.word);
			}
		}
	}
	for (let index = 0; index < input.dataObjects.length; index += 1) {
		const dataObject = input.dataObjects[index];
		const rodataObjectOffset = dataObjectRodataOffsets[index];
		const dataObjectOffset = dataObjectDataOffsets[index];
		bytes.set(dataObject.rodata.bytes, rodataObjectOffset);
		bytes.set(dataObject.data.bytes, dataLoadOffset + dataObjectOffset);
		for (const reloc of dataObject.storageRelocs) {
			if (reloc.kind === 'string') throw new Error('[BLua32Linker] A data object has no string relocation.');
			const valueOffset = (reloc.section === '.data' ? dataLoadOffset + dataObjectOffset : rodataObjectOffset) + reloc.byteOffset;
			if (reloc.kind === 'word') {
				const word: LinkedValueReloc = { kind: 'word', valueOffset, modulePath: reloc.modulePath, expression: reloc.expression, range: reloc.range };
				linkValueRelocs.push(word);
				writeLinkValue(bytes, word, values);
			} else {
				const address = resolveConstValueRelocation(reloc, dataObject.data.symbols, input.dataAddress + dataObjectOffset,
					dataLoadAddress + dataObjectOffset, NO_SYMBOLS, 0, dataObject.rodata.symbols, input.loadAddress + rodataObjectOffset, values);
				writeLE32(bytes, valueOffset, address.word);
			}
		}
	}

	const debugInlineCallSiteTable = buildDebugInlineCallSiteTable(
		debugInlineCallSites,
	);
	const metadata: Blua32DebugMetadata = {
		staticScopes: {
			globals: input.metadata.staticScopes.globals,
			declarations: input.metadata.staticScopes.declarations.map((declaration): Blua32StaticDeclarationDebug => {
				const { name, definition, scope, kind } = declaration;
				switch (kind) {
					case StaticDeclarationKind.Type: return { name, definition, scope, kind };
					case StaticDeclarationKind.Bss: return { name, definition, scope, kind, address: bssAddress + bss.symbols[declaration.symbolIndex].offset };
					case StaticDeclarationKind.Data: return { name, definition, scope, kind, address: input.dataAddress + data.symbols[declaration.symbolIndex].offset };
					case StaticDeclarationKind.Rodata: return { name, definition, scope, kind, address: rodataAddress + rodata.symbols[declaration.symbolIndex].offset };
				}
			}),
		},
		optLevel: input.metadata.optLevel,
		traceStatements: input.metadata.traceStatements,
		preloadModules: input.metadata.preloadModules,
		compiledModulePaths: input.metadata.compiledModulePaths,
		functionIds: input.metadata.protoIds,
		functionDisplayNames: input.metadata.protoDisplayNames,
		functionDefinitions: input.metadata.functionDefinitionsByProto,
		globalNames: globalNameLayout.names,
		systemGlobalNames: systemGlobalNameLayout.names,
		debugRanges,
		debugInlineCallSiteChains: debugInlineCallSiteTable.debugInlineCallSiteChains,
		debugInlineCallSiteChainIds: debugInlineCallSiteTable.debugInlineCallSiteChainIds,
		statementPointsByFunction: input.metadata.statementPointsByProto,
		localSlotsByFunction: input.metadata.localSlotsByProto,
		lexicalDeclarations: input.metadata.lexicalDeclarations,
		upvalueBindingsByFunction: input.metadata.upvalueBindingsByProto,
	};
	const symbols: Blua32SymbolsImage = {
		imageAddress: input.loadAddress,
		functionAddresses,
		moduleFunctions,
		metadata,
	};
	const layout = decodeBlua32Image(bytes, input.loadAddress, input.base);
	if (input.domain === 'system') {
		return {
			domain: 'system',
			bytes,
			layout,
			base: input.base,
			symbols,
			linkValueRelocs,
			dataSymbols,
			biosImports: blua32BiosImports(layout),
			startupFunctionAddress: functionAddresses[object.vectors.resetProtoIndex],
			irqFunctionAddress: functionAddresses[object.vectors.irqProtoIndex],
			exceptionFunctionAddress: functionAddresses[object.vectors.exceptionProtoIndex],
		};
	}
	return {
		domain: 'cart',
		bytes,
		layout,
		base: input.base,
		symbols,
		linkValueRelocs,
		dataSymbols,
		startupFunctionAddress: functionAddresses[object.vectors.resetProtoIndex],
		irqFunctionAddress: functionAddresses[object.vectors.irqProtoIndex],
		exceptionFunctionAddress: functionAddresses[object.vectors.exceptionProtoIndex],
	};
}

export function linkSystemBlua32Image(
	object: ProgramSystemObjectImage,
	metadata: ProgramMetadata,
	ramByteCount: number,
	dataObjects: readonly ProgramDataObject[],
	linkValues: ReadonlyMap<string, number> | undefined,
): LinkedSystemBlua32Image {
	return buildImage({
		domain: 'system',
		object,
		metadata,
		dataObjects,
		linkValues,
		loadAddress: SYSTEM_BLUA32_IMAGE_ADDRESS,
		dataAddress: RAM_BASE,
		ramByteCount,
		globalNames: object.link.symbols.globalNames,
		systemGlobalNames: object.link.symbols.systemGlobalNames,
		base: BLUA32_SYSTEM_IMAGE_BASE,
	});
}

export function linkCartBlua32Image(
	biosImports: Blua32BiosImports,
	object: ProgramCartObjectImage,
	metadata: ProgramMetadata,
	loadAddress: number,
	ramByteCount: number,
	dataObjects: readonly ProgramDataObject[],
	linkValues: ReadonlyMap<string, number> | undefined,
): LinkedCartBlua32Image {
	return buildImage({
		domain: 'cart',
		object,
		metadata,
		dataObjects,
		linkValues,
		loadAddress,
		dataAddress: biosImports.cartridgeStaticRamBase,
		ramByteCount,
		globalNames: object.link.symbols.globalNames,
		systemGlobalNames: object.link.symbols.systemGlobalNames,
		base: biosImports.base,
	});
}

function writeLinkValue(bytes: Uint8Array, reloc: LinkedValueReloc, values?: ReadonlyMap<string, number>): void {
	const value = evaluateProgramLinkValueExpression(reloc.expression, values);
	if (reloc.kind === 'word') {
		const word = numberConstantValue(value);
		if (!Number.isInteger(word)) throw compileError('link-value', 'Static word initializer must link to an integer.', reloc.range);
		writeLE32(bytes, reloc.valueOffset, word);
		return;
	}
	writeLE32(bytes, reloc.valueOffset, value.word);
	writeLE32(bytes, reloc.valueOffset + VALUE_TAG_OFFSET, value.kind === 'integer' ? ValueTag.Integer : ValueTag.Float);
}

export function applyBlua32LinkValues(
	linked: LinkedBlua32Image,
	modulePath: string,
	values: ReadonlyMap<string, number>,
): void {
	// Data object symbols stay where the link placed them.
	const linkedValues = new Map(values);
	for (const [name, symbol] of linked.dataSymbols) linkedValues.set(name, symbol.address);
	for (const reloc of linked.linkValueRelocs) {
		if (reloc.modulePath !== modulePath) {
			continue;
		}
		writeLinkValue(linked.bytes, reloc, linkedValues);
	}
	linked.layout = decodeBlua32Image(linked.bytes, linked.layout.address, linked.base);
}
