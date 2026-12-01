import type { Blua32DebugValueRange } from '../../../../machine/ts/spec/blua32/debug_value';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value_tag';
import type { NumberConstant } from '../number';
import type { OptimizationLevel } from './optimizer';
import type { LexicalDeclarationKind } from './declaration_kind';
import type { ProgramWordRange } from './word_range';
import type { SourceRange } from '../source_range';
import type { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import type { TraceStatementSelection } from './trace_statement';
import type { ProgramStaticScopes } from './static_debug';
import type { Blua32TypeRefKind } from '../../../../machine/ts/spec/blua32/type_format';
import type { ProgramSignature } from './signature';

export type ProgramConstant = null | boolean | NumberConstant | string;
export function constantValueTag(value: ProgramConstant): ValueTag {
	return value === null ? ValueTag.Nil : value === false ? ValueTag.False : value === true ? ValueTag.True
		: typeof value === 'string' ? ValueTag.String : value.kind === 'integer' ? ValueTag.Integer : ValueTag.Float;
}

/** An immutable physical Function reference is introduced by the executable linker. */
export type LinkedProgramConstant = ProgramConstant | { readonly kind: 'code_function'; readonly word: number }
	| { readonly kind: 'type_descriptor'; readonly word: number } | { readonly kind: 'signature_descriptor'; readonly word: number };

export const STOCK_CALLBACK_PENDING_ADDRESS = 0x08040000;

// Software ABI used by language lowering, not interpreted by either CPU.
export const enum StockFirmwareOperand {
	BindFunction = 0x1000c,
}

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
	readonly scalarType?: Blua32TypeRefKind.U32;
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
	readonly valueLocations: readonly Blua32DebugValueRange[];
};

/** Defining declaration shared by source scopes and any physical capture routes. */
export type LexicalDeclarationDebug = {
	readonly scalarType?: Blua32TypeRefKind.U32;
	functionId: string;
	name: string;
	kind: LexicalDeclarationKind;
	isConst: boolean;
	definition: SourceRange;
};

/** A visible outer declaration may never acquire a physical capture. */
export type OuterBindingDebug = {
	declarationIndex: number;
	location: UpvalueDesc | null;
	inlineCallSites: ReadonlyArray<InlineCallSite>;
};

export type LocatedOuterBindingDebug = OuterBindingDebug & {
	readonly liveWordRanges: readonly ProgramWordRange[];
	readonly valueLocations: readonly Blua32DebugValueRange[];
};

export type ProgramSoftwareFrameDebug = {
	readonly entry: boolean;
	readonly calls: readonly {
		startWordOffset: number;
		wordOffset: number;
		continuationWordOffset: number;
		endWordOffset: number;
		baseDelta: number;
		targetProtos: readonly number[];
		biosTarget?: { path: string; exportPathKey: string; width: number };
		liveAfter: readonly number[];
		targetLiveWordRanges: readonly ProgramWordRange[];
	}[];
	readonly linkSlots: readonly { wordOffset: number; slot: number }[];
	readonly tailJumps: readonly { wordOffset: number; targetProto: number }[];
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
	softwareFramesByProto: readonly (ProgramSoftwareFrameDebug | undefined)[];
	localSlotsByProto: ReadonlyArray<ReadonlyArray<LocatedLocalSlotDebug>>;
	outerBindingsByProto: ReadonlyArray<ReadonlyArray<LocatedOuterBindingDebug>>;
	lexicalDeclarations: ReadonlyArray<LexicalDeclarationDebug>;
	upvalueBindingsByProto: ReadonlyArray<ReadonlyArray<number>>;
};

export type Program = {
	code: Uint8Array<ArrayBuffer>;
	constPool: ProgramConstant[];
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
	/** Installed source contract. Compiler-generated physical helpers bind their source module. */
	signature?: ProgramSignature;
	path: string;
	exportPathKey: string;
	/** Fixed-result physical calling convention; the exported entry receives its link in R0. */
	softwareResults?: number;
	/** Emit the raw entry and width into the firmware's generated linkage module. */
	softwareLinkSymbol?: string;
	/** Exact linked physical register width, only present on imported software entries. */
	softwareWidth?: number;
};

export const STOCK_MANAGED_RESERVE: ProgramFunctionSymbol = { path: 'kernel/managed_object', exportPathKey: 'reserve', softwareResults: 2 };
export const STOCK_MANAGED_PUBLISH: ProgramFunctionSymbol = { path: 'kernel/managed_object', exportPathKey: 'publish', softwareResults: 1 };
export const STOCK_MANAGED_BARRIER: ProgramFunctionSymbol = { path: 'kernel/managed_object', exportPathKey: 'barrier', softwareResults: 0 };
export const STOCK_FUNCTION_CONTRACT_ACCEPTS: ProgramFunctionSymbol = { path: 'kernel/function_contract', exportPathKey: 'accepts', softwareResults: 1 };
export const STOCK_UNSIGNED_DIVIDE: ProgramFunctionSymbol = { path: 'kernel/word_arithmetic', exportPathKey: 'internal.divide_word', softwareResults: 1 };
export const STOCK_UNSIGNED_MODULUS: ProgramFunctionSymbol = { path: 'kernel/word_unsigned', exportPathKey: 'modulus', softwareResults: 1 };
export const STOCK_UNSIGNED_TO_FLOAT: ProgramFunctionSymbol = { path: 'kernel/word_unsigned', exportPathKey: 'to_f32', softwareResults: 1 };
export const STOCK_UNSIGNED_FROM_FLOAT: ProgramFunctionSymbol = { path: 'kernel/word_unsigned', exportPathKey: 'from_f32', softwareResults: 1 };
export const STOCK_UNSIGNED_EXPORTS = [STOCK_UNSIGNED_DIVIDE, STOCK_UNSIGNED_MODULUS, STOCK_UNSIGNED_TO_FLOAT, STOCK_UNSIGNED_FROM_FLOAT] as const;

export const STOCK_TABLE_CONSTRUCTOR: ProgramFunctionSymbol = {
	path: 'kernel/bios_create_table', exportPathKey: 'construct', softwareResults: 1, softwareLinkSymbol: 'construct_table',
};

export const STOCK_TABLE_INDEX: ProgramFunctionSymbol = {
	path: 'kernel/table_read', exportPathKey: 'index', softwareLinkSymbol: 'index_table',
};

export const STOCK_GLOBAL_READ: ProgramFunctionSymbol = {
	path: 'kernel/global_bank', exportPathKey: 'read_global', softwareResults: 2,
};
export const STOCK_SYSTEM_GLOBAL_READ: ProgramFunctionSymbol = {
	path: 'kernel/global_bank', exportPathKey: 'read_system_global', softwareResults: 2,
};

export const STOCK_GLOBAL_WRITE: ProgramFunctionSymbol = {
	path: 'kernel/global_bank', exportPathKey: 'write_global', softwareResults: 0,
};
export const STOCK_SYSTEM_GLOBAL_WRITE: ProgramFunctionSymbol = {
	path: 'kernel/global_bank', exportPathKey: 'write_system_global', softwareResults: 0,
};

export const STOCK_ORDER: ProgramFunctionSymbol = {
	path: 'kernel/value_order', exportPathKey: 'ordered', softwareResults: 1, softwareLinkSymbol: 'order_values',
};

export const STOCK_EQUAL: ProgramFunctionSymbol = {
	path: 'kernel/value_order', exportPathKey: 'equal', softwareResults: 1, softwareLinkSymbol: 'equal_values',
};

export const STOCK_LENGTH: ProgramFunctionSymbol = {
	path: 'kernel/value_length', exportPathKey: 'measure', softwareResults: 2, softwareLinkSymbol: 'measure_length',
};

export const STOCK_CONCAT: ProgramFunctionSymbol = {
	path: 'kernel/bios_concat', exportPathKey: 'concat', softwareResults: 1, softwareLinkSymbol: 'concat_values',
};

export const STOCK_POWER: ProgramFunctionSymbol = {
	path: 'number/power', exportPathKey: 'power', softwareResults: 1, softwareLinkSymbol: 'power_values',
};

export const STOCK_FLOAT_DECODE: ProgramFunctionSymbol = {
	path: 'number/binary_decode', exportPathKey: '', softwareResults: 1,
};

export const STOCK_BINARY32_ENCODE: ProgramFunctionSymbol = {
	path: 'number/arithmetic', exportPathKey: 'binary32', softwareResults: 1,
};

export const STOCK_BINARY64_ENCODE: ProgramFunctionSymbol = {
	path: 'number/binary64_encode', exportPathKey: '', softwareResults: 2,
};

const stockArithmeticSymbol = (exportPathKey: string, softwareResults = 2): ProgramFunctionSymbol => ({
	path: 'number/arithmetic', exportPathKey, softwareResults, softwareLinkSymbol: 'arith_' + exportPathKey,
});

export const STOCK_ADD = stockArithmeticSymbol('add');
export const STOCK_SUBTRACT = stockArithmeticSymbol('sub');
export const STOCK_MULTIPLY = stockArithmeticSymbol('mul');
export const STOCK_NEGATE = stockArithmeticSymbol('neg');
export const STOCK_DIVIDE = stockArithmeticSymbol('div', 1);
export const STOCK_FLOOR_DIVIDE = stockArithmeticSymbol('floor_divide');
export const STOCK_MODULUS = stockArithmeticSymbol('mod');

export const STOCK_REQUIRE_INTEGER: ProgramFunctionSymbol = {
	path: 'number/arithmetic', exportPathKey: 'require_integer', softwareResults: 1, softwareLinkSymbol: 'require_integer',
};

export const STOCK_ARITHMETIC_EXPORTS: readonly ProgramFunctionSymbol[] = [
	STOCK_ADD, STOCK_SUBTRACT, STOCK_MULTIPLY,
	STOCK_DIVIDE, STOCK_FLOOR_DIVIDE, STOCK_MODULUS, STOCK_NEGATE, STOCK_REQUIRE_INTEGER,
];

export const STOCK_FUNCTION_BINDING: ProgramFunctionSymbol = {
	path: 'kernel/function_binding', exportPathKey: 'construct', softwareLinkSymbol: 'bind_function',
};

export const STOCK_TABLE_ASSIGNMENT: ProgramFunctionSymbol = {
	path: 'kernel/bios_table_store', exportPathKey: 'assign', softwareLinkSymbol: 'assign_table',
};

export const STOCK_CAPTURE_READ: ProgramFunctionSymbol = {
	path: 'kernel/capture_access', exportPathKey: 'read', softwareResults: 2, softwareLinkSymbol: 'read_capture',
};

export const STOCK_CAPTURE_WRITE: ProgramFunctionSymbol = {
	path: 'kernel/capture_access', exportPathKey: 'write', softwareResults: 0, softwareLinkSymbol: 'write_capture',
};

export const STOCK_INDIRECT_ENTRY: ProgramFunctionSymbol = {
	path: 'kernel/function_binding', exportPathKey: 'entry_pc', softwareResults: 1, softwareLinkSymbol: 'indirect_entry',
};

export const STOCK_SCOPE_CLOSE: ProgramFunctionSymbol = {
	path: 'kernel/thread_retire', exportPathKey: 'close_scope', softwareResults: 0, softwareLinkSymbol: 'close_scope',
};

export function programModuleExportKey(path: string, exportPathKey: string): string {
	return `${path}\0${exportPathKey}`;
}

/** Frame-local word lanes containing the relative offset of a pair range and its value count. */
export type ProgramStackMapTuple = { first: number; count: number };

export const PROGRAM_STACK_ROOT_TAG_SHIFT = 16;

export type ProgramStackMap = {
	pcOffset: number;
	/** Borrowed windows save their link in a statically allocated lane. */
	linkLane?: number;
	/** Hardware entry has no language caller or saved link. */
	terminal?: boolean;
	/** Basis change made by this caller when lending a raw window. */
	lentDelta?: number;
	/** Sorted descriptors: slot and pair bit below bit 16; known software tag above. */
	roots: readonly number[];
	tuples?: readonly ProgramStackMapTuple[];
};

export type Proto = {
	/** Canonical source signature symbol, resolved by the executable linker. */
	signature: string;
	/** Typed closure descriptor symbol; undefined for a captureless function. */
	environmentType: string | undefined;
	entryPC: number;
	codeLen: number;
	numParams: number;
	isVararg: boolean;
	maxStack: number;
	upvalueDescs: UpvalueDesc[];
	staticClosure: boolean;
	stackMaps?: readonly ProgramStackMap[];
};

export type UpvalueDesc = {
	inStack: boolean;
	index: number;
};
