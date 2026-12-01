import type { Blua32DebugValueLocation, Blua32DebugValueRange } from '../../../machine/ts/spec/blua32/debug_value';
import type { OptimizationLevel } from '../lua/compiler/optimizer';
import type { Blua32UpvalueRecord } from './blua32_image';
import type { Blua32SystemBuildRecipe } from './blua32_image_builder';
import type { ProgramWordRange } from '../lua/compiler/word_range';
import type { LexicalDeclarationKind, StaticDeclarationKind } from '../lua/compiler/declaration_kind';
import { INSTRUCTION_BYTES } from '../../../machine/ts/spec/blua32/instruction_format';
import type { OpCode } from '../../../machine/ts/spec/blua32/opcode';
import type { SourceRange } from '../lua/source_range';
import type { TraceStatementSelection } from '../lua/compiler/trace_statement';
import type { Blua32TypeRefKind } from '../../../machine/ts/spec/blua32/type_format';

export const BLUA32_SYMBOLS_IMAGE_ID = '__blua32_symbols__';

export type Blua32StaticLayoutToken = {
	lo: number;
	hi: number;
};

export type Blua32ModuleFunction = {
	path: string;
	address: number;
};

export type Blua32InitParticipant = {
	functionId: string;
	slotName: string;
	system: boolean;
};

export type Blua32SourceRange = SourceRange | null;
export type Blua32WordRanges = readonly ProgramWordRange[];
export type Blua32RegisterList = readonly number[];
export type Blua32InlineCallSites = ReadonlyArray<Blua32InlineCallSite>;

export type Blua32InlineCallSite = {
	calleeFunctionId: string;
	callRange: SourceRange;
};

export type Blua32LocalSlotDebug = {
	readonly valueLocations: readonly Blua32DebugValueRange[];
	/** Unboxed lexical scalar type, independent of a captured pair's non-root carrier. */
	readonly scalarType?: Blua32TypeRefKind.U32;
	/** Zero-based formal argument, including an implicit receiver; -1 for a local. */
	argumentIndex: number;
	readonly liveWordRanges: Blua32WordRanges;
	name: string;
	isConst: boolean;
	registerIndex: number;
	definition: SourceRange;
	scope: SourceRange;
	inlineCallSites: Blua32InlineCallSites;
};

export type Blua32OuterBindingDebug = {
	readonly valueLocations: readonly Blua32DebugValueRange[];
	declarationIndex: number;
	location: Blua32UpvalueRecord | null;
	inlineCallSites: Blua32InlineCallSites;
	readonly liveWordRanges: Blua32WordRanges;
};

export type Blua32LexicalDeclarationDebug = {
	functionId: string;
	name: string;
	kind: LexicalDeclarationKind;
	isConst: boolean;
	readonly scalarType?: Blua32TypeRefKind.U32;
	/** Current defining syntax, or null after that declaration was removed. */
	definition: Blua32SourceRange;
};

export type Blua32ResumePoint = {
	resumeId?: string;
	wordOffset: number;
	range: SourceRange;
	op: OpCode;
	liveRegisters: Blua32RegisterList;
	uses: Blua32RegisterList;
	defs: Blua32RegisterList;
	inlineCallSites: Blua32InlineCallSites;
};

export type Blua32SoftwareCallDebug = {
	readonly startWordOffset: number;
	readonly wordOffset: number;
	readonly continuationWordOffset: number;
	readonly endWordOffset: number;
	readonly baseDelta: number;
	readonly targetFunctions: readonly number[];
	readonly biosTarget?: { readonly path: string; readonly exportPathKey: string; readonly width: number };
	/** Physical slots live after the source call returns. */
	readonly liveAfter: readonly number[];
	/** Encoded word ranges where this indirect call's target register holds its destination. */
	readonly targetLiveWordRanges: Blua32WordRanges;
};

export type Blua32SoftwareFrameDebug = {
	readonly entry: boolean;
	readonly calls: readonly Blua32SoftwareCallDebug[];
	readonly linkSlots: readonly { readonly wordOffset: number; readonly slot: number }[];
	readonly tailJumps: readonly { readonly wordOffset: number; readonly targetFunction: number }[];
};

export type Blua32StatementPoint = {
	wordOffset: number;
	range: SourceRange;
	inlineCallSites: Blua32InlineCallSites;
};

export type Blua32StaticBindingDebug = {
	declarationIndex: number;
	inlineDepth: number;
	visibleWordRanges: Blua32WordRanges;
};

export type Blua32StaticScopes = {
	declarations: readonly Blua32StaticDeclarationDebug[];
	globals: readonly number[];
	bindingsByFunction: readonly (readonly Blua32StaticBindingDebug[])[];
};

export type Blua32DebugMetadata = {
	optLevel: OptimizationLevel;
	staticScopes: Blua32StaticScopes;
	traceStatements: TraceStatementSelection;
	preloadModules: readonly string[];
	/** Entry and canonical compilation inputs, independent of runtime function emission. */
	compiledModulePaths: readonly string[];
	functionIds: string[];
	functionDisplayNames: string[];
	functionDefinitions: ReadonlyArray<Blua32SourceRange>;
	globalNames: string[];
	systemGlobalNames: string[];
	staticFunctionIdBySlot: { [slotName: string]: string };
	debugRanges: ReadonlyArray<Blua32SourceRange>;
	debugInlineCallSiteChains: ReadonlyArray<Blua32InlineCallSites>;
	debugInlineCallSiteChainIds: ReadonlyArray<number>;
	statementPointsByFunction: ReadonlyArray<ReadonlyArray<Blua32StatementPoint>>;
	resumePointsByFunction: ReadonlyArray<ReadonlyArray<Blua32ResumePoint>>;
	softwareFramesByFunction: readonly (Blua32SoftwareFrameDebug | undefined)[];
	localSlotsByFunction: ReadonlyArray<ReadonlyArray<Blua32LocalSlotDebug>>;
	outerBindingsByFunction: ReadonlyArray<ReadonlyArray<Blua32OuterBindingDebug>>;
	lexicalDeclarations: ReadonlyArray<Blua32LexicalDeclarationDebug>;
	upvalueBindingsByFunction: ReadonlyArray<ReadonlyArray<number>>;
};

export type Blua32StaticDeclarationDebug = {
	name: string;
	definition: SourceRange;
	kind: StaticDeclarationKind;
	/** Present for storage sections; struct declarations have no runtime location. */
	address?: number;
};

export type Blua32SymbolsImage = {
	imageAddress: number;
	functionAddresses: number[];
	moduleFunctions: Blua32ModuleFunction[];
	initParticipants: Blua32InitParticipant[];
	staticLayoutToken: Blua32StaticLayoutToken;
	/** Toolchain choices that produced the installed physical System vectors. */
	systemRecipe: Blua32SystemBuildRecipe | null;
	metadata: Blua32DebugMetadata;
};

export { encodeBlua32SymbolsImage, decodeBlua32SymbolsImage } from './blua32_symbols_codec';

export function blua32SourceRangeAtPc(
	symbols: Blua32SymbolsImage,
	textAddress: number,
	pc: number,
): SourceRange | null {
	return symbols.metadata.debugRanges[(pc - textAddress) / INSTRUCTION_BYTES];
}

export function blua32SlotLiveAtPc(ranges: readonly ProgramWordRange[], codeAddress: number, pc: number): boolean {
	const word = (pc - codeAddress) / INSTRUCTION_BYTES;
	let low = 0, high = ranges.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (ranges[middle].end <= word) low = middle + 1;
		else high = middle;
	}
	return low < ranges.length && ranges[low].start <= word;
}

export function blua32DebugValueAtPc(ranges: readonly Blua32DebugValueRange[], codeAddress: number, pc: number): Blua32DebugValueLocation | undefined {
	const word = (pc - codeAddress) / INSTRUCTION_BYTES;
	let low = 0, high = ranges.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (ranges[middle].end <= word) low = middle + 1; else high = middle;
	}
	return low < ranges.length && ranges[low].start <= word ? ranges[low].location : undefined;
}

export function blua32InlineCallSitesAtPc(
	symbols: Blua32SymbolsImage,
	textAddress: number,
	pc: number,
): ReadonlyArray<Blua32InlineCallSite> {
	const wordIndex = (pc - textAddress) / INSTRUCTION_BYTES;
	return symbols.metadata.debugInlineCallSiteChains[
		symbols.metadata.debugInlineCallSiteChainIds[wordIndex]
	];
}

export function blua32FunctionDisplayNameById(
	symbols: Blua32SymbolsImage,
	functionId: string,
): string {
	return symbols.metadata.functionDisplayNames[
		symbols.metadata.functionIds.indexOf(functionId)
	];
}
