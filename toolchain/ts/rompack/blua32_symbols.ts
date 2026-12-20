import type { OptimizationLevel } from '../lua/compiler/optimizer';
import type { ProgramWordRange } from '../lua/compiler/word_range';
import type { LexicalDeclarationKind, StaticDeclarationKind } from '../lua/compiler/declaration_kind';
import { INSTRUCTION_BYTES } from 'bmsx-spec/blua32/instruction_format';
import type { SourceRange } from '../lua/source_range';
import type { TraceStatementSelection } from '../lua/compiler/trace_statement';
import { inlineCallSiteChainStartsWith } from '../lua/compiler/inline_debug';
import { sourcePositionInRange } from '../lua/semantic/source_range';
import { sourceRangesEqual } from '../lua/source_range';


export type Blua32ModuleFunction = {
	path: string;
	address: number;
};

export type Blua32SourceRange = SourceRange | null;
export type Blua32WordRanges = readonly ProgramWordRange[];
export type Blua32InlineCallSites = ReadonlyArray<Blua32InlineCallSite>;

export type Blua32InlineCallSite = {
	calleeFunctionId: string;
	callRange: SourceRange;
};

export type Blua32LocalSlotDebug = {
	pointerType?: string;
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

/** A declaration in the lexical scope tree, owned by the function that declares it. */
export type Blua32LexicalDeclarationDebug = {
	pointerType?: string;
	address?: number;
	functionId: string;
	name: string;
	kind: LexicalDeclarationKind;
	isConst: boolean;
	definition: SourceRange;
	/** Where the name is visible: from after its declaration to the end of its block. */
	scope: SourceRange;
};

export type Blua32StatementPoint = {
	wordOffset: number;
	range: SourceRange;
	inlineCallSites: Blua32InlineCallSites;
};

export type Blua32StaticScopes = {
	declarations: readonly Blua32StaticDeclarationDebug[];
	globals: readonly number[];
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
	debugRanges: ReadonlyArray<Blua32SourceRange>;
	debugInlineCallSiteChains: ReadonlyArray<Blua32InlineCallSites>;
	debugInlineCallSiteChainIds: ReadonlyArray<number>;
	statementPointsByFunction: ReadonlyArray<ReadonlyArray<Blua32StatementPoint>>;
	localSlotsByFunction: ReadonlyArray<ReadonlyArray<Blua32LocalSlotDebug>>;
	lexicalDeclarations: ReadonlyArray<Blua32LexicalDeclarationDebug>;
	upvalueBindingsByFunction: ReadonlyArray<ReadonlyArray<number>>;
};

export type Blua32StaticDeclarationDebug = {
	pointerType?: string;
	name: string;
	definition: SourceRange;
	/** Where the name is visible: a type in its whole block, storage from after its declaration. */
	scope: SourceRange;
	kind: StaticDeclarationKind;
	/** Present for storage sections; struct declarations have no runtime location. */
	address?: number;
};

export type Blua32SymbolsImage = {
	imageAddress: number;
	functionAddresses: number[];
	moduleFunctions: Blua32ModuleFunction[];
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

/**
 * Whether an enclosing function's declaration is in scope at `position` in function `functionId`.
 * A declaration of an enclosing function covers all of a nested function's source or none of it,
 * so its scope range is the scope tree; the function's own declarations are its local slots.
 */
export function blua32OuterDeclarationInScope(
	declaration: Blua32LexicalDeclarationDebug,
	functionId: string,
	position: SourceRange,
): boolean {
	return declaration.functionId !== functionId && declaration.scope.path === position.path
		&& sourcePositionInRange(position.start.line, position.start.column, declaration.scope);
}

export type Blua32CaptureLocation =
	| { readonly kind: 'upvalue'; readonly index: number }
	| { readonly kind: 'slot'; readonly slot: Blua32LocalSlotDebug };

/**
 * Where function `functionIndex` holds a declaration captured by its inline frame at `depth` of `inlineCallSites`:
 * an upvalue bound to it, or the register slot of an enclosing function inlined on that chain.
 * The inliner inlines a capturing callee only where the caller builds its closure, so it is one of the two.
 */
export function blua32CaptureLocation(
	metadata: Blua32DebugMetadata,
	functionIndex: number,
	declarationIndex: number,
	inlineCallSites: Blua32InlineCallSites,
	depth: number,
): Blua32CaptureLocation | null {
	const upvalue = metadata.upvalueBindingsByFunction[functionIndex].indexOf(declarationIndex);
	if (upvalue >= 0) return { kind: 'upvalue', index: upvalue };
	const definition = metadata.lexicalDeclarations[declarationIndex].definition;
	for (const slot of metadata.localSlotsByFunction[functionIndex]) {
		if (slot.inlineCallSites.length < depth && sourceRangesEqual(slot.definition, definition)
			&& inlineCallSiteChainStartsWith(inlineCallSites, slot.inlineCallSites)) return { kind: 'slot', slot };
	}
	return null;
}
