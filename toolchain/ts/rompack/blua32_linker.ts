import { textToByteString } from '../../../machine/ts/common/byte_string';
import { integerConstant, type NumberConstant } from '../lua/number';
import type { ProgramConstant } from '../lua/compiler/program';
import { inlineCallSiteChainsEqual } from '../lua/compiler/inline_debug';
import { LexicalDeclarationKind, StaticDeclarationKind } from '../lua/compiler/declaration_kind';
import type { SourceRange } from '../lua/source_range';
import { Bc, BC_COUNT } from '../../../machine/ts/spec/blua32/bytecode';
import {
	INSTRUCTION_BYTES,
	instructionAD,
	instructionAJ,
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
	BLUA32_FUNCTION_STATIC,
	BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET,
	BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_VARARG,
	BLUA32_GLOBAL_NAME_ADDRESS_OFFSET,
	BLUA32_GLOBAL_NAME_RECORD_SIZE,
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
	BLUA32_IMAGE_INIT_FUNCTION_ADDRESS_OFFSET,
	BLUA32_IMAGE_MAGIC,
	BLUA32_IMAGE_MAGIC_OFFSET,
	BLUA32_IMAGE_RAM_STRING_COUNT_OFFSET,
	BLUA32_IMAGE_RAM_STRING_TABLE_ADDRESS_OFFSET,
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
	BLUA32_RAM_STRING_RECORD_SIZE,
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
	type Blua32StaticLayoutToken,
	type Blua32StaticDeclarationDebug,
	type Blua32SymbolsImage,
} from './blua32_symbols';
import type { LuaSourceCorrespondence } from '../lua/semantic/source_correspondence';
import type {
	ProgramBssSymbol,
	ProgramConstValueReloc,
	ProgramCartObjectImage,
	ProgramDataSymbol,
	ProgramRodataSymbol,
	ProgramStorageSymbol,
	ProgramGlobalSlotReloc,
	ProgramSystemObjectImage,
} from '../lua/compiler/program_object';
import type {
	ProgramFunctionConstant,
	ProgramMetadata,
	ProgramInitParticipant,
	ProgramRuntimeSymbols,
	ProgramTableTemplate,
} from '../lua/compiler/program';
import { programModuleExportKey } from '../lua/compiler/program';
import { DYNAMIC_RAM_BASE, RAM_BASE, SYSTEM_BLUA32_IMAGE_ADDRESS } from '../../../machine/ts/spec/bmsx/memory_map';
import { writeLE32 } from '../../../machine/ts/common/endian';
import { fmix32, hashText } from '../../../machine/ts/common/hash';
import { Blua32RomStringLayout } from './blua32_rom_strings';
import { hashAssetId } from '../../../machine/ts/rompack/tokens';
import type {
	Blua32BiosFunctionExport,
	Blua32BiosFunctionImport,
	Blua32BiosImports,
} from './blua32_bios_imports';
import { SYSTEM_BLUA32_FUNCTION_TABLE_ALIGNMENT } from './system';
import { SYSTEM_BLUA32_FUNCTION_TABLE_ADDRESS } from '../../../machine/ts/spec/blua32/machine_strings';
import { evaluateProgramLinkValueExpression } from '../lua/compiler/compile_time_number';

const RETIRED_FUNCTION_BYTES = 2 * INSTRUCTION_BYTES;
type LinkedValueReloc = Extract<ProgramConstValueReloc, { kind: 'link_value' }>;

export type LinkedBlua32ImageBase = {
	bytes: Uint8Array;
	layout: Blua32ImageLayout;
	symbols: Blua32SymbolsImage;
	/** Current object proto per function slot; -1 is a retained tombstone. Tooling only. */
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

export type Blua32LinkBaseline = {
	image: Blua32ImageLayout;
	symbols: Blua32SymbolsImage;
	/** Live source correspondence for origins retained by removed functions. */
	captureSources?: LuaSourceCorrespondence;
};

type ObjectConstant = ProgramConstant;

type FunctionRecordLayout = {
	protoIndexBySlot: number[];
	functionIds: string[];
	hasTombstones: boolean;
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
	previous?: Blua32LinkBaseline;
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
	previous?: Blua32LinkBaseline,
): number {
	let index = remap[sourceIndex];
	if (index === -1) {
		index = lexicalDeclarations.length;
		const local = sourceLocals[sourceIndex];
		if (previous === undefined) {
			lexicalDeclarations.push(local);
		} else {
			let definition: SourceRange | null = null;
			if (local.definition !== null && previous.captureSources !== undefined) {
				const mapped = local.kind === LexicalDeclarationKind.Receiver
					? previous.captureSources.functionRange(local.definition)
					: previous.captureSources.declaration(local.definition);
				if (mapped !== undefined) definition = mapped;
			}
			lexicalDeclarations.push({ ...local, definition });
		}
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

function mixStaticLayoutWord(token: Blua32StaticLayoutToken, value: number): void {
	const word = value >>> 0;
	token.lo = fmix32(token.lo ^ word);
	token.hi = fmix32(token.hi ^ word ^ token.lo);
}

function mixStaticLayoutSection(
	token: Blua32StaticLayoutToken,
	section: number,
	baseAddress: number,
	byteCount: number,
	symbols: ReadonlyArray<ProgramStorageSymbol>,
): void {
	mixStaticLayoutWord(token, section);
	mixStaticLayoutWord(token, baseAddress);
	mixStaticLayoutWord(token, byteCount);
	mixStaticLayoutWord(token, symbols.length);
	for (let index = 0; index < symbols.length; index += 1) {
		const symbol = symbols[index];
		const nameToken = hashAssetId(symbol.name);
		mixStaticLayoutWord(token, nameToken.lo);
		mixStaticLayoutWord(token, nameToken.hi);
		mixStaticLayoutWord(token, symbol.offset);
		mixStaticLayoutWord(token, symbol.byteCount);
		mixStaticLayoutWord(token, symbol.alignment);
	}
}

function buildStaticLayoutToken(
	rodataAddress: number,
	rodataByteCount: number,
	rodataSymbols: ReadonlyArray<ProgramRodataSymbol>,
	dataAddress: number,
	dataByteCount: number,
	dataSymbols: ReadonlyArray<ProgramDataSymbol>,
	bssAddress: number,
	bssByteCount: number,
	bssSymbols: ReadonlyArray<ProgramBssSymbol>,
	initParticipants: ReadonlyArray<ProgramInitParticipant>,
): Blua32StaticLayoutToken {
	const token = { lo: 0x84222325, hi: 0xcbf29ce4 };
	mixStaticLayoutSection(token, 1, rodataAddress, rodataByteCount, rodataSymbols);
	mixStaticLayoutSection(token, 2, dataAddress, dataByteCount, dataSymbols);
	mixStaticLayoutSection(token, 3, bssAddress, bssByteCount, bssSymbols);
	mixStaticLayoutWord(token, 4);
	mixStaticLayoutWord(token, initParticipants.length);
	for (let index = 0; index < initParticipants.length; index += 1) {
		const participant = initParticipants[index];
		const functionToken = hashAssetId(participant.functionId);
		const slotToken = hashAssetId(participant.slotName);
		mixStaticLayoutWord(token, functionToken.lo);
		mixStaticLayoutWord(token, functionToken.hi);
		mixStaticLayoutWord(token, slotToken.lo);
		mixStaticLayoutWord(token, slotToken.hi);
		mixStaticLayoutWord(token, participant.system ? 1 : 0);
	}
	return token;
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
	previous?: Blua32LinkBaseline,
): FunctionRecordLayout {
	const protoIndexById = new Map<string, number>();
	for (let protoIndex = 0; protoIndex < functionIds.length; protoIndex += 1) {
		protoIndexById.set(functionIds[protoIndex], protoIndex);
	}
	const pinnedFunctionCount = pinnedFunctionIds ? pinnedFunctionIds.length : 0;
	const protoIndexBySlot = new Array<number>(pinnedFunctionCount);
	const assigned = new Uint8Array(functionIds.length);
	let hasTombstones = false;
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

	if (previous) {
		const previousIds = previous.symbols.metadata.functionIds;
		for (let slot = pinnedFunctionCount; slot < previousIds.length; slot += 1) {
			const protoIndex = protoIndexById.get(previousIds[slot]);
			if (protoIndex === undefined) {
				protoIndexBySlot.push(-1);
				hasTombstones = true;
				continue;
			}
			protoIndexBySlot.push(protoIndex);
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
		const protoIndex = protoIndexBySlot[slot];
		orderedFunctionIds[slot] = protoIndex < 0
			? previous!.symbols.metadata.functionIds[slot]
			: functionIds[protoIndex];
	}
	return {
		protoIndexBySlot,
		functionIds: orderedFunctionIds,
		hasTombstones,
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
	}
}

// A name the base has keeps its slot; the image appends its other names after
// the base's, its previous names first, so a revision moves no slot.
function layoutGlobalNames(
	objectNames: ReadonlyArray<string>,
	baseNames: ReadonlyArray<string>,
	previousNames: ReadonlyArray<string>,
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
	for (const name of previousNames) slotOf(name);
	const slotByObjectSlot = new Uint32Array(objectNames.length);
	for (let objectSlot = 0; objectSlot < objectNames.length; objectSlot += 1) {
		slotByObjectSlot[objectSlot] = slotOf(objectNames[objectSlot]);
	}
	return { names, baseCount: baseNames.length, slotByObjectSlot };
}

function previousOwnNames(names: ReadonlyArray<string> | undefined, count: number | undefined): ReadonlyArray<string> {
	return names === undefined ? [] : names.slice(names.length - count!);
}

function buildImage(input: ImageBuildInput & { domain: 'system' }): LinkedSystemBlua32Image;
function buildImage(input: ImageBuildInput & { domain: 'cart' }): LinkedCartBlua32Image;
function buildImage(input: ImageBuildInput): LinkedBlua32Image {
	const object = input.object;
	const text = object.sections.text;
	const rodata = object.sections.rodata;
	const data = object.sections.data;
	const bss = object.sections.bss;
	const globalNameLayout = layoutGlobalNames(
		input.globalNames,
		input.base.globalNames,
		previousOwnNames(input.previous?.image.globalNames, input.previous?.image.header.globalNameCount),
	);
	const systemGlobalNameLayout = layoutGlobalNames(
		input.systemGlobalNames,
		input.base.systemGlobalNames,
		previousOwnNames(input.previous?.image.systemGlobalNames, input.previous?.image.header.systemGlobalNameCount),
	);
	const initFunctionId = object.vectors.initProtoIndex === null
		? null
		: input.metadata.protoIds[object.vectors.initProtoIndex];
	let pinnedFunctionIds: string[] | undefined;
	if (input.domain === 'system') {
		pinnedFunctionIds = resolvePinnedBiosFunctionIds(
			input.biosExports,
			rodata.moduleExports,
			object.link.symbols,
		);
		if (initFunctionId !== null) {
			pinnedFunctionIds.push(initFunctionId);
		}
	} else if (initFunctionId !== null) {
		pinnedFunctionIds = [initFunctionId];
	}
	const functionLayout = layoutFunctionRecords(input.metadata.protoIds, pinnedFunctionIds, input.previous);
	const functionCount = functionLayout.protoIndexBySlot.length;
	const textByteCount = text.code.byteLength + (functionLayout.hasTombstones ? RETIRED_FUNCTION_BYTES : 0);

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
		const protoIndex = functionLayout.protoIndexBySlot[slot];
		if (protoIndex < 0) continue;
		const functionConstants = text.protos[protoIndex].constants;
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
	let functionTableOffset = input.domain === 'system'
		? SYSTEM_BLUA32_FUNCTION_TABLE_ADDRESS - input.loadAddress
		: alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_FUNCTION_ALIGNMENT);
	if (input.domain === 'system') {
		const tableByteCount = functionCount * BLUA32_FUNCTION_RECORD_SIZE;
		const tableCapacity = input.previous === undefined
			? alignBlua32ImageOffset(tableByteCount, 0, SYSTEM_BLUA32_FUNCTION_TABLE_ALIGNMENT)
			: input.previous.image.header.rodataAddress - input.previous.image.header.functionTableAddress;
		if (tableByteCount > tableCapacity) {
			throw new Error(
				`Hot Resume needs ${functionCount} system function records, beyond the installed `
				+ `${tableCapacity / BLUA32_FUNCTION_RECORD_SIZE}-record table. Rebuild and boot the system ROM.`,
			);
		}
		offset = functionTableOffset + tableCapacity;
		rodataOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
		offset = rodataOffset + rodata.bytes.byteLength;
		dataLoadOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
		offset = dataLoadOffset + data.bytes.byteLength;
	}
	const strings = new Blua32RomStringLayout(input.loadAddress + offset, input.previous?.image, input.base, input.domain === 'system');
	const cartTableRelocated = input.domain === 'cart'
		&& !strings.reservePrefix(input.loadAddress + functionTableOffset + functionCount * BLUA32_FUNCTION_RECORD_SIZE);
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
		return valueFromTag(value.kind === 'integer' ? ValueTag.Integer : ValueTag.Float, value.word);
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
	const ramStrings = strings.ramStrings();
	if (cartTableRelocated) {
		functionTableOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_FUNCTION_ALIGNMENT);
		offset = functionTableOffset + functionCount * BLUA32_FUNCTION_RECORD_SIZE;
	}
	const upvalueTableOffset = alignBlua32ImageOffset(
		offset,
		input.loadAddress,
		BLUA32_UPVALUE_RECORD_SIZE,
	);
	let prototypeDataBytes = 0;
	for (let slot = 0; slot < functionCount; slot += 1) {
		const protoIndex = functionLayout.protoIndexBySlot[slot];
		const upvalueCount = protoIndex < 0
			? input.previous!.image.functions[slot].upvalues.length
			: text.protos[protoIndex].upvalueDescs.length;
		prototypeDataBytes += upvalueCount * BLUA32_UPVALUE_RECORD_SIZE;
		if (protoIndex >= 0) {
			const proto = text.protos[protoIndex];
			if (proto.slotLimits) prototypeDataBytes += proto.slotLimits.length * blua32SlotLimitRecordBytes(proto.codeLen, proto.maxStack);
		}
	}
	offset = upvalueTableOffset + prototypeDataBytes;
	const constantTableOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_CONSTANT_ALIGNMENT);
	offset = constantTableOffset + poolEntries.length * BLUA32_CONSTANT_RECORD_SIZE;
	const tableTemplateOffset = alignBlua32ImageOffset(offset, input.loadAddress, BLUA32_TABLE_TEMPLATE_ALIGNMENT);
	offset = tableTemplateOffset + templateByteCount;
	const globalNameTableOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
	offset = globalNameTableOffset + ownGlobalNames.length * BLUA32_GLOBAL_NAME_RECORD_SIZE;
	const systemGlobalNameTableOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
	offset = systemGlobalNameTableOffset + ownSystemGlobalNames.length * BLUA32_GLOBAL_NAME_RECORD_SIZE;
	const ramStringTableOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
	offset = ramStringTableOffset + ramStrings.length * BLUA32_RAM_STRING_RECORD_SIZE;

	const stringBucketOffset = alignBlua32ImageOffset(offset, input.loadAddress, 4);
	const stringBucketCount = strings.bucketCount();
	offset = stringBucketOffset + 4 * stringBucketCount;
	const textOffset = alignBlua32ImageOffset(offset, input.loadAddress, INSTRUCTION_BYTES);
	const imageByteCount = textOffset + textByteCount;

	const functionTableAddress = input.loadAddress + functionTableOffset;
	const functionAddresses = new Array<number>(functionCount);
	const functionAddressByProtoIndex = new Array<number>(text.protos.length);
	for (let slot = 0; slot < functionCount; slot += 1) {
		const address = functionTableAddress + slot * BLUA32_FUNCTION_RECORD_SIZE;
		functionAddresses[slot] = address;
		const protoIndex = functionLayout.protoIndexBySlot[slot];
		if (protoIndex >= 0) {
			functionAddressByProtoIndex[protoIndex] = address;
		}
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

	const code = new Uint8Array(textByteCount);
	code.set(text.code);
	if (functionLayout.hasTombstones) {
		// An unassigned opcode traps. If the exception handler skips it, jump
		// back to the trap instead of falling through into someone else's code.
		const word = text.code.byteLength / INSTRUCTION_BYTES;
		writeInstructionWord(code, word, instructionAD(BC_COUNT, 0, 0));
		writeInstructionWord(code, word + 1, instructionAJ(Bc.JMP, 0, -2));
	}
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
	writeLE32(bytes, BLUA32_IMAGE_INIT_FUNCTION_ADDRESS_OFFSET,
		object.vectors.initProtoIndex === null ? 0 : functionAddressByProtoIndex[object.vectors.initProtoIndex]);
	writeLE32(bytes, BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET, input.loadAddress + tableTemplateOffset);
	writeLE32(bytes, BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET, templates.length);
	writeLE32(bytes, BLUA32_IMAGE_RAM_STRING_TABLE_ADDRESS_OFFSET, input.loadAddress + ramStringTableOffset);
	writeLE32(bytes, BLUA32_IMAGE_RAM_STRING_COUNT_OFFSET, ramStrings.length);

	let protoDataOffset = upvalueTableOffset;
	for (let slot = 0; slot < functionCount; slot += 1) {
		const protoIndex = functionLayout.protoIndexBySlot[slot];
		const currentProto = protoIndex < 0 ? null : text.protos[protoIndex];
		const record = currentProto === null
			? input.previous!.image.functions[slot]
			: currentProto;
		const upvalues = currentProto === null
			? input.previous!.image.functions[slot].upvalues
			: currentProto.upvalueDescs;
		const recordOffset = functionTableOffset + slot * BLUA32_FUNCTION_RECORD_SIZE;
		writeLE32(
			bytes,
			recordOffset + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
			currentProto === null
				? input.loadAddress + textOffset + text.code.byteLength
				: input.loadAddress + textOffset + currentProto.entryPC,
		);
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, currentProto === null ? RETIRED_FUNCTION_BYTES : currentProto.codeLen);
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_NUM_PARAMS_OFFSET, record.numParams);
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_MAX_STACK_OFFSET, record.maxStack);
		writeLE32(
			bytes,
			recordOffset + BLUA32_FUNCTION_FLAGS_OFFSET,
			(record.isVararg ? BLUA32_FUNCTION_VARARG : 0)
				| (record.staticClosure ? BLUA32_FUNCTION_STATIC : 0),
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
		const limits = currentProto?.slotLimits;
		writeLE32(bytes, recordOffset + BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET, limits?.length ?? 0);
		if (limits) {
			const stride = blua32SlotLimitRecordBytes(currentProto.codeLen, currentProto.maxStack);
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
	for (let index = 0; index < ramStrings.length; index += 1) {
		writeLE32(bytes, ramStringTableOffset + index * BLUA32_RAM_STRING_RECORD_SIZE, ramStrings[index]);
	}

	const writeNames = (tableOffset: number, names: ReadonlyArray<string>): void => {
		for (let index = 0; index < names.length; index += 1) {
			const recordOffset = tableOffset + index * BLUA32_GLOBAL_NAME_RECORD_SIZE;
			writeLE32(bytes, recordOffset + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET, strings.addressOf(textToByteString(names[index])));
		}
	};
	writeNames(globalNameTableOffset, ownGlobalNames);
	writeNames(systemGlobalNameTableOffset, ownSystemGlobalNames);
	strings.write(bytes, input.loadAddress, stringBucketOffset, stringBucketCount);
	bytes.set(rodataBytes, rodataOffset);
	bytes.set(data.bytes, dataLoadOffset);
	bytes.set(code, textOffset);

	const staticLayoutToken = buildStaticLayoutToken(
		rodataAddress,
		rodataBytes.byteLength,
		rodata.symbols,
		input.dataAddress,
		data.bytes.byteLength,
		data.symbols,
		input.bssAddress,
		bss.byteCount,
		bss.symbols,
		object.link.symbols.initParticipants,
	);
	const statementPointsByFunction = new Array<Blua32DebugMetadata['statementPointsByFunction'][number]>(functionCount);
	const resumePointsByFunction = new Array<Blua32DebugMetadata['resumePointsByFunction'][number]>(functionCount);
	const localSlotsByFunction = new Array<Blua32DebugMetadata['localSlotsByFunction'][number]>(functionCount);
	const outerBindingsByFunction = new Array<Blua32DebugMetadata['outerBindingsByFunction'][number]>(functionCount);
	const staticBindingsByFunction = new Array<Blua32DebugMetadata['staticScopes']['bindingsByFunction'][number]>(functionCount);
	const upvalueBindingsByFunction = new Array<Blua32DebugMetadata['upvalueBindingsByFunction'][number]>(functionCount);
	const lexicalDeclarations: Blua32LexicalDeclarationDebug[] = [];
	const declarationRemap = new Int32Array(input.metadata.lexicalDeclarations.length).fill(-1);
	const previousDeclarationRemap = functionLayout.hasTombstones
		? new Int32Array(input.previous!.symbols.metadata.lexicalDeclarations.length).fill(-1)
		: null;
	const functionDisplayNames = new Array<string>(functionCount);
	const functionDefinitions = new Array<SourceRange | null>(functionCount);
	const noDebugRecords: readonly [] = [];
	for (let slot = 0; slot < functionCount; slot += 1) {
		const protoIndex = functionLayout.protoIndexBySlot[slot];
		if (protoIndex < 0) {
			functionDefinitions[slot] = null;
			functionDisplayNames[slot] = input.previous!.symbols.metadata.functionDisplayNames[slot];
			statementPointsByFunction[slot] = noDebugRecords;
			resumePointsByFunction[slot] = noDebugRecords;
			localSlotsByFunction[slot] = noDebugRecords;
			outerBindingsByFunction[slot] = noDebugRecords;
			staticBindingsByFunction[slot] = noDebugRecords;
			upvalueBindingsByFunction[slot] = input.previous!.symbols.metadata.upvalueBindingsByFunction[slot].map(capture =>
				relocateLexicalDeclaration(capture, input.previous!.symbols.metadata.lexicalDeclarations, previousDeclarationRemap!, lexicalDeclarations, input.previous!));
			continue;
		}
		functionDisplayNames[slot] = input.metadata.protoDisplayNames[protoIndex];
		functionDefinitions[slot] = input.metadata.functionDefinitionsByProto[protoIndex];
		statementPointsByFunction[slot] = input.metadata.statementPointsByProto[protoIndex];
		resumePointsByFunction[slot] = input.metadata.resumePointsByProto[protoIndex];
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
		debugRanges: functionLayout.hasTombstones
			? [...input.metadata.debugRanges, null, null]
			: input.metadata.debugRanges,
		debugInlineCallSiteChains: debugInlineCallSiteTable.debugInlineCallSiteChains,
		debugInlineCallSiteChainIds: functionLayout.hasTombstones
			? [...debugInlineCallSiteTable.debugInlineCallSiteChainIds, 0, 0]
			: debugInlineCallSiteTable.debugInlineCallSiteChainIds,
		statementPointsByFunction,
		resumePointsByFunction,
		localSlotsByFunction,
		outerBindingsByFunction,
		lexicalDeclarations,
		upvalueBindingsByFunction,
	};
	const symbols: Blua32SymbolsImage = {
		imageAddress: input.loadAddress,
		functionAddresses,
		moduleFunctions,
		initParticipants: object.link.symbols.initParticipants,
		staticLayoutToken,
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
	previous?: Blua32LinkBaseline,
	base: Blua32ImageBase = BLUA32_SYSTEM_IMAGE_BASE,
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
		base,
		previous,
	});
}

export function linkCartBlua32Image(
	biosImports: Blua32BiosImports,
	object: ProgramCartObjectImage,
	metadata: ProgramMetadata,
	loadAddress: number,
	ramByteCount: number,
	previous?: Blua32LinkBaseline,
	base: Blua32ImageBase = biosImports.base,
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
		base,
		previous,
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
