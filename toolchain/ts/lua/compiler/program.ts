import type { UpvalueDesc, UpvalueLocation } from '../../../../machine/ts/spec/blua32/image_format';
export type { UpvalueDesc } from '../../../../machine/ts/spec/blua32/image_format';
import type { NumberConstant } from '../number';
import type { OptimizationLevel } from './optimizer';
import type { LexicalDeclarationKind } from './declaration_kind';
import type { ProgramWordRange } from './word_range';
import type { SourceRange } from '../source_range';
import type { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import type { TraceStatementSelection } from './trace_statement';
import type { ProgramStaticScopes } from './static_debug';

export type ProgramConstant = null | boolean | NumberConstant | string;

export type ProgramInitParticipant = {
	functionId: string;
	slotName: string;
	system: boolean;
};

export const buildInitParticipantSlotName = (functionId: string): string =>
	`@init:${functionId}`;

export type ProgramRuntimeSymbols = {
	protoIds: string[];
	globalNames: string[];
	systemGlobalNames: string[];
	exportProtoIdBySlot: { [slotName: string]: string };
	initParticipants: ProgramInitParticipant[];
};

export type InlineCallSite = {
	calleeFunctionId: string;
	callRange: SourceRange;
};

export type ProgramResumePoint = {
	resumeId?: string;
	wordOffset: number;
	range: SourceRange;
	op: OpCode;
	liveRegisters: number[];
	uses: number[];
	defs: number[];
	inlineCallSites: ReadonlyArray<InlineCallSite>;
};

export type ProgramStatementPoint = {
	wordOffset: number;
	range: SourceRange;
	inlineCallSites: ReadonlyArray<InlineCallSite>;
};

export type LocalSlotDebug = {
	/** Zero-based formal argument, including an implicit receiver; -1 for a local. */
	argumentIndex: number;
	name: string;
	/** Authored binding immutability, independent of value/location liveness. */
	isConst: boolean;
	registerIndex: number;
	definition: SourceRange;
	scope: SourceRange;
	inlineCallSites: ReadonlyArray<InlineCallSite>;
};

export type LocatedLocalSlotDebug = LocalSlotDebug & {
	readonly liveWordRanges: readonly ProgramWordRange[];
};

/** Defining declaration shared by source scopes and any physical capture routes. */
export type LexicalDeclarationDebug = {
	functionId: string;
	name: string;
	kind: LexicalDeclarationKind;
	isConst: boolean;
	definition: SourceRange;
};

/** A visible outer declaration may never acquire a physical capture. */
export type OuterBindingDebug = {
	declarationIndex: number;
	location: UpvalueLocation | null;
	inlineCallSites: ReadonlyArray<InlineCallSite>;
};

export type LocatedOuterBindingDebug = OuterBindingDebug & {
	readonly liveWordRanges: readonly ProgramWordRange[];
};

export type ProgramMetadata = ProgramRuntimeSymbols & {
	optLevel: OptimizationLevel;
	staticScopes: ProgramStaticScopes;
	traceStatements: TraceStatementSelection;
	preloadModules: readonly string[];
	/** The actual entry module first, then canonical inputs including modules without runtime code. */
	compiledModulePaths: readonly string[];
	functionDefinitionsByProto: ReadonlyArray<SourceRange | null>;
	protoDisplayNames: string[];
	debugRanges: ReadonlyArray<SourceRange | null>;
	debugInlineCallSites: ReadonlyArray<ReadonlyArray<InlineCallSite>>;
	statementPointsByProto: ReadonlyArray<ReadonlyArray<ProgramStatementPoint>>;
	resumePointsByProto: ReadonlyArray<ReadonlyArray<ProgramResumePoint>>;
	localSlotsByProto: ReadonlyArray<ReadonlyArray<LocatedLocalSlotDebug>>;
	outerBindingsByProto: ReadonlyArray<ReadonlyArray<LocatedOuterBindingDebug>>;
	lexicalDeclarations: ReadonlyArray<LexicalDeclarationDebug>;
	upvalueBindingsByProto: ReadonlyArray<ReadonlyArray<number>>;
};

/**
 * The constant parts of one table constructor (LuaJIT `lj_parse.c expr_table`
 * builds the same KGC table). Values are program constant-pool indices.
 * `array` holds positional slots 1..n, nil where the field is stored after
 * TDUP; `entries` holds keyed (key, value) pairs in source order, a later pair
 * for the same key replacing the earlier one. A string key with a nil value
 * keeps its node, also when its field is stored after TDUP. `keyedFields`
 * counts every keyed field of the constructor and sizes the hash part.
 */
export type ProgramTableTemplate = {
	array: number[];
	entries: number[];
	keyedFields: number;
};

export type Program = {
	code: Uint8Array<ArrayBuffer>;
	constPool: ProgramConstant[];
	tableTemplates: ProgramTableTemplate[];
	protos: Proto[];
	moduleProtos: ProgramModuleProto[];
	moduleExports: ProgramModuleExport[];
	moduleProtoMap: Map<string, number>;
};

export type ProgramModuleProto = {
	path: string;
	protoIndex: number;
};

export type ProgramModuleExport = {
	path: string;
	exportPathKey: string;
	slotName: string;
};

export type ProgramFunctionSymbol = {
	path: string;
	exportPathKey: string;
};

export function programModuleExportKey(path: string, exportPathKey: string): string {
	return `${path}\0${exportPathKey}`;
}

/** After a branch or a completed call, no continuation reads the old tail at or above liveSlots. */
export type SlotLimit = { wordOffset: number; liveSlots: number };

/**
 * One entry of a function's own constant table (LuaJIT `KBASE`). K operands
 * index it; the linker lays it out as the function's range of the image pool.
 * Function constants resolve to function record addresses (LuaJIT `FNEW` D).
 */
export type ProgramFunctionConstant =
	| { kind: 'value'; constIndex: number }
	| { kind: 'proto'; protoIndex: number }
	// TDUP's template (LuaJIT KGC table): resolves to the template's ordinal.
	| { kind: 'template'; templateIndex: number }
	| { kind: 'module_init'; symbol: string }
	| ({ kind: 'export_proto' } & ProgramFunctionSymbol)
	| { kind: 'bios_function'; importIndex: number };

export type Proto = {
	entryPC: number;
	codeLen: number;
	numParams: number;
	isVararg: boolean;
	maxStack: number;
	upvalueDescs: UpvalueDesc[];
	constants: ProgramFunctionConstant[];
	/** Sparse proofs after completed control transfers, relative to this prototype. */
	slotLimits?: ReadonlyArray<SlotLimit>;
	staticClosure: boolean;
};
