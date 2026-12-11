import { textToByteString } from '../../../machine/ts/common/byte_string';
import { integerConstant, type NumberConstant } from '../lua/number';
import type { ProgramConstant } from '../lua/compiler/program';
import { inlineCallSiteChainsEqual } from '../lua/compiler/inline_debug';
import { StaticDeclarationKind } from '../lua/compiler/declaration_kind';
import type { SourceRange } from '../lua/source_range';
import {
	INSTRUCTION_BYTES,
	instructionAD,
	readInstructionWord,
	writeInstructionWord,
} from '../../../machine/ts/spec/blua32/instruction_format';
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
	BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET,
	blua32SlotLimitRecordBytes,
	BLUA32_FUNCTION_PROGRAM_ENTRY,
	BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET,
	BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_VARARG,
	BLUA32_GLOBAL_CONST,
	BLUA32_GLOBAL_LINKED,
	BLUA32_GLOBAL_NAME_ADDRESS_OFFSET,
	BLUA32_GLOBAL_NAME_ALIGNMENT,
	BLUA32_GLOBAL_NAME_FLAGS_OFFSET,
	BLUA32_GLOBAL_NAME_RECORD_SIZE,
	BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET,
	BLUA32_GLOBAL_NAME_VALUE_TAG_OFFSET,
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
	BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET,
	BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET,
	BLUA32_IMAGE_TEXT_ADDRESS_OFFSET,
	BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET,
	BLUA32_TABLE_TEMPLATE_ALIGNMENT,
	BLUA32_UPVALUE_IN_STACK_MASK,
	BLUA32_UPVALUE_IMMUTABLE_MASK,
	BLUA32_UPVALUE_RECORD_SIZE,
} from '../../../machine/ts/spec/blua32/image_format';
import {
	alignBlua32ImageOffset,
	BLUA32_SYSTEM_IMAGE_BASE,
	extendBlua32ImageBase,
	decodeBlua32Image,
	type Blua32ImageBase,
	type Blua32ImageLayout,
} from './blua32_image';
import { TableTemplateBuilder } from './blua32_table_template';
import { ValueTag, valueFromTag, type Value } from '../../../machine/ts/spec/blua32/value';
import {
	type Blua32LexicalDeclarationDebug,
	type Blua32DebugMetadata,
	type Blua32InlineCallSite,
	type Blua32ModuleFunction,
	type Blua32StaticDeclarationDebug,
	type Blua32SymbolsImage,
} from './blua32_symbols';
import type {
	ProgramBssSymbol,
	ProgramConstValueReloc,
	ProgramCartObjectImage,
	ProgramDataSymbol,
	ProgramRodataSymbol,
	ProgramGlobalSlotReloc,
	ProgramSystemObjectImage,
} from '../lua/compiler/program_object';
import type {
	ProgramFunctionConstant,
	ProgramFunctionValueConstant,
	ProgramMetadata,
	ProgramRuntimeSymbols,
	ProgramTableTemplate,
} from '../lua/compiler/program';
import { programModuleExportKey } from '../lua/compiler/program';
import { DYNAMIC_RAM_BASE, RAM_BASE, SYSTEM_BLUA32_IMAGE_ADDRESS } from '../../../machine/ts/spec/bmsx/memory_map';
import { writeLE32 } from '../../../machine/ts/common/endian';
import { fmix32, hashText } from '../../../machine/ts/common/hash';
import { Blua32RomStringLayout } from './blua32_rom_strings';
import type {
	Blua32BiosFunctionExport,
	Blua32BiosFunctionImport,
	Blua32BiosImports,
} from './blua32_bios_imports';
import { readConstGlobals } from './blua32_bios_imports';
import { SYSTEM_BLUA32_FUNCTION_TABLE_ADDRESS } from '../../../machine/ts/spec/blua32/machine_strings';
import { evaluateProgramLinkValueExpression } from '../lua/compiler/compile_time_number';

type LinkedValueReloc = Extract<ProgramConstValueReloc, { kind: 'link_value' }>;

export type LinkedBlua32ImageBase = {
	bytes: Uint8Array;
	layout: Blua32ImageLayout;
	symbols: Blua32SymbolsImage;
	/** Object proto per function slot. Tooling only. */
	functionProtoIndices: readonly number[];
	linkValueRelocs: readonly LinkedValueReloc[];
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

type ObjectConstant = ProgramConstant | ProgramFunctionValueConstant;

type FunctionRecordLayout = {
	protoIndexBySlot: number[];
	functionIds: string[];
};

type GlobalNameLayout = {
	/** Bank names by slot: the base's names, then the image's own. */
	names: string[];
	baseCount: number;
	slotByObjectSlot: Uint32Array;
};

type ImageBuildInputBase = {
	metadata: ProgramMetadata;
	loadAddress: number;
	dataAddress: number;
	bssAddress: number;
	globalNames: ReadonlyArray<string>;
	systemGlobalNames: ReadonlyArray<string>;
	base: Blua32ImageBase;
};

type ImageBuildInput = ImageBuildInputBase & (
	| {
		domain: 'system';
		object: ProgramSystemObjectImage;
		biosExports: ReadonlyArray<Blua32BiosFunctionExport>;
	}
	| {
		domain: 'cart';
		object: ProgramCartObjectImage;
		biosImports: ReadonlyArray<Blua32BiosFunctionImport>;
	}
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

function relocateLexicalDeclaration(
	sourceIndex: number,
	sourceLocals: ReadonlyArray<Blua32LexicalDeclarationDebug>,
	remap: Int32Array,
	lexicalDeclarations: Blua32LexicalDeclarationDebug[],
): number {
	let index = remap[sourceIndex];
	if (index === -1) {
		index = lexicalDeclarations.length;
		lexicalDeclarations.push(sourceLocals[sourceIndex]);
		remap[sourceIndex] = index;
	}
	return index;
}

function assertStaticRamFits(baseAddress: number, byteCount: number, ramByteCount: number): void {
	const ramEndAddress = RAM_BASE + ramByteCount;
	if (baseAddress > ramEndAddress || byteCount > ramEndAddress - baseAddress) {
		throw new Error('BLua32 static storage exceeds RAM.');
	}
}

function resolveConstValueRelocation(
	reloc: ProgramConstValueReloc,
	dataSymbols: ReadonlyArray<ProgramDataSymbol>,
	dataAddress: number,
	dataLoadAddress: number,
	bssSymbols: ReadonlyArray<ProgramBssSymbol>,
	bssAddress: number,
	rodataSymbols: ReadonlyArray<ProgramRodataSymbol>,
	rodataAddress: number,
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
			return evaluateProgramLinkValueExpression(reloc.expression);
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

function layoutFunctionRecords(
	functionIds: ReadonlyArray<string>,
	pinnedFunctionIds: ReadonlyArray<string> | undefined,
): FunctionRecordLayout {
	const protoIndexById = new Map<string, number>();
	for (let protoIndex = 0; protoIndex < functionIds.length; protoIndex += 1) {
		protoIndexById.set(functionIds[protoIndex], protoIndex);
	}
	const pinnedFunctionCount = pinnedFunctionIds ? pinnedFunctionIds.length : 0;
	const protoIndexBySlot = new Array<number>(pinnedFunctionCount);
	const assigned = new Uint8Array(functionIds.length);
	if (pinnedFunctionIds) {
		for (let slot = 0; slot < pinnedFunctionCount; slot += 1) {
			const protoIndex = protoIndexById.get(pinnedFunctionIds[slot]);
			if (protoIndex === undefined) {
				throw new Error(`BLua32 pinned function '${pinnedFunctionIds[slot]}' is undefined.`);
			}
			protoIndexBySlot[slot] = protoIndex;
			assigned[protoIndex] = 1;
		}
	}

	for (let protoIndex = 0; protoIndex < functionIds.length; protoIndex += 1) {
		if (assigned[protoIndex] !== 0) {
			continue;
		}
		protoIndexBySlot.push(protoIndex);
	}

	const orderedFunctionIds = new Array<string>(protoIndexBySlot.length);
	for (let slot = 0; slot < protoIndexBySlot.length; slot += 1) {
		orderedFunctionIds[slot] = functionIds[protoIndexBySlot[slot]];
	}
	return {
		protoIndexBySlot,
		functionIds: orderedFunctionIds,
	};
}

function resolvePinnedBiosFunctionIds(
	exports: ReadonlyArray<Blua32BiosFunctionExport>,
	moduleExports: ReadonlyArray<{ path: string; exportPathKey: string; slotName: string }>,
	localSymbols: ProgramRuntimeSymbols,
): string[] {
	const slotBySymbol = new Map<string, string>();
	for (let index = 0; index < moduleExports.length; index += 1) {
		const entry = moduleExports[index];
		slotBySymbol.set(programModuleExportKey(entry.path, entry.exportPathKey), entry.slotName);
	}
	const ids = new Array<string>(exports.length);
	for (let index = 0; index < exports.length; index += 1) {
		const entry = exports[index];
		const target = `${entry.path}:${entry.exportPathKey}`;
		const slotName = slotBySymbol.get(programModuleExportKey(entry.path, entry.exportPathKey));
		if (slotName === undefined) {
			throw new Error(`BIOS public function target '${target}' is not exported by the system program.`);
		}
		const functionId = localSymbols.exportProtoIdBySlot[slotName];
		if (functionId === undefined) {
			throw new Error(`BIOS public function target '${target}' is not a static function export.`);
		}
		ids[index] = functionId;
	}
	return ids;
}

function localFunctionAddressesBySymbol(
	moduleExports: ReadonlyArray<{ path: string; exportPathKey: string; slotName: string }>,
	localSymbols: ProgramRuntimeSymbols,
	localFunctionAddressById: ReadonlyMap<string, number>,
): Map<string, number> {
	const addresses = new Map<string, number>();
	for (let index = 0; index < moduleExports.length; index += 1) {
		const entry = moduleExports[index];
		const functionId = localSymbols.exportProtoIdBySlot[entry.slotName];
		if (functionId === undefined) {
			continue;
		}
		const address = localFunctionAddressById.get(functionId);
		if (address === undefined) {
			throw new Error(`BLua32 static function '${entry.path}:${entry.exportPathKey}' has no function record.`);
		}
		addresses.set(
			programModuleExportKey(entry.path, entry.exportPathKey),
			address,
		);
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
	localFunctionAddressBySymbol: ReadonlyMap<string, number>;
	localModuleAddressByPath: ReadonlyMap<string, number>;
	biosImports: ReadonlyArray<Blua32BiosFunctionImport> | null;
	templateOrdinalByIndex: ReadonlyMap<number, number>;
};

// A function constant is its function record address (LuaJIT FNEW's D names
// the child prototype the same way).
function resolveFunctionConstant(
	constant: ProgramFunctionConstant,
	constants: ReadonlyArray<ObjectConstant>,
	addresses: FunctionConstantAddresses,
): ObjectConstant {
	switch (constant.kind) {
		case 'value':
			return constants[constant.constIndex];
		case 'proto':
			return integerConstant(addresses.functionAddressByProtoIndex[constant.protoIndex]);
		case 'export_proto': {
			const address = addresses.localFunctionAddressBySymbol.get(programModuleExportKey(constant.path, constant.exportPathKey));
			if (address === undefined) {
				throw new Error(`BLua32 function symbol '${constant.path}:${constant.exportPathKey}' is not part of this executable image.`);
			}
			return integerConstant(address);
		}
		case 'module_init': {
			const address = addresses.localModuleAddressByPath.get(constant.symbol);
			if (address === undefined) {
				throw new Error(`BLua32 module initializer '${constant.symbol}' is not part of this executable image.`);
			}
			return integerConstant(address);
		}
		case 'bios_function':
			return integerConstant(addresses.biosImports![constant.importIndex].functionAddress);
		case 'template':
			return integerConstant(addresses.templateOrdinalByIndex.get(constant.templateIndex)!);
		case 'rom_function':
			return { kind: 'rom_function', address: addresses.functionAddressByProtoId.get(constant.protoId)! };
		case 'builtin':
			return constant;
		case 'system_function':
			return { kind: 'rom_function', address: constant.address };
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
	const pinnedFunctionIds = input.domain === 'system'
		? resolvePinnedBiosFunctionIds(input.biosExports, rodata.moduleExports, object.link.symbols)
		: undefined;
	const functionLayout = layoutFunctionRecords(input.metadata.protoIds, pinnedFunctionIds);
	const functionCount = functionLayout.protoIndexBySlot.length;

	// Image constant pool: constants LOADKR reaches through rodata words, then
	// each function's own table (lj_bcwrite writes one table per prototype;
	// equal constants of two functions stay two entries).
	const poolEntries: ProgramFunctionConstant[] = [];
	const rodataConstantIndex = new Map<number, number>();
	for (const reloc of object.link.rodataConstRelocs) {
		if (!rodataConstantIndex.has(reloc.constIndex)) {
			rodataConstantIndex.set(reloc.constIndex, poolEntries.length);
			poolEntries.push({ kind: 'value', constIndex: reloc.constIndex });
		}
	}
	const constantBaseBySlot = new Uint32Array(functionCount);
	const constantCountBySlot = new Uint32Array(functionCount);
	for (let slot = 0; slot < functionCount; slot += 1) {
		const functionConstants = text.protos[functionLayout.protoIndexBySlot[slot]].constants;
		constantBaseBySlot[slot] = poolEntries.length;
		constantCountBySlot[slot] = functionConstants.length;
		for (const constant of functionConstants) poolEntries.push(constant);
	}
	// TDUP's templates (LuaJIT KGC tables): those the image's code names, in pool order.
	const templateOrdinalByIndex = new Map<number, number>();
	const templates: ProgramTableTemplate[] = [];
	for (const entry of poolEntries) {
		if (entry.kind !== 'template' || templateOrdinalByIndex.has(entry.templateIndex)) continue;
		const template = rodata.tableTemplates[entry.templateIndex];
		templateOrdinalByIndex.set(entry.templateIndex, templates.length);
		templates.push(template);
	}

	let offset = BLUA32_IMAGE_HEADER_SIZE;
	let rodataOffset = 0;
	let dataLoadOffset = 0;
	if (input.domain === 'cart') {
		rodataOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
		offset = rodataOffset + rodata.bytes.byteLength;
		dataLoadOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
		offset = dataLoadOffset + data.bytes.byteLength;
	}
	const functionTableOffset = input.domain === 'system'
		? SYSTEM_BLUA32_FUNCTION_TABLE_ADDRESS - input.loadAddress
		: alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_FUNCTION_ALIGNMENT);
	offset = functionTableOffset + functionCount * BLUA32_FUNCTION_RECORD_SIZE;
	if (input.domain === 'system') {
		rodataOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
		offset = rodataOffset + rodata.bytes.byteLength;
		dataLoadOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
		offset = dataLoadOffset + data.bytes.byteLength;
	}
	const strings = new Blua32RomStringLayout(input.loadAddress + offset, input.base, input.domain === 'system');
	for (const entry of poolEntries) {
		if (entry.kind !== 'value') continue;
		const value = rodata.constPool[entry.constIndex];
		if (typeof value === 'string') strings.add(value);
	}
	for (const template of templates) {
		for (const values of [template.array, template.entries]) {
			for (const index of values) {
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
	// TDUP's templates in their table storage layout, with the final String ids.
	const constantValue = (value: ObjectConstant): Value => {
		if (value === null) return valueFromTag(ValueTag.Nil);
		if (value === false) return valueFromTag(ValueTag.False);
		if (value === true) return valueFromTag(ValueTag.True);
		if (typeof value === 'string') return valueFromTag(ValueTag.String, strings.addressOf(value));
		switch (value.kind) {
			case 'builtin': return valueFromTag(ValueTag.BuiltinFunction, value.id);
			case 'rom_function': return valueFromTag(ValueTag.RomFunction, value.address);
			case 'integer': return valueFromTag(ValueTag.Integer, value.word);
			case 'float': return valueFromTag(ValueTag.Float, value.word);
		}
	};
	let templateByteCount = 0;
	const linkedTemplates = templates.map(template => {
		const linked = new TableTemplateBuilder(template.array.length, template.keyedFields);
		for (let slot = 0; slot < template.array.length; slot += 1) {
			linked.set(valueFromTag(ValueTag.Integer, slot + 1), constantValue(rodata.constPool[template.array[slot]]));
		}
		for (let index = 0; index < template.entries.length; index += 2) {
			linked.set(constantValue(rodata.constPool[template.entries[index]]), constantValue(rodata.constPool[template.entries[index + 1]]));
		}
		linked.finish();
		templateByteCount += linked.byteCount;
		return linked;
	});
	const upvalueTableOffset = alignBlua32ImageOffset(
		offset,
		input.loadAddress,
		BLUA32_UPVALUE_RECORD_SIZE,
	);
	let prototypeDataBytes = 0;
	for (let slot = 0; slot < functionCount; slot += 1) {
		const proto = text.protos[functionLayout.protoIndexBySlot[slot]];
		prototypeDataBytes += proto.upvalueDescs.length * BLUA32_UPVALUE_RECORD_SIZE;
		if (proto.slotLimits) prototypeDataBytes += proto.slotLimits.length * blua32SlotLimitRecordBytes(proto.codeLen, proto.maxStack);
	}
	offset = upvalueTableOffset + prototypeDataBytes;
	const constantTableOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_CONSTANT_ALIGNMENT);
	offset = constantTableOffset + poolEntries.length * BLUA32_CONSTANT_RECORD_SIZE;
	const tableTemplateOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_TABLE_TEMPLATE_ALIGNMENT);
	offset = tableTemplateOffset + templateByteCount;
	const globalNameTableOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_GLOBAL_NAME_ALIGNMENT);
	offset = globalNameTableOffset + ownGlobalNames.length * BLUA32_GLOBAL_NAME_RECORD_SIZE;
	const systemGlobalNameTableOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_GLOBAL_NAME_ALIGNMENT);
	offset = systemGlobalNameTableOffset + ownSystemGlobalNames.length * BLUA32_GLOBAL_NAME_RECORD_SIZE;
	const stringBucketOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
	const stringBucketCount = strings.bucketCount();
	offset = stringBucketOffset + 4 * stringBucketCount;
	const textOffset = alignBlua32ImageOffset(offset, input.loadAddress, INSTRUCTION_BYTES);
	const imageByteCount = textOffset + text.code.byteLength;

	const functionTableAddress = input.loadAddress + functionTableOffset;
	const functionAddresses = new Array<number>(functionCount);
	const functionAddressByProtoIndex = new Array<number>(text.protos.length);
	for (let slot = 0; slot < functionCount; slot += 1) {
		const address = functionTableAddress + slot * BLUA32_FUNCTION_RECORD_SIZE;
		functionAddresses[slot] = address;
		functionAddressByProtoIndex[functionLayout.protoIndexBySlot[slot]] = address;
	}
	const moduleFunctions = new Array<Blua32ModuleFunction>(rodata.moduleProtos.length);
	for (let index = 0; index < moduleFunctions.length; index += 1) {
		const entry = rodata.moduleProtos[index];
		moduleFunctions[index] = { path: entry.path, address: functionAddressByProtoIndex[entry.protoIndex] };
	}
	const localFunctionAddressById = functionAddressesById(
		object.link.symbols.protoIds,
		functionAddressByProtoIndex,
	);
	const localFunctionAddressBySymbol = localFunctionAddressesBySymbol(
		rodata.moduleExports,
		object.link.symbols,
		localFunctionAddressById,
	);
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
		input.bssAddress,
		rodata.symbols,
		rodataAddress,
	);
	const functionConstantAddresses: FunctionConstantAddresses = {
		functionAddressByProtoIndex,
		functionAddressByProtoId: localFunctionAddressById,
		localFunctionAddressBySymbol,
		localModuleAddressByPath,
		biosImports: input.domain === 'cart' ? input.biosImports : null,
		templateOrdinalByIndex,
	};
	const linkValueByObjectIndex = new Map<number, LinkedValueReloc>();
	for (const reloc of object.link.constValueRelocs)
		if (reloc.kind === 'link_value') linkValueByObjectIndex.set(reloc.constIndex, reloc);
	const linkValueRelocs: LinkedValueReloc[] = [];
	const constants = poolEntries.map((entry, constIndex) => {
		if (entry.kind === 'value') {
			const reloc = linkValueByObjectIndex.get(entry.constIndex);
			if (reloc !== undefined) linkValueRelocs.push({ ...reloc, constIndex });
		}
		return resolveFunctionConstant(entry, objectConstants, functionConstantAddresses);
	});
	const rodataBytes = rodata.bytes.slice();
	for (let index = 0; index < object.link.rodataConstRelocs.length; index += 1) {
		const reloc = object.link.rodataConstRelocs[index];
		writeLE32(rodataBytes, reloc.byteOffset, rodataConstantIndex.get(reloc.constIndex)!);
	}

	const bytes = new Uint8Array(imageByteCount);
	writeLE32(bytes, BLUA32_IMAGE_MAGIC_OFFSET, BLUA32_IMAGE_MAGIC);
	writeLE32(bytes, BLUA32_IMAGE_BYTE_COUNT_OFFSET, imageByteCount);
	writeLE32(bytes, BLUA32_IMAGE_FLAGS_OFFSET, 0);
	writeLE32(bytes, BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET, functionTableAddress);
	writeLE32(bytes, BLUA32_IMAGE_FUNCTION_COUNT_OFFSET, functionCount);
	writeLE32(bytes, BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET, input.loadAddress + constantTableOffset);
	writeLE32(bytes, BLUA32_IMAGE_CONSTANT_COUNT_OFFSET, constants.length);
	writeLE32(bytes, BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET, input.loadAddress + globalNameTableOffset);
	writeLE32(bytes, BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET, ownGlobalNames.length);
	writeLE32(bytes, BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET, input.loadAddress + systemGlobalNameTableOffset);
	writeLE32(bytes, BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET, ownSystemGlobalNames.length);
	writeLE32(bytes, BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET, input.loadAddress + stringBucketOffset);
	writeLE32(bytes, BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET, stringBucketCount);
	writeLE32(bytes, BLUA32_IMAGE_RODATA_ADDRESS_OFFSET, rodataAddress);
	writeLE32(bytes, BLUA32_IMAGE_RODATA_BYTE_COUNT_OFFSET, rodataBytes.byteLength);
	writeLE32(bytes, BLUA32_IMAGE_DATA_LOAD_ADDRESS_OFFSET, dataLoadAddress);
	writeLE32(bytes, BLUA32_IMAGE_DATA_BYTE_COUNT_OFFSET, data.bytes.byteLength);
	writeLE32(bytes, BLUA32_IMAGE_DATA_ADDRESS_OFFSET, input.dataAddress);
	writeLE32(bytes, BLUA32_IMAGE_BSS_ADDRESS_OFFSET, input.bssAddress);
	writeLE32(bytes, BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET, bss.byteCount);
	writeLE32(bytes, BLUA32_IMAGE_TEXT_ADDRESS_OFFSET, input.loadAddress + textOffset);
	writeLE32(bytes, BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET, code.byteLength);
	writeLE32(bytes, BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET, input.loadAddress + tableTemplateOffset);
	writeLE32(bytes, BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET, templates.length);

	let protoDataOffset = upvalueTableOffset;
	for (let slot = 0; slot < functionCount; slot += 1) {
		const proto = text.protos[functionLayout.protoIndexBySlot[slot]];
		const upvalues = proto.upvalueDescs;
		const recordOffset = functionTableOffset + slot * BLUA32_FUNCTION_RECORD_SIZE;
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, input.loadAddress + textOffset + proto.entryPC);
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, proto.codeLen);
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_NUM_PARAMS_OFFSET, proto.numParams);
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_MAX_STACK_OFFSET, proto.maxStack);
		writeLE32(
			bytes,
			recordOffset + BLUA32_FUNCTION_FLAGS_OFFSET,
			(proto.isVararg ? BLUA32_FUNCTION_VARARG : 0)
				| (proto.programEntry ? BLUA32_FUNCTION_PROGRAM_ENTRY : 0),
		);
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET, input.loadAddress + protoDataOffset);
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, upvalues.length);
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_CONSTANT_BASE_OFFSET, constantBaseBySlot[slot]);
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET, constantCountBySlot[slot]);
		for (let upvalueIndex = 0; upvalueIndex < upvalues.length; upvalueIndex += 1) {
			const upvalue = upvalues[upvalueIndex];
			writeLE32(bytes, protoDataOffset, (upvalue.inStack ? BLUA32_UPVALUE_IN_STACK_MASK : 0)
				| (upvalue.immutable ? BLUA32_UPVALUE_IMMUTABLE_MASK : 0) | upvalue.index);
			protoDataOffset += BLUA32_UPVALUE_RECORD_SIZE;
		}
		const limits = proto.slotLimits;
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET, limits?.length ?? 0);
		if (limits) {
			const stride = blua32SlotLimitRecordBytes(proto.codeLen, proto.maxStack);
			for (const { wordOffset, liveSlots } of limits) {
				if (stride === 4) writeLE32(bytes, protoDataOffset, (wordOffset << 16) | liveSlots);
				else {
					writeLE32(bytes, protoDataOffset, wordOffset);
					writeLE32(bytes, protoDataOffset + 4, liveSlots);
				}
				protoDataOffset += stride;
			}
		}
	}

	for (let index = 0; index < constants.length; index += 1) {
		const record = constantTableOffset + index * BLUA32_CONSTANT_RECORD_SIZE, value = constantValue(constants[index]);
		writeLE32(bytes, record + BLUA32_CONSTANT_PAYLOAD_OFFSET, value >>> 0);
		writeLE32(bytes, record + BLUA32_CONSTANT_TAG_OFFSET, (value - (value >>> 0)) / 0x1_0000_0000);
	}
	let templateRecordOffset = tableTemplateOffset;
	for (const template of linkedTemplates) {
		template.write(bytes, templateRecordOffset);
		templateRecordOffset += template.byteCount;
	}

	const constGlobals = object.link.symbols.constGlobals;
	const writeNames = (tableOffset: number, names: ReadonlyArray<string>, consts: ProgramRuntimeSymbols['constGlobals']): void => {
		for (let index = 0; index < names.length; index += 1) {
			const recordOffset = tableOffset + index * BLUA32_GLOBAL_NAME_RECORD_SIZE, name = names[index];
			writeLE32(bytes, recordOffset + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET, strings.addressOf(textToByteString(name)));
			if (!Object.hasOwn(consts, name)) continue;
			const linked = consts[name];
			writeLE32(bytes, recordOffset + BLUA32_GLOBAL_NAME_FLAGS_OFFSET, linked === null ? BLUA32_GLOBAL_CONST : BLUA32_GLOBAL_CONST | BLUA32_GLOBAL_LINKED);
			if (linked === null) continue;
			const value = constantValue(resolveFunctionConstant(linked, objectConstants, functionConstantAddresses));
			writeLE32(bytes, recordOffset + BLUA32_GLOBAL_NAME_VALUE_PAYLOAD_OFFSET, value >>> 0);
			writeLE32(bytes, recordOffset + BLUA32_GLOBAL_NAME_VALUE_TAG_OFFSET, (value - (value >>> 0)) / 0x1_0000_0000);
		}
	};
	writeNames(globalNameTableOffset, ownGlobalNames, constGlobals);
	writeNames(systemGlobalNameTableOffset, ownSystemGlobalNames, NO_CONST_GLOBALS);
	strings.write(bytes, input.loadAddress, stringBucketOffset, stringBucketCount);
	bytes.set(rodataBytes, rodataOffset);
	bytes.set(data.bytes, dataLoadOffset);
	bytes.set(code, textOffset);

	const statementPointsByFunction = new Array<Blua32DebugMetadata['statementPointsByFunction'][number]>(functionCount);
	const localSlotsByFunction = new Array<Blua32DebugMetadata['localSlotsByFunction'][number]>(functionCount);
	const outerBindingsByFunction = new Array<Blua32DebugMetadata['outerBindingsByFunction'][number]>(functionCount);
	const staticBindingsByFunction = new Array<Blua32DebugMetadata['staticScopes']['bindingsByFunction'][number]>(functionCount);
	const upvalueBindingsByFunction = new Array<Blua32DebugMetadata['upvalueBindingsByFunction'][number]>(functionCount);
	const lexicalDeclarations: Blua32LexicalDeclarationDebug[] = [];
	const declarationRemap = new Int32Array(input.metadata.lexicalDeclarations.length).fill(-1);
	const functionDisplayNames = new Array<string>(functionCount);
	const functionDefinitions = new Array<SourceRange | null>(functionCount);
	for (let slot = 0; slot < functionCount; slot += 1) {
		const protoIndex = functionLayout.protoIndexBySlot[slot];
		functionDisplayNames[slot] = input.metadata.protoDisplayNames[protoIndex];
		functionDefinitions[slot] = input.metadata.functionDefinitionsByProto[protoIndex];
		statementPointsByFunction[slot] = input.metadata.statementPointsByProto[protoIndex];
		localSlotsByFunction[slot] = input.metadata.localSlotsByProto[protoIndex];
		staticBindingsByFunction[slot] = input.metadata.staticScopes.bindingsByProto[protoIndex];
		upvalueBindingsByFunction[slot] = input.metadata.upvalueBindingsByProto[protoIndex].map(capture =>
			relocateLexicalDeclaration(capture, input.metadata.lexicalDeclarations, declarationRemap, lexicalDeclarations));
		outerBindingsByFunction[slot] = input.metadata.outerBindingsByProto[protoIndex].map(binding => ({
			...binding,
			declarationIndex: relocateLexicalDeclaration(binding.declarationIndex, input.metadata.lexicalDeclarations, declarationRemap, lexicalDeclarations),
		}));
	}
	const debugInlineCallSiteTable = buildDebugInlineCallSiteTable(
		input.metadata.debugInlineCallSites,
	);
	const metadata: Blua32DebugMetadata = {
		staticScopes: {
			globals: input.metadata.staticScopes.globals,
			bindingsByFunction: staticBindingsByFunction,
			declarations: input.metadata.staticScopes.declarations.map((declaration): Blua32StaticDeclarationDebug => {
				const { name, definition, kind } = declaration;
				switch (kind) {
					case StaticDeclarationKind.Type: return { name, definition, kind };
					case StaticDeclarationKind.Bss: return { name, definition, kind, address: input.bssAddress + bss.symbols[declaration.symbolIndex].offset };
					case StaticDeclarationKind.Data: return { name, definition, kind, address: input.dataAddress + data.symbols[declaration.symbolIndex].offset };
					case StaticDeclarationKind.Rodata: return { name, definition, kind, address: rodataAddress + rodata.symbols[declaration.symbolIndex].offset };
				}
			}),
		},
		optLevel: input.metadata.optLevel,
		traceStatements: input.metadata.traceStatements,
		preloadModules: input.metadata.preloadModules,
		compiledModulePaths: input.metadata.compiledModulePaths,
		functionIds: functionLayout.functionIds,
		functionDisplayNames,
		functionDefinitions,
		globalNames: globalNameLayout.names,
		systemGlobalNames: systemGlobalNameLayout.names,
		staticFunctionIdBySlot: input.metadata.exportProtoIdBySlot,
		debugRanges: input.metadata.debugRanges,
		debugInlineCallSiteChains: debugInlineCallSiteTable.debugInlineCallSiteChains,
		debugInlineCallSiteChainIds: debugInlineCallSiteTable.debugInlineCallSiteChainIds,
		statementPointsByFunction,
		localSlotsByFunction,
		outerBindingsByFunction,
		lexicalDeclarations,
		upvalueBindingsByFunction,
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
			symbols,
			functionProtoIndices: functionLayout.protoIndexBySlot,
			linkValueRelocs,
			biosImports: {
				cartridgeStaticRamBase: input.bssAddress + bss.byteCount,
				functions: input.biosExports.map((entry, index) => ({
					path: entry.path,
					exportPathKey: entry.exportPathKey,
					functionAddress: functionAddresses[index],
				})),
				constGlobals: readConstGlobals(layout.constGlobals),
				base: extendBlua32ImageBase(input.base, layout),
			},
			startupFunctionAddress: functionAddressByProtoIndex[object.vectors.resetProtoIndex],
			irqFunctionAddress: functionAddressByProtoIndex[object.vectors.irqProtoIndex],
			exceptionFunctionAddress: functionAddressByProtoIndex[object.vectors.exceptionProtoIndex],
		};
	}
	return {
		domain: 'cart',
		bytes,
		layout,
		symbols,
		functionProtoIndices: functionLayout.protoIndexBySlot,
		linkValueRelocs,
		startupFunctionAddress: functionAddressByProtoIndex[object.vectors.resetProtoIndex],
		irqFunctionAddress: functionAddressByProtoIndex[object.vectors.irqProtoIndex],
		exceptionFunctionAddress: functionAddressByProtoIndex[object.vectors.exceptionProtoIndex],
	};
}

export function linkSystemBlua32Image(
	object: ProgramSystemObjectImage,
	metadata: ProgramMetadata,
	ramByteCount: number,
	biosExports: ReadonlyArray<Blua32BiosFunctionExport>,
): LinkedSystemBlua32Image {
	const dataAddress = DYNAMIC_RAM_BASE;
	const bssAddress = dataAddress + object.sections.data.bytes.byteLength;
	assertStaticRamFits(
		dataAddress,
		object.sections.data.bytes.byteLength + object.sections.bss.byteCount,
		ramByteCount,
	);
	return buildImage({
		domain: 'system',
		object,
		metadata,
		loadAddress: SYSTEM_BLUA32_IMAGE_ADDRESS,
		dataAddress,
		bssAddress,
		globalNames: object.link.symbols.globalNames,
		systemGlobalNames: object.link.symbols.systemGlobalNames,
		biosExports,
		base: BLUA32_SYSTEM_IMAGE_BASE,
	});
}

export function linkCartBlua32Image(
	biosImports: Blua32BiosImports,
	object: ProgramCartObjectImage,
	metadata: ProgramMetadata,
	loadAddress: number,
	ramByteCount: number,
): LinkedCartBlua32Image {
	const dataAddress = biosImports.cartridgeStaticRamBase;
	const bssAddress = dataAddress + object.sections.data.bytes.byteLength;
	assertStaticRamFits(
		DYNAMIC_RAM_BASE,
		bssAddress + object.sections.bss.byteCount - DYNAMIC_RAM_BASE,
		ramByteCount,
	);
	return buildImage({
		domain: 'cart',
		object,
		metadata,
		loadAddress,
		dataAddress,
		bssAddress,
		globalNames: object.link.symbols.globalNames,
		systemGlobalNames: object.link.symbols.systemGlobalNames,
		biosImports: biosImports.functions,
		base: biosImports.base,
	});
}

export function applyBlua32LinkValues(
	linked: LinkedBlua32Image,
	modulePath: string,
	values: ReadonlyMap<string, number>,
): void {
	const constantTableOffset = linked.layout.header.constantTableAddress - linked.layout.address;

	for (const reloc of linked.linkValueRelocs) {
		if (reloc.modulePath !== modulePath) {
			continue;
		}
		const value = evaluateProgramLinkValueExpression(reloc.expression, values);
		const record = constantTableOffset + reloc.constIndex * BLUA32_CONSTANT_RECORD_SIZE;
		writeLE32(linked.bytes, record + BLUA32_CONSTANT_PAYLOAD_OFFSET, value.word);
		writeLE32(linked.bytes, record + BLUA32_CONSTANT_TAG_OFFSET, value.kind === 'integer' ? ValueTag.Integer : ValueTag.Float);
		linked.layout.constants[reloc.constIndex] = value;
	}
}
