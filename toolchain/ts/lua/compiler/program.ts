import type { UpvalueDesc } from 'bmsx-spec/blua32/image_format';
export type { UpvalueDesc } from 'bmsx-spec/blua32/image_format';
import type { NumberConstant } from '../number';
import type { OptimizationLevel } from './optimizer';
import type { LexicalDeclarationKind } from './declaration_kind';
import type { ProgramWordRange } from './word_range';
import type { SourceRange } from '../source_range';
import type { TraceStatementSelection } from './trace_statement';
import type { ProgramStorageAddress } from './program_object';
import type { ProgramStaticScopes } from './static_debug';

export type ProgramConstant = null | boolean | NumberConstant | string;

/** A value with an identity in a linked constant pool: a builtin by its id, a function
 * without captures by its record address (ValueTag.RomFunction), a ROM table by its
 * static table record address (ValueTag.RomTable). */
export type ProgramLinkedReference =
	| { kind: 'builtin'; id: number }
	| { kind: 'rom_function'; address: number }
	| { kind: 'rom_table'; address: number };

/** A function value the compiler knows before linking: the function of a prototype
 * without captures, named by its id (a recursive function names itself before its
 * index exists), a builtin, or a system function by its record address (a cart's
 * linked BIOS global). */
export type ProgramFunctionValue =
	| { kind: 'rom_function'; protoId: string }
	| { kind: 'builtin'; id: number }
	| { kind: 'system_function'; address: number };

/** A ROM table the compiler knows before linking: a table of this program by its
 * template, or a table of the system image by its record address (a cart's view of
 * a BIOS table). */
export type ProgramTableValue = { kind: 'rom_table'; templateIndex: number } | { kind: 'system_table'; address: number };

/** A value with an identity that the compiler knows before linking. */
export type ProgramReferenceValue = ProgramFunctionValue | ProgramTableValue;

export type ProgramRuntimeSymbols = {
	protoIds: string[];
	globalNames: string[];
	systemGlobalNames: string[];
	/** The program's `global<const>` names, each with the value its slot holds once
	 * the program has initialized, when the compiler knows it. */
	constGlobals: { [name: string]: ProgramReferenceValue | null };
	/** The table template of the image's module table: the public const modules by
	 * path (a system image), or null. */
	moduleTable: number | null;
	/** The table template of the system image's string index (the methods of
	 * every string value), or null. */
	stringIndex: number | null;
};

export type InlineCallSite = {
	calleeFunctionId: string;
	callRange: SourceRange;
};

export type ProgramStatementPoint = {
	wordOffset: number;
	range: SourceRange;
	inlineCallSites: ReadonlyArray<InlineCallSite>;
};

export type LocalSlotDebug = {
	pointerType?: string;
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

/**
 * A declaration of the lexical scope tree, stored once: a capture names it, and
 * a nested function's outer scope is the declarations of its lexical parent
 * whose scope contains the nested function's definition. A function publishes
 * its declarations only when it has a nested function.
 */
export type LexicalDeclarationDebug = {
	pointerType?: string;
	storage?: ProgramStorageAddress;
	functionId: string;
	name: string;
	kind: LexicalDeclarationKind;
	isConst: boolean;
	definition: SourceRange;
	/** Where the name is visible: from after its declaration to the end of its block. */
	scope: SourceRange;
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
	localSlotsByProto: ReadonlyArray<ReadonlyArray<LocatedLocalSlotDebug>>;
	lexicalDeclarations: ReadonlyArray<LexicalDeclarationDebug>;
	upvalueBindingsByProto: ReadonlyArray<ReadonlyArray<number>>;
};

/** A value of a table template: a program constant-pool index, or a value with an identity. */
export type ProgramTemplateValue = number | ProgramReferenceValue;

/**
 * The content of one static table record: the constant parts of a table
 * constructor (LuaJIT `lj_parse.c expr_table` builds the same KGC table),
 * which TDUP copies, or a ROM table. `array` holds positional slots 1..n, nil
 * where the field is stored after TDUP; `entries` holds keyed (key, value)
 * pairs in source order, a later pair for the same key replacing the earlier
 * one. A string key with a nil value keeps its node, also when its field is
 * stored after TDUP. `keyedFields` counts every keyed field and sizes the hash
 * part. Keys are constant-pool indices of scalars.
 */
export type ProgramTableTemplate = {
	array: ProgramTemplateValue[];
	entries: ProgramTemplateValue[];
	keyedFields: number;
};

/** The template TDUP names: a constructor's constants only, as constant-pool
 * indices (LuaJIT's KGC tables hold no functions or tables). */
export type ProgramTdupTemplate = ProgramTableTemplate & { array: number[]; entries: number[] };

export type Program = {
	code: Uint8Array<ArrayBuffer>;
	constPool: ProgramConstant[];
	tableTemplates: ProgramTableTemplate[];
	protos: Proto[];
	moduleProtos: ProgramModuleProto[];
	moduleProtoMap: Map<string, number>;
};

export type ProgramModuleProto = {
	path: string;
	protoIndex: number;
};

/**
 * One entry of a prototype's constants (lj_obj.h GCproto `k`). A `value` String, a
 * `proto`, a `module_init` and a `template` are collectable constants (kgc); a
 * `value` number and every reference value are Values (kn).
 */
export type ProgramFunctionConstant =
	| { kind: 'value'; constIndex: number }
	| { kind: 'proto'; protoIndex: number }
	// TDUP's template (LuaJIT KGC table): resolves to the template's record address.
	| { kind: 'template'; templateIndex: number }
	| { kind: 'module_init'; symbol: string }
	// TSETM's first array index (lj_parse.c expr_table).
	| { kind: 'integer'; value: number }
	// KNUM of a function value or a ROM table.
	| ProgramReferenceValue;

export type Proto = {
	entryPC: number;
	codeLen: number;
	numParams: number;
	isVararg: boolean;
	maxStack: number;
	upvalueDescs: UpvalueDesc[];
	kgc: ProgramFunctionConstant[];
	kn: ProgramFunctionConstant[];
	programEntry: boolean;
};
