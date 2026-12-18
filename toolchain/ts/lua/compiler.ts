import { orderLuaModuleBodies } from './compiler/module_graph';
// start repeated-sequence-acceptable -- Program codegen keeps opcode/slot emission direct; helper extraction would add dispatch in compile hot paths.
// start normalized-body-acceptable -- Resolver/emitter specializations share shapes but preserve distinct compiler ownership.
import { LexicalDeclarationKind } from './compiler/declaration_kind';
import {
	LuaAssignmentOperator,
	LuaBinaryOperator,
	LuaSyntaxKind,
	LuaTableFieldKind,
	LuaUnaryOperator,
	isMultiReturnExpression,
	isRecursiveConstClosureDeclaration,
	type LuaAssignableExpression,
	type LuaAssignmentStatement,
	type LuaBinaryExpression,
	type LuaCallExpression,
	type LuaBlock,
	type LuaChunk,
	type LuaExpression,
	type LuaForGenericStatement,
	type LuaForNumericStatement,
	type LuaRepeatStatement,
	type LuaFunctionExpression,
	type LuaFunctionDeclarationStatement,
	type LuaIdentifierExpression,
	type LuaIfStatement,
	type LuaIndexExpression,
	type LuaLabelStatement,
	type LuaLocalAssignmentStatement,
	type LuaLocalFunctionStatement,
	type LuaGlobalDeclarationStatement,
	type LuaGlobalFunctionStatement,
	type LuaMemberExpression,
	type LuaNode,
	type LuaNumericLiteralExpression,
	type LuaOffsetOfExpression,
	type LuaStatement,
	type LuaBooleanLiteralExpression,
	type LuaSizeOfExpression,
	type LuaStringLiteralExpression,
	type LuaBssDeclarationStatement,
	type LuaDataDeclarationStatement,
	type LuaRodataDeclarationStatement,
	type LuaUnaryExpression,
	type LuaSourceRange,
	type LuaTableConstructorExpression,
	type LuaWhileStatement,
	type LuaGotoStatement,
} from './syntax/ast';
import { BuiltinFunctionId } from '../../../machine/ts/spec/blua32/builtin';
import { OpCode, decodeValueCount, encodeFixedValueCount } from '../../../machine/ts/spec/blua32/opcode';
import { integerConstant, numberConstantKey, numberConstantValue, numberConstantInteger, numberConstantText, type NumberConstant } from './number';
import type { SourcePosition, SourceRange } from './source_range';
import type {
	LexicalDeclarationDebug,
	InlineCallSite,
	LocalSlotDebug,
	LocatedLocalSlotDebug,
	Program,
	ProgramConstant,
	ProgramReferenceValue,
	ProgramRuntimeSymbols,
	ProgramFunctionConstant,
	ProgramMetadata,
	ProgramModuleProto,
	ProgramStatementPoint,
	ProgramTableTemplate,
	ProgramTableValue,
	ProgramTemplateValue,
	Proto,
	UpvalueDesc,
} from './compiler/program';
import { InlineBudget, type InlineCandidate, type InlineFrame } from './compiler/inlining';
import { ROOT_INLINE_CALL_SITES } from './compiler/inline_debug';
import { JUMP_COPY_DEFINES, JUMP_COPY_KEEPS, optimizeInstructions, type Instruction, type OptimizationLevel } from './compiler/optimizer';
import { computeMaxRegister } from './compiler/optimizer/instructions';
import { computeBlockLiveness } from './compiler/optimizer/liveness';
import { allocateFrameSlots } from './compiler/optimizer/frame_slots';
import { staticLuaTableFieldName } from './syntax/table_fields';
import type { FunctionValueFlowEntry } from './semantic/value_graph';
import { compactUnusedUpvalues } from './compiler/optimizer/upvalues';
import {
	buildModuleCompileContext,
	buildModuleProtoId,
	buildModuleRootId,
	type ModuleCompileContext,
	type ModuleCompileInfo,
	type ProgramModule,
} from './compiler/passes/module_contract';
import { requiredModuleName, type ConstModule } from './compiler/passes/const_module';
import { extractAssignmentPath } from './compiler/passes/expression_paths';
import { buildModuleInitializedSlotName, resolveLuaRequirePath } from './module_path';
import { collectStaticStorageDeclarations, type StaticStorageDeclaration } from './compiler/passes/static_storage';
import {
	BinarySelection,
	ProgramStaticTable,
	canonicalStaticKey,
	type StaticConstant,
	type ProgramSystemView,
	type StaticKey,
	type StaticReference,
	type StaticTable,
	storageAddress,
	type StaticAddress,
	type StaticValue,
} from './compiler/static_value';
import {
	encodeProgramObjectSections,
	type ProgramConstValueReloc,
	type ProgramStorageReloc,
	type ProgramObjectDataSection,
	type ProgramDataSymbol,
	type ProgramObjectBssSection,
	type ProgramBssSymbol,
	type ProgramRodataSymbol,
	type ProgramCartObjectImage,
	type ProgramObjectImage,
	type ProgramGlobalSlotReloc,
	type ProgramLinkValueExpression,
	type ProgramSystemObjectImage,
} from './compiler/program_object';
import { INSTRUCTION_BYTES, MAX_FUNCTION_INSTRUCTIONS, MAX_INSTRUCTION_B, MAX_INSTRUCTION_SD, MIN_INSTRUCTION_SD } from '../../../machine/ts/spec/blua32/instruction_format';
import { encodeFunctionBytecode, IR_SYSTEM_GLOBAL_SLOT, MAX_FRAME_SLOTS } from './compiler/bytecode_encoder';
import { buildLuaSemanticFrontend, type LuaBoundReference, type LuaSemanticFrontend, type LuaSemanticFrontendFile } from './semantic/frontend';
import { resolveCompileTimeNumberBinaryOperator } from './compiler/compile_time_number';
import { PROGRAM_BOOT_GLOBAL_NAMES, SYSTEM_ROM_BOOT_PRIMITIVE_IDS, SYSTEM_ROM_BOOT_PRIMITIVE_NAMES, SYSTEM_ROM_VECTOR_HANDLER_NAME_SET, type ProgramCompileDomain } from './compiler/system_boot_symbols';
import { BindingEffect, type BindingUses, type ForwardFunction } from './semantic/binding_uses';
import { LuaCompletion } from './analysis/completion';
import { getLuaJumpBindings } from './analysis/jumps';
import { compileError, LuaCompileError, type LuaDiagnostic, type LuaDiagnosticCode } from './errors';
import { stringLiteralValue } from './syntax/literals';
import { buildLuaFileSemanticData, type Decl } from './semantic/model';
import {
	getBoundDeclaration as getResolvedDeclaration,
	getBoundIdentifierReference as getResolvedIdentifierReference,
} from './compiler/bound_reference';
import {
	classifyAssignmentTargetPreparation,
	classifyFunctionDeclarationTarget,
} from './compiler/target_semantics';
import { MemoryAccessKind } from '../../../machine/ts/spec/blua32/memory_access_kind';
import { getMemoryAccessKindForName } from './memory_access_syntax';
import { StructTypes, indexedStructType, type StructResolvedType } from './static/struct_types';
import { evaluateStaticNumeric, type StaticNumericContext, type StaticNumericValue } from './static/numeric';
import { visitStaticStorageShape } from './static/initializers';
import { createCompilerStaticBindings } from './compiler/static_bindings';
import { buildStaticDebugScopes } from './compiler/static_debug';
import { isReservedIntrinsicName } from './semantic/common';
import {
	traceSinkFieldName,
	type TraceStatementSelection,
} from './compiler/trace_statement';
import { IO_IRQ_FLAGS } from '../../../machine/ts/spec/bmsx/io';
import { COP0_BAD_ADDRESS, COP0_CAUSE, COP0_EPC, COP0_EXEC, COP0_LUA_FAULT_REASON, COP0_STATUS } from '../../../machine/ts/spec/blua32/cop0';
import {
	locateProgramLocals,
	buildProgramStatementPoints,
} from './compiler/execution_points';

type CompiledProgramBase = {
	program: Program;
	metadata: ProgramMetadata;
	entryProtoIndex: number;
	startupProtoIndex: number;
	sectionInitProtoIndex: number;
	irqProtoIndex: number;
	exceptionProtoIndex: number;
	moduleProtoMap: Map<string, number>;
	staticModulePaths: string[];
	globalSlotRelocs: ProgramGlobalSlotReloc[];
	constValueRelocs: ProgramConstValueReloc[];
	storageRelocs: ProgramStorageReloc[];
	data: ProgramObjectDataSection;
	bss: ProgramObjectBssSection;
	rodataBytes: Uint8Array;
	rodataSymbols: ProgramRodataSymbol[];
};

export type CompiledSystemProgram = CompiledProgramBase & {
	domain: 'system';
};

export type CompiledCartProgram = CompiledProgramBase & {
	domain: 'cart';
};

export type CompiledProgram =
	| CompiledSystemProgram
	| CompiledCartProgram;

export function encodeCompiledProgramObject(compiled: CompiledSystemProgram): ProgramSystemObjectImage;
export function encodeCompiledProgramObject(compiled: CompiledCartProgram): ProgramCartObjectImage;
export function encodeCompiledProgramObject(compiled: CompiledProgram): ProgramObjectImage {
	const vectors = {
		resetProtoIndex: compiled.startupProtoIndex,
		sectionInitProtoIndex: compiled.sectionInitProtoIndex,
		irqProtoIndex: compiled.irqProtoIndex,
		exceptionProtoIndex: compiled.exceptionProtoIndex,
	};
	const sections = encodeProgramObjectSections(
		compiled.program,
		compiled.staticModulePaths,
		compiled.data,
		compiled.bss,
		compiled.rodataBytes,
		compiled.rodataSymbols,
	);
	if (compiled.domain === 'system') {
		return {
			domain: 'system',
			vectors,
			sections,
			link: {
				globalSlotRelocs: compiled.globalSlotRelocs,
				constValueRelocs: compiled.constValueRelocs,
				storageRelocs: compiled.storageRelocs,
				symbols: {
					protoIds: compiled.metadata.protoIds,
					globalNames: compiled.metadata.globalNames,
					systemGlobalNames: compiled.metadata.systemGlobalNames,
					constGlobals: compiled.metadata.constGlobals,
					moduleTable: compiled.metadata.moduleTable,
					stringIndex: compiled.metadata.stringIndex,
				},
			},
		};
	}
	return {
		domain: 'cart',
		vectors,
		sections,
		link: {
			globalSlotRelocs: compiled.globalSlotRelocs,
			constValueRelocs: compiled.constValueRelocs,
			storageRelocs: compiled.storageRelocs,
			symbols: {
				protoIds: compiled.metadata.protoIds,
				globalNames: compiled.metadata.globalNames,
				systemGlobalNames: compiled.metadata.systemGlobalNames,
				constGlobals: compiled.metadata.constGlobals,
				moduleTable: compiled.metadata.moduleTable,
				stringIndex: compiled.metadata.stringIndex,
			},
		},
	};
}

type CompileOptionsBase = {
	optLevel?: OptimizationLevel;
	entrySource?: string;
	traceStatements?: TraceStatementSelection;
	/** Initialize these source modules and their dependencies before entry dependencies. */
	preloadModules?: readonly string[];
};

type SystemCompileOptions = CompileOptionsBase & {
	programDomain: 'system';
	/** The const modules a cart may require, published by path in the image's module table. */
	publicModules?: readonly string[];
	/** The const module whose table indexes every string value's methods. */
	stringIndexModule?: string;
	system?: never;
};

type CartCompileOptions = CompileOptionsBase & {
	programDomain?: 'cart';
	publicModules?: never;
	stringIndexModule?: never;
	/** The system image the cart links against. */
	system?: ProgramSystemView;
};

const EMPTY_SYSTEM_VIEW: ProgramSystemView = { constGlobals: new Map(), module: () => undefined, construct: () => undefined };

type CompileOptions =
	| SystemCompileOptions
	| CartCompileOptions;

const EMPTY_PROGRAM_MODULES: ReadonlyArray<ProgramModule> = [];

type ScopedJump = {
	index: number;
	scope: ScopeFrame;
	top: number;
};

type LoopContext = {
	breakJumps: ScopedJump[];
	exitTop: number;
};

type ScopeFrame = {
	parent: ScopeFrame | undefined;
	localTop: number;
	firstCapture: number;
	closingSlot?: number;
	locals: LocalBinding[];
	range: SourceRange;
};

// Non-negative destinations reserve an exact register or tuple window.
// An operand can stay in its lexical home until the consuming instruction.
const enum OperandUse {
	Immediate = -1,
	AcrossExpression = -2,
	AcrossAssignment = -3,
}

type LocalBindingKind = 'local' | 'const' | 'parameter' | 'receiver';

type InitializerReloc = ProgramStorageReloc | {
	kind: 'address';
	section: '.data' | '.rodata';
	byteOffset: number;
	target: StaticAddress;
};

type RelocatableStaticValue = Extract<StaticConstant, {
	kind: 'bss_addr' | 'data_addr' | 'rodata_addr' | 'link_value';
}>;

type CompileTimeLinkValue = Extract<RelocatableStaticValue, { kind: 'link_value' }>;
type CompileTimeNumericValue = StaticNumericValue<CompileTimeLinkValue>;

type LocalBinding = {
	scope: ScopeFrame;
	capture: UpvalueDesc | null;
	written: boolean;
	symbolHandle: string;
	name: string;
	reg: number;
	/** Stable scalar source. A closure still opens the declared cell at reg. */
	readReg: number;
	debugSlotIndex: number;
	declarationIndex: number;
	kind: LocalBindingKind;
	constValue: ProgramConstant | null;
	hasConstValue: boolean;
	constNumberValue: NumberConstant;
	hasConstNumberValue: boolean;
	constBooleanValue: boolean;
	hasConstBooleanValue: boolean;
	constRelocValue: RelocatableStaticValue | null;
	constClosureProtoIndex: number | null;
	/** The function or ROM table a local always holds, when known: a nested function
	 * reads it as a constant (LOADK) instead of capturing it, and a read of a ROM
	 * table's entry with a known key folds. */
	staticValue: StaticReference | null;
	/** A `<const>` local that holds `require` of a module whose body runs: nested
	 * functions read the module's root slot instead of capturing the local. */
	runtimeModule: ModuleCompileInfo | null;
	structView: StructView | null;
	/** A to-be-closed variable: its scope exit closes it like a captured cell. */
	closes: boolean;
};

/** What `require('<literal>')` names: a const module's static value, a module
 * whose body runs (its root slot), or a module without a return value. */
type RequiredModule =
	| { kind: 'const'; modulePath: string; value: StaticValue }
	| { kind: 'runtime'; modulePath: string; info: ModuleCompileInfo }
	| { kind: 'plain'; modulePath: string };

type StructView = {
	type: StructResolvedType;
};

type BssBinding = {
	symbolHandle: string;
	name: string;
	symbol: string;
	symbolIndex: number;
	offset: number;
	byteCount: number;
	alignment: number;
	type: StructResolvedType;
};

type DataBinding = {
	initialBytes: Uint8Array;
	symbolHandle: string;
	name: string;
	symbol: string;
	symbolIndex: number;
	offset: number;
	byteCount: number;
	alignment: number;
	type: StructResolvedType;
};

type RodataBinding = {
	initialBytes: Uint8Array;
	symbolHandle: string;
	name: string;
	symbol: string;
	symbolIndex: number;
	offset: number;
	byteCount: number;
	alignment: number;
	type: StructResolvedType;
};

type StaticStorageInitializer = {
	bytes: Uint8Array;
	storageRelocs: InitializerReloc[];
};

type StructAddress = {
	baseReg: number;
	byteOffset: number;
	type: StructResolvedType;
	pointerIndex: boolean;
	readOnly: boolean;
};

type AssignmentTarget =
	| { kind: 'local'; reg: number }
	| { kind: 'upvalue'; upvalue: number }
	| { kind: 'global'; operand: number }
	| { kind: 'table'; tableReg: number; keyConst?: number; keyReg?: number }
	| { kind: 'cop0'; register: number }
	| { kind: 'memory'; accessKind: MemoryAccessKind; addrConst?: number; addrReg?: number; addrOffsetBytes?: number };

const RK_B = 1;
const RK_C = 2;
const INIT_HAS_VALUE = 1 << 0;
const INIT_HAS_NUMBER = 1 << 1;
const INIT_HAS_BOOLEAN = 1 << 2;
const INIT_HAS_VALUE_REG = 1 << 3;
const INIT_HAS_CLOSURE_PROTO = 1 << 4;
const INIT_HAS_RUNTIME_MODULE = 1 << 5;

const MAX_DISPLACED_MEMORY_WORD_OFFSET = 0xff;
const MAX_DISPLACED_MEMORY_BYTE_OFFSET = MAX_DISPLACED_MEMORY_WORD_OFFSET << 2;

// GETI/SETI literals and NEWT size hints are 8-bit operands.
const MAX_SPECIALIZED_TABLE_OPERAND = MAX_INSTRUCTION_B;

const isSmallSignedImmediate = (value: number): boolean =>
	value >= MIN_INSTRUCTION_SD && value <= MAX_INSTRUCTION_SD;


type SourceEnvironment = {
	readonly moduleId: string;
	readonly semantics: LuaSemanticFrontendFile;
	readonly bindingUses: BindingUses;
	readonly moduleCompileInfo?: ModuleCompileInfo;
};

type FunctionSource = InlineCandidate & {
	readonly environment: SourceEnvironment;
	readonly constants?: ReadonlyMap<string, LocalBinding>;
	readonly resultCount: number | undefined;
};

class LocalInitializers {
	readonly flags: number[] = [];
	readonly values: ProgramConstant[] = [];
	readonly numberValues: NumberConstant[] = [];
	readonly booleanValues: boolean[] = [];
	readonly relocValues: Array<RelocatableStaticValue | null> = [];
	readonly valueRegs: number[] = [];
	readonly closureProtoIndices: number[] = [];
	readonly runtimeModules: ModuleCompileInfo[] = [];
}

class ProgramBuilder {
	/** Refused statements, collected so one compile reports every one it can reach. */
	public readonly diagnostics: LuaDiagnostic[] = [];
	public readonly constPool: ProgramConstant[];
	public readonly tableTemplates: ProgramTableTemplate[] = [];
	private readonly tableTemplateByKey = new Map<string, number>();
	public readonly optLevel: OptimizationLevel;
	private readonly constSlotByValue: Map<null | boolean | string | number, number>;
	private readonly systemGlobalNameSet: Set<string>;
	private readonly systemGlobalNames: string[] = [];
	private readonly systemGlobalSlotByName: Map<string, number> = new Map();
	private readonly globalNames: string[] = [];
	private readonly globalSlotByName: Map<string, number> = new Map();
	public readonly protos: Proto[] = [];
	public readonly protoCode: Uint8Array[] = [];
	public readonly functionDefinitions: Array<SourceRange | null> = [];
	public readonly protoRanges: ReadonlyArray<SourceRange | null>[] = [];
	public readonly protoInlineCallSites: ReadonlyArray<ReadonlyArray<InlineCallSite>>[] = [];
	public readonly protoGlobalSlotRelocs: ReadonlyArray<ProgramGlobalSlotReloc>[] = [];
	public readonly protoStatementPoints: ReadonlyArray<ProgramStatementPoint>[] = [];
	public readonly protoLocalSlots: ReadonlyArray<LocatedLocalSlotDebug>[] = [];
	public readonly lexicalDeclarations: LexicalDeclarationDebug[] = [];
	public readonly protoUpvalueBindings: ReadonlyArray<number>[] = [];
	public readonly protoIds: string[] = [];
	public readonly protoDisplayNames: string[] = [];
	// These facts only guide same-program optimization; neither enters Proto nor the linked image.
	private readonly protoSources: (FunctionSource | undefined)[] = [];
	private readonly constGlobals: ProgramRuntimeSymbols['constGlobals'] = {};
	public system: ProgramSystemView = EMPTY_SYSTEM_VIEW;
	public moduleTable: number | null = null;
	public stringIndex: number | null = null;
	private readonly romTableIndexByTable = new Map<ProgramStaticTable, number>();
	public readonly bssBindingsBySymbolHandle = new Map<string, BssBinding>();
	public readonly dataBindingsBySymbolHandle = new Map<string, DataBinding>();
	public readonly rodataBindingsBySymbolHandle = new Map<string, RodataBinding>();
	private readonly constValueRelocs: ProgramConstValueReloc[] = [];
	private readonly storageRelocs: InitializerReloc[] = [];
	private readonly linkValueRelocSlotByKey = new Map<string, number>();
	private bssByteCount = 0;
	private dataByteCount = 0;
	private rodataByteCount = 0;
	private readonly protoIndexById = new Map<string, number>();
	private readonly duplicateProtoOrdinals = new Map<string, number>();
	private readonly moduleProtoEntries: ProgramModuleProto[] = [];
	private readonly moduleProtoEntrySlotByPath = new Map<string, number>();
	public readonly staticModulePaths: string[] = [];
	private readonly staticModulePathSet: Set<string> = new Set();
	public readonly programDomain: ProgramCompileDomain;
	public readonly traceChannels: ReadonlySet<string> | undefined;

	public constructor(
		optLevel: OptimizationLevel,
		programDomain: ProgramCompileDomain,
		public readonly traceStatements: TraceStatementSelection,
		public readonly preloadModules: readonly string[],
		public readonly compiledModulePaths: readonly string[],
		public readonly types: StructTypes,
	) {
		this.constPool = [];
		this.optLevel = optLevel;
		this.programDomain = programDomain;
		this.traceChannels = typeof traceStatements === 'string' ? undefined : new Set(traceStatements);
		this.constSlotByValue = new Map();
		this.systemGlobalNameSet = new Set(PROGRAM_BOOT_GLOBAL_NAMES[programDomain]);
		for (const name of this.systemGlobalNameSet) {
			this.resolveSystemGlobalSlot(name);
		}
	}

	public functionProtoId(parentId: string, range: SourceRange, hint: string | null): string {
		const baseId = buildProtoId(parentId, hint ?? buildAnonymousHint(range));
		let id = baseId;
		if (this.protoIndexById.has(id)) {
			let ordinal = this.duplicateProtoOrdinals.get(baseId) ?? 1;
			do { id = `${baseId}#${++ordinal}`; }
			while (this.protoIndexById.has(id));
			this.duplicateProtoOrdinals.set(baseId, ordinal);
		}
		return id;
	}

	// One TDUP template per distinct content; a template is immutable and copied.
	public tableTemplateIndex(template: ProgramTableTemplate): number {
		const key = `${template.keyedFields}|${template.array.map(templateValueKey).join(',')}|${template.entries.map(templateValueKey).join(',')}`;
		let index = this.tableTemplateByKey.get(key);
		if (index === undefined) {
			index = this.tableTemplates.length;
			this.tableTemplates.push(template);
			this.tableTemplateByKey.set(key, index);
		}
		return index;
	}

	public romTableValue(table: StaticTable): ProgramTableValue {
		return table.kind === 'system'
			? { kind: 'system_table', address: table.address }
			: { kind: 'rom_table', templateIndex: this.romTableIndex(table) };
	}

	// A ROM table has an identity: one record per table, never shared with
	// another table of the same content (TDUP templates are copied, so they may
	// share; a RomTable is compared by its address).
	public romTableIndex(table: ProgramStaticTable): number {
		let index = this.romTableIndexByTable.get(table);
		if (index === undefined) {
			index = this.tableTemplates.length;
			const template: ProgramTableTemplate = { array: [], entries: [], keyedFields: table.keyedCount };
			this.tableTemplates.push(template);
			this.romTableIndexByTable.set(table, index);
			for (const value of table.array) template.array.push(this.templateValue(value));
			for (const entry of table.entries()) template.entries.push(this.constIndex(staticKeyConstant(entry.key)), this.templateValue(entry.value));
		}
		return index;
	}

	/** A static value as LOADK names it: a constant-pool index or a value with an identity. */
	public templateValue(value: StaticValue): ProgramTemplateValue {
		switch (value.kind) {
			case 'nil': return this.constIndex(null);
			case 'boolean':
			case 'number':
			case 'string': return this.constIndex(value.value);
			case 'function': return value.value;
			case 'table': return this.romTableValue(value.table);
			case 'bss_addr': return this.constValueRelocIndex('bss_addr', this.bssBindingsBySymbolHandle.get(value.symbolHandle)!.symbolIndex, 0);
			case 'data_addr': return this.constValueRelocIndex('data_addr', this.dataBindingsBySymbolHandle.get(value.symbolHandle)!.symbolIndex, 0);
			case 'rodata_addr': return this.constValueRelocIndex('rodata_addr', this.rodataBindingsBySymbolHandle.get(value.symbolHandle)!.symbolIndex, 0);
			case 'link_value': return this.linkValueRelocIndex(value.modulePath, value.expression);
		}
	}

	public constIndex(value: ProgramConstant): number {
		const key = typeof value === 'string' || typeof value === 'boolean' ? value
			: value === null ? null : numberConstantKey(value);
		const slot = this.constSlotByValue.get(key);
		if (slot) {
			return slot - 1;
		}
		const index = this.constPool.length;
		this.constPool.push(value);
		this.constSlotByValue.set(key, index + 1);
		return index;
	}

	public constValueRelocIndex(
		kind: Exclude<ProgramConstValueReloc['kind'], 'link_value'>,
		symbolIndex: number,
		addend: number,
	): number {
		const index = this.constPool.length;
		this.constPool.push(integerConstant(0));
		this.constValueRelocs.push({
			constIndex: index,
			kind,
			symbolIndex,
			addend,
		});
		return index;
	}

	public linkValueRelocIndex(
		modulePath: string,
		expression: ProgramLinkValueExpression,
	): number {
		const key = `${modulePath}\0${JSON.stringify(expression)}`;
		const slot = this.linkValueRelocSlotByKey.get(key);
		if (slot) {
			return slot - 1;
		}
		const index = this.constPool.length;
		this.constPool.push(integerConstant(0));
		this.linkValueRelocSlotByKey.set(key, index + 1);
		this.constValueRelocs.push({
			constIndex: index,
			kind: 'link_value',
			modulePath,
			expression,
		});
		return index;
	}

	public resolveGlobalOperand(name: string): number {
		const system = SYSTEM_ROM_VECTOR_HANDLER_NAME_SET.has(name) ? this.programDomain === 'system' : this.systemGlobalNameSet.has(name);
		return system ? IR_SYSTEM_GLOBAL_SLOT | this.resolveSystemGlobalSlot(name) : this.resolveGlobalSlot(name);
	}

	public resolveModuleStorageOperand(slotName: string): number {
		return this.programDomain === 'system' ? IR_SYSTEM_GLOBAL_SLOT | this.resolveSystemGlobalSlot(slotName) : this.resolveGlobalSlot(slotName);
	}

	public recordBss(symbolHandle: string, moduleId: string, name: string, type: StructResolvedType): BssBinding {
		const existing = this.bssBindingsBySymbolHandle.get(symbolHandle);
		if (existing) {
			return existing;
		}
		const offset = this.alignStorageOffset(this.bssByteCount, type.alignment);
		const binding: BssBinding = {
			symbolHandle,
			name,
			symbol: `${buildModuleRootId(moduleId)}/bss:${name}`,
			symbolIndex: this.bssBindingsBySymbolHandle.size,
			offset,
			byteCount: type.size,
			alignment: type.alignment,
			type,
		};
		this.bssBindingsBySymbolHandle.set(symbolHandle, binding);
		this.bssByteCount = this.alignStorageOffset(offset + type.size, 4);
		return binding;
	}

	public recordData(symbolHandle: string, moduleId: string, name: string, type: StructResolvedType, initializer: StaticStorageInitializer): DataBinding {
		const existing = this.dataBindingsBySymbolHandle.get(symbolHandle);
		if (existing) {
			return existing;
		}
		const offset = this.alignStorageOffset(this.dataByteCount, type.alignment);
		const { bytes } = initializer;
		const nextByteCount = this.alignStorageOffset(offset + bytes.byteLength, 4);
		for (const reloc of initializer.storageRelocs) {
			reloc.byteOffset += offset;
			this.storageRelocs.push(reloc);
		}
		const binding: DataBinding = {
			initialBytes: initializer.bytes,
			symbolHandle,
			name,
			symbol: `${buildModuleRootId(moduleId)}/data:${name}`,
			symbolIndex: this.dataBindingsBySymbolHandle.size,
			offset,
			byteCount: type.size,
			alignment: type.alignment,
			type,
		};
		this.dataBindingsBySymbolHandle.set(symbolHandle, binding);
		this.dataByteCount = nextByteCount;
		return binding;
	}

	public recordRodata(symbolHandle: string, moduleId: string, name: string, type: StructResolvedType, initializer: StaticStorageInitializer): RodataBinding {
		const existing = this.rodataBindingsBySymbolHandle.get(symbolHandle);
		if (existing) {
			return existing;
		}
		const offset = this.alignStorageOffset(this.rodataByteCount, type.alignment);
		const nextByteCount = this.alignStorageOffset(offset + initializer.bytes.byteLength, 4);
		for (const reloc of initializer.storageRelocs) {
			reloc.byteOffset += offset;
			this.storageRelocs.push(reloc);
		}
		const binding: RodataBinding = {
			initialBytes: initializer.bytes,
			symbolHandle,
			name,
			symbol: `${buildModuleRootId(moduleId)}/rodata:${name}`,
			symbolIndex: this.rodataBindingsBySymbolHandle.size,
			offset,
			byteCount: type.size,
			alignment: type.alignment,
			type,
		};
		this.rodataBindingsBySymbolHandle.set(symbolHandle, binding);
		this.rodataByteCount = nextByteCount;
		return binding;
	}

	// Lay out the declarations first. Copying the prefix at every declaration
	// makes linking a collection of small records quadratic in its size.
	private buildStorageSection(bindings: Iterable<DataBinding | RodataBinding>, byteCount: number): ProgramObjectDataSection {
		const bytes = new Uint8Array(byteCount);
		const symbols: ProgramDataSymbol[] = [];
		for (const binding of bindings) {
			bytes.set(binding.initialBytes, binding.offset);
			symbols.push({
				name: binding.symbol,
				offset: binding.offset,
				byteCount: binding.byteCount,
				alignment: binding.alignment,
			});
		}
		return { bytes, symbols };
	}

	public buildBssSection(): ProgramObjectBssSection {
		const symbols: ProgramBssSymbol[] = [];
		for (const binding of this.bssBindingsBySymbolHandle.values()) {
			symbols.push({
				name: binding.symbol,
				offset: binding.offset,
				byteCount: binding.byteCount,
				alignment: binding.alignment,
			});
		}
		return {
			byteCount: this.bssByteCount,
			symbols,
		};
	}

	public bssInitBinding(): BssBinding | null {
		for (const binding of this.bssBindingsBySymbolHandle.values()) {
			return binding;
		}
		return null;
	}

	public dataInitBinding(): DataBinding | null {
		for (const binding of this.dataBindingsBySymbolHandle.values()) {
			return binding;
		}
		return null;
	}

	public getDataByteCount(): number {
		return this.dataByteCount;
	}

	public getBssByteCount(): number {
		return this.bssByteCount;
	}

	private alignStorageOffset(offset: number, alignment: number): number {
		return (offset + alignment - 1) & ~(alignment - 1);
	}

	public resolveSystemGlobalSlot(name: string): number {
		const slot = this.systemGlobalSlotByName.get(name);
		if (slot) {
			return slot - 1;
		}
		const index = this.systemGlobalNames.length;
		this.systemGlobalNames.push(name);
		this.systemGlobalSlotByName.set(name, index + 1);
		return index;
	}

	private resolveGlobalSlot(name: string): number {
		const slot = this.globalSlotByName.get(name);
		if (slot) {
			return slot - 1;
		}
		const index = this.globalNames.length;
		this.globalNames.push(name);
		this.globalSlotByName.set(name, index + 1);
		return index;
	}

	public addProto(
		proto: Proto,
		code: Uint8Array,
		ranges: ReadonlyArray<SourceRange | null>,
		inlineCallSites: ReadonlyArray<ReadonlyArray<InlineCallSite>>,
		globalSlotRelocs: ReadonlyArray<ProgramGlobalSlotReloc>,
		statementPoints: ReadonlyArray<ProgramStatementPoint>,
		localSlots: ReadonlyArray<LocatedLocalSlotDebug>,
		upvalueBindings: ReadonlyArray<number>,
		protoId: string,
		displayName: string,
		source?: FunctionSource,
		definition: SourceRange | null = null,
	): number {
		if (this.protoIndexById.has(protoId)) {
			throw new Error(`[ProgramBuilder] Duplicate proto id '${protoId}'.`);
		}
		const index = this.protos.length;
		this.protoIndexById.set(protoId, index);
		this.protos.push(proto);
		this.protoCode.push(code);
		this.protoRanges.push(ranges);
		this.functionDefinitions.push(definition);
		this.protoInlineCallSites.push(inlineCallSites);
		this.protoGlobalSlotRelocs.push(globalSlotRelocs);
		this.protoStatementPoints.push(statementPoints);
		this.protoLocalSlots.push(localSlots);
		this.protoUpvalueBindings.push(upvalueBindings);
		this.protoIds.push(protoId);
		this.protoDisplayNames.push(displayName);
		this.protoSources.push(source);
		return index;
	}

	public hasModuleProto(path: string): boolean {
		return this.moduleProtoEntrySlotByPath.has(path);
	}

	public recordModuleProto(path: string, protoIndex: number): void {
		const existingSlot = this.moduleProtoEntrySlotByPath.get(path);
		if (existingSlot) {
			const existing = existingSlot - 1;
			this.moduleProtoEntries[existing] = { path, protoIndex };
			return;
		}
		this.moduleProtoEntrySlotByPath.set(path, this.moduleProtoEntries.length + 1);
		this.moduleProtoEntries.push({ path, protoIndex });
	}

	public moduleProtoIndex(path: string): number | undefined {
		const slot = this.moduleProtoEntrySlotByPath.get(path);
		return slot === undefined ? undefined : this.moduleProtoEntries[slot - 1].protoIndex;
	}

	public recordModuleRootSlot(slotName: string): void {
		this.resolveModuleStorageOperand(slotName);
	}

	public hasStaticModulePath(path: string): boolean {
		return this.staticModulePathSet.has(path);
	}

	public recordStaticModulePath(path: string): void {
		if (this.staticModulePathSet.has(path)) {
			return;
		}
		this.staticModulePathSet.add(path);
		this.staticModulePaths.push(path);
	}

	public protoHasNoUpvalues(protoIndex: number): boolean {
		return this.protos[protoIndex].upvalueDescs.length === 0;
	}

	public protoSource(protoIndex: number): FunctionSource | undefined {
		return this.protoSources[protoIndex];
	}

	/** The index of a compiled prototype; undefined before it compiles. */
	public protoIndexOf(protoId: string): number | undefined {
		return this.protoIndexById.get(protoId);
	}

	// A declaration without a value keeps a value another declaration links.
	public recordConstGlobal(name: string, linked: ProgramReferenceValue | null): void {
		this.resolveGlobalSlot(name);
		if (linked !== null || !Object.hasOwn(this.constGlobals, name)) this.constGlobals[name] = linked;
	}

	public isBiosConstGlobal(name: string): boolean {
		return this.system.constGlobals.has(name);
	}

	/** The function or ROM table a BIOS global holds when the cart starts, when the BIOS links it. */
	public linkedGlobal(name: string): StaticReference | null {
		return this.system.constGlobals.get(name) ?? null;
	}

	/** A static reference as LOADK names it. */
	public referenceValue(value: StaticReference): ProgramReferenceValue {
		return value.kind === 'function' ? value.value : this.romTableValue(value.table);
	}

	public buildProgram(frontend: LuaSemanticFrontend): { program: Program; metadata: ProgramMetadata; globalSlotRelocs: ProgramGlobalSlotReloc[]; constValueRelocs: ProgramConstValueReloc[]; storageRelocs: ProgramStorageReloc[]; data: ProgramObjectDataSection; bss: ProgramObjectBssSection; rodataBytes: Uint8Array; rodataSymbols: ProgramRodataSymbol[]; staticModulePaths: string[] } {
		let totalBytes = 0;
		for (let i = 0; i < this.protoCode.length; i += 1) {
			totalBytes += this.protos[i].codeLen;
		}
		if (totalBytes % INSTRUCTION_BYTES !== 0) {
			throw new Error(`[ProgramBuilder] Program code size must align to ${INSTRUCTION_BYTES}-byte words.`);
		}
		const totalWords = totalBytes / INSTRUCTION_BYTES;
		const fullCode = new Uint8Array(totalBytes);
		const protos: Proto[] = new Array(this.protos.length);
		const fullRanges: Array<SourceRange | null> = new Array(totalWords).fill(null);
		const fullInlineCallSites: Array<ReadonlyArray<InlineCallSite>> = new Array(totalWords).fill(ROOT_INLINE_CALL_SITES);
		const globalSlotRelocs: ProgramGlobalSlotReloc[] = [];
		let appendOffsetBytes = 0;
		for (let i = 0; i < this.protoCode.length; i += 1) {
			const chunk = this.protoCode[i];
			if (!chunk) {
				throw new Error(`[ProgramBuilder] Missing code for proto index ${i}.`);
			}
			const proto = this.protos[i];
			const ranges = this.protoRanges[i];
			const targetOffsetBytes = appendOffsetBytes;
			if (targetOffsetBytes % INSTRUCTION_BYTES !== 0) {
				throw new Error(`[ProgramBuilder] Proto ${i} entry PC must align to ${INSTRUCTION_BYTES}-byte words.`);
			}
			const targetOffsetWords = targetOffsetBytes / INSTRUCTION_BYTES;
			protos[i] = {
				entryPC: targetOffsetBytes,
				codeLen: proto.codeLen,
				numParams: proto.numParams,
				isVararg: proto.isVararg,
				maxStack: proto.maxStack,
				upvalueDescs: proto.upvalueDescs,
				kgc: proto.kgc,
				kn: proto.kn,
				programEntry: proto.programEntry,
			};
			fullCode.set(chunk, targetOffsetBytes);
			for (let j = 0; j < ranges.length; j += 1) {
				fullRanges[targetOffsetWords + j] = ranges[j];
			}
			const inlineCallSites = this.protoInlineCallSites[i];
			for (let j = 0; j < inlineCallSites.length; j += 1) {
				fullInlineCallSites[targetOffsetWords + j] = inlineCallSites[j];
			}
			for (const reloc of this.protoGlobalSlotRelocs[i]) {
				globalSlotRelocs.push({ wordIndex: targetOffsetWords + reloc.wordIndex, kind: reloc.kind, objectSlot: reloc.objectSlot });
			}
			appendOffsetBytes += chunk.length;
		}
		const metadata: ProgramMetadata = {
			optLevel: this.optLevel,
			staticScopes: buildStaticDebugScopes(frontend,
				this.bssBindingsBySymbolHandle, this.dataBindingsBySymbolHandle, this.rodataBindingsBySymbolHandle),
			traceStatements: this.traceStatements,
			preloadModules: this.preloadModules,
			compiledModulePaths: this.compiledModulePaths,
			functionDefinitionsByProto: this.functionDefinitions,
			debugRanges: fullRanges,
			debugInlineCallSites: fullInlineCallSites,
			protoIds: this.protoIds,
			protoDisplayNames: this.protoDisplayNames,
			statementPointsByProto: this.protoStatementPoints,
			localSlotsByProto: this.protoLocalSlots,
			lexicalDeclarations: this.lexicalDeclarations,
			upvalueBindingsByProto: this.protoUpvalueBindings,
			globalNames: this.globalNames,
			systemGlobalNames: this.systemGlobalNames,
			constGlobals: this.constGlobals,
			moduleTable: this.moduleTable,
			stringIndex: this.stringIndex,
		};
		const moduleProtoMap = new Map<string, number>();
		for (let index = 0; index < this.moduleProtoEntries.length; index += 1) {
			const entry = this.moduleProtoEntries[index];
			moduleProtoMap.set(entry.path, entry.protoIndex);
		}
		const rodata = this.buildStorageSection(this.rodataBindingsBySymbolHandle.values(), this.rodataByteCount);
		return {
			program: {
				code: fullCode,
				constPool: this.constPool,
				tableTemplates: this.tableTemplates,
				protos,
				moduleProtos: this.moduleProtoEntries,
				moduleProtoMap,
			},
			metadata,
			globalSlotRelocs,
			constValueRelocs: this.constValueRelocs.slice(),
			// A referenced module can follow its consumer in declaration order.
			storageRelocs: this.storageRelocs.map(reloc => {
				if (reloc.kind !== 'address') return reloc;
				const { target, section, byteOffset } = reloc;
				const bindings = target.kind === 'rodata_addr' ? this.rodataBindingsBySymbolHandle
					: target.kind === 'bss_addr' ? this.bssBindingsBySymbolHandle : this.dataBindingsBySymbolHandle;
				return { kind: target.kind, section, byteOffset, symbolIndex: bindings.get(target.symbolHandle)!.symbolIndex, addend: 0 };
			}),
			data: this.buildStorageSection(this.dataBindingsBySymbolHandle.values(), this.dataByteCount),
			bss: this.buildBssSection(),
			rodataBytes: rodata.bytes,
			rodataSymbols: rodata.symbols,
			staticModulePaths: this.staticModulePaths.slice(),
		};
	}

}

const STATIC_NIL: StaticValue = { kind: 'nil' };

const BLUA32_FUNCTIONS: ReadonlyMap<string, BuiltinFunctionId> = new Map([
	['float_bits', BuiltinFunctionId.FloatBits],
	['float_from_bits', BuiltinFunctionId.FloatFromBits],
]);

/** A global that holds a known function or ROM table from reset: a boot primitive of the system program, or a linked BIOS global of a cart. */
function globalStaticValue(domain: ProgramCompileDomain, system: ProgramSystemView, name: string): StaticReference | undefined {
	if (domain === 'system') {
		const id = SYSTEM_ROM_BOOT_PRIMITIVE_IDS.get(name);
		return id === undefined ? undefined : { kind: 'function', value: { kind: 'builtin', id } };
	}
	return system.constGlobals.get(name) ?? undefined;
}

function templateValueKey(value: ProgramTemplateValue): string {
	if (typeof value === 'number') return `${value}`;
	switch (value.kind) {
		case 'rom_function': return `f${value.protoId}`;
		case 'builtin': return `b${value.id}`;
		case 'system_function': return `s${value.address}`;
		case 'rom_table': return `r${value.templateIndex}`;
		case 'system_table': return `u${value.address}`;
	}
}

function staticKeyConstant(key: StaticKey): ProgramConstant {
	return key.value;
}

const buildEntryProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/entry`;

const buildSectionInitProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/section_init`;
const buildStartupProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/startup`;
const buildInterruptProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/irq`;
const buildExceptionProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/exception`;

const buildAnonymousHint = (range: LuaSourceRange): string =>
	`anon:${range.start.line}:${range.start.column}:${range.end.line}:${range.end.column}`;

const buildProtoId = (parentId: string, hint: string): string => {
	if (!hint) throw new Error('Proto hint is required and defensive programming is not allowed.');
	return `${parentId}/${hint}`;
}

class FunctionBuilder implements StaticNumericContext<void, CompileTimeLinkValue> {
	private readonly program: ProgramBuilder;
	private readonly parent: FunctionBuilder | null;
	private readonly frontend: LuaSemanticFrontend;
	private readonly protoId: string;
	private readonly functionDisplayName: string;
	private readonly moduleCompileContext?: ModuleCompileContext;
	private readonly staticInitializerRequests?: Map<string, Set<string>>;
	private code: Instruction[] = [];
	private ranges: Array<SourceRange | null> = [];
	private finalizedCode: Uint8Array | null = null;
	private finalizedRanges: Array<SourceRange | null> | null = null;
	private finalizedInlineCallSites: Array<ReadonlyArray<InlineCallSite>> | null = null;
	private finalizedGlobalSlotRelocs: ProgramGlobalSlotReloc[] | null = null;
	private finalizedConstants: { kgc: ProgramFunctionConstant[]; kn: ProgramFunctionConstant[] } | null = null;
	private isVararg = false;
	private numParams = 0;
	private finalizedStatementPoints: ProgramStatementPoint[] | null = null;
	private finalizedLocalSlots: LocatedLocalSlotDebug[] | null = null;
	private readonly localBindings = new Map<string, LocalBinding>();
	private readonly scopeStack: ScopeFrame[] = [];
	private readonly localDebugSlots: LocalSlotDebug[] = [];
	private nextArgumentIndex = 0;
	private readonly upvalueDescs: UpvalueDesc[] = [];
	private readonly upvalueBindings: number[] = [];
	private readonly upvalueSlotBySymbolHandle = new Map<string, number>();
	// This function's bindings in declaration order; the first `publishedDeclarations`
	// are in the scope tree.
	private readonly declaredBindings: LocalBinding[] = [];
	private publishedDeclarations = 0;
	private readonly loopStack: LoopContext[] = [];
	// A generic for whose closing value may be live (Lua 5.5 needclose).
	private closesForValue = false;
	private scalarReturns = true;
	private readonly labelPositions = new Map<LuaLabelStatement, { index: number; top: number }>();
	private readonly gotoJumps: Array<ScopedJump & { target: LuaLabelStatement }> = [];
	private jumpBindings!: ReturnType<typeof getLuaJumpBindings>;
	private readonly forwardProtoIds = new Map<LuaFunctionExpression, string>();
	private currentRange: SourceRange | null = null;
	/** The function this builder compiles, refused as a whole when its code passes the ISA's length. */
	private declaration!: LuaSourceRange;
	private currentStatementRange: SourceRange | undefined;
	private localCount = 0;
	private tempTop = 0;
	private maxStack = 1;
	/** A module's static scope evaluates declarations at compile time; its frame never runs, so it has no register limit. */
	private frameRuns = true;
	private compileTimeValue: ProgramConstant = null;
	private compileTimeNumberValue: NumberConstant = null;
	private compileTimeHasNumberValue = false;
	private compileTimeBooleanValue = false;
	private compileTimeHasBooleanValue = false;
	private compileTimeRelocValue: RelocatableStaticValue | null = null;
	private initializers?: LocalInitializers;
	private inline?: InlineFrame & { readonly source: FunctionSource };
	private budget?: InlineBudget;
	private inlinedWords = 0;
	private requiresFrame = false;
	private environment: SourceEnvironment;

	constructor(
		program: ProgramBuilder,
		parent: FunctionBuilder | null,
		params: {
			moduleId: string;
			protoId: string;
			functionDisplayName: string;
			semantics: LuaSemanticFrontendFile;
			frontend: LuaSemanticFrontend;
			moduleCompileContext?: ModuleCompileContext;
			moduleCompileInfo?: ModuleCompileInfo;
			staticInitializerRequests?: Map<string, Set<string>>;
		},
	) {
		this.program = program;
		this.parent = parent;
		this.frontend = params.frontend;
		this.protoId = params.protoId;
		this.functionDisplayName = params.functionDisplayName;
		this.moduleCompileContext = params.moduleCompileContext ?? parent?.moduleCompileContext;
		this.staticInitializerRequests = params.staticInitializerRequests ?? parent?.staticInitializerRequests;
		this.environment = {
			moduleId: params.moduleId,
			semantics: params.semantics,
			bindingUses: params.frontend.snapshot.getFileData(params.moduleId)!.bindingUses,
			moduleCompileInfo: params.moduleCompileInfo ?? parent?.environment.moduleCompileInfo,
		};
	}

	private bindFunctionBody(root: LuaChunk | LuaBlock): void {
		this.jumpBindings = getLuaJumpBindings(root.body);
	}

	private isBlua32Intrinsic(expression: LuaExpression): boolean {
		if (expression.kind !== LuaSyntaxKind.IdentifierExpression) return false;
		const reference = getResolvedIdentifierReference(this.environment.semantics, expression);
		return reference.kind === 'reserved_intrinsic' && reference.name === 'blua32';
	}

	public compileChunk(chunk: LuaChunk): void {
		this.declaration = chunk.locations.range(chunk.span);
		this.bindFunctionBody(chunk);
		this.pushScope(chunk.locations.range(chunk.span));
		for (const cursor = chunk.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		this.popScope(false);
		this.patchGotos();
		if (!chunk.body.length || chunk.body.get(chunk.body.length - 1).kind !== LuaSyntaxKind.ReturnStatement)
			this.withRange(chunk.locations.range(chunk.span), () => this.emitDefaultReturn());
	}

	public compileStaticStorage(declarations: readonly StaticStorageDeclaration[]): void {
		for (let index = 0; index < declarations.length; index += 1) {
			const declaration = declarations[index];
			switch (declaration.kind) {
				case 'bss':
					this.recordBssDeclaration(declaration.statement, declaration.declaration);
					break;
				case 'data':
					this.recordDataDeclaration(declaration.statement, declaration.declaration);
					break;
				case 'rodata':
					this.recordRodataDeclaration(declaration.statement, declaration.declaration);
					break;
			}
		}
	}

	private resetInitializerScratch(count: number): LocalInitializers {
		const state = this.initializers ??= new LocalInitializers();
		state.flags.length = count;
		state.values.length = count;
		state.numberValues.length = count;
		state.booleanValues.length = count;
		state.relocValues.length = count;
		state.valueRegs.length = count;
		state.closureProtoIndices.length = count;
		state.runtimeModules.length = count;
		for (let index = 0; index < count; index += 1) {
			state.flags[index] = 0;
		}
		return state;
	}

	private recordCompileTimeInitializer(state: LocalInitializers, index: number): void {
		let flags = state.flags[index] | INIT_HAS_VALUE;
		if (this.compileTimeHasNumberValue) {
			flags |= INIT_HAS_NUMBER;
		}
		if (this.compileTimeHasBooleanValue) {
			flags |= INIT_HAS_BOOLEAN;
		}
		state.flags[index] = flags;
		state.values[index] = this.compileTimeValue;
		state.numberValues[index] = this.compileTimeNumberValue;
		state.booleanValues[index] = this.compileTimeBooleanValue;
		state.relocValues[index] = this.compileTimeRelocValue;
	}

	// The top-level declarations of a module, for its static storage initializers
	// and, in a const module, its functions. A const module's declarations hold
	// the static values the module evaluated (its body never runs); another
	// module's `<const>` locals hold their compile-time values.
	public compileStaticModuleScope(chunk: LuaChunk, constModule: ConstModule | null): void {
		this.frameRuns = false;
		this.pushScope(chunk.locations.range(chunk.span));
		for (const cursor = chunk.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			const statement = cursor.statement;
			if (statement.kind === LuaSyntaxKind.LocalFunctionStatement) {
				this.declareStaticModuleLocal(getResolvedDeclaration(this.environment.semantics, (statement as LuaLocalFunctionStatement).name), constModule, null);
				continue;
			}
			if (statement.kind !== LuaSyntaxKind.LocalAssignmentStatement) {
				continue;
			}
			const local = statement as LuaLocalAssignmentStatement;
			if (constModule === null) this.refuseExtern(local);
			for (let nameIndex = 0; nameIndex < local.names.length; nameIndex += 1) {
				const value = local.attributes[nameIndex] === 'const' && nameIndex < local.values.length ? local.values[nameIndex] : null;
				this.declareStaticModuleLocal(getResolvedDeclaration(this.environment.semantics, local.names[nameIndex]), constModule, value);
			}
		}
	}

	private declareStaticModuleLocal(decl: Decl, constModule: ConstModule | null, constInitializer: LuaExpression | null): void {
		const range = this.environment.semantics.locations.range(decl.span);
		if (constModule === null) {
			if (constInitializer !== null && this.evaluateCompileTimeExpression(constInitializer)) {
				this.declareLocalFromDecl(decl, range, undefined, this.compileTimeValue, true, null, null,
					this.compileTimeNumberValue, this.compileTimeHasNumberValue,
					this.compileTimeBooleanValue, this.compileTimeHasBooleanValue, this.compileTimeRelocValue);
			} else {
				this.declareLocalFromDecl(decl, range);
				if (constInitializer !== null) this.localBindings.get(decl.id)!.staticValue = this.knownReference(constInitializer);
			}
			return;
		}
		const value = constModule.symbols.get(decl.id);
		if (value === undefined) {
			this.declareLocalFromDecl(decl, range);
			const runtimeModule = constModule.runtimeModules.get(decl.id);
			if (runtimeModule !== undefined) {
				this.localBindings.get(decl.id)!.runtimeModule = (this.moduleCompileContext as ModuleCompileContext).modulesByPath.get(runtimeModule)!;
			}
			return;
		}
		this.declareStaticValueLocal(decl, range, value);
		if (decl.pointerType !== undefined) {
			this.localBindings.get(decl.id)!.structView = { type: this.program.types.resolve(this.environment.moduleId, decl.pointerType) };
		}
	}

	private declareStaticValueLocal(decl: Decl, range: LuaSourceRange, value: StaticValue): void {
		switch (value.kind) {
			case 'function':
			case 'table':
				this.declareLocalFromDecl(decl, range);
				this.localBindings.get(decl.id)!.staticValue = value;
				return;
			case 'nil':
				this.declareLocalFromDecl(decl, range, undefined, null, true);
				return;
			case 'boolean':
				this.declareLocalFromDecl(decl, range, undefined, value.value, true, null, null, null, false, value.value, true);
				return;
			case 'number':
				this.declareLocalFromDecl(decl, range, undefined, value.value, true, null, null, value.value, true);
				return;
			case 'string':
				this.declareLocalFromDecl(decl, range, undefined, value.value, true);
				return;
			default:
				this.declareLocalFromDecl(decl, range, undefined, null, true, null, null, null, false, false, false, value);
		}
	}

	private emitBoundBody(source: FunctionValueFlowEntry, range: LuaSourceRange): void {
		const expression = source.expression;
		this.pushScope(this.environment.semantics.locations.range(expression.body.span));
		if (source.implicitReceiver) {
			this.declareLocal(source.id, 'self', range, range.start, range, 'receiver');
		}
		for (let i = 0; i < expression.parameters.length; i += 1) {
			const parameter = expression.parameters[i];
			const decl = getResolvedDeclaration(this.environment.semantics, parameter);
			this.declareLocalFromDecl(decl, this.environment.semantics.locations.range(parameter.span), range);
		}
		for (const cursor = expression.body.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		this.popScope(false);
	}

	public compileFunctionExpression(expression: LuaFunctionExpression): FunctionSource {
		this.declaration = this.environment.semantics.locations.range(expression.span);
		// The outer scope of a function is its parent's declarations visible at its
		// definition: everything the parent declared so far.
		this.parent!.requiresFrame = true;
		this.parent!.publishDeclarations();
		const range = this.environment.semantics.locations.range(expression.span);
		const source = this.environment.bindingUses.functions.get(expression)!;
		this.isVararg = expression.hasVararg;
		this.numParams = source.parameters.length;
		this.bindFunctionBody(expression.body);
		this.emitBoundBody(source, range);
		this.patchGotos();
		const body = expression.body.body;
		if (!body.length || body.get(body.length - 1).kind !== LuaSyntaxKind.ReturnStatement)
			this.withRange(range, () => this.emitDefaultReturn());
		// A source return ending in a call can become fixed once the callee
		// is bound. Carry that adjustment up through chains of tail calls.
		const fixedOne = this.scalarReturns && source.completion === LuaCompletion.None && source.returns.length !== 0;
		const physical = this.requiresFrame || this.closesForValue
			|| expression.hasVararg || this.gotoJumps.length !== 0 || this.labelPositions.size !== 0;
		let constants: Map<string, LocalBinding> | undefined;
		if (!physical && this.program.optLevel === 3 && source.outer) {
			for (const symbol of source.outer) {
				const binding = this.parent!.resolveVisibleBinding(symbol);
				if (binding && (binding.hasConstValue || binding.staticValue || binding.runtimeModule)) {
					(constants ??= new Map()).set(symbol, binding);
				}
			}
		}
		return {
			body: source, id: this.protoId, owner: this.parent!.protoId, environment: this.environment,
			cost: physical ? Infinity : this.code.length, ownCost: this.code.length - this.inlinedWords,
			slots: this.maxStack, constants,
			resultCount: fixedOne ? 1 : source.resultCount,
		};
	}

	public compileSectionInit(range: LuaSourceRange): void {
		this.declaration = range;
		this.withRange(range, () => {
			const dataByteCount = this.program.getDataByteCount();
			const dataInit = this.program.dataInitBinding();
			if (dataByteCount !== 0 && dataInit !== null) {
				const srcReg = this.allocTemp();
				const dstReg = this.allocTemp();
				const countReg = this.allocTemp();
				const zeroReg = this.allocTemp();
				const wordBytesReg = this.allocTemp();
				const oneReg = this.allocTemp();
				const valueReg = this.allocTemp();
				this.emitLoadDataLmaAddress(srcReg, dataInit, -dataInit.offset);
				this.emitLoadDataAddress(dstReg, dataInit, -dataInit.offset);
				this.emitLoadConst(countReg, integerConstant(dataByteCount >> 2));
				this.emitLoadConst(zeroReg, integerConstant(0));
				this.emitLoadConst(wordBytesReg, integerConstant(4));
				this.emitLoadConst(oneReg, integerConstant(1));
				const loopStart = this.code.length;
				this.emitABC(OpCode.EQ, 1, countReg, zeroReg);
				const jumpOut = this.emitJumpPlaceholder();
				this.emitABCd(OpCode.LOAD_MEM_D, valueReg, srcReg, MemoryAccessKind.Word, 0);
				this.emitABCd(OpCode.STORE_MEM_D, valueReg, dstReg, MemoryAccessKind.Word, 0);
				this.emitABC(OpCode.ADD, srcReg, srcReg, wordBytesReg);
				this.emitABC(OpCode.ADD, dstReg, dstReg, wordBytesReg);
				this.emitABC(OpCode.SUB, countReg, countReg, oneReg);
				this.emitAsBx(OpCode.JMP, 0, loopStart - (this.code.length + 1));
				this.patchJump(jumpOut, this.code.length);
			}
			const bssByteCount = this.program.getBssByteCount();
			const bssInit = this.program.bssInitBinding();
			if (bssByteCount !== 0 && bssInit !== null) {
				const addrReg = this.allocTemp();
				this.emitLoadBssAddress(addrReg, bssInit, -bssInit.offset);
				const wordCount = bssByteCount >>> 2;
				const batchCount = wordCount >>> 3;
				const tailCount = wordCount & 7;
				const zeroCount = batchCount !== 0 ? 8 : tailCount;
				const zeroBase = this.allocTempBlock(zeroCount);
				for (let index = 0; index < zeroCount; index += 1) {
					this.emitLoadConst(zeroBase + index, integerConstant(0));
				}
				if (batchCount !== 0) {
					const countReg = this.allocTemp();
					const strideReg = this.allocTemp();
					const oneReg = this.allocTemp();
					this.emitLoadConst(countReg, integerConstant(batchCount));
					this.emitLoadConst(strideReg, integerConstant(32));
					this.emitLoadConst(oneReg, integerConstant(1));
					const loopStart = this.code.length;
					this.emitABC(OpCode.STORE_MEM_WORDS, zeroBase, addrReg, 8);
					this.emitABC(OpCode.ADD, addrReg, addrReg, strideReg);
					this.emitABC(OpCode.SUB, countReg, countReg, oneReg);
					this.emitABC(OpCode.EQ, 0, countReg, zeroBase);
					this.emitAsBx(OpCode.JMP, 0, loopStart - (this.code.length + 1));
				}
				if (tailCount !== 0) this.emitABC(OpCode.STORE_MEM_WORDS, zeroBase, addrReg, tailCount);
			}
			this.emitDefaultReturn();
		});
	}

	public compileStartup(
		range: LuaSourceRange,
		sectionInitProtoIndex: number,
		entryProtoIndex: number,
		clearBootPrimitives: boolean,
	): void {
		this.declaration = range;
		this.withRange(range, () => {
			const callReg = this.allocTemp();
			this.emitABx(OpCode.CLOSURE, callReg, sectionInitProtoIndex);
			this.emitABC(OpCode.CALL, callReg, encodeFixedValueCount(0), encodeFixedValueCount(0));
			this.emitStaticModuleInitializers(callReg);
			if (clearBootPrimitives) {
				this.emitLoadNil(callReg);
				for (let index = 0; index < SYSTEM_ROM_BOOT_PRIMITIVE_NAMES.length; index += 1) {
					this.emitABx(
						OpCode.SETGL,
						callReg,
						IR_SYSTEM_GLOBAL_SLOT | this.program.resolveSystemGlobalSlot(SYSTEM_ROM_BOOT_PRIMITIVE_NAMES[index]),
					);
				}
			}
			this.emitABx(OpCode.CLOSURE, callReg, entryProtoIndex);
			this.emitABC(OpCode.CALLT, callReg, encodeFixedValueCount(0), 0);
		});
	}

	/** The guest-owned, dependency-ordered module loader of the startup function. */
	private emitStaticModuleInitializers(callReg: number): void {
		for (const path of this.program.staticModulePaths) {
			const operand = this.program.resolveModuleStorageOperand(buildModuleInitializedSlotName(path));
			this.emitABx(OpCode.GETGL, callReg, operand);
			const skip = this.emitJumpPlaceholder(OpCode.JMPIF, callReg);
			const functionIndex = this.program.moduleProtoIndex(path);
			if (functionIndex === undefined) {
				this.emitABx(OpCode.LOADK, callReg, 0, { kind: 'module_init', symbol: path });
			} else {
				this.emitABx(OpCode.CLOSURE, callReg, functionIndex);
			}
			this.emitABC(OpCode.CALL, callReg, encodeFixedValueCount(0), encodeFixedValueCount(0));
			// Publish only after a successful return, independently of the export.
			this.emitABC(OpCode.KBOOL, callReg, 1, 0);
			this.emitABx(OpCode.SETGL, callReg, operand);
			this.patchJump(skip, this.code.length);
		}
	}

	public compileInterruptEntry(range: LuaSourceRange): void {
		this.declaration = range;
		this.withRange(range, () => {
			const addrReg = this.allocTemp();
			const flagsReg = this.allocTemp();
			const zeroReg = this.allocTemp();
			this.emitLoadConst(addrReg, integerConstant(IO_IRQ_FLAGS));
			this.emitABCd(OpCode.LOAD_MEM_D, flagsReg, addrReg, MemoryAccessKind.Word, 0);
			this.emitLoadConst(zeroReg, integerConstant(0));
			this.emitABC(OpCode.EQ, 1, flagsReg, zeroReg);
			const jumpOut = this.emitJumpPlaceholder();
			const callBase = this.allocTempBlock(2);
			this.emitABx(OpCode.GETGL, callBase, this.program.resolveGlobalOperand('irq'));
			this.emitABC(OpCode.MOV, callBase + 1, flagsReg, 0);
			this.emitABC(OpCode.CALL, callBase, encodeFixedValueCount(1), encodeFixedValueCount(0));
			this.patchJump(jumpOut, this.code.length);
			this.emitABC(OpCode.RFE, 0, 0, 0);
		});
	}

	public compileExceptionEntry(range: LuaSourceRange): void {
		this.declaration = range;
		this.withRange(range, () => {
			this.reserveTempRange(0, 1);
			const callBase = this.allocTempBlock(2);
			this.emitABx(OpCode.GETGL, callBase, this.program.resolveGlobalOperand('exception'));
			this.emitABC(OpCode.MOV, callBase + 1, 0, 0);
			this.emitABC(OpCode.CALL, callBase, encodeFixedValueCount(1), encodeFixedValueCount(0));
			this.emitABC(OpCode.RFE, 0, 0, 0);
		});
	}

	/** The authored node that makes the program invalid owns the diagnostic's range. */
	/** An extern is a top-level declaration of a `module<const>`, as `extern` is a C file-scope declaration. */
	private refuseExtern(statement: LuaLocalAssignmentStatement): void {
		const index = statement.attributes.indexOf('extern');
		if (index !== -1) throw this.refuse('link-value', `Extern '${statement.names[index].name}' belongs at the top level of a module<const>.`, statement.names[index]);
	}

	private refuse(code: LuaDiagnosticCode, message: string, node: LuaNode): LuaCompileError {
		return compileError(code, message, this.environment.semantics.locations.range(node.span));
	}

	private resolveStructFieldAddress(base: StructAddress, member: LuaMemberExpression): StructAddress {
		const fieldName = member.member.name;
		if (base.type.struct === null) {
			throw this.refuse('struct-field', `Cannot select field '${fieldName}' from non-struct type '${base.type.name}'.`, member.member);
		}
		const field = base.type.struct.fields.get(fieldName);
		if (field === undefined) {
			throw this.refuse('struct-field', `Unknown field '${fieldName}' on struct '${base.type.struct.name}'.`, member.member);
		}
		return {
			baseReg: base.baseReg,
			byteOffset: base.byteOffset + field.offset,
			type: field.type,
			pointerIndex: false,
			readOnly: base.readOnly,
		};
	}

	public getCode(): Uint8Array {
		this.finalizeCode();
		return this.finalizedCode!;
	}

	public getRanges(): ReadonlyArray<SourceRange | null> {
		this.finalizeCode();
		return this.finalizedRanges!;
	}

	public getInlineCallSites(): ReadonlyArray<ReadonlyArray<InlineCallSite>> {
		this.finalizeCode();
		return this.finalizedInlineCallSites!;
	}

	public getGlobalSlotRelocs(): ReadonlyArray<ProgramGlobalSlotReloc> {
		this.finalizeCode();
		return this.finalizedGlobalSlotRelocs!;
	}

	public getConstants(): { kgc: ProgramFunctionConstant[]; kn: ProgramFunctionConstant[] } {
		this.finalizeCode();
		return this.finalizedConstants!;
	}

	public getStatementPoints(): ReadonlyArray<ProgramStatementPoint> {
		this.finalizeCode();
		return this.finalizedStatementPoints!;
	}

	private finalizeCode(): void {
		if (this.finalizedCode) {
			return;
		}
		// A refused program yields no image: after a refusal, functions are compiled only to find further
		// refusals, and a refused statement may have left its function's code unfinished.
		if (this.program.diagnostics.length > 0) {
			this.finalizedCode = new Uint8Array(0);
			this.finalizedRanges = [];
			this.finalizedInlineCallSites = [];
			this.finalizedGlobalSlotRelocs = [];
			this.finalizedConstants = { kgc: [], kn: [] };
			this.finalizedStatementPoints = [];
			this.finalizedLocalSlots = [];
			return;
		}
		const resolveClosure = (protoIndex: number) => this.program.protos[protoIndex].upvalueDescs;
		if (this.program.optLevel > 0) {
			const optimized = optimizeInstructions(this.code, this.ranges, this.program.optLevel, resolveClosure);
			this.code = optimized.instructions;
			this.ranges = optimized.ranges;
			compactUnusedUpvalues(
				this.code,
				this.upvalueDescs,
				this.upvalueBindings,
				resolveClosure,
			);
		}
		// Lower real (including indirect RAM) captures, not syntactic child functions.
		// An early return can be reached after a later CLOSURE via a backwards goto.
		let closesLocals = this.closesForValue;
		let reservation = this.program.optLevel > 0 ? Math.max(this.nextArgumentIndex, computeMaxRegister(this.code) + 1) : this.maxStack;
		for (const instruction of this.code) {
			if (instruction.op === OpCode.TBC) closesLocals = true;
			if (instruction.op !== OpCode.CLOSURE) continue;
			for (const capture of this.program.protos[instruction.b].upvalueDescs) {
				if (capture.inStack) {
					closesLocals = true;
					reservation = Math.max(reservation, capture.index + 1);
				}
			}
		}
		this.maxStack = reservation;
		if (closesLocals) {
			// As in LuaJIT fs_fixup_ret: keep branch targets and conditional skips
			// at the original site, close there, then execute the original RET.
			for (let i = this.code.length - 1; i >= 0; --i) {
				const ret = this.code[i];
				if (ret.op !== OpCode.RET && ret.op !== OpCode.CALLT) continue;
				this.code[i] = { ...ret, op: OpCode.UCLO, format: 'AsBx', a: 0, b: 0, c: 0, target: this.code.length };
				this.code.push(ret);
				this.ranges.push(this.ranges[i]);
			}
		}
		const virtualMaxStack = this.maxStack;
		const liveness = this.program.optLevel === 3
			? computeBlockLiveness(this.code, virtualMaxStack - 1, resolveClosure)
			: undefined;
		const allocation = liveness !== undefined
			? allocateFrameSlots(this.code, virtualMaxStack, this.nextArgumentIndex, resolveClosure, liveness)
			: undefined;
		if (allocation !== undefined) {
			this.maxStack = allocation.maxStack;
		}
		const instructions = allocation === undefined ? this.code : allocation.instructions;
		const ranges = this.ranges;
		const encoded = encodeFunctionBytecode(instructions, ranges, this.maxStack, this.program.constPool, this.isVararg, this.numParams);
		this.maxStack = encoded.maxStack;
		const code = encoded.code;
		const instrStartIndex = encoded.instructionStart;
		const wordCount = encoded.wordInstruction.length;
		if (wordCount > MAX_FUNCTION_INSTRUCTIONS) {
			throw compileError('function-length', `This function compiles to more than ${MAX_FUNCTION_INSTRUCTIONS} instruction words.`, this.declaration);
		}
		const finalRanges: Array<SourceRange | null> = new Array(wordCount);
		const finalInlineCallSites: Array<ReadonlyArray<InlineCallSite>> = new Array(wordCount);
		for (let word = 0; word < wordCount; word += 1) {
			const index = encoded.wordInstruction[word];
			finalRanges[word] = ranges[index];
			finalInlineCallSites[word] = instructions[index].inlineCallSites ?? ROOT_INLINE_CALL_SITES;
		}

		this.finalizedCode = code;
		this.finalizedRanges = finalRanges;
		this.finalizedInlineCallSites = finalInlineCallSites;
		this.finalizedGlobalSlotRelocs = encoded.globalSlotRelocs;
		this.finalizedConstants = { kgc: encoded.kgc, kn: encoded.kn };
		this.finalizedStatementPoints = buildProgramStatementPoints(
			instructions,
			instrStartIndex,
		);
		this.finalizedLocalSlots = locateProgramLocals(
			this.code,
			ranges,
			instrStartIndex,
			code.length / INSTRUCTION_BYTES,
			this.localDebugSlots,
			virtualMaxStack,
			resolveClosure,
			liveness,
			allocation,
		);
	}

	public getUpvalueDescs(): UpvalueDesc[] {
		return this.upvalueDescs;
	}

	public getUpvalueBindings(): ReadonlyArray<number> {
		return this.upvalueBindings;
	}

	public getLocalDebugSlots(): ReadonlyArray<LocatedLocalSlotDebug> {
		this.finalizeCode();
		return this.finalizedLocalSlots!;
	}

	public getMaxStack(): number {
		return this.maxStack;
	}

	private pushScope(range: LuaSourceRange): void {
		this.scopeStack.push({
			parent: this.scopeStack[this.scopeStack.length - 1],
			localTop: this.localCount,
			firstCapture: Infinity,
			locals: [],
			range,
		});
	}

	private popScope(close = true): ScopeFrame {
		const scope = this.scopeStack.pop()!;
		for (let i = scope.locals.length - 1; i >= 0; --i) {
			this.localBindings.delete(scope.locals[i].symbolHandle);
		}
		if (close && scope.firstCapture !== Infinity) this.emitAsBx(OpCode.UCLO, scope.firstCapture, 0);
		this.localCount = scope.localTop;
		this.resetTemps();
		return scope;
	}

	private resetTemps(): void {
		this.tempTop = this.localCount;
	}

	private patchGotos(): void {
		for (const jump of this.gotoJumps) {
			const target = this.labelPositions.get(jump.target)!;
			this.patchScopedJump(jump, target.index, target.top);
		}
	}

	private patchScopedJump(jump: ScopedJump, target: number, targetTop: number): void {
		let cutoff = jump.top;
		let firstCapture = Infinity;
		for (let scope: ScopeFrame | undefined = jump.scope; scope !== undefined && cutoff > targetTop; scope = scope.parent) {
			if (scope.closingSlot !== undefined && scope.closingSlot >= targetTop && scope.closingSlot < cutoff)
				firstCapture = Math.min(firstCapture, scope.closingSlot);
			if (scope.firstCapture < cutoff) {
				for (const local of scope.locals) {
					if ((local.capture || local.closes) && local.reg >= targetTop && local.reg < cutoff) {
						firstCapture = Math.min(firstCapture, local.reg);
					}
				}
			}
			cutoff = scope.localTop;
		}
		if (firstCapture !== Infinity) {
			this.code[jump.index].op = OpCode.UCLO;
			this.code[jump.index].a = firstCapture;
		}
		this.patchJump(jump.index, target);
	}

	private declareLocal(
		symbolHandle: string,
		name: string,
		definitionRange: LuaSourceRange,
		scopeStart: SourcePosition,
		scopeRange?: LuaSourceRange,
		kind: LocalBindingKind = 'local',
		constValue: ProgramConstant | null = null,
		hasConstValue = false,
		constClosureProtoIndex: number | null = null,
		runtimeModule: ModuleCompileInfo | null = null,
		constNumberValue: NumberConstant = null,
		hasConstNumberValue = false,
		constBooleanValue = false,
		hasConstBooleanValue = false,
		constRelocValue: RelocatableStaticValue | null = null,
	): number {
		if (getMemoryAccessKindForName(name) !== null) {
			throw compileError('reserved-name', `'${name}' is a reserved memory map name and cannot be used as a local or parameter.`, definitionRange);
		}
		if (isReservedIntrinsicName(name)) {
			throw compileError('reserved-name', `'${name}' is a reserved intrinsic name and cannot be used as a local or parameter.`, definitionRange);
		}
		const scope = this.scopeStack[this.scopeStack.length - 1];
		const reg = this.inline && (kind === 'parameter' || kind === 'receiver')
			? this.inline.parameters[scope.locals.length] : this.allocLocal(definitionRange);
		const binding: LocalBinding = {
			scope,
			capture: null,
			written: false,
			symbolHandle,
			name,
			reg,
			readReg: reg,
			debugSlotIndex: this.localDebugSlots.length,
			declarationIndex: -1,
			kind,
			constValue,
			hasConstValue,
			constNumberValue,
			hasConstNumberValue,
			constBooleanValue,
			hasConstBooleanValue,
			constRelocValue,
			constClosureProtoIndex,
			staticValue: null,
			runtimeModule,
			structView: null,
			closes: false,
		};
		this.localBindings.set(symbolHandle, binding);
		if (!this.inline) this.declaredBindings.push(binding);
		scope.locals.push(binding);
		const effectiveScopeRange = scopeRange ?? scope.range;
		this.localDebugSlots.push({
			argumentIndex: !this.inline && (kind === 'parameter' || kind === 'receiver') ? this.nextArgumentIndex++ : -1,
			name,
			isConst: kind === 'const',
			registerIndex: reg,
			definition: definitionRange,
			// The register can contain initializer temporaries before the binding
			// exists. Publish the binder's visibility boundary, not the whole block.
			scope: { path: effectiveScopeRange.path, start: scopeStart, end: effectiveScopeRange.end },
			inlineCallSites: this.inline?.sites ?? ROOT_INLINE_CALL_SITES,
		});
		return reg;
	}

	private declareLocalFromDecl(
		decl: Decl,
		definitionRange: LuaSourceRange,
		scopeRange?: LuaSourceRange,
		constValue: ProgramConstant | null = null,
		hasConstValue = false,
		constClosureProtoIndex: number | null = null,
		runtimeModule: ModuleCompileInfo | null = null,
		constNumberValue: NumberConstant = null,
		hasConstNumberValue = false,
		constBooleanValue = false,
		hasConstBooleanValue = false,
		constRelocValue: RelocatableStaticValue | null = null,
	): number {
		let kind: LocalBindingKind;
		switch (decl.kind) {
			case 'constant':
				kind = 'const';
				break;
			case 'parameter':
				kind = 'parameter';
				break;
			case 'local':
			default:
				kind = 'local';
				break;
		}
		return this.declareLocal(
			decl.id,
			decl.name,
			definitionRange,
			this.environment.semantics.locations.position(decl.visibleFrom.unit, decl.visibleFrom.offset + 1),
			scopeRange,
			kind,
			constValue,
			hasConstValue,
			constClosureProtoIndex,
			runtimeModule,
			constNumberValue,
			hasConstNumberValue,
			constBooleanValue,
			hasConstBooleanValue,
			constRelocValue,
		);
	}

	private resolveLocal(symbolHandle: string): number | null {
		const binding = this.localBindings.get(symbolHandle);
		if (binding === undefined) {
			return null;
		}
		return binding.readReg;
	}

	private debugDeclarationIndex(binding: LocalBinding): number {
		if (binding.declarationIndex === -1) {
			const local = this.localDebugSlots[binding.debugSlotIndex];
			binding.declarationIndex = this.program.lexicalDeclarations.length;
			this.program.lexicalDeclarations.push({
				functionId: this.protoId,
				name: local.name,
				kind: binding.kind === 'receiver' ? LexicalDeclarationKind.Receiver
					: binding.kind === 'parameter' ? LexicalDeclarationKind.Parameter : LexicalDeclarationKind.Local,
				isConst: local.isConst,
				definition: local.definition,
				scope: local.scope,
			});
		}
		return binding.declarationIndex;
	}

	private publishDeclarations(): void {
		for (; this.publishedDeclarations < this.declaredBindings.length; this.publishedDeclarations += 1) {
			this.debugDeclarationIndex(this.declaredBindings[this.publishedDeclarations]);
		}
	}

	private resolveUpvalue(symbolHandle: string): number | null {
		const slot = this.upvalueSlotBySymbolHandle.get(symbolHandle);
		if (slot) {
			return slot - 1;
		}
		if (!this.parent) {
			return null;
		}
		const parentLocal = this.parent.localBindings.get(symbolHandle);
		if (parentLocal) {
			// All direct captures refer to the declaring binding. A later store,
			// even in a sibling closure, updates the shared descriptor before link.
			parentLocal.capture ??= { inStack: true, index: parentLocal.reg, immutable: !parentLocal.written };
			parentLocal.scope.firstCapture = Math.min(parentLocal.scope.firstCapture, parentLocal.reg);
			const index = this.upvalueDescs.length;
			this.upvalueDescs.push(parentLocal.capture);
			this.upvalueBindings.push(this.parent.debugDeclarationIndex(parentLocal));
			this.upvalueSlotBySymbolHandle.set(symbolHandle, index + 1);
			return index;
		}
		const parentUpvalue = this.parent.resolveUpvalue(symbolHandle);
		if (parentUpvalue || parentUpvalue === 0) {
			const index = this.upvalueDescs.length;
			this.upvalueDescs.push({ inStack: false, index: parentUpvalue, immutable: false });
			this.upvalueBindings.push(this.parent.upvalueBindings[parentUpvalue]);
			this.upvalueSlotBySymbolHandle.set(symbolHandle, index + 1);
			return index;
		}
		return null;
	}

	private resolveVisibleBinding(symbolHandle: string): LocalBinding | null {
		const localBinding = this.localBindings.get(symbolHandle);
		if (localBinding) {
			return localBinding;
		}
		const constant = this.inline?.source.constants?.get(symbolHandle);
		if (constant) return constant;
		if (!this.parent) return null;
		return this.parent.resolveVisibleBinding(symbolHandle);
	}

	private resolveCompileTimeConstBinding(symbolHandle: string): LocalBinding | null {
		const binding = this.resolveVisibleBinding(symbolHandle);
		if (!binding || !binding.hasConstValue) {
			return null;
		}
		return binding;
	}

	private resolveCompileTimeConstClosureBinding(symbolHandle: string): LocalBinding | null {
		const binding = this.resolveVisibleBinding(symbolHandle);
		if (!binding || binding.kind !== 'const' || binding.constClosureProtoIndex === null) {
			return null;
		}
		return binding;
	}

	private resolveReferenceVisibleBinding(reference: LuaBoundReference): LocalBinding | null {
		const symbolHandle = reference.id;
		if (!symbolHandle) {
			return null;
		}
		return this.resolveVisibleBinding(symbolHandle);
	}

	private resolveReferenceLocal(reference: LuaBoundReference): number | null {
		const symbolHandle = reference.id;
		if (!symbolHandle) {
			return null;
		}
		return this.resolveLocal(symbolHandle);
	}

	private resolveReferenceUpvalue(reference: LuaBoundReference): number | null {
		const symbolHandle = reference.id;
		if (!symbolHandle) {
			return null;
		}
		return this.resolveUpvalue(symbolHandle);
	}

	private resolveReferenceConstBinding(reference: LuaBoundReference): LocalBinding | null {
		const symbolHandle = reference.id;
		if (!symbolHandle) {
			return null;
		}
		return this.resolveCompileTimeConstBinding(symbolHandle);
	}

	private resolveReferenceBssBinding(reference: LuaBoundReference): BssBinding | undefined {
		const id = reference.kind === 'global_access' ? reference.decl?.id : reference.id;
		if (id) return this.program.bssBindingsBySymbolHandle.get(id);
	}

	private resolveReferenceDataBinding(reference: LuaBoundReference): DataBinding | undefined {
		const id = reference.kind === 'global_access' ? reference.decl?.id : reference.id;
		if (id) return this.program.dataBindingsBySymbolHandle.get(id);
	}

	private resolveReferenceRodataBinding(reference: LuaBoundReference): RodataBinding | undefined {
		const id = reference.kind === 'global_access' ? reference.decl?.id : reference.id;
		if (id) return this.program.rodataBindingsBySymbolHandle.get(id);
	}

	private resolveReferenceConstClosureBinding(reference: LuaBoundReference): LocalBinding | null {
		const symbolHandle = reference.id;
		if (!symbolHandle) {
			return null;
		}
		return this.resolveCompileTimeConstClosureBinding(symbolHandle);
	}

	public markStaticModulePath(path: string, visiting?: Set<string>): void {
		if (this.program.hasStaticModulePath(path)) {
			return;
		}
		const context = this.moduleCompileContext as ModuleCompileContext;
		const moduleInfo = context.modulesByPath.get(path);
		if (moduleInfo && moduleInfo.constModule) {
			return;
		}
		const pending = this.staticInitializerRequests;
		if (pending !== undefined) {
			let roots = pending.get(this.environment.moduleId);
			if (roots === undefined) pending.set(this.environment.moduleId, roots = new Set());
			roots.add(path);
			return;
		}
		visiting ??= new Set();
		visiting.add(path);
		const dependencies = context.moduleDependenciesByPath.get(path);
		if (dependencies) {
			for (const dependency of dependencies) {
				if (visiting.has(dependency.path)) {
					// One report per cycle: its modules count as visited for every later walk.
					for (const member of visiting) this.program.recordStaticModulePath(member);
					throw compileError('require', `Compile-time require cycle includes module '${dependency.path}'.`,
						this.frontend.getFile(path).locations.range(dependency.call.span));
				}
				this.markStaticModulePath(dependency.path, visiting);
			}
		}
		visiting.delete(path);
		this.program.recordStaticModulePath(path);
	}

	// `require('<literal>')`: a const module of this program or a public module
	// of the system image (its static value), a module whose body runs (its root
	// slot), or a module without a return.
	private resolveRequiredModule(expression: LuaExpression): RequiredModule | undefined {
		if (expression.kind !== LuaSyntaxKind.CallExpression) return undefined;
		const name = requiredModuleName(expression as LuaCallExpression, this.environment.semantics);
		if (name === undefined) return undefined;
		const context = this.moduleCompileContext!;
		const modulePath = resolveLuaRequirePath(context.modulePaths, name);
		if (modulePath === undefined) {
			const system = this.program.system;
			const path = resolveLuaRequirePath({ has: path => system.module(path) !== undefined }, name);
			if (path === undefined) throw this.refuse('require', `Compile-time require module '${name}' was not provided to the program compiler.`, expression);
			return { kind: 'const', modulePath: path, value: system.module(path)! };
		}
		const info = context.modulesByPath.get(modulePath);
		if (info === undefined) return { kind: 'plain', modulePath };
		return info.constModule !== null
			? { kind: 'const', modulePath, value: info.constModule.value }
			: { kind: 'runtime', modulePath, info };
	}

	// A `<const>` initializer naming a module whose body runs: `require` of it,
	// or another such local.
	private requiredRuntimeModule(expression: LuaExpression): ModuleCompileInfo | undefined {
		if (expression.kind === LuaSyntaxKind.IdentifierExpression) {
			const reference = getResolvedIdentifierReference(this.environment.semantics, expression as LuaIdentifierExpression);
			return this.resolveReferenceVisibleBinding(reference)?.runtimeModule ?? undefined;
		}
		const required = this.resolveRequiredModule(expression);
		return required?.kind === 'runtime' ? required.info : undefined;
	}

	// The value an expression always has before the program runs, read through
	// const module exports and ROM tables. A read of a ROM table entry is the
	// same lookup the machine does at run time, done once here.
	private resolveStaticValue(expression: LuaExpression): StaticValue | undefined {
		switch (expression.kind) {
			case LuaSyntaxKind.IdentifierExpression: {
				const reference = getResolvedIdentifierReference(this.environment.semantics, expression as LuaIdentifierExpression);
				const binding = this.resolveReferenceVisibleBinding(reference);
				if (binding !== null) return binding.staticValue ?? undefined;
				return reference.kind === 'global_access' ? globalStaticValue(this.program.programDomain, this.program.system, reference.name) : undefined;
			}
			case LuaSyntaxKind.CallExpression: {
				const required = this.resolveRequiredModule(expression);
				return required?.kind === 'const' ? required.value : undefined;
			}
			case LuaSyntaxKind.MemberExpression: {
				const member = expression as LuaMemberExpression;
				// The functions of the blua32 namespace are fast functions.
				if (this.isBlua32Intrinsic(member.base)) {
					const id = BLUA32_FUNCTIONS.get(member.member.name);
					return id === undefined ? undefined : { kind: 'function', value: { kind: 'builtin', id } };
				}
				const table = this.resolveStaticTable(member.base);
				return table === undefined ? undefined : table.get({ kind: 'string', value: member.member.name }) ?? STATIC_NIL;
			}
			case LuaSyntaxKind.IndexExpression: {
				const index = expression as LuaIndexExpression;
				const table = this.resolveStaticTable(index.base);
				if (table === undefined) return undefined;
				const key = this.resolveStaticKey(index.index);
				return key === undefined ? undefined : table.get(key) ?? STATIC_NIL;
			}
			default:
				return undefined;
		}
	}

	private resolveStaticTable(expression: LuaExpression): StaticTable | undefined {
		const value = this.resolveStaticValue(expression);
		return value?.kind === 'table' ? value.table : undefined;
	}

	// A canonical key known at compile time (no nil, no NaN).
	private resolveStaticKey(expression: LuaExpression): StaticKey | undefined {
		if (!this.evaluateCompileTimeExpression(expression) || this.compileTimeRelocValue !== null) return undefined;
		const value = this.compileTimeValue;
		if (value === null) return undefined;
		if (typeof value === 'string') return { kind: 'string', value };
		if (typeof value === 'boolean') return { kind: 'boolean', value };
		return canonicalStaticKey({ kind: 'number', value });
	}

	private emitLoadStaticValue(target: number, value: StaticValue): void {
		if (value.kind === 'function' || value.kind === 'table') {
			this.emitABx(OpCode.LOADK, target, 0, this.program.referenceValue(value));
			return;
		}
		this.emitLoadStaticConstant(target, value);
	}

	private emitLoadStaticConstant(target: number, value: StaticConstant): void {
		switch (value.kind) {
			case 'nil':
				this.emitLoadConst(target, null);
				return;
			case 'boolean':
			case 'number':
			case 'string':
				this.emitLoadConst(target, value.value);
				return;
			case 'bss_addr': {
				const binding = this.program.bssBindingsBySymbolHandle.get(value.symbolHandle);
				if (binding) {
					this.emitLoadBssAddress(target, binding, 0);
					return;
				}
				throw new Error(`Static module .bss symbol '${value.symbolHandle}' was not recorded.`);
			}
			case 'data_addr': {
				const binding = this.program.dataBindingsBySymbolHandle.get(value.symbolHandle);
				if (binding) {
					this.emitLoadDataAddress(target, binding, 0);
					return;
				}
				throw new Error(`Static module .data symbol '${value.symbolHandle}' was not recorded.`);
			}
			case 'rodata_addr': {
				const binding = this.program.rodataBindingsBySymbolHandle.get(value.symbolHandle);
				if (binding) {
					this.emitLoadRodataAddress(target, binding, 0);
					return;
				}
				throw new Error(`Static module .rodata symbol '${value.symbolHandle}' was not recorded.`);
			}
			case 'link_value': {
				const index = this.program.linkValueRelocIndex(
					value.modulePath,
					value.expression,
				);
				this.emitABx(OpCode.LOADK, target, index);
				return;
			}
		}
	}

	private resolveCallProtoIndex(expression: LuaCallExpression): number | null {
		if (expression.method !== null) {
			return null;
		}
		if (expression.callee.kind === LuaSyntaxKind.IdentifierExpression) {
			const reference = getResolvedIdentifierReference(this.environment.semantics, expression.callee as LuaIdentifierExpression);
			const binding = this.resolveReferenceConstClosureBinding(reference);
			if (binding !== null) {
				return binding.constClosureProtoIndex;
			}
		}
		const callee = this.resolveStaticValue(expression.callee);
		if (callee?.kind === 'function' && callee.value.kind === 'rom_function') {
			return this.program.protoIndexOf(callee.value.protoId) ?? null;
		}
		return null;
	}

	private emitReferenceLoad(reference: LuaBoundReference, target: number, node: LuaNode): void {
		const name = reference.name;
		const binding = this.resolveReferenceVisibleBinding(reference);
		const constBinding = this.resolveReferenceConstBinding(reference);
		if (constBinding !== null) {
			const localReg = this.resolveReferenceLocal(reference);
			// A current-function <const> local already owns an immutable register.
			// Keep that value resident; downstream RK propagation can still inline it.
			if (localReg !== null) {
				if (localReg !== target) {
					this.emitABC(OpCode.MOV, target, localReg, 0);
				}
			} else if (constBinding.constRelocValue !== null) {
				this.emitLoadStaticConstant(target, constBinding.constRelocValue);
			} else {
				this.emitLoadConst(target, constBinding.constValue);
			}
			return;
		}
		if (binding !== null && binding.staticValue !== null) {
			const localReg = this.resolveReferenceLocal(reference);
			if (localReg !== null) {
				if (localReg !== target) this.emitABC(OpCode.MOV, target, localReg, 0);
			} else {
				this.emitABx(OpCode.LOADK, target, 0, this.program.referenceValue(binding.staticValue));
			}
			return;
		}
		if (reference.kind === 'global_access') {
			const linked = this.program.linkedGlobal(name);
			if (linked !== null) {
				this.emitABx(OpCode.LOADK, target, 0, this.program.referenceValue(linked));
				return;
			}
		}
		const bssBinding = this.resolveReferenceBssBinding(reference);
		if (bssBinding) {
			this.emitLoadBssAddress(target, bssBinding, 0);
			return;
		}
		const dataBinding = this.resolveReferenceDataBinding(reference);
		if (dataBinding) {
			this.emitLoadDataAddress(target, dataBinding, 0);
			return;
		}
		const rodataBinding = this.resolveReferenceRodataBinding(reference);
		if (rodataBinding) {
			this.emitLoadRodataAddress(target, rodataBinding, 0);
			return;
		}
		const localReg = this.resolveReferenceLocal(reference);
		if (localReg !== null) {
			if (localReg !== target) {
				this.emitABC(OpCode.MOV, target, localReg, 0);
			}
			return;
		}
		// A const import names the module's single published root. Nested readers
		// use that storage, not a captured copy of the importing local register.
		if (binding !== null && binding.runtimeModule !== null) {
			// A const module's local runs no initializer that would require the module.
			this.markStaticModulePath(binding.runtimeModule.path);
			this.emitModuleSlotRelocLoad(binding.runtimeModule.rootSlot, target);
			return;
		}
		const upvalue = this.resolveReferenceUpvalue(reference);
		if (upvalue !== null) {
			this.emitABC(OpCode.GETUP, target, upvalue, 0);
			return;
		}
		this.assertGlobalName(reference, node);
		this.emitABx(OpCode.GETGL, target, this.program.resolveGlobalOperand(name));
	}

	private emitModuleSlotRelocLoad(slotName: string, target: number): void {
		this.emitABx(OpCode.GETGL, target, this.program.resolveModuleStorageOperand(slotName));
	}

	private emitModuleExportStore(slotName: string, valueReg: number): void {
		this.emitABx(OpCode.SETGL, valueReg, this.program.resolveModuleStorageOperand(slotName));
	}

	private resolveLexicalStore(reference: LuaBoundReference, node: LuaNode): Extract<AssignmentTarget, { kind: 'local' | 'upvalue' }> | null {
		const symbol = reference.id;
		if (!symbol) return null;
		const local = this.localBindings.get(symbol);
		const binding = local ?? this.parent?.resolveVisibleBinding(symbol);
		if (!binding) return null;
		if (binding.kind === 'const') throw this.refuse('const-assignment', `'${binding.name}' is a constant local and cannot be assigned.`, node);
		binding.written = true;
		if (binding.capture) binding.capture.immutable = false;
		return local ? { kind: 'local', reg: local.reg } : { kind: 'upvalue', upvalue: this.resolveUpvalue(symbol)! };
	}

	// A boot primitive holds its builtin from reset until the startup clears it;
	// nothing else assigns it, which is what lets a local alias fold to it.
	private assertGlobalStore(reference: LuaBoundReference, node: LuaNode): void {
		const name = reference.name;
		if (this.resolveReferenceBssBinding(reference)) {
			throw this.refuse('storage-assignment', `'${name}' is .bss storage; assign through a typed pointer or field.`, node);
		}
		if (this.resolveReferenceDataBinding(reference)) {
			throw this.refuse('storage-assignment', `'${name}' is .data storage; assign through a typed pointer or field.`, node);
		}
		if (this.resolveReferenceRodataBinding(reference)) {
			throw this.refuse('storage-assignment', `'${name}' is .rodata storage and cannot be assigned.`, node);
		}
		this.assertGlobalName(reference, node);
		if (reference.kind === 'global_access' && reference.readOnly) {
			throw this.refuse('const-assignment', `attempt to assign to const variable '${name}'`, node);
		}
		if (this.program.programDomain === 'system' && SYSTEM_ROM_BOOT_PRIMITIVE_IDS.has(name)) {
			throw this.refuse('builtin-assignment', `'${name}' is a machine builtin and cannot be assigned.`, node);
		}
		if (this.program.isBiosConstGlobal(name)) {
			throw this.refuse('const-assignment', `attempt to assign to const variable '${name}'`, node);
		}
	}

	/** A free name that reaches the global table must be one. */
	private assertGlobalName(reference: LuaBoundReference, node: LuaNode): void {
		const name = reference.name;
		if (reference.kind === 'map') {
			throw this.refuse('reserved-name', `'${name}' is a reserved memory map. Use direct indexing syntax like ${name}[addr].`, node);
		}
		if (reference.kind === 'reserved_intrinsic') {
			throw this.refuse('reserved-name', `'${name}' is a reserved intrinsic.`, node);
		}
		if (reference.kind === 'unresolved') {
			throw reference.undeclared
				? this.refuse('undeclared-name', `variable '${name}' not declared`, node)
				: this.refuse('undefined-name', `'${name}' is not defined.`, node);
		}
	}

	private emitReferenceStore(reference: LuaBoundReference, valueReg: number, node: LuaNode): void {
		const name = reference.name;
		const target = this.resolveLexicalStore(reference, node);
		if (target !== null) {
			this.assignTarget(target, valueReg);
			return;
		}
		this.assertGlobalStore(reference, node);
		this.emitABx(OpCode.SETGL, valueReg, this.program.resolveGlobalOperand(name));
	}

	/**
	 * The frame grows to `end` registers. Past the limit the syntax that needs them is
	 * refused, as LuaJIT's bcreg_bump refuses: a local at its declaration, a temporary
	 * at the expression being compiled.
	 */
	private growFrame(end: number, local: LuaSourceRange | null): void {
		if (end <= this.maxStack) return;
		if (end > MAX_FRAME_SLOTS && this.frameRuns) {
			throw local === null
				? compileError('register-limit', `This expression needs more than the ${MAX_FRAME_SLOTS} registers of a function.`, this.currentRange!)
				: compileError('register-limit', `Too many locals live at once: a function has ${MAX_FRAME_SLOTS} registers.`, local);
		}
		this.maxStack = end;
	}

	private allocTemp(): number {
		const reg = this.tempTop;
		this.tempTop += 1;
		this.growFrame(this.tempTop, null);
		return reg;
	}

	private allocTempBlock(count: number): number {
		const base = this.tempTop;
		this.tempTop += count;
		this.growFrame(this.tempTop, null);
		return base;
	}

	private allocLocal(declaration: LuaSourceRange): number {
		const reg = this.localCount;
		this.localCount += 1;
		if (this.tempTop < this.localCount) {
			this.tempTop = this.localCount;
		}
		this.growFrame(this.tempTop, declaration);
		return reg;
	}

	private reserveTempRange(base: number, count: number): void {
		const end = base + count;
		if (end > this.tempTop) {
			this.tempTop = end;
		}
		this.growFrame(end, null);
	}

	private withRange(range: LuaSourceRange, fn: () => void): void {
		const previous = this.currentRange;
		this.currentRange = range;
		fn();
		this.currentRange = previous;
	}

	private emitABC(op: OpCode, a: number, b: number, c: number, rkMask: number = 0): void {
		this.code.push({
			op,
			a,
			b,
			c,
			format: 'ABC',
			rkMask,
			target: null,
			statementRange: this.currentStatementRange,
			inlineCallSites: this.inline?.sites,
		});
		this.ranges.push(this.currentRange);
	}

	private emitABCd(op: OpCode, a: number, b: number, c: number, disp: number): void {
		this.code.push({
			op,
			a,
			b,
			c,
			disp,
			format: 'ABC',
			rkMask: 0,
			target: null,
			statementRange: this.currentStatementRange,
			inlineCallSites: this.inline?.sites,
		});
		this.ranges.push(this.currentRange);
	}

	private emitABx(op: OpCode, a: number, bx: number, symbolicReloc?: Instruction['symbolicReloc']): void {
		this.code.push({
			op,
			a,
			b: bx,
			c: 0,
			format: 'ABx',
			rkMask: 0,
			target: null,
			symbolicReloc,
			statementRange: this.currentStatementRange,
			inlineCallSites: this.inline?.sites,
		});
		this.ranges.push(this.currentRange);
	}

	private emitAsBx(op: OpCode, a: number, sbx: number): void {
		const target = this.code.length + 1 + sbx;
		this.code.push({
			op,
			a,
			b: 0,
			c: 0,
			format: 'AsBx',
			rkMask: 0,
			target,
			statementRange: this.currentStatementRange,
			inlineCallSites: this.inline?.sites,
		});
		this.ranges.push(this.currentRange);
	}

	private emitTableGetConst(target: number, tableReg: number, keyConst: number): void {
		const keyValue = this.program.constPool[keyConst];
		if (typeof keyValue === 'string') {
			this.emitABC(OpCode.GETFIELD, target, tableReg, keyConst);
			return;
		}
		switch (keyValue) {
			case null:
			case false:
			case true:
				break;
			default:
				const integer = numberConstantInteger(keyValue);
				if (integer !== null && integer >= 1 && integer <= MAX_SPECIALIZED_TABLE_OPERAND) {
					this.emitABC(OpCode.GETI, target, tableReg, integer);
					return;
				}
		}
		this.emitABC(OpCode.GETT, target, tableReg, this.encodeConstOperand(keyConst), RK_C);
	}

	private emitTableSetConst(tableReg: number, keyConst: number, valueReg: number): void {
		const keyValue = this.program.constPool[keyConst];
		if (typeof keyValue === 'string') {
			this.emitABC(OpCode.SETFIELD, tableReg, keyConst, valueReg, RK_C);
			return;
		}
		switch (keyValue) {
			case null:
			case false:
			case true:
				break;
			default:
				const integer = numberConstantInteger(keyValue);
				if (integer !== null && integer >= 1 && integer <= MAX_SPECIALIZED_TABLE_OPERAND) {
					this.emitABC(OpCode.SETI, tableReg, integer, valueReg, RK_C);
					return;
				}
		}
		this.emitABC(OpCode.SETT, tableReg, this.encodeConstOperand(keyConst), valueReg, RK_B | RK_C);
	}

	private emitSelf(target: number, baseReg: number, keyConst: number): void {
		this.emitABC(OpCode.SELF, target, baseReg, keyConst);
	}

	private emitJumpPlaceholder(op: OpCode = OpCode.JMP, a: number = 0): number {
		const index = this.code.length;
		this.code.push({
			op,
			a,
			b: 0,
			c: 0,
			format: 'AsBx',
			rkMask: 0,
			target: null,
			inlineCallSites: this.inline?.sites,
		});
		this.ranges.push(this.currentRange);
		return index;
	}

	private patchJump(index: number, target: number): void {
		const instr = this.code[index];
		instr.target = target;
	}

	private emitLoadNil(target: number, count = 1): void {
		this.emitABC(OpCode.LOADNIL, target, count, 0);
	}

	private emitLoadBool(target: number, value: boolean): void {
		this.emitABC(OpCode.KBOOL, target, +value, 0);
	}

	private emitLoadConst(target: number, value: ProgramConstant): void {
		if (value === null) {
			this.emitLoadNil(target);
			return;
		}
		if (typeof value === 'boolean') {
			this.emitABC(OpCode.KBOOL, target, +value, 0);
			return;
		}
		if (typeof value === 'string') {
			this.emitABx(OpCode.LOADK, target, this.program.constIndex(value));
			return;
		}
		if (value.kind === 'integer') {
			const integer = value.word | 0;
			if (isSmallSignedImmediate(integer)) { this.emitABx(OpCode.KSMI, target, integer); return; }
		}

		const index = this.program.constIndex(value);
		this.emitABx(OpCode.LOADK, target, index);
	}

	private emitLoadBssAddress(target: number, binding: BssBinding, byteOffset: number): void {
		const index = this.program.constValueRelocIndex('bss_addr', binding.symbolIndex, byteOffset);
		this.emitABx(OpCode.LOADK, target, index);
	}

	private emitLoadDataAddress(target: number, binding: DataBinding, byteOffset: number): void {
		const index = this.program.constValueRelocIndex('data_addr', binding.symbolIndex, byteOffset);
		this.emitABx(OpCode.LOADK, target, index);
	}

	private emitLoadDataLmaAddress(target: number, binding: DataBinding, byteOffset: number): void {
		const index = this.program.constValueRelocIndex('data_lma_addr', binding.symbolIndex, byteOffset);
		this.emitABx(OpCode.LOADK, target, index);
	}

	private emitLoadRodataAddress(target: number, binding: RodataBinding, byteOffset: number): void {
		const index = this.program.constValueRelocIndex('rodata_addr', binding.symbolIndex, byteOffset);
		this.emitABx(OpCode.LOADK, target, index);
	}

	private compileExpressionWithClosureProto(
		expression: LuaExpression,
		target: number,
		resultCount: number,
		protoIdHint: string | null = null,
		functionDisplayNameHint: string | null = null,
	): number | null {
		if (expression.kind === LuaSyntaxKind.FunctionExpression) {
			const previous = this.currentRange;
			this.currentRange = this.environment.semantics.locations.range(expression.span);
			const proto = this.emitFunctionLiteral(expression, target, protoIdHint, functionDisplayNameHint);
			this.currentRange = previous;
			return proto;
		}
		this.compileExpression(expression, target, resultCount);
		if (expression.kind !== LuaSyntaxKind.IdentifierExpression) return null;
		const binding = this.resolveReferenceConstClosureBinding(getResolvedIdentifierReference(this.environment.semantics, expression));
		return binding === null ? null : binding.constClosureProtoIndex;
	}

	private emitFunctionLiteral(expression: LuaFunctionExpression, target: number, hint: string | null, name: string | null): number {
		const protoId = this.program.functionProtoId(this.protoId, this.currentRange!, hint);
		const displayName = name ?? `${this.functionDisplayName}.<anonymous>`;
		const proto = compileFunctionExpression(this.program, expression, this, protoId, displayName, this.environment.moduleId, this.environment.semantics, this.frontend);
		this.emitABx(OpCode.CLOSURE, target, proto);
		return proto;
	}

	private setCompileTimeValue(value: ProgramConstant): boolean {
		this.compileTimeValue = value;
		this.compileTimeHasNumberValue = false;
		this.compileTimeHasBooleanValue = false;
		this.compileTimeRelocValue = null;
		return true;
	}

	private setCompileTimeNumberValue(value: NumberConstant): boolean {
		this.compileTimeValue = value;
		this.compileTimeNumberValue = value;
		this.compileTimeHasNumberValue = true;
		this.compileTimeHasBooleanValue = false;
		this.compileTimeRelocValue = null;
		return true;
	}

	private setCompileTimeBooleanValue(value: boolean): boolean {
		this.compileTimeValue = value;
		this.compileTimeHasNumberValue = false;
		this.compileTimeBooleanValue = value;
		this.compileTimeHasBooleanValue = true;
		this.compileTimeRelocValue = null;
		return true;
	}

	private setCompileTimeRelocValue(value: RelocatableStaticValue): boolean {
		this.compileTimeValue = null;
		this.compileTimeHasNumberValue = false;
		this.compileTimeHasBooleanValue = false;
		this.compileTimeRelocValue = value;
		return true;
	}

	private setCompileTimeNumericValue(value: CompileTimeNumericValue): boolean {
		return value.kind === 'number'
			? this.setCompileTimeNumberValue(value.value)
			: this.setCompileTimeRelocValue(value);
	}

	private setCompileTimeBindingValue(binding: LocalBinding): boolean {
		this.compileTimeValue = binding.constValue;
		this.compileTimeNumberValue = binding.constNumberValue;
		this.compileTimeHasNumberValue = binding.hasConstNumberValue;
		this.compileTimeBooleanValue = binding.constBooleanValue;
		this.compileTimeHasBooleanValue = binding.hasConstBooleanValue;
		this.compileTimeRelocValue = binding.constRelocValue;
		return true;
	}

	private setCompileTimeStaticConstant(value: StaticConstant): boolean {
		switch (value.kind) {
			case 'nil':
				return this.setCompileTimeValue(null);
			case 'boolean':
				return this.setCompileTimeBooleanValue(value.value);
			case 'number':
				return this.setCompileTimeNumberValue(value.value);
			case 'string':
				return this.setCompileTimeValue(value.value);
			case 'bss_addr':
			case 'data_addr':
			case 'rodata_addr':
			case 'link_value':
				return this.setCompileTimeRelocValue(value);
		}
	}

	private compileTimeValueIsFalsey(): boolean {
		return this.compileTimeRelocValue === null
			&& (this.compileTimeValue === null || this.compileTimeValue === false);
	}

	private evaluateCompileTimeExpression(expression: LuaExpression): boolean {
		switch (expression.kind) {
			case LuaSyntaxKind.NumericLiteralExpression:
				return this.setCompileTimeNumberValue((expression as LuaNumericLiteralExpression).value);
			case LuaSyntaxKind.StringLiteralExpression:
				return this.setCompileTimeValue((expression as LuaStringLiteralExpression).value);
			case LuaSyntaxKind.BooleanLiteralExpression:
				return this.setCompileTimeBooleanValue((expression as LuaBooleanLiteralExpression).value);
			case LuaSyntaxKind.NilLiteralExpression:
				return this.setCompileTimeValue(null);
			case LuaSyntaxKind.IdentifierExpression: {
				const binding = this.resolveReferenceConstBinding(getResolvedIdentifierReference(this.environment.semantics, expression as LuaIdentifierExpression));
				return !!binding && this.setCompileTimeBindingValue(binding);
			}
			case LuaSyntaxKind.MemberExpression:
			case LuaSyntaxKind.IndexExpression: {
				const value = this.resolveStaticValue(expression);
				return value !== undefined && value.kind !== 'function' && value.kind !== 'table' && this.setCompileTimeStaticConstant(value);
			}
			case LuaSyntaxKind.UnaryExpression:
				return this.evaluateCompileTimeUnaryExpression(expression as LuaUnaryExpression);
			case LuaSyntaxKind.BinaryExpression:
				return this.evaluateCompileTimeBinaryExpression(expression as LuaBinaryExpression);
			case LuaSyntaxKind.SizeOfExpression:
				return this.setCompileTimeNumberValue(integerConstant(this.program.types.resolve(this.environment.moduleId, (expression as LuaSizeOfExpression).typeRef).size));
			case LuaSyntaxKind.OffsetOfExpression: {
				const offsetOf = expression as LuaOffsetOfExpression;
				return this.setCompileTimeNumberValue(integerConstant(this.program.types.offsetOf(this.environment.moduleId, offsetOf)));
			}
			default:
				return false;
		}
	}

	private evaluateCompileTimeUnaryExpression(expression: LuaUnaryExpression): boolean {
		switch (expression.operator) {
			case LuaUnaryOperator.Negate: {
				const value = evaluateStaticNumeric(this, undefined, expression);
				return value !== undefined && this.setCompileTimeNumericValue(value);
			}
			case LuaUnaryOperator.Not:
				return this.evaluateCompileTimeExpression(expression.operand)
					&& this.setCompileTimeBooleanValue(this.compileTimeValueIsFalsey());
			case LuaUnaryOperator.Length: {
				const arrayLength = this.resolveStaticStorageArrayLength(expression.operand);
				if (arrayLength !== undefined) {
					return this.setCompileTimeNumberValue(integerConstant(arrayLength));
				}
				return this.evaluateCompileTimeExpression(expression.operand)
					&& typeof this.compileTimeValue === 'string'
					&& this.setCompileTimeNumberValue(integerConstant(this.compileTimeValue.length));
			}
			case LuaUnaryOperator.BitwiseNot: {
				const value = evaluateStaticNumeric(this, undefined, expression);
				return value !== undefined && this.setCompileTimeNumericValue(value);
			}
			default:
				return false;
		}
	}

	private evaluateCompileTimeNumber(expression: LuaExpression): number | undefined {
		const value = evaluateStaticNumeric(this, undefined, expression);
		return value?.kind === 'number' ? numberConstantValue(value.value) : undefined;
	}

	public resolveNumeric(_scope: void, expression: LuaIdentifierExpression | LuaMemberExpression | LuaIndexExpression): CompileTimeNumericValue | undefined {
		if (expression.kind === LuaSyntaxKind.IdentifierExpression) {
			const binding = this.resolveReferenceConstBinding(getResolvedIdentifierReference(this.environment.semantics, expression));
			if (binding && binding.hasConstNumberValue) return { kind: 'number', value: binding.constNumberValue };
			return binding?.constRelocValue?.kind === 'link_value' ? binding.constRelocValue : undefined;
		}
		const value = this.resolveStaticValue(expression);
		return value?.kind === 'number' || value?.kind === 'link_value' ? value : undefined;
	}

	public numericLength(_scope: void, expression: LuaExpression): number | undefined {
		const length = this.resolveStaticStorageArrayLength(expression);
		if (length !== undefined) return length;
		return this.evaluateCompileTimeExpression(expression) && typeof this.compileTimeValue === 'string'
			? this.compileTimeValue.length : undefined;
	}

	public numericSize(_scope: void, expression: LuaSizeOfExpression): number {
		return this.program.types.resolve(this.environment.moduleId, expression.typeRef).size;
	}

	public numericOffset(_scope: void, expression: LuaOffsetOfExpression): number {
		return this.program.types.offsetOf(this.environment.moduleId, expression);
	}

	public numericLinkUnary(expression: LuaUnaryExpression, operator: LuaUnaryOperator.Negate | LuaUnaryOperator.BitwiseNot,
		operand: CompileTimeLinkValue): CompileTimeLinkValue {
		return { kind: 'link_value', modulePath: operand.modulePath, expression: { kind: 'unary', operator, operand: operand.expression,
			range: this.environment.semantics.locations.range(expression.span) } };
	}

	public numericLinkBinary(expression: LuaBinaryExpression, link: CompileTimeLinkValue, other: CompileTimeNumericValue,
		linkOnLeft: boolean): CompileTimeLinkValue | undefined {
		if (other.kind === 'link_value' && other.modulePath !== link.modulePath) return;
		const operator = resolveCompileTimeNumberBinaryOperator(expression.operator);
		if (operator === undefined) return;
		const otherExpression = other.kind === 'number' ? { kind: 'number' as const, value: other.value } : other.expression;
		return { kind: 'link_value', modulePath: link.modulePath, expression: { kind: 'binary', operator,
			left: linkOnLeft ? link.expression : otherExpression, right: linkOnLeft ? otherExpression : link.expression,
			range: this.environment.semantics.locations.range(expression.span) } };
	}

	private evaluateCompileTimeNumberBinaryInto(expression: LuaBinaryExpression): boolean {
		const value = evaluateStaticNumeric(this, undefined, expression);
		return value !== undefined && this.setCompileTimeNumericValue(value);
	}

	private evaluateCompileTimeRelationalInto(expression: LuaBinaryExpression): boolean {
		const value = this.evaluateCompileTimeRelational(expression);
		return (value || value === false) && this.setCompileTimeBooleanValue(value);
	}

	private evaluateCompileTimeNumberOrStringRelational(operator: LuaBinaryOperator, left: number | string, right: number | string): boolean | undefined {
		switch (operator) {
			case LuaBinaryOperator.LessThan:
				return left < right;
			case LuaBinaryOperator.LessEqual:
				return left <= right;
			case LuaBinaryOperator.GreaterThan:
				return left > right;
			case LuaBinaryOperator.GreaterEqual:
				return left >= right;
			default:
				return;
		}
	}

	private evaluateCompileTimeBinaryExpression(expression: LuaBinaryExpression): boolean {
		switch (expression.operator) {
			case LuaBinaryOperator.And:
				return this.evaluateCompileTimeExpression(expression.left)
					&& (this.compileTimeValueIsFalsey() || this.evaluateCompileTimeExpression(expression.right));
			case LuaBinaryOperator.Or:
				return this.evaluateCompileTimeExpression(expression.left)
					&& (!this.compileTimeValueIsFalsey() || this.evaluateCompileTimeExpression(expression.right));
			case LuaBinaryOperator.Equal: {
				const equal = this.evaluateCompileTimeEquality(expression.left, expression.right);
				return (equal || equal === false) && this.setCompileTimeBooleanValue(equal);
			}
			case LuaBinaryOperator.NotEqual: {
				const equal = this.evaluateCompileTimeEquality(expression.left, expression.right);
				return (equal || equal === false) && this.setCompileTimeBooleanValue(!equal);
			}
			case LuaBinaryOperator.LessThan:
			case LuaBinaryOperator.LessEqual:
			case LuaBinaryOperator.GreaterThan:
			case LuaBinaryOperator.GreaterEqual:
				return this.evaluateCompileTimeRelationalInto(expression);
			case LuaBinaryOperator.BitwiseOr:
			case LuaBinaryOperator.BitwiseXor:
			case LuaBinaryOperator.BitwiseAnd:
			case LuaBinaryOperator.ShiftLeft:
			case LuaBinaryOperator.ShiftRight:
			case LuaBinaryOperator.ArithmeticShiftLeft:
			case LuaBinaryOperator.ArithmeticShiftRight:
			case LuaBinaryOperator.Add:
			case LuaBinaryOperator.Subtract:
			case LuaBinaryOperator.Multiply:
			case LuaBinaryOperator.Divide:
			case LuaBinaryOperator.FloorDivide:
			case LuaBinaryOperator.Modulus:
			case LuaBinaryOperator.Exponent:
				return this.evaluateCompileTimeNumberBinaryInto(expression);
			case LuaBinaryOperator.Concat:
				return this.evaluateCompileTimeConcat(expression.left, expression.right);
			default:
				return false;
		}
	}

	private evaluateCompileTimeConcat(leftExpression: LuaExpression, rightExpression: LuaExpression): boolean {
		if (!this.evaluateCompileTimeExpression(leftExpression)) return false;
		const left = this.compileTimeValue;
		const leftNumber = this.compileTimeNumberValue;
		const leftHasNumber = this.compileTimeHasNumberValue;
		let leftText: string;
		if (leftHasNumber) {
			leftText = numberConstantText(leftNumber);
		} else if (typeof left === 'string') {
			leftText = left;
		} else {
			return false;
		}
		if (!this.evaluateCompileTimeExpression(rightExpression)) return false;
		let rightText: string;
		if (this.compileTimeHasNumberValue) {
			rightText = numberConstantText(this.compileTimeNumberValue);
		} else if (typeof this.compileTimeValue === 'string') {
			rightText = this.compileTimeValue;
		} else {
			return false;
		}
		return this.setCompileTimeValue(leftText + rightText);
	}

	private evaluateCompileTimeEquality(leftExpression: LuaExpression, rightExpression: LuaExpression): boolean | undefined {
		if (!this.evaluateCompileTimeExpression(leftExpression)) return;
		const left = this.compileTimeValue;
		const leftNumber = this.compileTimeNumberValue;
		const leftHasNumber = this.compileTimeHasNumberValue;
		const leftBoolean = this.compileTimeBooleanValue;
		const leftHasBoolean = this.compileTimeHasBooleanValue;
		const leftReloc = this.compileTimeRelocValue;
		if (!this.evaluateCompileTimeExpression(rightExpression)) return;
		if (leftReloc !== null || this.compileTimeRelocValue !== null) {
			return;
		}
		if (leftHasNumber) {
			return this.compileTimeHasNumberValue && numberConstantValue(leftNumber) === numberConstantValue(this.compileTimeNumberValue);
		}
		if (typeof left === 'string') {
			return typeof this.compileTimeValue === 'string' && left === this.compileTimeValue;
		}
		if (leftHasBoolean) {
			return this.compileTimeHasBooleanValue && leftBoolean === this.compileTimeBooleanValue;
		}
		return left === this.compileTimeValue;
	}

	private evaluateCompileTimeRelational(expression: LuaBinaryExpression): boolean | undefined {
		if (!this.evaluateCompileTimeExpression(expression.left)) return;
		const left = this.compileTimeValue;
		const leftNumber = this.compileTimeNumberValue;
		const leftHasNumber = this.compileTimeHasNumberValue;
		if (!this.evaluateCompileTimeExpression(expression.right)) return;
		if (leftHasNumber && this.compileTimeHasNumberValue) {
			return this.evaluateCompileTimeNumberOrStringRelational(expression.operator, numberConstantValue(leftNumber), numberConstantValue(this.compileTimeNumberValue));
		}
		if (typeof left === 'string' && typeof this.compileTimeValue === 'string') {
			return this.evaluateCompileTimeNumberOrStringRelational(
				expression.operator,
				left,
				this.compileTimeValue,
			);
		}
	}

	// A refused statement is recorded and skipped: the image is discarded, but
	// the statements after it still get their diagnostics.
	private compileStatement(statement: LuaStatement): void {
		const previousStatementRange = this.currentStatementRange;
		const previousRange = this.currentRange;
		const scopeDepth = this.scopeStack.length;
		const loopDepth = this.loopStack.length;
		const localCount = this.localCount;
		this.currentStatementRange = this.environment.semantics.locations.range(statement.span);
		try {
			this.compileStatementKind(statement);
		} catch (error) {
			if (!(error instanceof LuaCompileError)) throw error;
			this.program.diagnostics.push(...error.diagnostics);
			while (this.scopeStack.length > scopeDepth) this.popScope(false);
			this.loopStack.length = loopDepth;
			this.localCount = localCount;
			this.resetTemps();
			this.currentRange = previousRange;
		}
		this.currentStatementRange = previousStatementRange;
	}

	private compileStatementKind(statement: LuaStatement): void {
		this.withRange(this.environment.semantics.locations.range(statement.span), () => {
			switch (statement.kind) {
				case LuaSyntaxKind.LocalAssignmentStatement: {
					this.compileLocalAssignment(statement as LuaLocalAssignmentStatement);
					const group = this.environment.bindingUses.forwardGroups.get(statement as LuaLocalAssignmentStatement);
					if (group !== undefined) this.beginForwardFunctions(group);
					return;
				}
				case LuaSyntaxKind.AssignmentStatement: {
					const forward = this.environment.bindingUses.forwardDefinitions.get(statement);
					if (forward !== undefined) this.compileForwardFunction(forward);
					else this.compileAssignment(statement as LuaAssignmentStatement);
					return;
				}
				case LuaSyntaxKind.CallStatement:
					this.compileCallStatement(statement.expression);
					return;
				case LuaSyntaxKind.ReturnStatement:
					this.compileReturn(statement.expressions);
					return;
				case LuaSyntaxKind.IfStatement:
					this.compileIf(statement as LuaIfStatement);
					return;
				case LuaSyntaxKind.WhileStatement:
					this.compileWhile(statement as LuaWhileStatement);
					return;
				case LuaSyntaxKind.RepeatStatement:
					this.compileRepeat(statement);
					return;
				case LuaSyntaxKind.ForNumericStatement:
					this.compileForNumeric(statement);
					return;
				case LuaSyntaxKind.ForGenericStatement:
					this.compileForGeneric(statement as LuaForGenericStatement);
					return;
				case LuaSyntaxKind.DoStatement:
					this.pushScope(this.environment.semantics.locations.range(statement.block.span));
					for (const cursor = statement.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
						this.compileStatement(cursor.statement);
						this.resetTemps();
					}
					this.popScope();
					return;
				case LuaSyntaxKind.HaltUntilIrqStatement:
					this.requiresFrame = true;
					this.emitABC(OpCode.HALT, 0, 0, 0);
					return;
				case LuaSyntaxKind.BreakStatement:
					this.compileBreak(statement);
					return;
				case LuaSyntaxKind.LocalFunctionStatement:
					this.compileLocalFunction(statement);
					return;
				case LuaSyntaxKind.GlobalDeclarationStatement:
					this.compileGlobalDeclaration(statement);
					return;
				case LuaSyntaxKind.GlobalFunctionStatement:
					this.compileGlobalFunction(statement);
					return;
				case LuaSyntaxKind.FunctionDeclarationStatement: {
					const forward = this.environment.bindingUses.forwardDefinitions.get(statement);
					if (forward !== undefined) this.compileForwardFunction(forward);
					else this.compileFunctionDeclaration(statement);
					return;
				}
				case LuaSyntaxKind.GotoStatement:
					this.compileGoto(statement as LuaGotoStatement);
					return;
				case LuaSyntaxKind.LabelStatement:
					this.compileLabel(statement as LuaLabelStatement);
					return;
				case LuaSyntaxKind.StructDeclarationStatement:
					return;
				case LuaSyntaxKind.BssDeclarationStatement:
					this.compileBssDeclaration(statement as LuaBssDeclarationStatement);
					return;
				case LuaSyntaxKind.DataDeclarationStatement:
					this.compileDataDeclaration(statement as LuaDataDeclarationStatement);
					return;
				case LuaSyntaxKind.RodataDeclarationStatement:
					this.compileRodataDeclaration(statement as LuaRodataDeclarationStatement);
					return;
				default:
					throw new Error(`Unsupported statement kind: ${(statement as LuaStatement).kind}`);
			}
		});
	}

	private compileBssDeclaration(statement: LuaBssDeclarationStatement): void {
		this.recordBssDeclaration(statement, getResolvedDeclaration(this.environment.semantics, statement.name));
	}

	private recordBssDeclaration(statement: LuaBssDeclarationStatement, declaration: Decl): void {
		const type = this.program.types.storage(declaration);
		this.program.recordBss(declaration.id, this.environment.moduleId, statement.name.name, type);
	}

	private compileDataDeclaration(statement: LuaDataDeclarationStatement): void {
		this.recordDataDeclaration(statement, getResolvedDeclaration(this.environment.semantics, statement.name));
	}

	private recordDataDeclaration(statement: LuaDataDeclarationStatement, declaration: Decl): void {
		const type = this.program.types.storage(declaration);
		const initializer = this.encodeStorageInitializer(type, statement.initializer, '.data');
		this.program.recordData(declaration.id, this.environment.moduleId, statement.name.name, type, initializer);
	}

	private compileRodataDeclaration(statement: LuaRodataDeclarationStatement): void {
		this.recordRodataDeclaration(statement, getResolvedDeclaration(this.environment.semantics, statement.name));
	}

	private recordRodataDeclaration(statement: LuaRodataDeclarationStatement, declaration: Decl): void {
		const type = this.program.types.storage(declaration);
		this.program.recordRodata(declaration.id, this.environment.moduleId, statement.name.name, type, this.encodeStorageInitializer(type, statement.initializer, '.rodata'));
	}

	private encodeStorageInitializer(type: StructResolvedType, expression: LuaExpression, sectionName: '.data' | '.rodata'): StaticStorageInitializer {
		const bytes = new Uint8Array(type.size);
		const storageRelocs: InitializerReloc[] = [];
		const out = new DataView(bytes.buffer);
		visitStaticStorageShape(this.frontend.snapshot.getFileData(this.environment.moduleId)!, type, expression, sectionName,
			(byteOffset, scalar, initializer) => this.writeStorageScalar(out, storageRelocs, byteOffset, scalar, initializer, sectionName));
		return { bytes, storageRelocs };
	}

	private writeStorageScalar(out: DataView, storageRelocs: InitializerReloc[], byteOffset: number, type: StructResolvedType, expression: LuaExpression, sectionName: '.data' | '.rodata'): void {
		const access = type.access!;
		if (access.kind === 'const_pool') {
			if (sectionName !== '.rodata') {
				throw this.refuse('static-initializer', 'Static string fields are only valid in .rodata storage.', expression);
			}
			if (!this.evaluateCompileTimeExpression(expression) || typeof this.compileTimeValue !== 'string') {
				throw this.refuse('static-initializer', '.rodata string initializer must be a compile-time string.', expression);
			}
			const constIndex = this.program.constIndex(this.compileTimeValue);
			out.setUint32(byteOffset, constIndex, true);
			storageRelocs.push({ kind: 'string', byteOffset, constIndex });
			return;
		}
		const numeric = evaluateStaticNumeric(this, undefined, expression);
		if (numeric?.kind !== 'number' && (access.memoryKind === MemoryAccessKind.Word || access.memoryKind === MemoryAccessKind.U32LE)) {
			if (numeric?.kind === 'link_value') {
				storageRelocs.push({ kind: 'word', section: sectionName, byteOffset, modulePath: numeric.modulePath, expression: numeric.expression,
					range: this.environment.semantics.locations.range(expression.span) });
				return;
			}
			const target = expression.kind === LuaSyntaxKind.IdentifierExpression
				? storageAddress(getResolvedIdentifierReference(this.environment.semantics, expression)) ?? this.resolveStaticValue(expression)
				: this.resolveStaticValue(expression);
			if (target?.kind === 'rodata_addr' || target?.kind === 'bss_addr' || target?.kind === 'data_addr') {
				storageRelocs.push({ kind: 'address', section: sectionName, byteOffset, target });
				return;
			}
		}
		if (numeric?.kind !== 'number') throw this.refuse('static-initializer', `${sectionName} primitive initializer must be a compile-time number.`, expression);
		const value = numberConstantValue(numeric.value);
		switch (access.memoryKind) {
			case MemoryAccessKind.F32LE:
				if (numeric.value.kind === 'float') out.setUint32(byteOffset, numeric.value.word, true);
				else out.setFloat32(byteOffset, value, true);
				return;
			case MemoryAccessKind.F64LE:
				out.setFloat64(byteOffset, value, true); return;
		}
		if (!Number.isInteger(value)) {
			throw this.refuse('static-initializer', `${sectionName} primitive initializer must be a compile-time integer.`, expression);
		}
		switch (access.memoryKind) {
			case MemoryAccessKind.U8:
			case MemoryAccessKind.I8:
				out.setUint8(byteOffset, value);
				return;
			case MemoryAccessKind.U16LE:
			case MemoryAccessKind.I16LE:
				out.setUint16(byteOffset, value, true);
				return;
			case MemoryAccessKind.U32LE:
			case MemoryAccessKind.Word:
				out.setUint32(byteOffset, value, true);
				return;
			default:
				throw this.refuse('static-initializer', `${sectionName} does not support '${type.name}' initializers.`, expression);
		}
	}

	private compileLocalAssignment(statement: LuaLocalAssignmentStatement): void {
		const tempsBase = this.tempTop;
		const names = statement.names;
		const attributes = statement.attributes;
		this.refuseExtern(statement);
		const pointerTypeRefs = statement.pointerTypeRefs;
		const values = statement.values;
		if (isRecursiveConstClosureDeclaration(statement)) {
			const decl = getResolvedDeclaration(this.environment.semantics, names[0]);
			const name = decl.name;
			const target = this.declareLocalFromDecl(decl, this.environment.semantics.locations.range(names[0].span));
			const binding = this.localBindings.get(decl.id) as LocalBinding;
			const expression = values[0] as LuaFunctionExpression;
			const range = this.environment.semantics.locations.range(expression.span);
			this.withRange(range, () => {
				const protoId = this.program.functionProtoId(this.protoId, range, `local:${name}`);
				const recursive = this.beginRecursiveConstantFunction(binding, expression, protoId);
				const protoIndex = compileFunctionExpression(this.program, expression, this, protoId, name, this.environment.moduleId, this.environment.semantics, this.frontend);
				this.finishConstantFunction(binding, protoIndex, protoId, recursive);
				this.emitABx(OpCode.CLOSURE, target, protoIndex);
				binding.constClosureProtoIndex = protoIndex;
			});
			this.tempTop = Math.max(this.tempTop, tempsBase);
			return;
		}
		if (this.compileRomTableLocal(statement)) return;
		const state = this.resetInitializerScratch(names.length);
		if (values.length > 0) {
			const lastIndex = values.length - 1;
			for (let i = 0; i < lastIndex; i += 1) {
				// Folded initializers still occupy result positions. Later RHS
				// temporaries must not overlap an earlier local's publication slot.
				this.reserveTempRange(this.localCount, Math.min(i, names.length));
				const expr = values[i];
				if (i < names.length && attributes[i] === 'const') {
					const runtimeModule = this.requiredRuntimeModule(expr);
					if (runtimeModule !== undefined) {
						state.flags[i] |= INIT_HAS_RUNTIME_MODULE;
						state.runtimeModules[i] = runtimeModule;
					}
				}
				if (this.evaluateCompileTimeExpression(expr)) {
					if (i < names.length) {
						this.recordCompileTimeInitializer(state, i);
					}
					continue;
				}
				const reg = this.allocTemp();
				const name = i < names.length
					? getResolvedDeclaration(this.environment.semantics, names[i]).name
					: '';
				const namedFunction = expr.kind === LuaSyntaxKind.FunctionExpression && i < names.length;
				const hint = namedFunction
					? `local:${name}`
					: null;
				const closureProtoIndex = this.compileExpressionWithClosureProto(
					expr,
					reg,
					1,
					hint,
					namedFunction ? name : null,
				);
				if (i < names.length) {
					state.flags[i] |= INIT_HAS_VALUE_REG;
					state.valueRegs[i] = reg;
					if (closureProtoIndex !== null) {
						state.closureProtoIndices[i] = closureProtoIndex;
						if (attributes[i] === 'const') state.flags[i] |= INIT_HAS_CLOSURE_PROTO;
					}
				}
			}
			this.reserveTempRange(this.localCount, Math.min(lastIndex, names.length));
			const lastExpr = values[lastIndex];
			const remaining = names.length - lastIndex;
			const wantsMulti = remaining > 1 && this.isMultiReturnExpression(lastExpr);
			const lastHasName = lastIndex < names.length;
			if (lastHasName && attributes[lastIndex] === 'const' && !wantsMulti) {
				const runtimeModule = this.requiredRuntimeModule(lastExpr);
				if (runtimeModule !== undefined) {
					state.flags[lastIndex] |= INIT_HAS_RUNTIME_MODULE;
					state.runtimeModules[lastIndex] = runtimeModule;
				}
			}
			if (this.evaluateCompileTimeExpression(lastExpr) && !wantsMulti) {
				if (lastHasName) {
					this.recordCompileTimeInitializer(state, lastIndex);
				}
			} else {
				const lastReg = this.allocTemp();
				const lastName = lastHasName
					? getResolvedDeclaration(this.environment.semantics, names[lastIndex]).name
					: '';
				const resultCount = wantsMulti ? remaining : 1;
				const lastIsNamedFunction = lastExpr.kind === LuaSyntaxKind.FunctionExpression && lastHasName;
				const lastHint = lastIsNamedFunction
					? `local:${lastName}`
					: null;
				const closureProtoIndex = this.compileExpressionWithClosureProto(
					lastExpr,
					lastReg,
					resultCount,
					lastHint,
					lastIsNamedFunction ? lastName : null,
				);
				if (lastHasName) {
					state.flags[lastIndex] |= INIT_HAS_VALUE_REG;
					state.valueRegs[lastIndex] = lastReg;
					if (closureProtoIndex !== null) {
						state.closureProtoIndices[lastIndex] = closureProtoIndex;
						if (attributes[lastIndex] === 'const') state.flags[lastIndex] |= INIT_HAS_CLOSURE_PROTO;
					}
				}
				if (wantsMulti) {
					this.reserveTempRange(lastReg, remaining);
					for (let i = 1; i < remaining && lastIndex + i < names.length; i += 1) {
						state.flags[lastIndex + i] |= INIT_HAS_VALUE_REG;
						state.valueRegs[lastIndex + i] = lastReg + i;
					}
				}
			}
		}
		let firstMissing = -1;
		let closing: LocalBinding | null = null;
		for (let i = 0; i < names.length; i += 1) {
			const decl = getResolvedDeclaration(this.environment.semantics, names[i]);
			const attribute = attributes[i];
			const flags = state.flags[i];
			const hasInitializerValue = flags & INIT_HAS_VALUE;
			let initializerClosureProtoIndex: number | null = null;
			let initializerRuntimeModule: ModuleCompileInfo | null = null;
			if (attribute === 'const') {
				if (flags & INIT_HAS_CLOSURE_PROTO) {
					initializerClosureProtoIndex = state.closureProtoIndices[i];
				}
				if (flags & INIT_HAS_RUNTIME_MODULE) {
					initializerRuntimeModule = state.runtimeModules[i];
				}
			}
			let constValue: ProgramConstant | null = null;
			let initializerNumberValue: NumberConstant = null;
			let initializerHasNumberValue = false;
			let initializerBooleanValue = false;
			let initializerHasBooleanValue = false;
			let initializerRelocValue: RelocatableStaticValue | null = null;
			if (hasInitializerValue) {
				constValue = state.values[i];
				initializerNumberValue = state.numberValues[i];
				initializerHasNumberValue = !!(flags & INIT_HAS_NUMBER);
				initializerBooleanValue = state.booleanValues[i];
				initializerHasBooleanValue = !!(flags & INIT_HAS_BOOLEAN);
				initializerRelocValue = state.relocValues[i];
			}
			const fixed = attribute === 'const' || (this.program.optLevel >= 2 && attribute === null
				&& !(this.environment.bindingUses.effects.get(decl.id) & BindingEffect.Written));
			const target = this.declareLocal(
				decl.id,
				decl.name,
				this.environment.semantics.locations.range(names[i].span),
				this.environment.semantics.locations.position(decl.visibleFrom.unit, decl.visibleFrom.offset + 1),
				undefined,
				attribute === null ? 'local' : 'const',
				constValue,
				!!hasInitializerValue && fixed,
				initializerClosureProtoIndex,
				initializerRuntimeModule,
				initializerNumberValue,
				initializerHasNumberValue,
				initializerBooleanValue,
				initializerHasBooleanValue,
				fixed ? initializerRelocValue : null,
			);
			const declared = this.localBindings.get(decl.id) as LocalBinding;
			if (attribute === 'close') closing = declared;
			else if (i < values.length && (flags & INIT_HAS_VALUE_REG)) {
				const value = values[i];
				if (value.kind === LuaSyntaxKind.FunctionExpression) {
					const protoIndex = state.closureProtoIndices[i];
					this.finishConstantFunction(declared, protoIndex, this.program.protoIds[protoIndex], false);
				} else {
					this.foldConstantLocal(declared, value);
					// Luau's single-local rule. Share a read only when neither
					// declaration can change, including through a nested writer.
					if (fixed && names.length === 1 && values.length === 1 && value.kind === LuaSyntaxKind.IdentifierExpression
						&& this.program.optLevel >= 2) {
						const ref = getResolvedIdentifierReference(this.environment.semantics, value);
						const symbol = ref.id;
						const source = symbol === null ? undefined : this.localBindings.get(symbol);
						if (source && !(this.environment.bindingUses.effects.get(source.symbolHandle) & BindingEffect.Written)) {
							declared.readReg = source.readReg;
						}
					}
				}
			}
			const pointerTypeRef = pointerTypeRefs[i];
			if (pointerTypeRef) {
				(this.localBindings.get(decl.id) as LocalBinding).structView = {
					type: this.program.types.resolve(this.environment.moduleId, pointerTypeRef),
				};
			}
			if (hasInitializerValue) {
				if (initializerRelocValue !== null) {
					this.emitLoadStaticConstant(target, initializerRelocValue);
				} else {
					this.emitLoadConst(target, state.values[i]);
				}
				continue;
			}
			if (flags & INIT_HAS_VALUE_REG) {
				const valueReg = state.valueRegs[i];
				if (valueReg !== target) {
					this.emitABC(OpCode.MOV, target, valueReg, 0);
				}
			} else if (firstMissing === -1) {
				firstMissing = target;
			}
		}
		// Result adjustment initializes the missing suffix of this declaration.
		if (firstMissing !== -1) this.emitLoadNil(firstMissing, this.localCount - firstMissing);
		// lparser.c checktoclose: the variable is marked once all values are in place.
		if (closing !== null) {
			this.requiresFrame = true;
			this.emitABC(OpCode.TBC, closing.reg, 0, 0);
			closing.closes = true;
			closing.scope.closingSlot = closing.reg;
			closing.scope.firstCapture = Math.min(closing.scope.firstCapture, closing.reg);
		}
		this.tempTop = Math.max(this.tempTop, tempsBase);
	}

	private compileAssignment(statement: LuaAssignmentStatement): void {
		const targets = this.compileAssignmentTargets(statement.left);
		const compound = statement.operator !== LuaAssignmentOperator.Assign;
		if (compound) {
			for (let index = 0; index < targets.length; index += 1) {
				const target = targets[index];
				if (target.kind === 'cop0' && target.register === COP0_EXEC) {
					throw this.refuse('cop0', 'cop0.exec does not support compound assignment.', statement.left[index]);
				}
			}
		}
		if (targets.length === 1 && statement.right.length === 1) {
			const target = targets[0];
			const value = statement.right[0];
			if (value.kind !== LuaSyntaxKind.FunctionExpression) {
				if (compound) {
					this.applyCompoundAssignment(target, statement.operator, this.compileRKOperand(value, OperandUse.Immediate));
				} else if (target.kind === 'local' && canWriteLocalDirectly(value)) {
					this.compileExpression(value, target.reg);
				} else {
					const operand = target.kind === 'table' || target.kind === 'upvalue' ? this.compileRKOperand(value, OperandUse.Immediate)
						: this.compileExpression(value, OperandUse.Immediate);
					this.assignTarget(target, operand);
				}
				return;
			}
		}
		const targetPaths: Array<string[] | null> = new Array(statement.left.length);
		for (let index = 0; index < statement.left.length; index += 1) {
			targetPaths[index] = extractAssignmentPath(statement.left[index] as LuaAssignableExpression);
		}
		const values = this.compileAssignmentValues(statement.right, targets.length, targetPaths);
		for (let i = 0; i < targets.length; i += 1) {
			const target = targets[i];
			const valueReg = values[i] ?? this.emitNilTemp();
			if (compound) {
				this.applyCompoundAssignment(target, statement.operator, valueReg);
				continue;
			}
			this.assignTarget(target, valueReg);
		}
	}

	private compileAssignmentTargets(expressions: ReadonlyArray<LuaExpression>): AssignmentTarget[] {
		const targets: AssignmentTarget[] = [];
		// Earlier stores in a parallel assignment can overwrite a later base or key.
		const use = expressions.length === 1 ? OperandUse.AcrossExpression : OperandUse.AcrossAssignment;
		for (let i = 0; i < expressions.length; i += 1) {
			const expr = expressions[i] as LuaAssignableExpression;
			if (expr.kind === LuaSyntaxKind.MemberExpression) {
				const cop0Register = this.resolveCop0Register(expr as LuaMemberExpression);
				if (cop0Register) {
					if (cop0Register !== COP0_STATUS && cop0Register !== COP0_EPC && cop0Register !== COP0_EXEC) {
						throw this.refuse('cop0', `cop0.${(expr as LuaMemberExpression).member.name} is read-only.`, expr);
					}
					targets.push({ kind: 'cop0', register: cop0Register });
					continue;
				}
			}
			if (
				expr.kind === LuaSyntaxKind.MemberExpression ||
				expr.kind === LuaSyntaxKind.IndexExpression ||
				(expr.kind === LuaSyntaxKind.UnaryExpression && (expr as LuaUnaryExpression).operator === LuaUnaryOperator.Dereference)
			) {
				const structAddress = this.resolveStructAddress(expr);
				if (structAddress) {
					if (structAddress.readOnly) {
						throw this.refuse('storage-assignment', 'Cannot assign to .rodata storage.', expr);
					}
					if (!structAddress.type.access) {
						throw this.refuse('struct-assignment', `Whole-struct assignment is not supported for '${structAddress.type.name}'; assign scalar fields directly.`, expr);
					}
					if (structAddress.type.access.kind === 'const_pool') {
						throw this.refuse('storage-assignment', 'Static string references are immutable.', expr);
					}
					targets.push({
						kind: 'memory',
						accessKind: structAddress.type.access.memoryKind,
						addrReg: structAddress.baseReg,
						addrOffsetBytes: structAddress.byteOffset,
					});
					continue;
				}
				if (expr.kind === LuaSyntaxKind.UnaryExpression) {
					throw this.refuse('struct-type', 'Pointer dereference assignment requires a typed pointer.', expr);
				}
			}
			const targetPreparation = classifyAssignmentTargetPreparation(this.environment.semantics, expr);
			if (targetPreparation.kind === 'identifier') {
				const identifier = expr as LuaIdentifierExpression;
				const reference = getResolvedIdentifierReference(this.environment.semantics, identifier);
				const name = reference.name;
				const lexical = this.resolveLexicalStore(reference, identifier);
				if (lexical !== null) {
					targets.push(lexical);
					continue;
				}
				this.assertGlobalStore(reference, identifier);
				targets.push({ kind: 'global', operand: this.program.resolveGlobalOperand(name) });
				continue;
			}
			if (targetPreparation.kind === 'member') {
				const member = expr as LuaMemberExpression;
				const baseReg = this.compileExpression(targetPreparation.base, use);
				const keyConst = this.program.constIndex(member.member.name);
				targets.push({ kind: 'table', tableReg: baseReg, keyConst });
				continue;
			}
			if (targetPreparation.kind === 'memory') {
				targets.push(this.compileMemoryTarget(targetPreparation, use));
				continue;
			}
			if (targetPreparation.kind === 'index') {
				const baseReg = this.compileExpression(targetPreparation.base, use);
				const keyConst = this.getConstIndex(targetPreparation.index);
				if (keyConst !== undefined) {
					targets.push({ kind: 'table', tableReg: baseReg, keyConst });
					continue;
				}
				const keyReg = this.compileExpression(targetPreparation.index, use);
				targets.push({ kind: 'table', tableReg: baseReg, keyReg });
				continue;
			}
			throw new Error(`Unsupported assignment target: ${expr.kind}`);
		}
		return targets;
	}

	private compileAssignmentValues(
		expressions: ReadonlyArray<LuaExpression>,
		targetCount: number,
		targetPaths: ReadonlyArray<ReadonlyArray<string> | null>,
		closureProtoIndices: Array<number | null> | null = null,
	): number[] {
		const values: number[] = [];
		if (expressions.length === 0) {
			return values;
		}
		const lastIndex = expressions.length - 1;
		for (let i = 0; i < lastIndex; i += 1) {
			const expr = expressions[i];
			const path = targetPaths[i];
			let hint: string | null = null;
			let displayName: string | null = null;
			if (expr.kind === LuaSyntaxKind.FunctionExpression && path) {
				hint = buildAssignmentHint(path);
				displayName = buildNamePath(path);
			}
			const reg = this.allocTemp();
			if (closureProtoIndices !== null) closureProtoIndices[i] = this.compileExpressionWithClosureProto(expr, reg, 1, hint, displayName);
			else this.compileExpression(expr, reg, 1, hint, displayName);
			values.push(reg);
		}
		const remaining = targetCount - lastIndex;
		const lastExpr = expressions[lastIndex];
		const baseReg = this.allocTemp();
		const wantsMulti = remaining > 1 && this.isMultiReturnExpression(lastExpr);
		const resultCount = wantsMulti ? remaining : 1;
		const lastPath = targetPaths[lastIndex];
		let lastHint: string | null = null;
		let lastDisplayName: string | null = null;
		if (lastExpr.kind === LuaSyntaxKind.FunctionExpression && lastPath) {
			lastHint = buildAssignmentHint(lastPath);
			lastDisplayName = buildNamePath(lastPath);
		}
		if (closureProtoIndices !== null) {
			closureProtoIndices[lastIndex] = this.compileExpressionWithClosureProto(lastExpr, baseReg, resultCount, lastHint, lastDisplayName);
		} else {
			this.compileExpression(lastExpr, baseReg, resultCount, lastHint, lastDisplayName);
		}
		values.push(baseReg);
		if (wantsMulti) {
			this.reserveTempRange(baseReg, remaining);
			for (let i = 1; i < remaining; i += 1) {
				values.push(baseReg + i);
			}
		}
		return values;
	}

	private assignTarget(target: AssignmentTarget, valueReg: number): void {
		switch (target.kind) {
			case 'local':
				this.emitABC(OpCode.MOV, target.reg, valueReg, 0);
				return;
			case 'upvalue':
				// A constant is stored directly (lj_parse.c bcemit_store: USETS, USETN, USETP).
				if (valueReg < 0) this.emitABC(OpCode.SETUP, 0, target.upvalue, valueReg, RK_C);
				else this.emitABC(OpCode.SETUP, valueReg, target.upvalue, 0);
				return;
			case 'global':
				this.emitABx(OpCode.SETGL, valueReg, target.operand);
				return;
			case 'table': {
				if (target.keyConst !== undefined) {
					this.emitTableSetConst(target.tableReg, target.keyConst, valueReg);
					return;
				}
				this.emitABC(OpCode.SETT, target.tableReg, target.keyReg, valueReg, RK_B | RK_C);
				return;
			}
			case 'cop0':
				this.emitABC(OpCode.MTC0, valueReg, target.register, 0);
				return;
			case 'memory':
				this.emitMemoryStore(target.accessKind, target.addrConst, target.addrReg, target.addrOffsetBytes, valueReg);
				return;
			default:
				throw new Error('Unsupported assignment target kind.');
		}
	}

	private applyCompoundAssignment(
		target: AssignmentTarget,
		operator: LuaAssignmentOperator,
		valueReg: number,
	): void {
		const op = opForAssignment(operator);
		if (target.kind === 'local') {
			this.emitABC(op, target.reg, target.reg, valueReg, RK_B | RK_C);
			return;
		}
		const temp = this.allocTemp();
		switch (target.kind) {
			case 'upvalue':
				this.emitABC(OpCode.GETUP, temp, target.upvalue, 0);
				this.emitABC(op, temp, temp, valueReg, RK_B | RK_C);
				this.emitABC(OpCode.SETUP, temp, target.upvalue, 0);
				return;
			case 'global': {
				this.emitABx(OpCode.GETGL, temp, target.operand);
				this.emitABC(op, temp, temp, valueReg, RK_B | RK_C);
				this.emitABx(OpCode.SETGL, temp, target.operand);
				return;
			}
			case 'table': {
				if (target.keyConst !== undefined) {
					this.emitTableGetConst(temp, target.tableReg, target.keyConst);
				} else {
					this.emitABC(OpCode.GETT, temp, target.tableReg, target.keyReg, RK_C);
				}
				this.emitABC(op, temp, temp, valueReg, RK_B | RK_C);
				if (target.keyConst !== undefined) {
					this.emitTableSetConst(target.tableReg, target.keyConst, temp);
					return;
				}
				this.emitABC(OpCode.SETT, target.tableReg, target.keyReg, temp, RK_B | RK_C);
				return;
			}
			case 'cop0':
				this.emitABC(OpCode.MFC0, temp, target.register, 0);
				this.emitABC(op, temp, temp, valueReg, RK_B | RK_C);
				this.emitABC(OpCode.MTC0, temp, target.register, 0);
				return;
			case 'memory':
				this.emitMemoryLoad(temp, target.accessKind, target.addrConst, target.addrReg, target.addrOffsetBytes);
				this.emitABC(op, temp, temp, valueReg, RK_B | RK_C);
				this.emitMemoryStore(target.accessKind, target.addrConst, target.addrReg, target.addrOffsetBytes, temp);
				return;
			default:
				throw new Error('Unsupported compound assignment target.');
		}
	}

	private compileCallStatement(expression: LuaCallExpression): void {
		if (this.compileBlua32TraceStatement(expression)) {
			return;
		}
		const required = this.resolveRequiredModule(expression);
		if (required !== undefined) {
			this.compileRequireStatement(required);
			return;
		}
		const reg = this.allocTemp();
		this.compileCallExpression(expression, reg, encodeFixedValueCount(0));
	}

	private compileBlua32TraceStatement(expression: LuaCallExpression): boolean {
		if (expression.method !== null
			|| expression.callee.kind !== LuaSyntaxKind.MemberExpression) {
			return false;
		}
		const callee = expression.callee as LuaMemberExpression;
		if (!this.isBlua32Intrinsic(callee.base)) {
			return false;
		}
		if (callee.member.name !== 'trace' && callee.member.name !== 'trace_sink') {
			return false;
		}
		const trace = callee.member.name === 'trace';
		const expectedMinimum = trace ? 2 : 3;
		if (expression.arguments.length < expectedMinimum
			|| (!trace && expression.arguments.length !== expectedMinimum)) {
			throw this.refuse('intrinsic', trace
				? 'blua32.trace expects a subject, channel and optional record values.'
				: 'blua32.trace_sink expects a subject, channel and sink.', expression);
		}
		const channelExpression = expression.arguments[1];
		if (channelExpression.kind !== LuaSyntaxKind.StringLiteralExpression) {
			throw this.refuse('intrinsic', `${callee.member.name} channel must be a string literal.`, channelExpression);
		}
		const channel = (channelExpression as LuaStringLiteralExpression).value;
		const selection = this.program.traceStatements;
		if (selection === 'erase' || (selection !== 'emit' && !this.program.traceChannels!.has(channel))) {
			return true;
		}
		const sinkField = this.program.constIndex(traceSinkFieldName(channel));
		if (!trace) {
			const subject = this.allocTemp();
			this.compileExpression(expression.arguments[0], subject, 1);
			const sink = this.allocTemp();
			this.compileExpression(expression.arguments[2], sink, 1);
			this.emitTableSetConst(subject, sinkField, sink);
			return true;
		}

		const payloadCount = expression.arguments.length - 2;
		const callBase = this.allocTempBlock(payloadCount + 2);
		this.compileExpression(expression.arguments[0], callBase, 1);
		this.emitTableGetConst(callBase, callBase, sinkField);
		const skip = this.emitJumpPlaceholder(OpCode.JMPIFNOT, callBase);
		const recordField = this.program.constIndex('record');
		this.emitSelf(callBase, callBase, recordField);
		const argBase = callBase + 2;
		for (let index = 0; index < payloadCount; index += 1) {
			const argument = this.allocTemp();
			this.compileExpression(expression.arguments[index + 2], argument, 1);
			const destination = argBase + index;
			if (argument !== destination) {
				this.emitABC(OpCode.MOV, destination, argument, 0);
			}
		}
		this.emitABC(OpCode.CALL, callBase, encodeFixedValueCount(payloadCount + 1), encodeFixedValueCount(0));
		this.patchJump(skip, this.code.length);
		return true;
	}

	private compileReturn(expressions: ReadonlyArray<LuaExpression>): void {
		if (this.inline) {
			this.compileInlineReturn(this.inline, expressions);
			return;
		}
		if (expressions.length !== 1) this.scalarReturns = false;
		if (expressions.length === 0) {
			this.emitABC(OpCode.RET, 0, encodeFixedValueCount(0), 0);
			return;
		}
		if (expressions.length === 1) {
			const value = expressions[0];
			const publish = value === this.environment.moduleCompileInfo?.returnExpression;
			const open = !publish && this.isMultiReturnExpression(value);
			if (open) this.scalarReturns = false;
			// lj_parse.c parse_return: only the call itself (VCALL) can
			// become CALLT, never a call produced by an inlined expression.
			// Lua 5.5 retstat excludes a scope with a pending close method.
			let base: number;
			if (!publish && value.kind === LuaSyntaxKind.CallExpression && isMultiReturnExpression(value)
				&& !this.scopeStack.some(scope => scope.closingSlot !== undefined)) {
				base = this.allocTemp();
				const previous = this.currentRange;
				this.currentRange = this.environment.semantics.locations.range(value.span);
				const call = this.compileCallExpression(value, base, open ? 0 : encodeFixedValueCount(1));
				this.currentRange = previous;
				if (call) {
					call.op = OpCode.CALLT;
					call.c = 0;
					call.mayCallBuiltin = this.resolveCallProtoIndex(value) === null;
					return;
				}
			} else {
				base = this.compileExpression(value, open ? this.allocTemp() : OperandUse.Immediate, open ? 0 : 1);
			}
			if (publish) this.emitModuleExportStore(this.environment.moduleCompileInfo!.rootSlot, base);
			this.emitABC(OpCode.RET, base, open ? 0 : encodeFixedValueCount(1), 0);
			if (open) this.code[this.code.length - 1].fixed = 0;
			return;
		}
		const base = this.allocTemp();
		const lastIndex = expressions.length - 1;
		const lastWantsMulti = this.isMultiReturnExpression(expressions[lastIndex]);
		this.reserveTempRange(base, expressions.length);
		const fixedCount = lastWantsMulti ? lastIndex : expressions.length;
		for (let i = 0; i < fixedCount; i += 1) {
			this.compileExpression(expressions[i], base + i, 1);
		}
		if (lastWantsMulti) {
			this.compileExpression(expressions[lastIndex], base + lastIndex, 0);
			this.emitABC(OpCode.RET, base, 0, 0);
			this.code[this.code.length - 1].fixed = lastIndex;
			return;
		}
		this.emitABC(OpCode.RET, base, encodeFixedValueCount(expressions.length), 0);
	}

	private compileIf(statement: LuaIfStatement): void {
		const endJumps: number[] = [];
		for (let i = 0; i < statement.clauses.length; i += 1) {
			const clause = statement.clauses[i];
			if (clause.condition) {
				const jumpsToNext: number[] = [];
				this.compileConditionJumps(clause.condition, false, jumpsToNext);
				this.pushScope(this.environment.semantics.locations.range(clause.block.span));
				for (const cursor = clause.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
					this.compileStatement(cursor.statement);
					this.resetTemps();
				}
				this.popScope();
				endJumps.push(this.emitJumpPlaceholder());
				for (let j = 0; j < jumpsToNext.length; j += 1) {
					this.patchJump(jumpsToNext[j], this.code.length);
				}
				continue;
			}
			this.pushScope(this.environment.semantics.locations.range(clause.block.span));
			for (const cursor = clause.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
				this.compileStatement(cursor.statement);
				this.resetTemps();
			}
			this.popScope();
			break;
		}
		for (let i = 0; i < endJumps.length; i += 1) {
			this.patchJump(endJumps[i], this.code.length);
		}
	}

	private compileWhile(statement: LuaWhileStatement): void {
		const loopStart = this.code.length;
		const jumpsOut: number[] = [];
		this.compileConditionJumps(statement.condition, false, jumpsOut);
		const ctx: LoopContext = { breakJumps: [], exitTop: this.localCount };
		this.loopStack.push(ctx);
		this.pushScope(this.environment.semantics.locations.range(statement.block.span));
		for (const cursor = statement.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		const body = this.popScope(false);
		this.loopStack.pop();
		this.emitAsBx(body.firstCapture === Infinity ? OpCode.JMP : OpCode.UCLO, body.firstCapture === Infinity ? 0 : body.firstCapture, loopStart - (this.code.length + 1));
		for (let i = 0; i < jumpsOut.length; i += 1) {
			this.patchJump(jumpsOut[i], this.code.length);
		}
		for (let i = 0; i < ctx.breakJumps.length; i += 1) {
			this.patchScopedJump(ctx.breakJumps[i], this.code.length, ctx.exitTop);
		}
	}

	private compileRepeat(statement: LuaRepeatStatement): void {
		const loopStart = this.code.length;
		const ctx: LoopContext = { breakJumps: [], exitTop: this.localCount };
		this.loopStack.push(ctx);
		this.pushScope(this.environment.semantics.locations.range(statement.span));
		for (const cursor = statement.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		const repeatJumps: number[] = [];
		this.compileConditionJumps(statement.condition, false, repeatJumps);
		const scope = this.popScope();
		this.loopStack.pop();
		let repeatTarget = loopStart;
		if (scope.firstCapture !== Infinity && repeatJumps.length !== 0) {
			const done = this.emitJumpPlaceholder();
			repeatTarget = this.code.length;
			this.emitAsBx(OpCode.UCLO, scope.firstCapture, loopStart - (this.code.length + 1));
			this.patchJump(done, this.code.length);
		}
		for (const jump of repeatJumps) this.patchJump(jump, repeatTarget);
		for (let i = 0; i < ctx.breakJumps.length; i += 1) {
			this.patchScopedJump(ctx.breakJumps[i], this.code.length, ctx.exitTop);
		}
	}

	private compileForNumeric(statement: LuaForNumericStatement): void {
		const exitTop = this.localCount;
		const bodyRange = this.environment.semantics.locations.range(statement.block.span);
		this.pushScope(bodyRange);
		const loopDecl = getResolvedDeclaration(this.environment.semantics, statement.variable);
		const definition = this.environment.semantics.locations.range(statement.variable.span);
		const base = this.declareLocalFromDecl(loopDecl, definition);
		const limit = this.allocLocal(this.currentRange!), step = this.allocLocal(this.currentRange!);
		this.compileExpression(statement.start, base, 1);
		this.compileExpression(statement.limit, limit, 1);
		if (statement.step) this.compileExpression(statement.step, step, 1);
		else this.emitLoadConst(step, integerConstant(1));
		const prepare = this.emitJumpPlaceholder(OpCode.FORPREP, base);
		const body = this.code.length;
		const ctx: LoopContext = { breakJumps: [], exitTop };
		this.loopStack.push(ctx);
		for (const cursor = statement.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		this.popScope();
		this.loopStack.pop();
		this.emitAsBx(OpCode.FORLOOP, base, body - (this.code.length + 1));
		this.patchJump(prepare, this.code.length);
		for (let i = 0; i < ctx.breakJumps.length; i += 1) {
			this.patchScopedJump(ctx.breakJumps[i], this.code.length, ctx.exitTop);
		}
	}

	private compileForGeneric(statement: LuaForGenericStatement): void {
		const exitTop = this.localCount;
		const bodyRange = this.environment.semantics.locations.range(statement.block.span);
		this.pushScope(bodyRange);
		// Lua 5.5 forlist: the explist adjusts to the iterator, state, initial
		// control and closing value, in that order from the base.
		const base = this.localCount;
		const iterators = statement.iterators;
		const lastIndex = iterators.length - 1;
		this.tempTop = base;
		for (let i = 0; i < lastIndex; i += 1) {
			const value = this.allocTemp();
			this.compileExpression(iterators[i], value, 1);
			this.tempTop = value + 1;
		}
		const last = this.allocTemp();
		const lastCount = lastIndex < 4 && this.isMultiReturnExpression(iterators[lastIndex]) ? 4 - lastIndex : 1;
		this.compileExpression(iterators[lastIndex], last, lastCount);
		if (lastIndex + lastCount < 4) this.emitLoadNil(base + lastIndex + lastCount, 4 - lastIndex - lastCount);
		this.allocLocal(this.currentRange!);
		this.allocLocal(this.currentRange!);
		const closing = this.allocLocal(this.currentRange!);
		const fourth = iterators[3];
		if (lastIndex + lastCount >= 4 && fourth?.kind !== LuaSyntaxKind.NilLiteralExpression
			&& !(fourth?.kind === LuaSyntaxKind.BooleanLiteralExpression && !fourth.value)) {
			const scope = this.scopeStack[this.scopeStack.length - 1];
			scope.firstCapture = scope.closingSlot = closing;
			this.closesForValue = true;
		}
		this.resetTemps();
		this.pushScope(bodyRange);
		// The first variable is the control (read-only in Lua 5.5).
		const variables = statement.variables;
		const control = this.declareLocalFromDecl(getResolvedDeclaration(this.environment.semantics, variables[0]),
			this.environment.semantics.locations.range(variables[0].span));
		for (let i = 1; i < variables.length; i += 1) {
			this.declareLocalFromDecl(getResolvedDeclaration(this.environment.semantics, variables[i]), this.environment.semantics.locations.range(variables[i].span));
		}
		this.growFrame(control + Math.max(3, variables.length), null);
		const prepare = this.emitJumpPlaceholder(OpCode.ISNEXT, control);
		const body = this.code.length;
		const ctx: LoopContext = { breakJumps: [], exitTop };
		this.loopStack.push(ctx);
		for (const cursor = statement.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		this.popScope();
		this.loopStack.pop();
		this.patchJump(prepare, this.code.length);
		this.emitABC(OpCode.ITERN, control, encodeFixedValueCount(2), encodeFixedValueCount(variables.length));
		this.emitAsBx(OpCode.ITERL, control, body - (this.code.length + 1));
		this.popScope();
		for (let i = 0; i < ctx.breakJumps.length; i += 1) {
			this.patchScopedJump(ctx.breakJumps[i], this.code.length, ctx.exitTop);
		}
	}

	private compileGoto(statement: LuaGotoStatement): void {
		this.gotoJumps.push({
			index: this.emitJumpPlaceholder(),
			scope: this.scopeStack[this.scopeStack.length - 1],
			top: this.localCount,
			target: this.jumpBindings.targets.get(statement)!,
		});
	}

	private compileLabel(statement: LuaLabelStatement): void {
		const scope = this.scopeStack[this.scopeStack.length - 1];
		const top = this.jumpBindings.endLabels.has(statement) ? scope.localTop : this.localCount;
		this.labelPositions.set(statement, { index: this.code.length, top });
	}

	private compileBreak(statement: LuaStatement): void {
		const ctx = this.loopStack[this.loopStack.length - 1];
		if (!ctx) {
			throw this.refuse('jump', 'Break outside of loop.', statement);
		}
		ctx.breakJumps.push({
			index: this.emitJumpPlaceholder(),
			scope: this.scopeStack[this.scopeStack.length - 1],
			top: this.localCount,
		});
	}

	private compileLocalFunction(statement: LuaLocalFunctionStatement): void {
		const decl = getResolvedDeclaration(this.environment.semantics, statement.name);
		const name = decl.name;
		const reg = this.declareLocalFromDecl(decl, this.environment.semantics.locations.range(statement.name.span));
		const hint = `local:${name}`;
		const protoId = this.program.functionProtoId(this.protoId, this.environment.semantics.locations.range(statement.functionExpression.span), hint);
		const binding = this.localBindings.get(decl.id) as LocalBinding;
		const recursive = this.beginRecursiveConstantFunction(binding, statement.functionExpression, protoId);
		const protoIndex = compileFunctionExpression(this.program, statement.functionExpression, this, protoId, name, this.environment.moduleId, this.environment.semantics, this.frontend);
		this.finishConstantFunction(binding, protoIndex, protoId, recursive);
		this.emitABx(OpCode.CLOSURE, reg, protoIndex);
	}

	// A local that is never written and holds a function without captures is a
	// constant: nested functions read it with LOADK instead of capturing it, so
	// they may lose their own captures in turn (transitive folding). Every other
	// local the body reaches is declared before it, so whether the body captures
	// anything but the function itself is known here. Only then does it name
	// itself as a constant, which folds recursion too.
	private beginRecursiveConstantFunction(binding: LocalBinding, expression: LuaFunctionExpression, protoId: string): boolean {
		if (this.environment.bindingUses.effects.get(binding.symbolHandle) & BindingEffect.Written) return false;
		const outer = this.environment.bindingUses.functions.get(expression)!.outer;
		if (!outer?.has(binding.symbolHandle)) return false;
		for (const handle of outer) {
			if (handle !== binding.symbolHandle && !this.nestedReadCapturesNothing(handle)) return false;
		}
		binding.staticValue = { kind: 'function', value: { kind: 'rom_function', protoId } };
		return true;
	}

	// `local t<const> = { ... }` whose every use reads an entry and whose
	// entries are all known: the table is a ROM table. Placement cannot be
	// observed, since the table never escapes; reads with a known key fold, and
	// the register holds the RomTable for the others.
	private compileRomTableLocal(statement: LuaLocalAssignmentStatement): boolean {
		if (statement.names.length !== 1 || statement.values.length !== 1 || statement.attributes[0] !== 'const'
			|| statement.pointerTypeRefs[0] || statement.values[0].kind !== LuaSyntaxKind.TableConstructorExpression) return false;
		const decl = getResolvedDeclaration(this.environment.semantics, statement.names[0]);
		if (this.environment.bindingUses.effects.has(decl.id)) return false;
		const table = this.staticTableOf(statement.values[0] as LuaTableConstructorExpression);
		if (table === undefined) return false;
		const target = this.declareLocalFromDecl(decl, this.environment.semantics.locations.range(statement.names[0].span));
		this.localBindings.get(decl.id)!.staticValue = { kind: 'table', table };
		this.emitABx(OpCode.LOADK, target, 0, this.program.romTableValue(table));
		return true;
	}

	// A constructor whose keys and values are all known. A nested constructor or
	// function would be a value of its own that could escape, so neither is.
	private staticTableOf(expression: LuaTableConstructorExpression): ProgramStaticTable | undefined {
		const table = new ProgramStaticTable();
		for (const field of expression.fields) {
			if (field.kind !== LuaTableFieldKind.Array) continue;
			const value = this.staticEntryValue(field.value);
			if (value === undefined) return undefined;
			table.array.push(value);
		}
		for (const field of expression.fields) {
			if (field.kind === LuaTableFieldKind.Array) continue;
			const rawKey = field.kind === LuaTableFieldKind.IdentifierKey ? { kind: 'string' as const, value: field.name } : this.resolveStaticKey(field.key);
			const key = rawKey === undefined ? undefined : canonicalStaticKey(rawKey);
			const value = this.staticEntryValue(field.value);
			if (key === undefined || value === undefined) return undefined;
			table.set(key, value);
		}
		return table;
	}

	private staticEntryValue(expression: LuaExpression): StaticValue | undefined {
		if (expression.kind === LuaSyntaxKind.TableConstructorExpression || expression.kind === LuaSyntaxKind.FunctionExpression) return undefined;
		const known = this.resolveStaticValue(expression);
		if (known !== undefined) return known;
		if (!this.evaluateCompileTimeExpression(expression)) return undefined;
		if (this.compileTimeRelocValue !== null) return this.compileTimeRelocValue;
		const value = this.compileTimeValue;
		if (value === null) return STATIC_NIL;
		if (typeof value === 'boolean') return { kind: 'boolean', value };
		if (typeof value === 'string') return { kind: 'string', value };
		return { kind: 'number', value };
	}

	// `local a, b` whose functions the next statements assign: when no body
	// captures anything but the group itself, every name is a constant before
	// any body compiles, so the bodies call each other with LOADK and the group
	// folds like one recursive `local function`. Otherwise each assignment is a
	// `local function` of its own.
	private beginForwardFunctions(group: readonly ForwardFunction[]): void {
		let folds = true;
		for (let index = 0; index < group.length; index += 1) {
			const forward = group[index];
			this.forwardProtoIds.set(forward.expression, this.program.functionProtoId(this.protoId,
				this.environment.semantics.locations.range(forward.expression.span), `local:${forward.name}`));
			if (!folds) continue;
			if (this.environment.bindingUses.effects.get(forward.symbolHandle) & BindingEffect.Written) {
				folds = false;
				continue;
			}
			const outer = this.environment.bindingUses.functions.get(forward.expression)!.outer;
			if (!outer) continue;
			for (const handle of outer) {
				if (!group.some(member => member.symbolHandle === handle) && !this.nestedReadCapturesNothing(handle)) {
					folds = false;
					break;
				}
			}
		}
		if (!folds) return;
		for (let index = 0; index < group.length; index += 1) {
			const forward = group[index];
			this.localBindings.get(forward.symbolHandle)!.staticValue = {
				kind: 'function', value: { kind: 'rom_function', protoId: this.forwardProtoIds.get(forward.expression)! },
			};
		}
	}

	private compileForwardFunction(forward: ForwardFunction): void {
		const binding = this.localBindings.get(forward.symbolHandle) as LocalBinding;
		const protoId = this.forwardProtoIds.get(forward.expression)!;
		const recursive = binding.staticValue !== null || this.beginRecursiveConstantFunction(binding, forward.expression, protoId);
		const protoIndex = compileFunctionExpression(this.program, forward.expression, this, protoId, forward.name, this.environment.moduleId, this.environment.semantics, this.frontend);
		this.finishConstantFunction(binding, protoIndex, protoId, recursive);
		this.emitABx(OpCode.CLOSURE, binding.reg, protoIndex);
	}

	private finishConstantFunction(binding: LocalBinding, protoIndex: number, protoId: string, recursive: boolean): void {
		if (recursive) {
			if (!this.program.protoHasNoUpvalues(protoIndex)) {
				throw new Error(`[Compiler] '${binding.name}' was folded as a constant function but captures a local.`);
			}
			return;
		}
		if (!(this.environment.bindingUses.effects.get(binding.symbolHandle) & BindingEffect.Written) && this.program.protoHasNoUpvalues(protoIndex)) {
			binding.staticValue = { kind: 'function', value: { kind: 'rom_function', protoId } };
		}
	}

	// A local declared without a function body: a value the compiler knows (an
	// alias of a constant local, a boot primitive, a linked global, a const module
	// or one of its entries) keeps that constant while it is never written.
	private foldConstantLocal(binding: LocalBinding, value: LuaExpression): void {
		if (this.environment.bindingUses.effects.get(binding.symbolHandle) & BindingEffect.Written) return;
		binding.staticValue = this.knownReference(value);
	}

	// The function or ROM table an initializer always yields, when the compiler knows it.
	private knownReference(value: LuaExpression): StaticReference | null {
		const known = this.resolveStaticValue(value);
		return known !== undefined && (known.kind === 'function' || known.kind === 'table') ? known : null;
	}

	// What emitReferenceLoad does for a read from a nested function: true when it
	// emits no GETUP.
	private nestedReadCapturesNothing(symbolHandle: string): boolean {
		const binding = this.resolveVisibleBinding(symbolHandle);
		if (binding === null) return true;
		if (binding.hasConstValue) return true;
		return binding.staticValue !== null || binding.runtimeModule !== null;
	}

	// lparser.c initglobal: the values first, then from the last name to the first
	// a check that the global is still nil and the store. Without values a
	// declaration only changes scope.
	private compileGlobalDeclaration(statement: LuaGlobalDeclarationStatement): void {
		const names = statement.names;
		if (statement.values.length === 0) {
			this.recordConstGlobals(statement, null);
			return;
		}
		const paths = new Array<ReadonlyArray<string>>(names.length);
		for (let index = 0; index < names.length; index += 1) paths[index] = [names[index].name];
		const closureProtoIndices = new Array<number | null>(statement.values.length).fill(null);
		const values = this.compileAssignmentValues(statement.values, names.length, paths, closureProtoIndices);
		this.recordConstGlobals(statement, closureProtoIndices);
		const check = this.allocTemp();
		for (let index = names.length - 1; index >= 0; index -= 1) {
			const operand = this.program.resolveGlobalOperand(names[index].name);
			this.emitABx(OpCode.GETGL, check, operand);
			this.emitABC(OpCode.ERRNNIL, check, 0, 0);
			this.emitABx(OpCode.SETGL, values[index] ?? this.emitNilTemp(), operand);
		}
	}

	// A system program publishes its `global<const>` names. A declaration in a module
	// body runs at startup, before any cart, so the function or ROM table it stores
	// is linked: the cart loads it as a constant.
	private recordConstGlobals(statement: LuaGlobalDeclarationStatement, closureProtoIndices: ReadonlyArray<number | null> | null): void {
		if (this.program.programDomain !== 'system') return;
		const moduleBody = this.parent === null && this.scopeStack.length === 1;
		for (let index = 0; index < statement.names.length; index += 1) {
			if (statement.attributes[index] !== 'const') continue;
			let linked: ProgramReferenceValue | null = null;
			if (moduleBody && closureProtoIndices !== null && index < statement.values.length) {
				const protoIndex = closureProtoIndices[index];
				if (protoIndex === null) {
					const known = this.knownReference(statement.values[index]);
					if (known !== null) linked = this.program.referenceValue(known);
				}
				else if (this.program.protoHasNoUpvalues(protoIndex)) linked = { kind: 'rom_function', protoId: this.program.protoIds[protoIndex] };
			}
			this.program.recordConstGlobal(statement.names[index].name, linked);
		}
	}

	// lparser.c globalfunc: the name is in scope in the body; the store checks it.
	private compileGlobalFunction(statement: LuaGlobalFunctionStatement): void {
		const name = statement.name.name;
		const protoId = this.program.functionProtoId(this.protoId, this.environment.semantics.locations.range(statement.functionExpression.span), buildDeclarationHint([name], null));
		const protoIndex = compileFunctionExpression(this.program, statement.functionExpression, this, protoId, name, this.environment.moduleId, this.environment.semantics, this.frontend);
		const closureReg = this.allocTemp();
		this.emitABx(OpCode.CLOSURE, closureReg, protoIndex);
		const check = this.allocTemp();
		const operand = this.program.resolveGlobalOperand(name);
		this.emitABx(OpCode.GETGL, check, operand);
		this.emitABC(OpCode.ERRNNIL, check, 0, 0);
		this.emitABx(OpCode.SETGL, closureReg, operand);
	}

	private compileFunctionDeclaration(statement: LuaFunctionDeclarationStatement): void {
		const fnExpr = statement.functionExpression;
		const method = statement.name.method;
		const path = statement.name.path;
		const identifiers = new Array<string>(path.length);
		for (let index = 0; index < path.length; index += 1) {
			identifiers[index] = path[index].name;
		}
		const target = classifyFunctionDeclarationTarget(this.environment.semantics, statement);
		const hint = buildDeclarationHint(identifiers, method);
		const protoId = this.program.functionProtoId(this.protoId, this.environment.semantics.locations.range(statement.functionExpression.span), hint);
		const displayName = method === null
			? buildNamePath(identifiers)
			: `${buildNamePath(identifiers)}.${method.name}`;
		const protoIndex = compileFunctionExpression(this.program, fnExpr, this, protoId, displayName, this.environment.moduleId, this.environment.semantics, this.frontend);
		const closureReg = this.allocTemp();
		this.emitABx(OpCode.CLOSURE, closureReg, protoIndex);
		if (target.kind === 'simple') {
			this.emitReferenceStore(target.finalReference, closureReg, path[0]);
			return;
		}

		const baseReg = this.allocTemp();
		this.emitReferenceLoad(target.baseReference, baseReg, path[0]);
		for (let i = 0; i < target.intermediateKeys.length; i += 1) {
			const key = this.program.constIndex(target.intermediateKeys[i]);
			const nextReg = this.allocTemp();
			this.emitTableGetConst(nextReg, baseReg, key);
			this.emitABC(OpCode.MOV, baseReg, nextReg, 0);
		}
		const keyName = target.finalKey;
		const keyConst = this.program.constIndex(keyName);
		this.emitTableSetConst(baseReg, keyConst, closureReg);
	}

	// For an instruction that reads both inputs before writing A, its pending
	// destination can also hold the first temporary operand. This keeps a
	// chain such as a.b.c + d + e in a single slot. Never lend a live local
	// or an earlier slot of a reserved tuple to a call's scratch suffix.
	private releaseOperandSlot(target: number): void {
		if (target >= this.localCount && target === this.tempTop - 1) this.tempTop = target;
	}

	private compileExpression(
		expression: LuaExpression,
		destination: number,
		resultCount = 1,
		protoIdHint: string | null = null,
		functionDisplayNameHint: string | null = null,
	): number {
		let reference: LuaBoundReference | undefined;
		if (destination < 0 && expression.kind === LuaSyntaxKind.IdentifierExpression) {
			reference = getResolvedIdentifierReference(this.environment.semantics, expression);
			const symbol = reference.id;
			const binding = symbol === null ? undefined : this.localBindings.get(symbol);
			// A later operand can run arbitrary guest code, including a nested
			// writer. Freeze that read now, before the next operand is evaluated.
			if (binding) {
				if (destination === OperandUse.Immediate) return binding.readReg;
				const writes = destination === OperandUse.AcrossAssignment ? BindingEffect.Written : BindingEffect.NestedWrite;
				if (!(this.environment.bindingUses.effects.get(binding.symbolHandle) & writes)) return binding.readReg;
			}
		}
		const target = destination < 0 ? this.allocTemp() : destination;
		const top = this.tempTop;
		const previous = this.currentRange;
		this.currentRange = this.environment.semantics.locations.range(expression.span);
		switch (expression.kind) {
			case LuaSyntaxKind.NumericLiteralExpression:
				this.emitLoadConst(target, expression.value);
				break;
			case LuaSyntaxKind.StringLiteralExpression:
				this.emitLoadConst(target, expression.value);
				break;
			case LuaSyntaxKind.BooleanLiteralExpression:
				this.emitLoadBool(target, expression.value);
				break;
			case LuaSyntaxKind.NilLiteralExpression:
				this.emitLoadNil(target, 1);
				break;
			case LuaSyntaxKind.IdentifierExpression:
				this.emitReferenceLoad(reference ?? getResolvedIdentifierReference(this.environment.semantics, expression), target, expression);
				break;
			case LuaSyntaxKind.TableConstructorExpression:
				this.compileTableConstructor(expression, target);
				break;
			case LuaSyntaxKind.UnaryExpression:
				this.compileUnaryExpression(expression, target, resultCount);
				break;
			case LuaSyntaxKind.BinaryExpression:
				this.compileBinaryExpression(expression, target);
				break;
			case LuaSyntaxKind.CallExpression:
				this.compileCallExpression(expression, target, resultCount === 0 ? 0 : encodeFixedValueCount(resultCount));
				break;
			case LuaSyntaxKind.MemberExpression:
				this.compileMemberExpression(expression, target);
				break;
			case LuaSyntaxKind.IndexExpression:
				this.compileIndexExpression(expression, target);
				break;
			case LuaSyntaxKind.SizeOfExpression:
				this.emitLoadConst(target, integerConstant(this.program.types.resolve(this.environment.moduleId, expression.typeRef).size));
				break;
			case LuaSyntaxKind.OffsetOfExpression: {
				this.emitLoadConst(target, integerConstant(this.program.types.offsetOf(this.environment.moduleId, expression)));
				break;
			}
			case LuaSyntaxKind.VarargExpression:
				this.emitABC(OpCode.VARARG, target, resultCount === 0 ? 0 : encodeFixedValueCount(resultCount), 0);
				break;
			case LuaSyntaxKind.FunctionExpression:
				this.emitFunctionLiteral(expression, target, protoIdHint, functionDisplayNameHint);
				break;
			default:
				throw new Error(`Unsupported expression kind: ${(expression as LuaExpression).kind}`);
		}
		this.currentRange = previous;
		// Only the result survives. Open calls own the suffix until consumed.
		if (resultCount === 1) this.tempTop = top;
		return target;
	}

	private compileMemberExpression(expression: LuaMemberExpression, target: number): void {
		const cop0Register = this.resolveCop0Register(expression as LuaMemberExpression);
		if (cop0Register) {
			if (cop0Register === COP0_EXEC) {
				throw this.refuse('cop0', 'cop0.exec is write-only.', expression);
			}
			this.emitABC(OpCode.MFC0, target, cop0Register, 0);
			return;
		}
		const known = this.resolveStaticValue(expression);
		if (known !== undefined) {
			this.emitLoadStaticValue(target, known);
			return;
		}
		const structAddress = this.resolveStructScalarAddress(expression as LuaMemberExpression);
		if (structAddress) {
			this.emitStructScalarLoad(target, structAddress);
			return;
		}
		this.releaseOperandSlot(target);
		const baseReg = this.compileExpression(expression.base, OperandUse.Immediate);
		const key = this.program.constIndex(expression.member.name);
		this.emitTableGetConst(target, baseReg, key);
	}

	private resolveCop0Register(expression: LuaMemberExpression): number | undefined {
		if (expression.base.kind !== LuaSyntaxKind.IdentifierExpression) {
			return undefined;
		}
		const reference = getResolvedIdentifierReference(this.environment.semantics, expression.base as LuaIdentifierExpression);
		if (reference.kind !== 'reserved_intrinsic' || reference.name !== 'cop0') {
			return undefined;
		}
		switch (expression.member.name) {
			case 'bad_address': return COP0_BAD_ADDRESS;
			case 'lua_fault_reason': return COP0_LUA_FAULT_REASON;
			case 'status': return COP0_STATUS;
			case 'cause': return COP0_CAUSE;
			case 'epc': return COP0_EPC;
			case 'exec': return COP0_EXEC;
			default: throw this.refuse('cop0', `Unknown cop0 register '${expression.member.name}'.`, expression.member);
		}
	}

	private compileIndexExpression(expression: LuaIndexExpression, target: number): void {
		const known = this.resolveStaticValue(expression);
		if (known !== undefined) {
			this.emitLoadStaticValue(target, known);
			return;
		}
		const structAddress = this.resolveStructScalarAddress(expression as LuaIndexExpression);
		if (structAddress) {
			this.emitStructScalarLoad(target, structAddress);
			return;
		}
		const targetPreparation = classifyAssignmentTargetPreparation(this.environment.semantics, expression as LuaIndexExpression);
		if (targetPreparation.kind === 'memory') {
			const memoryTarget = this.compileMemoryTarget(targetPreparation, OperandUse.Immediate);
			this.emitMemoryLoad(target, memoryTarget.accessKind, memoryTarget.addrConst, memoryTarget.addrReg, memoryTarget.addrOffsetBytes);
			return;
		}
		this.releaseOperandSlot(target);
		const baseReg = this.compileExpression(expression.base, OperandUse.AcrossExpression);
		const keyConst = this.getConstIndex(expression.index);
		if (keyConst !== undefined) {
			this.emitTableGetConst(target, baseReg, keyConst);
			return;
		}
		const keyReg = this.compileExpression(expression.index, OperandUse.Immediate);
		this.emitABC(OpCode.GETT, target, baseReg, keyReg, RK_C);
	}

	// Snapshot each value in source order, then construct the unpublished
	// record. Calls remain in the ordinary path: they can collect or inspect
	// the heap while the constructor is in progress.
	private preparedRecordKeys(expression: LuaTableConstructorExpression): string[] | undefined {
		if (this.program.optLevel !== 3
			|| expression.fields.length < 2 || expression.fields.length > 8) return undefined;
		const keys: string[] = [];
		for (const field of expression.fields) {
			const key = staticLuaTableFieldName(field);
			if (key === null || keys.includes(key)) return undefined;
			const value = field.value;
			const leaf = value.kind === LuaSyntaxKind.MemberExpression ? value.base : value;
			switch (leaf.kind) {
				case LuaSyntaxKind.IdentifierExpression: {
					const reference = getResolvedIdentifierReference(this.environment.semantics, leaf);
					if (reference.id === null) return undefined;
					if (value.kind === LuaSyntaxKind.MemberExpression && this.resolveStructScalarAddress(value) !== undefined) return undefined;
					break;
				}
				case LuaSyntaxKind.NumericLiteralExpression:
				case LuaSyntaxKind.StringLiteralExpression:
				case LuaSyntaxKind.BooleanLiteralExpression:
				case LuaSyntaxKind.NilLiteralExpression:
					if (leaf !== value) return undefined;
					break;
				default: return undefined;
			}
			keys.push(key);
		}
		return keys;
	}

	// lj_parse.c expr_table: a field with a constant non-nil key whose key is a
	// string or whose value is constant goes into the constructor's template,
	// and the TNEW word becomes TDUP. A string key whose value is not constant
	// keeps its node in the template; its value is stored after TDUP. The fields
	// enter the template in source order, as lj_tab_set enters them there, and
	// the record holds the final content, as bcwrite_ktab writes it: positions
	// 1..n in the array part, every other key once. Unlike the single-pass
	// parser, the whole field list sizes the hash part.
	private planTableTemplate(expression: LuaTableConstructorExpression): { index: number; constant: boolean[] } | undefined {
		const fields = expression.fields, nil = this.program.constIndex(null);
		const constant = new Array<boolean>(fields.length).fill(false);
		let arraySize = 0, keyedFields = 0;
		for (const field of fields) {
			if (field.kind === LuaTableFieldKind.Array) arraySize += 1;
			else keyedFields += 1;
		}
		const array = new Array<number>(arraySize).fill(nil);
		const hash = new Map<string | number | boolean, [number, number]>();
		const last = fields[fields.length - 1];
		const openTail = last.kind === LuaTableFieldKind.Array && this.isMultiReturnExpression(last.value);
		let position = 0, templated = false;
		for (let i = 0; i < fields.length; i += 1) {
			const field = fields[i];
			if (field.kind === LuaTableFieldKind.Array) {
				position += 1;
				const value = field === last && openTail ? undefined : this.templateConstant(field.value);
				if (value === undefined) continue;
				array[position - 1] = value;
				constant[i] = templated = true;
				continue;
			}
			const key = field.kind === LuaTableFieldKind.IdentifierKey ? this.program.constIndex(field.name) : this.templateKey(field.key);
			if (key === undefined) continue;
			const keyValue = this.program.constPool[key];
			const value = this.templateConstant(field.value);
			if (value === undefined && typeof keyValue !== 'string') continue;
			constant[i] = value !== undefined;
			templated = true;
			// canonicalTableKey: an integral Float key is its Integer.
			const integer = typeof keyValue === 'object' ? numberConstantInteger(keyValue!) : null;
			if (integer !== null && integer >= 1 && integer <= arraySize) {
				array[integer - 1] = value!;
				continue;
			}
			const identity = integer !== null ? integer : typeof keyValue === 'object' ? numberConstantKey(keyValue!) : keyValue!;
			const entry = hash.get(identity);
			if (entry !== undefined) entry[1] = value ?? nil;
			else hash.set(identity, [key, value ?? nil]);
		}
		if (!templated) return undefined;
		const entries: number[] = [];
		for (const [key, value] of hash.values()) entries.push(key, value);
		return { index: this.program.tableTemplateIndex({ array, entries, keyedFields }), constant };
	}

	// expr_isk_nojump: a plain compile-time value; link-time relocated values stay stores.
	private templateConstant(expression: LuaExpression): number | undefined {
		if (!this.evaluateCompileTimeExpression(expression) || this.compileTimeRelocValue !== null) return undefined;
		return this.program.constIndex(this.compileTimeValue);
	}

	// A nil or NaN key is not a template key: its store raises the Lua error at run time.
	private templateKey(expression: LuaExpression): number | undefined {
		const key = this.templateConstant(expression);
		if (key === undefined) return undefined;
		const value = this.program.constPool[key];
		if (value === null || (typeof value === 'object' && value.kind === 'float' && (value.word & 0x7fffffff) > 0x7f800000)) return undefined;
		return key;
	}

	private compileTableConstructor(expression: LuaTableConstructorExpression, target: number): void {
		if (expression.fields.length === 0) {
			this.emitABC(OpCode.NEWT, target, 0, 0);
			return;
		}
		const template = this.planTableTemplate(expression);
		const keys = this.preparedRecordKeys(expression);
		if (keys !== undefined) {
			// Every key is a string: the template holds them all. The stored values
			// come first, so that the copy and its stores are consecutive.
			const stored: number[] = [];
			for (let i = 0; i < keys.length; i += 1) if (!template!.constant[i]) stored.push(i);
			const base = this.allocTempBlock(stored.length);
			const afterValues = this.tempTop;
			for (let j = 0; j < stored.length; j += 1) {
				this.compileExpression(expression.fields[stored[j]].value, base + j, 1);
				this.tempTop = afterValues;
			}
			this.emitABx(OpCode.TDUP, target, template!.index);
			for (let j = 0; j < stored.length; j += 1) this.emitTableSetConst(target, this.program.constIndex(keys[stored[j]]), base + j);
			this.tempTop = base;
			return;
		}
		let arrayCount = 0;
		let hashCount = 0;
		for (let i = 0; i < expression.fields.length; i += 1) {
			const field = expression.fields[i];
			if (field.kind === LuaTableFieldKind.Array) {
				arrayCount += 1;
			} else {
				hashCount += 1;
			}
		}
		const last = expression.fields[expression.fields.length - 1];
		const openTail = last.kind === LuaTableFieldKind.Array && this.isMultiReturnExpression(last.value);
		// SETLIST consumes the table and the adjacent open result stack, as TSETM does.
		const destination = target, savedTop = this.tempTop;
		if (openTail && (target < this.localCount || target + 1 !== savedTop)) target = this.allocTemp();
		if (template !== undefined) this.emitABx(OpCode.TDUP, target, template.index);
		else this.emitABC(OpCode.NEWT, target, Math.min(MAX_SPECIALIZED_TABLE_OPERAND, openTail ? Math.max(2, arrayCount) : arrayCount),
			Math.min(MAX_SPECIALIZED_TABLE_OPERAND, hashCount));
		const tempBase = this.tempTop;
		let arrayIndex = 1;
		for (let i = 0; i < expression.fields.length; i += 1) {
			const field = expression.fields[i];
			if (field.kind === LuaTableFieldKind.Array) {
				if (template?.constant[i]) {
					arrayIndex += 1;
					continue;
				}
				if (openTail && field === last) {
					const valueReg = this.allocTemp();
					this.compileExpression(field.value, valueReg, 0);
					this.emitABx(OpCode.SETLIST, target, arrayIndex - 1);
					if (target !== destination) this.emitABC(OpCode.MOV, destination, target, 0);
					this.tempTop = savedTop;
					return;
				}
				const valueReg = this.compileRKOperand(field.value, OperandUse.Immediate);
				if (arrayIndex <= MAX_SPECIALIZED_TABLE_OPERAND) {
					this.emitABC(OpCode.SETI, target, arrayIndex, valueReg, RK_C);
				} else {
					const keyConst = this.program.constIndex(integerConstant(arrayIndex));
					this.emitTableSetConst(target, keyConst, valueReg);
				}
				arrayIndex += 1;
				this.tempTop = tempBase;
				continue;
			}
			if (template?.constant[i]) continue;
			const valueIsFunction = field.value.kind === LuaSyntaxKind.FunctionExpression;
			if (field.kind === LuaTableFieldKind.IdentifierKey) {
				const valueReg = valueIsFunction ? this.compileExpression(field.value, OperandUse.Immediate, 1, null, field.name)
					: this.compileRKOperand(field.value, OperandUse.Immediate);
				const keyConst = this.program.constIndex(field.name);
				this.emitTableSetConst(target, keyConst, valueReg);
				this.tempTop = tempBase;
				continue;
			}
			const keyConst = this.getConstIndex(field.key);
			if (keyConst !== undefined) {
				const valueReg = valueIsFunction
					? this.compileExpression(field.value, OperandUse.Immediate, 1, null, stringLiteralValue(field.key))
					: this.compileRKOperand(field.value, OperandUse.Immediate);
				this.emitTableSetConst(target, keyConst, valueReg);
				this.tempTop = tempBase;
				continue;
			}
			const keyReg = this.compileExpression(field.key, OperandUse.AcrossExpression);
			const valueReg = this.compileRKOperand(field.value, OperandUse.Immediate);
			this.emitABC(OpCode.SETT, target, keyReg, valueReg, RK_B | RK_C);
			this.tempTop = tempBase;
		}
	}

	private getConstIndex(expression: LuaExpression): number | undefined {
		if (!this.evaluateCompileTimeExpression(expression) || this.compileTimeRelocValue !== null) return;
		return this.program.constIndex(this.compileTimeValue);
	}

	private getNumericConstIndex(expression: LuaExpression): number | undefined {
		const value = evaluateStaticNumeric(this, undefined, expression);
		return value?.kind === 'number' ? this.program.constIndex(value.value) : undefined;
	}

	// _D converts its base before adding the displacement. Source ADD/SUB
	// does the opposite, so folding the two is valid only for Integer arithmetic.
	private isIntegerAddressBase(expression: LuaExpression): boolean {
		if (expression.kind === LuaSyntaxKind.IdentifierExpression) {
			const reference = getResolvedIdentifierReference(this.environment.semantics, expression);
			if (reference.id === null || reference.kind === 'implicit_self') return false;
			const writes = this.environment.semantics.declarationValuesByDeclaration.get(reference.id);
			if (writes?.length !== 1) return false;
			const write = writes[0];
			if (write.syntax.kind !== LuaSyntaxKind.LocalAssignmentStatement) return false;
			const initializer = write.syntax.values[write.index];
			return initializer?.kind === LuaSyntaxKind.NumericLiteralExpression && initializer.value.kind === 'integer';
		}
		if (expression.kind === LuaSyntaxKind.UnaryExpression) return expression.operator === LuaUnaryOperator.BitwiseNot;
		if (expression.kind !== LuaSyntaxKind.BinaryExpression) return false;
		switch (expression.operator) {
			case LuaBinaryOperator.BitwiseOr:
			case LuaBinaryOperator.BitwiseAnd:
			case LuaBinaryOperator.BitwiseXor:
			case LuaBinaryOperator.ShiftLeft:
			case LuaBinaryOperator.ShiftRight:
			case LuaBinaryOperator.ArithmeticShiftLeft:
			case LuaBinaryOperator.ArithmeticShiftRight:
				return true;
			default:
				return false;
		}
	}

	private compileDisplacedAddress(expression: LuaExpression, use: OperandUse): { baseReg: number; byteOffset: number } | null {
		if (expression.kind !== LuaSyntaxKind.BinaryExpression) return null;
		const { left, right, operator } = expression;
		if (operator !== LuaBinaryOperator.Add && operator !== LuaBinaryOperator.Subtract) return null;
		let base = left;
		let offset = evaluateStaticNumeric(this, undefined, right);
		if (!offset && operator === LuaBinaryOperator.Add) {
			base = right;
			offset = evaluateStaticNumeric(this, undefined, left);
		}
		if (offset?.kind !== 'number' || offset.value.kind !== 'integer' || !this.isIntegerAddressBase(base)) return null;
		const baseReg = this.compileExpression(base, use);
		const bytes = offset.value.word | 0;
		return { baseReg, byteOffset: operator === LuaBinaryOperator.Subtract ? -bytes : bytes };
	}

	private compileMemoryTarget(target: Extract<ReturnType<typeof classifyAssignmentTargetPreparation>, { kind: 'memory' }>, use: OperandUse): Extract<AssignmentTarget, { kind: 'memory' }> {
		const addrConst = this.getNumericConstIndex(target.index);
		if (addrConst !== undefined) {
			return { kind: 'memory', accessKind: target.accessKind, addrConst };
		}
		const displaced = this.compileDisplacedAddress(target.index, use);
		if (displaced !== null) {
			return {
				kind: 'memory',
				accessKind: target.accessKind,
				addrReg: displaced.baseReg,
				addrOffsetBytes: displaced.byteOffset,
			};
		}
		const addrReg = this.compileExpression(target.index, use);
		return { kind: 'memory', accessKind: target.accessKind, addrReg };
	}

	private compileStructIndexAddress(base: StructAddress, index: LuaIndexExpression): StructAddress {
		const indexExpression = index.index;
		let elementType: StructResolvedType;
		if (base.type.dimensions.length > 0) {
			elementType = indexedStructType(base.type);
		} else {
			if (!base.pointerIndex) {
				throw this.refuse('struct-type', `Type '${base.type.name}' is not an array.`, index);
			}
			elementType = base.type;
		}
		const stride = elementType.size;
		const staticIndex = this.evaluateCompileTimeNumber(indexExpression);
		if (staticIndex !== undefined) {
			if (!Number.isInteger(staticIndex)) {
				throw this.refuse('struct-type', 'Struct array index must be an integer when used as a compile-time offset.', indexExpression);
			}
			return {
				baseReg: base.baseReg,
				byteOffset: base.byteOffset + staticIndex * stride,
				type: elementType,
				pointerIndex: false,
				readOnly: base.readOnly,
			};
		}
		// An Integer factor preserves the index subtype. Fuse only if its
		// positive power-of-two product is still a signed Integer: a Float
		// index must see the same magnitude, not a wrapped negative word.
		let indexValue = indexExpression;
		let scale = stride;
		if (stride > 1 && stride <= 0x40000000 && (stride | 0) === stride
			&& (stride & (stride - 1)) === 0 && indexExpression.kind === LuaSyntaxKind.BinaryExpression) {
			const binary = indexExpression as LuaBinaryExpression;
			if (binary.operator === LuaBinaryOperator.Multiply) {
				let factor = evaluateStaticNumeric(this, undefined, binary.right);
				let operand = binary.left;
				if (factor === undefined) {
					factor = evaluateStaticNumeric(this, undefined, binary.left);
					operand = binary.right;
				}
				if (factor?.kind === 'number' && factor.value.kind === 'integer' && factor.value.word !== 0
					&& (factor.value.word & (factor.value.word - 1)) === 0 && stride * factor.value.word <= 0x7fffffff) {
					indexValue = operand;
					scale *= factor.value.word;
				}
			}
		}
		const indexReg = this.allocTemp();
		this.compileExpression(indexValue, indexReg, 1);
		let offsetReg = indexReg;
		if (scale !== 1) {
			offsetReg = this.allocTemp();
			this.emitABC(OpCode.MUL, offsetReg, indexReg, this.encodeConstOperand(this.program.constIndex(integerConstant(scale))), RK_C);
		}
		const baseReg = this.emitOffsetAddress(base.baseReg, base.byteOffset);
		const nextBaseReg = this.allocTemp();
		this.emitABC(OpCode.ADD, nextBaseReg, baseReg, offsetReg, 0);
		return {
			baseReg: nextBaseReg,
			byteOffset: 0,
			type: elementType,
			pointerIndex: false,
			readOnly: base.readOnly,
		};
	}

	private resolveStructAddress(expression: LuaExpression): StructAddress | undefined {
		switch (expression.kind) {
			case LuaSyntaxKind.IdentifierExpression: {
				const reference = getResolvedIdentifierReference(this.environment.semantics, expression as LuaIdentifierExpression);
				const bssBinding = this.resolveReferenceBssBinding(reference);
				if (bssBinding) {
					const baseReg = this.allocTemp();
					this.emitLoadBssAddress(baseReg, bssBinding, 0);
					return {
						baseReg,
						byteOffset: 0,
						type: bssBinding.type,
						pointerIndex: true,
						readOnly: false,
					};
				}
				const dataBinding = this.resolveReferenceDataBinding(reference);
				if (dataBinding) {
					const baseReg = this.allocTemp();
					this.emitLoadDataAddress(baseReg, dataBinding, 0);
					return {
						baseReg,
						byteOffset: 0,
						type: dataBinding.type,
						pointerIndex: true,
						readOnly: false,
					};
				}
					const rodataBinding = this.resolveReferenceRodataBinding(reference);
					if (rodataBinding) {
						const baseReg = this.allocTemp();
						this.emitLoadRodataAddress(baseReg, rodataBinding, 0);
						return {
							baseReg,
							byteOffset: 0,
							type: rodataBinding.type,
							pointerIndex: true,
							readOnly: true,
						};
					}
						const visibleBinding = this.resolveReferenceVisibleBinding(reference);
						if (visibleBinding && visibleBinding.structView) {
							const localReg = this.resolveReferenceLocal(reference);
							if (localReg || localReg === 0) {
								return {
									baseReg: localReg,
									byteOffset: 0,
									type: visibleBinding.structView.type,
									pointerIndex: true,
									readOnly: false,
							};
						}
						const baseReg = this.allocTemp();
						this.emitReferenceLoad(reference, baseReg, expression);
							return {
								baseReg,
								byteOffset: 0,
								type: visibleBinding.structView.type,
								pointerIndex: true,
								readOnly: false,
							};
					}
					return;
			}
			case LuaSyntaxKind.MemberExpression: {
				const member = expression as LuaMemberExpression;
				const base = this.resolveStructAddress(member.base);
				if (!base) {
					return;
				}
				return this.resolveStructFieldAddress(base, member);
			}
			case LuaSyntaxKind.IndexExpression: {
				const index = expression as LuaIndexExpression;
				const base = this.resolveStructAddress(index.base);
				if (!base) {
					return;
				}
				return this.compileStructIndexAddress(base, index);
			}
			case LuaSyntaxKind.UnaryExpression: {
				const unary = expression as LuaUnaryExpression;
				if (unary.operator !== LuaUnaryOperator.Dereference) {
					return;
				}
				const base = this.resolveStructAddress(unary.operand);
				if (!base) {
					return;
				}
				return {
					baseReg: base.baseReg,
					byteOffset: base.byteOffset,
					type: base.type,
					pointerIndex: false,
					readOnly: base.readOnly,
				};
				}
				default:
					return;
			}
		}

	private resolveStaticStorageArrayLength(expression: LuaExpression): number | undefined {
		if (expression.kind === LuaSyntaxKind.IdentifierExpression) {
			const reference = getResolvedIdentifierReference(this.environment.semantics, expression as LuaIdentifierExpression);
			const binding = this.resolveReferenceBssBinding(reference)
				?? this.resolveReferenceDataBinding(reference)
				?? this.resolveReferenceRodataBinding(reference);
			if (!binding || binding.type.dimensions.length === 0) {
				return undefined;
			}
			return binding.type.dimensions[0];
		}
		const value = this.resolveStaticValue(expression);
		if (value === undefined) {
			return undefined;
		}
		switch (value.kind) {
			case 'bss_addr': {
				const binding = this.program.bssBindingsBySymbolHandle.get(value.symbolHandle);
				if (!binding) {
					throw new Error(`Static module .bss symbol '${value.symbolHandle}' was not recorded.`);
				}
				return binding.type.dimensions[0];
			}
			case 'data_addr': {
				const binding = this.program.dataBindingsBySymbolHandle.get(value.symbolHandle);
				if (!binding) {
					throw new Error(`Static module .data symbol '${value.symbolHandle}' was not recorded.`);
				}
				return binding.type.dimensions[0];
			}
			case 'rodata_addr': {
				const binding = this.program.rodataBindingsBySymbolHandle.get(value.symbolHandle);
				if (!binding) {
					throw new Error(`Static module .rodata symbol '${value.symbolHandle}' was not recorded.`);
				}
				return binding.type.dimensions[0];
			}
			default:
				return undefined;
		}
	}

	private resolveStructScalarAddress(expression: LuaExpression): StructAddress | undefined {
		const address = this.resolveStructAddress(expression);
		if (!address) {
			return;
		}
		if (!address.type.access) {
			throw this.refuse('struct-type', `Struct expression '${address.type.name}' is an address range; use '&' to pass its address or select a scalar field.`, expression);
		}
		return address;
	}

	private emitStructScalarLoad(target: number, address: StructAddress): void {
		const access = address.type.access!;
		if (access.kind === 'memory') {
			this.emitMemoryLoad(target, access.memoryKind, undefined, address.baseReg, address.byteOffset);
			return;
		}
		const constIndexReg = this.allocTemp();
		this.emitMemoryLoad(constIndexReg, MemoryAccessKind.U32LE, undefined, address.baseReg, address.byteOffset);
		this.emitABC(OpCode.LOADKR, target, constIndexReg, 0);
	}

	private emitStructAddressValue(address: StructAddress, target: number, resultCount: number): void {
		if (resultCount === 0) {
			return;
		}
		if (address.byteOffset === 0) {
			if (address.baseReg !== target) {
				this.emitABC(OpCode.MOV, target, address.baseReg, 0);
			}
		} else {
			this.emitABC(OpCode.ADD, target, address.baseReg, this.encodeConstOperand(this.program.constIndex(integerConstant(address.byteOffset))), RK_C);
		}
		if (resultCount > 1) {
			this.emitLoadNil(target + 1, resultCount - 1);
		}
	}

	private canUseDisplacedMemoryOpcode(byteOffset: number): boolean {
		return byteOffset >= 0 && byteOffset <= MAX_DISPLACED_MEMORY_BYTE_OFFSET && (byteOffset & 0x3) === 0;
	}

	// A constant address has no displacement form: load it, as for any operand
	// outside the instruction's fields.
	private emitMemoryAddress(addrConst: number | undefined, addrReg: number | undefined, byteOffset: number): number {
		if (addrConst === undefined) return this.emitOffsetAddress(addrReg!, byteOffset);
		const reg = this.allocTemp();
		this.emitABx(OpCode.LOADK, reg, addrConst);
		return reg;
	}

	private emitOffsetAddress(baseReg: number, byteOffset: number): number {
		if (byteOffset === 0) {
			return baseReg;
		}
		const addrReg = this.allocTemp();
		const offsetOperand = this.encodeConstOperand(this.program.constIndex(integerConstant(byteOffset)));
		this.emitABC(OpCode.ADD, addrReg, baseReg, offsetOperand, RK_C);
		return addrReg;
	}

	private emitMemoryLoad(target: number, accessKind: MemoryAccessKind, addrConst: number | undefined, addrReg: number | undefined, addrOffsetBytes: number | undefined): void {
		const byteOffset = addrOffsetBytes ?? 0;
		if (addrReg !== undefined && this.canUseDisplacedMemoryOpcode(byteOffset)) {
			this.emitABCd(OpCode.LOAD_MEM_D, target, addrReg, accessKind, byteOffset >> 2);
			return;
		}
		this.emitABCd(OpCode.LOAD_MEM_D, target, this.emitMemoryAddress(addrConst, addrReg, byteOffset), accessKind, 0);
	}

	private emitMemoryStore(format: MemoryAccessKind, addrConst: number | undefined, addrReg: number | undefined, addrOffsetBytes: number | undefined, valueReg: number): void {
		// A store writes the low bits; only a load distinguishes the signed formats.
		const accessKind = format === MemoryAccessKind.I8 ? MemoryAccessKind.U8 : format === MemoryAccessKind.I16LE ? MemoryAccessKind.U16LE : format;
		const byteOffset = addrOffsetBytes ?? 0;
		if (addrReg !== undefined && this.canUseDisplacedMemoryOpcode(byteOffset)) {
			this.emitABCd(OpCode.STORE_MEM_D, valueReg, addrReg, accessKind, byteOffset >> 2);
			return;
		}
		this.emitABCd(OpCode.STORE_MEM_D, valueReg, this.emitMemoryAddress(addrConst, addrReg, byteOffset), accessKind, 0);
	}

	private compileAddressOfExpression(expression: LuaUnaryExpression, target: number, resultCount: number): void {
		const structAddress = this.resolveStructAddress(expression.operand);
		if (!structAddress) {
			throw this.refuse('struct-type', '& requires typed storage.', expression.operand);
		}
		this.emitStructAddressValue(structAddress, target, resultCount);
	}

	private compileRKOperand(expression: LuaExpression, use: OperandUse): number {
		const constIndex = this.getConstIndex(expression);
		if (constIndex !== undefined) {
			return this.encodeConstOperand(constIndex);
		}
		return this.compileExpression(expression, use);
	}

	private compileUnaryExpression(expression: LuaUnaryExpression, target: number, resultCount: number): void {
		const compileTimeValue = evaluateStaticNumeric(this, undefined, expression);
		if (compileTimeValue !== undefined) {
			this.emitLoadStaticConstant(target, compileTimeValue);
			if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
			return;
		}
		if (expression.operator === LuaUnaryOperator.Length) {
			const arrayLength = this.resolveStaticStorageArrayLength(expression.operand);
			if (arrayLength !== undefined) {
				this.emitLoadConst(target, integerConstant(arrayLength));
				if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
				return;
			}
		}
		if (expression.operator === LuaUnaryOperator.AddressOf) {
			this.compileAddressOfExpression(expression, target, resultCount);
			return;
		}
		if (expression.operator === LuaUnaryOperator.Dereference) {
			const structAddress = this.resolveStructScalarAddress(expression);
			if (!structAddress) {
				throw this.refuse('struct-type', 'Pointer dereference requires a typed pointer.', expression);
			}
			this.emitStructScalarLoad(target, structAddress);
			if (resultCount > 1) {
				this.emitLoadNil(target + 1, resultCount - 1);
			}
			return;
		}
		this.releaseOperandSlot(target);
		const operandReg = this.compileExpression(expression.operand, OperandUse.Immediate);
		switch (expression.operator) {
			case LuaUnaryOperator.Negate:
				this.emitABC(OpCode.UNM, target, operandReg, 0);
				return;
			case LuaUnaryOperator.Not:
				this.emitABC(OpCode.NOT, target, operandReg, 0);
				return;
			case LuaUnaryOperator.Length:
				this.emitABC(OpCode.LEN, target, operandReg, 0);
				return;
			case LuaUnaryOperator.BitwiseNot:
				this.emitABC(OpCode.BNOT, target, operandReg, 0);
				return;
			default:
				throw new Error(`Unsupported unary operator: ${expression.operator}`);
		}
	}

	private compileBinaryExpression(expression: LuaBinaryExpression, target: number): void {
		const compileTimeValue = evaluateStaticNumeric(this, undefined, expression as LuaBinaryExpression);
		if (compileTimeValue !== undefined) {
			this.emitLoadStaticConstant(target, compileTimeValue);
			return;
		}
		switch (expression.operator) {
			case LuaBinaryOperator.And:
			case LuaBinaryOperator.Or:
				this.compileLogicalExpression(expression, target);
				return;
			case LuaBinaryOperator.Equal:
				this.compileComparisonValue(OpCode.EQ, expression.left, expression.right, target, true);
				return;
			case LuaBinaryOperator.NotEqual:
				this.compileComparisonValue(OpCode.EQ, expression.left, expression.right, target, false);
				return;
			case LuaBinaryOperator.LessThan:
				this.compileComparisonValue(OpCode.LT, expression.left, expression.right, target, true);
				return;
			case LuaBinaryOperator.LessEqual:
				this.compileComparisonValue(OpCode.LE, expression.left, expression.right, target, true);
				return;
			case LuaBinaryOperator.GreaterThan:
				this.compileComparisonValue(OpCode.LT, expression.left, expression.right, target, true, true);
				return;
			case LuaBinaryOperator.GreaterEqual:
				this.compileComparisonValue(OpCode.LE, expression.left, expression.right, target, true, true);
				return;
			case LuaBinaryOperator.BitwiseOr:
				this.compileArithmetic(OpCode.BOR, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.BitwiseXor:
				this.compileArithmetic(OpCode.BXOR, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.BitwiseAnd:
				this.compileArithmetic(OpCode.BAND, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.ShiftLeft:
				this.compileArithmetic(OpCode.SHL, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.ShiftRight:
				this.compileArithmetic(OpCode.SHR, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.ArithmeticShiftLeft:
				this.compileArithmetic(OpCode.SAL, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.ArithmeticShiftRight:
				this.compileArithmetic(OpCode.SAR, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.Add:
				this.compileArithmetic(OpCode.ADD, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.Subtract:
				this.compileArithmetic(OpCode.SUB, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.Multiply:
				this.compileArithmetic(OpCode.MUL, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.Divide:
				this.compileArithmetic(OpCode.DIV, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.FloorDivide:
				this.compileArithmetic(OpCode.FLOORDIV, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.Modulus:
				this.compileArithmetic(OpCode.MOD, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.Concat:
				this.compileConcatExpression(expression, target);
				return;
			case LuaBinaryOperator.Exponent:
				this.compileArithmetic(OpCode.POW, expression.left, expression.right, target);
				return;
			default:
				throw new Error(`Unsupported binary operator: ${expression.operator}`);
		}
	}

	private compileArithmetic(op: OpCode, left: LuaExpression, right: LuaExpression, target: number): void {
		this.releaseOperandSlot(target);
		const leftOperand = this.compileRKOperand(left, OperandUse.AcrossExpression);
		const rightOperand = this.compileRKOperand(right, OperandUse.Immediate);
		this.emitABC(op, target, leftOperand, rightOperand, RK_B | RK_C);
	}

	private emitComparison(op: OpCode, left: LuaExpression, right: LuaExpression, expectedResult: boolean, reverseOperands = false): void {
		const leftOperand = this.compileRKOperand(left, OperandUse.AcrossExpression);
		const rightOperand = this.compileRKOperand(right, OperandUse.Immediate);
		this.emitABC(op, expectedResult ? 1 : 0, reverseOperands ? rightOperand : leftOperand, reverseOperands ? leftOperand : rightOperand, RK_B | RK_C);
	}

	private compileComparisonValue(
		op: OpCode,
		left: LuaExpression,
		right: LuaExpression,
		target: number,
		trueComparisonResult: boolean,
		reverseOperands = false,
	): void {
		// The comparison skips the false load when it yields the wanted result.
		this.emitLoadBool(target, true);
		this.emitComparison(op, left, right, !trueComparisonResult, reverseOperands);
		this.emitLoadBool(target, false);
	}

	/** Keep short-circuit operands only on returning exits. Boolean exits
	 * share a value block; continuing paths remain comparison branches. */
	private compileConditionJumps(expression: LuaExpression, jumpOnTruthy: boolean, jumps: number[], result?: { target: number; booleans: number[] }): void {
		const tempBase = this.tempTop;
		const booleanJumps = result?.booleans ?? jumps;
		this.withRange(this.environment.semantics.locations.range(expression.span), () => {
			if (this.evaluateCompileTimeExpression(expression)) {
				if ((!this.compileTimeValueIsFalsey()) === jumpOnTruthy) {
					if (result === undefined || this.compileTimeHasBooleanValue) booleanJumps.push(this.emitJumpPlaceholder());
					else {
						if (this.compileTimeRelocValue !== null) this.emitLoadStaticConstant(result.target, this.compileTimeRelocValue);
						else this.emitLoadConst(result.target, this.compileTimeValue);
						jumps.push(this.emitJumpPlaceholder());
					}
				}
				return;
			}

			if (expression.kind === LuaSyntaxKind.UnaryExpression) {
				const unary = expression as LuaUnaryExpression;
				if (unary.operator === LuaUnaryOperator.Not) {
					this.compileConditionJumps(unary.operand, !jumpOnTruthy, booleanJumps);
					return;
				}
			}

			if (expression.kind === LuaSyntaxKind.BinaryExpression) {
				const binary = expression as LuaBinaryExpression;
				switch (binary.operator) {
					case LuaBinaryOperator.And:
						if (jumpOnTruthy) {
							const falseJumps: number[] = [];
							this.compileConditionJumps(binary.left, false, falseJumps);
							this.compileConditionJumps(binary.right, true, jumps, result);
							for (let i = 0; i < falseJumps.length; i += 1) {
								this.patchJump(falseJumps[i], this.code.length);
							}
							return;
						}
						this.compileConditionJumps(binary.left, false, jumps, result);
						this.compileConditionJumps(binary.right, false, jumps, result);
						return;
					case LuaBinaryOperator.Or:
						if (jumpOnTruthy) {
							this.compileConditionJumps(binary.left, true, jumps, result);
							this.compileConditionJumps(binary.right, true, jumps, result);
							return;
						}
						const trueJumps: number[] = [];
						this.compileConditionJumps(binary.left, true, trueJumps);
						this.compileConditionJumps(binary.right, false, jumps, result);
						for (let i = 0; i < trueJumps.length; i += 1) {
							this.patchJump(trueJumps[i], this.code.length);
						}
						return;
					case LuaBinaryOperator.Equal:
						this.emitComparison(OpCode.EQ, binary.left, binary.right, jumpOnTruthy);
						break;
					case LuaBinaryOperator.NotEqual:
						this.emitComparison(OpCode.EQ, binary.left, binary.right, !jumpOnTruthy);
						break;
					case LuaBinaryOperator.LessThan:
						this.emitComparison(OpCode.LT, binary.left, binary.right, jumpOnTruthy);
						break;
					case LuaBinaryOperator.LessEqual:
						this.emitComparison(OpCode.LE, binary.left, binary.right, jumpOnTruthy);
						break;
					case LuaBinaryOperator.GreaterThan:
						this.emitComparison(OpCode.LT, binary.left, binary.right, jumpOnTruthy, true);
						break;
					case LuaBinaryOperator.GreaterEqual:
						this.emitComparison(OpCode.LE, binary.left, binary.right, jumpOnTruthy, true);
						break;
					default:
						jumps.push(this.emitValueJump(expression, jumpOnTruthy, result));
						return;
				}
				booleanJumps.push(this.emitJumpPlaceholder());
				return;
			}

			jumps.push(this.emitValueJump(expression, jumpOnTruthy, result));
		});
		this.tempTop = tempBase;
	}

	// The branch of `a and b` / `a or b` that keeps a's value. A value already in
	// a register is tested there and copied only when the branch is taken
	// (lj_parse.c jmp_patchtestreg: ISTC/ISFC); any other value is computed in
	// the target.
	private emitValueJump(expression: LuaExpression, jumpOnTruthy: boolean, result: { target: number } | undefined): number {
		const op = jumpOnTruthy ? OpCode.JMPIF : OpCode.JMPIFNOT;
		if (result === undefined) return this.emitJumpPlaceholder(op, this.compileExpression(expression, OperandUse.Immediate));
		if (expression.kind !== LuaSyntaxKind.IdentifierExpression) {
			return this.emitJumpPlaceholder(op, this.compileExpression(expression, result.target));
		}
		const source = this.compileExpression(expression, OperandUse.Immediate);
		const jump = this.emitJumpPlaceholder(op, result.target);
		if (source !== result.target) {
			this.code[jump].b = source;
			// A temporary target is written before it is read on either path. A
			// local keeps its value when the branch falls through, where the other
			// operand can still read it (`x = y or x + 1`).
			this.code[jump].c = result.target >= this.localCount ? JUMP_COPY_DEFINES : JUMP_COPY_KEEPS;
		}
		return jump;
	}

	private compileLogicalExpression(expression: LuaBinaryExpression, target: number): void {
		const truthy = expression.operator === LuaBinaryOperator.Or;
		const values: number[] = [], booleans: number[] = [];
		this.compileConditionJumps(expression.left, truthy, values, { target, booleans });
		this.compileExpression(expression.right, target, 1);
		if (booleans.length !== 0) {
			const done = this.emitJumpPlaceholder();
			for (const jump of booleans) this.patchJump(jump, this.code.length);
			this.emitLoadBool(target, truthy);
			this.patchJump(done, this.code.length);
		}
		for (const jump of values) this.patchJump(jump, this.code.length);
	}

	private compileConcatExpression(expression: LuaBinaryExpression, target: number): void {
		const operands: LuaExpression[] = [];
		let right: LuaExpression = expression;
		while (right.kind === LuaSyntaxKind.BinaryExpression && right.operator === LuaBinaryOperator.Concat) {
			operands.push(right.left);
			right = right.right;
		}
		operands.push(right);
		const tempBase = this.tempTop;
		const useTarget = target >= this.localCount && target === tempBase;
		const base = useTarget ? target : this.allocTempBlock(operands.length);
		if (useTarget) {
			this.reserveTempRange(base, operands.length);
		}
		for (let index = 0; index < operands.length; index += 1) {
			this.compileExpression(operands[index], base + index, 1);
		}
		this.emitABC(OpCode.CONCAT, target, base, operands.length);
		if (!useTarget) {
			this.tempTop = tempBase;
		}
	}

	private compileRequireStatement(required: RequiredModule): void {
		if (required.kind !== 'const') this.markStaticModulePath(required.modulePath);
	}

	// A const module is its static value; a module whose body runs publishes its
	// root in a slot, initialized before the program's entry; a module without a
	// return yields true, as `require` does.
	private compileRequireExpression(required: RequiredModule, target: number, resultCount: number): void {
		switch (required.kind) {
			case 'const':
				this.emitLoadStaticValue(target, required.value);
				break;
			case 'runtime':
				this.markStaticModulePath(required.modulePath);
				this.emitModuleSlotRelocLoad(required.info.rootSlot, target);
				break;
			case 'plain':
				this.markStaticModulePath(required.modulePath);
				this.emitLoadBool(target, true);
				break;
		}
		if (resultCount > 1) {
			this.emitLoadNil(target + 1, resultCount - 1);
		}
	}

	private tryInlineCall(expression: LuaCallExpression, target: number, count: number): boolean {
		const proto = this.resolveCallProtoIndex(expression);
		if (proto === null) return false;
		const source = this.program.protoSource(proto);
		if (!source) return false;
		// Code identity does not identify a closure's cells. Only the frame
		// creating a lexical closure can substitute its own live bindings.
		if (!this.program.protoHasNoUpvalues(proto) && source.owner !== this.protoId) return false;
		const caller = this.inline;
		const sites = caller?.sites ?? ROOT_INLINE_CALL_SITES;
		const top = this.tempTop;
		const base = Math.max(top, target + count);
		const budget = this.budget ??= new InlineBudget();
		if (!budget.admit(source, this.protoId, sites, this.loopStack.length !== 0, base)) return false;

		// Actuals run in the caller, before the first parameter is in scope.
		// A surplus argument can still call, fault or mutate a later read.
		const fn = source.body.expression;
		const formals = source.body.parameters;
		const parameters = new Array<number>(formals.length);
		this.reserveTempRange(target, count);
		for (let i = 0; i < expression.arguments.length; ++i) {
			const actual = expression.arguments[i];
			if (i >= formals.length) {
				const scratch = this.allocTemp();
				this.compileExpression(actual, scratch);
				this.tempTop = scratch;
				continue;
			}
			const root = formals[i].root;
			const symbol = root.kind === 'declaration' ? root.declId : source.body.id;
			const written = source.environment.bindingUses.effects.get(symbol) & BindingEffect.Written;
			parameters[i] = this.compileExpression(actual, written ? this.allocTemp() : OperandUse.AcrossExpression);
		}
		if (expression.arguments.length < formals.length) {
			const missing = formals.length - expression.arguments.length;
			const start = this.allocTempBlock(missing);
			this.emitLoadNil(start, missing);
			for (let i = 0; i < missing; ++i) parameters[expression.arguments.length + i] = start + i;
		}

		const locals = this.localCount;
		const environment = this.environment;
		const initializers = this.initializers;
		const callRange = environment.semantics.locations.range(expression.span);
		const frame: InlineFrame & { source: FunctionSource } = {
			source, target, count, parameters, exits: [],
			sites: [...sites, { calleeFunctionId: source.id, callRange }],
		};
		this.inline = frame;
		this.environment = source.environment;
		this.initializers = undefined;
		this.localCount = this.tempTop;
		const bodyStart = this.code.length;
		this.emitBoundBody(source.body, source.environment.semantics.locations.range(fn.span));
		if (count && source.body.completion !== LuaCompletion.None) this.emitLoadNil(target, count);
		// The outermost body covers its descendants. Actuals above belong to the caller.
		if (!caller) this.inlinedWords += this.code.length - bodyStart;
		for (const exit of frame.exits) this.patchJump(exit, this.code.length);
		this.localCount = locals;
		this.tempTop = Math.max(top, target + count);
		this.initializers = initializers;
		this.environment = environment;
		this.inline = caller;
		return true;
	}

	private compileInlineReturn(frame: InlineFrame, values: readonly LuaExpression[]): void {
		let filled = 0;
		for (let index = 0; index < values.length; ++index) {
			const value = values[index];
			const remaining = frame.count - filled;
			if (remaining === 0) {
				const scratch = this.allocTemp();
				this.compileExpression(value, scratch);
				this.tempTop = scratch;
				continue;
			}
			const results = remaining > 1 && index === values.length - 1 && this.isMultiReturnExpression(value) ? remaining : 1;
			this.compileExpression(value, frame.target + filled, results);
			filled += results;
		}
		if (filled < frame.count) this.emitLoadNil(frame.target + filled, frame.count - filled);
		frame.exits.push(this.emitJumpPlaceholder());
	}

	// math.min and math.max of two single values: a comparison and a move.
	private scalarCallOperation(expression: LuaCallExpression): BinarySelection | undefined {
		if (expression.method !== null) return undefined;
		const args = expression.arguments;
		if (args.length !== 2 || this.isMultiReturnExpression(args[1])) return undefined;
		const callee = this.resolveStaticValue(expression.callee);
		if (callee?.kind !== 'function' || callee.value.kind !== 'builtin') return undefined;
		return callee.value.id === BuiltinFunctionId.Min ? BinarySelection.Min
			: callee.value.id === BuiltinFunctionId.Max ? BinarySelection.Max : undefined;
	}

	private compileCallExpression(expression: LuaCallExpression, target: number, resultOperand: number): Instruction | undefined {
		const resultCount = decodeValueCount(resultOperand, 0);
		if (this.program.optLevel >= 2 && resultCount === 1) {
			const op = this.scalarCallOperation(expression);
			if (op !== undefined) {
				this.releaseOperandSlot(target);
				// Keep both arguments live across a possible __lt call. A tie
				// leaves the first value in place, without a numeric conversion.
				const first = this.allocTemp();
				this.compileExpression(expression.arguments[0], first, 1);
				const second = this.compileExpression(expression.arguments[1], OperandUse.AcrossExpression);
				const min = op === BinarySelection.Min;
				this.emitABC(OpCode.LT, 1, min ? second : first, min ? first : second);
				this.emitABC(OpCode.MOV, first, second, 0);
				if (target !== first) this.emitABC(OpCode.MOV, target, first, 0);
				return;
			}
		}
		const required = this.resolveRequiredModule(expression);
		if (required !== undefined) {
			this.compileRequireExpression(required, target, resultCount);
			return;
		}
		this.checkBlua32ValueCall(expression);
		const methodName = expression.method?.name;
		const argCount = expression.arguments.length;
		const lastArg = argCount > 0 ? expression.arguments[argCount - 1] : null;
		const hasVarArg = lastArg !== null && this.isMultiReturnExpression(lastArg);
		if (this.program.optLevel === 3 && resultOperand !== 0 && !hasVarArg && !methodName
			&& (target >= this.localCount || (this.inline && target >= this.inline.target
				&& target + resultCount <= this.inline.target + this.inline.count))
			&& this.tryInlineCall(expression, target, resultCount)) return;
		const fixedArgCount = hasVarArg ? argCount - 1 : argCount;
		const resultSlots = resultCount > 0 ? resultCount : 1;
		const tempBase = this.tempTop;
		// Open tuples own the complete temporary suffix. Fixed calls may reuse only
		// the newest temporary; live locals and earlier expression values stay below A.
		const useTarget = resultOperand === 0 || (target >= this.localCount && target === tempBase - 1);
		const callBase = useTarget ? target : this.allocTemp();
		this.tempTop = callBase + 1;
		if (methodName) {
			this.compileExpression(expression.callee, callBase, 1);
			this.reserveTempRange(callBase, 2);
			const methodKey = this.program.constIndex(methodName);
			this.emitSelf(callBase, callBase, methodKey);
		} else {
			this.compileExpression(expression.callee, callBase, 1);
		}
		const argBase = callBase + (methodName ? 2 : 1);
		this.tempTop = argBase;
		for (let i = 0; i < fixedArgCount; i += 1) {
			const argReg = this.allocTemp();
			this.compileExpression(expression.arguments[i], argReg, 1);
			this.tempTop = argReg + 1;
		}
		let callArgs = fixedArgCount + (methodName ? 1 : 0);
		if (hasVarArg) {
			const argReg = this.allocTemp();
			this.compileExpression(expression.arguments[argCount - 1], argReg, 0);
			callArgs = 0;
		}
		this.growFrame(callBase + resultSlots, null);
		this.emitABC(OpCode.CALL, callBase, hasVarArg ? 0 : encodeFixedValueCount(callArgs), resultOperand);
		if (hasVarArg) this.code[this.code.length - 1].fixed = fixedArgCount + (methodName ? 1 : 0);
		if (!useTarget) {
			for (let i = 0; i < resultCount; i += 1) {
				this.emitABC(OpCode.MOV, target + i, callBase + i, 0);
			}
			this.tempTop = tempBase;
		} else {
			this.tempTop = callBase + resultSlots;
			return this.code[this.code.length - 1];
		}
	}

	// A blua32 member in a value call is one of its functions.
	private checkBlua32ValueCall(expression: LuaCallExpression): void {
		if (expression.method !== null || expression.callee.kind !== LuaSyntaxKind.MemberExpression) return;
		const callee = expression.callee as LuaMemberExpression;
		if (!this.isBlua32Intrinsic(callee.base) || BLUA32_FUNCTIONS.has(callee.member.name)) return;
		if (callee.member.name === 'trace' || callee.member.name === 'trace_sink') {
			throw this.refuse('intrinsic', `blua32.${callee.member.name} is a statement-only compiler intrinsic.`, callee);
		}
		throw this.refuse('intrinsic', `Unknown blua32 operation '${callee.member.name}'.`, callee.member);
	}

	private encodeConstOperand(constIndex: number): number {
		return -constIndex - 1;
	}

	private emitNilTemp(): number {
		const reg = this.allocTemp();
		this.emitLoadNil(reg, 1);
		return reg;
	}

	private isMultiReturnExpression(expression: LuaExpression): boolean {
		if (!isMultiReturnExpression(expression)) return false;
		if (expression.kind === LuaSyntaxKind.VarargExpression) return true;
		if (expression.kind !== LuaSyntaxKind.CallExpression) return false;
		if (this.resolveRequiredModule(expression) !== undefined) return false;
		if (this.program.optLevel >= 2) {
			if (this.scalarCallOperation(expression) !== undefined) return false;
			const protoIndex = this.resolveCallProtoIndex(expression);
			if (protoIndex !== null && this.program.protoSource(protoIndex)?.resultCount === 1) {
				return false;
			}
		}
		return true;
	}

	private emitDefaultReturn(): void {
		this.emitABC(OpCode.RET, 0, encodeFixedValueCount(0), 0);
	}



}

// These expressions consume their inputs before writing the destination.
// Constructors publish several writes, and conditional values may need the
// old destination on the other arm. Calls own a contiguous scratch window.
function canWriteLocalDirectly(value: LuaExpression): boolean {
	switch (value.kind) {
		case LuaSyntaxKind.CallExpression:
		case LuaSyntaxKind.TableConstructorExpression:
			return false;
		case LuaSyntaxKind.BinaryExpression:
			switch (value.operator) {
				case LuaBinaryOperator.And:
				case LuaBinaryOperator.Or:
				case LuaBinaryOperator.Equal:
				case LuaBinaryOperator.NotEqual:
				case LuaBinaryOperator.LessThan:
				case LuaBinaryOperator.LessEqual:
				case LuaBinaryOperator.GreaterThan:
				case LuaBinaryOperator.GreaterEqual:
					return false;
			}
	}
	return true;
}


/** A `global<const>` name, declared or by a collective declaration, is read-only (Lua 5.5 §3.3.7). */
function opForAssignment(operator: LuaAssignmentOperator): OpCode {
	switch (operator) {
		case LuaAssignmentOperator.AddAssign:
			return OpCode.ADD;
		case LuaAssignmentOperator.SubtractAssign:
			return OpCode.SUB;
		case LuaAssignmentOperator.MultiplyAssign:
			return OpCode.MUL;
		case LuaAssignmentOperator.DivideAssign:
			return OpCode.DIV;
		case LuaAssignmentOperator.ModulusAssign:
			return OpCode.MOD;
		case LuaAssignmentOperator.ExponentAssign:
			return OpCode.POW;
		default:
			throw new Error(`Unsupported assignment operator: ${operator}`);
	}
}

const buildNamePath = (parts: ReadonlyArray<string>): string => parts.join('.');

const buildDeclarationHint = (identifiers: ReadonlyArray<string>, method: LuaIdentifierExpression | null): string => {
	if (method !== null) {
		const prefix = identifiers.length > 0 ? `${buildNamePath(identifiers)}.` : '';
		return `decl:${prefix}${method.name}`;
	}
	return `decl:${buildNamePath(identifiers)}`;
};

const buildAssignmentHint = (path: ReadonlyArray<string>): string =>
	`assign:${buildNamePath(path)}`;

/**
 * Refusals accumulate across modules; any other throw is an internal compiler
 * fault. After a refusal the author sees the refusals, and the fault goes with
 * them: it is a compiler defect whatever the program.
 */
function collectDiagnostics(error: unknown, diagnostics: LuaDiagnostic[]): void {
	if (error instanceof LuaCompileError) diagnostics.push(...error.diagnostics);
	else if (diagnostics.length > 0) throw new LuaCompileError(diagnostics, error as Error);
	else throw error;
}

function requireEntrySource(options: CompileOptions, path: string): string {
	if (options.entrySource === undefined) {
		throw new Error(`[ProgramCompiler] Semantic binding requires source text for '${path}'.`);
	}
	return options.entrySource;
}

function requireModuleSource(module: ProgramModule): string {
	if (module.source === undefined) {
		throw new Error(`[ProgramCompiler] Semantic binding requires source text for module '${module.path}'.`);
	}
	return module.source;
}

/** The program's modules in module path order, so the program does not depend on the order it is given in. */
function sortProgramModules(modules: ReadonlyArray<ProgramModule>): ReadonlyArray<ProgramModule> {
	let sorted = modules;
	for (let index = 1; index < modules.length; index += 1) {
		if (modules[index].path < modules[index - 1].path) {
			sorted = modules.slice().sort((left, right) => left.path < right.path ? -1 : 1);
			break;
		}
	}
	for (let index = 1; index < sorted.length; index += 1) {
		if (sorted[index].path === sorted[index - 1].path) throw new Error(`[ProgramCompiler] Duplicate program module path '${sorted[index].path}'.`);
	}
	return sorted;
}

function buildCompilerSemanticFrontend(
	entryChunk: LuaChunk,
	modules: ReadonlyArray<ProgramModule>,
	options: CompileOptions,
	programDomain: ProgramCompileDomain,
): LuaSemanticFrontend {
	const entrySource = requireEntrySource(options, entryChunk.locations.path);
	const sources = [{
		path: entryChunk.locations.path,
		source: entrySource,
		chunk: entryChunk,
		analysis: buildLuaFileSemanticData(entrySource, entryChunk.locations.path, undefined, entryChunk),
	}];
	const moduleFiles = new Map<string, string>();
	for (let index = 0; index < modules.length; index += 1) {
		const module = modules[index];
		const source = requireModuleSource(module);
		moduleFiles.set(module.path, module.path);
		sources.push({
			path: module.path,
			source,
			chunk: module.chunk,
			analysis: buildLuaFileSemanticData(source, module.path, undefined, module.chunk),
		});
	}
	const moduleBindings = new Map(moduleFiles);
	for (const source of sources) {
		for (const reference of source.analysis.moduleReferences) {
			const target = resolveLuaRequirePath(moduleFiles, reference.value);
			if (target !== undefined) moduleBindings.set(reference.value, target);
		}
	}
	return buildLuaSemanticFrontend(sources, new Map(sources.map(source => [source.path, moduleBindings])), {
		extraGlobalNames: PROGRAM_BOOT_GLOBAL_NAMES[programDomain],
	});
}

function collectSemanticDiagnostics(frontend: LuaSemanticFrontend): LuaDiagnostic[] {
	const diagnostics: LuaDiagnostic[] = [];
	for (const file of frontend.snapshot.files) diagnostics.push(...frontend.getFile(file.file).diagnostics);
	return diagnostics;
}

function compileFunctionExpression(
	program: ProgramBuilder,
	expression: LuaFunctionExpression,
	parent: FunctionBuilder,
	protoId: string,
	functionDisplayName: string,
	moduleId: string,
	semantics: LuaSemanticFrontendFile,
	frontend: LuaSemanticFrontend,
): number {
	const builder = new FunctionBuilder(program, parent, {
		moduleId,
		protoId,
		functionDisplayName,
		semantics,
		frontend,
	});
	const source = builder.compileFunctionExpression(expression);
	const code = builder.getCode();
	const ranges = builder.getRanges();
	const globalSlotRelocs = builder.getGlobalSlotRelocs();
	const localSlots = builder.getLocalDebugSlots();
	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: ranges.length * INSTRUCTION_BYTES,
		numParams: source.body.parameters.length,
			isVararg: expression.hasVararg,
			maxStack: builder.getMaxStack(),
			...builder.getConstants(),
			upvalueDescs: builder.getUpvalueDescs(),
			programEntry: false,
	}, code, ranges, builder.getInlineCallSites(), globalSlotRelocs, builder.getStatementPoints(), localSlots, builder.getUpvalueBindings(), protoId, functionDisplayName, source, semantics.locations.range(expression.span));
	return protoIndex;
}

function compileSectionInitProto(
	program: ProgramBuilder,
	moduleId: string,
	range: LuaSourceRange,
	semantics: LuaSemanticFrontendFile,
	frontend: LuaSemanticFrontend,
): number {
	const protoId = buildSectionInitProtoId(moduleId);
	const functionDisplayName = 'section_init';
	const builder = new FunctionBuilder(program, null, { moduleId, protoId, functionDisplayName, semantics, frontend });
	builder.compileSectionInit(range);
	const code = builder.getCode();
	const ranges = builder.getRanges();
	const globalSlotRelocs = builder.getGlobalSlotRelocs();
	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: ranges.length * INSTRUCTION_BYTES,
		numParams: 0,
		isVararg: false,
		maxStack: builder.getMaxStack(),
		...builder.getConstants(),
		upvalueDescs: [],
		programEntry: true,
	}, code, ranges, builder.getInlineCallSites(), globalSlotRelocs, builder.getStatementPoints(), builder.getLocalDebugSlots(), [], protoId, functionDisplayName);
	return protoIndex;
}

function compileStartupProto(
	program: ProgramBuilder,
	moduleId: string,
	range: LuaSourceRange,
	semantics: LuaSemanticFrontendFile,
	frontend: LuaSemanticFrontend,
	sectionInitProtoIndex: number,
	entryProtoIndex: number,
	clearBootPrimitives: boolean,
): number {
	const protoId = buildStartupProtoId(moduleId);
	const functionDisplayName = 'startup';
	const builder = new FunctionBuilder(program, null, { moduleId, protoId, functionDisplayName, semantics, frontend });
	// The generated reset thunk belongs to the entry location, not a body range
	// that can cross several authored/generated sources in a composed program.
	const entryLocation = { path: range.path, start: range.start, end: range.start };
	builder.compileStartup(entryLocation, sectionInitProtoIndex, entryProtoIndex, clearBootPrimitives);
	const code = builder.getCode();
	const ranges = builder.getRanges();
	const globalSlotRelocs = builder.getGlobalSlotRelocs();
	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: ranges.length * INSTRUCTION_BYTES,
		numParams: 0,
		isVararg: false,
		maxStack: builder.getMaxStack(),
		...builder.getConstants(),
		upvalueDescs: [],
		programEntry: true,
	}, code, ranges, builder.getInlineCallSites(), globalSlotRelocs, builder.getStatementPoints(), builder.getLocalDebugSlots(), [], protoId, functionDisplayName);
	return protoIndex;
}

function compileInterruptProto(
	program: ProgramBuilder,
	moduleId: string,
	range: LuaSourceRange,
	semantics: LuaSemanticFrontendFile,
	frontend: LuaSemanticFrontend,
): number {
	const protoId = buildInterruptProtoId(moduleId);
	const functionDisplayName = 'irq';
	const builder = new FunctionBuilder(program, null, { moduleId, protoId, functionDisplayName, semantics, frontend });
	builder.compileInterruptEntry(range);
	const code = builder.getCode();
	const ranges = builder.getRanges();
	const globalSlotRelocs = builder.getGlobalSlotRelocs();
	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: ranges.length * INSTRUCTION_BYTES,
		numParams: 0,
		isVararg: false,
		maxStack: builder.getMaxStack(),
		...builder.getConstants(),
		upvalueDescs: [],
		programEntry: true,
	}, code, ranges, builder.getInlineCallSites(), globalSlotRelocs, builder.getStatementPoints(), builder.getLocalDebugSlots(), [], protoId, functionDisplayName);
	return protoIndex;
}

function compileExceptionProto(
	program: ProgramBuilder,
	moduleId: string,
	range: LuaSourceRange,
	semantics: LuaSemanticFrontendFile,
	frontend: LuaSemanticFrontend,
): number {
	const protoId = buildExceptionProtoId(moduleId);
	const functionDisplayName = 'exception';
	const builder = new FunctionBuilder(program, null, { moduleId, protoId, functionDisplayName, semantics, frontend });
	builder.compileExceptionEntry(range);
	const code = builder.getCode();
	const ranges = builder.getRanges();
	const globalSlotRelocs = builder.getGlobalSlotRelocs();
	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: ranges.length * INSTRUCTION_BYTES,
		numParams: 1,
		isVararg: false,
		maxStack: builder.getMaxStack(),
		...builder.getConstants(),
		upvalueDescs: [],
		programEntry: true,
	}, code, ranges, builder.getInlineCallSites(), globalSlotRelocs, builder.getStatementPoints(), builder.getLocalDebugSlots(), [], protoId, functionDisplayName);
	return protoIndex;
}

export function compileLuaChunkToProgram(
	chunk: LuaChunk,
	modules: ReadonlyArray<ProgramModule>,
	options: SystemCompileOptions,
): CompiledSystemProgram;
export function compileLuaChunkToProgram(
	chunk: LuaChunk,
	modules?: ReadonlyArray<ProgramModule>,
	options?: CartCompileOptions,
): CompiledCartProgram;
export function compileLuaChunkToProgram(
	chunk: LuaChunk,
	modules: ReadonlyArray<ProgramModule> = EMPTY_PROGRAM_MODULES,
	options: CompileOptions = {},
): CompiledProgram {
	const optLevel = options.optLevel ?? 0;
	const programDomain: ProgramCompileDomain = options.programDomain === 'system'
		? 'system'
		: 'cart';
	const programModules = sortProgramModules(modules);
	const compiledModulePaths = new Array<string>(programModules.length + 1);
	compiledModulePaths[0] = chunk.locations.path;
	for (let index = 0; index < programModules.length; index += 1) {
		compiledModulePaths[index + 1] = programModules[index].path;
	}
	const frontend = buildCompilerSemanticFrontend(chunk, programModules, options, programDomain);
	const semanticDiagnostics = collectSemanticDiagnostics(frontend);
	if (semanticDiagnostics.length > 0) throw new LuaCompileError(semanticDiagnostics);
	const system = options.system ?? EMPTY_SYSTEM_VIEW;
	const moduleCompileContext = buildModuleCompileContext(programModules, frontend, {
		globalValue: name => globalStaticValue(programDomain, system, name),
		system,
	});
	const programBuilder = new ProgramBuilder(
		optLevel,
		programDomain,
		options.traceStatements ?? 'erase',
		options.preloadModules ?? [],
		compiledModulePaths,
		new StructTypes(frontend.snapshot, createCompilerStaticBindings(frontend.snapshot, moduleCompileContext)),
	);
	programBuilder.system = system;
	const diagnostics = programBuilder.diagnostics;
	for (const info of moduleCompileContext.modulesByPath.values()) {
		if (info.constModule === null) programBuilder.recordModuleRootSlot(info.rootSlot);
	}
	for (let index = 0; index < programModules.length; index += 1) {
		const module = programModules[index];
		const info = moduleCompileContext.modulesByPath.get(module.path);
		if (info === undefined || !info.staticStorage) {
			continue;
		}
		const builder = new FunctionBuilder(programBuilder, null, {
			moduleId: module.path,
			protoId: buildModuleProtoId(module.path),
			functionDisplayName: 'module',
			semantics: frontend.getFile(module.path),
			frontend,
			moduleCompileContext,
			moduleCompileInfo: info,
		});
		try {
			builder.compileStaticModuleScope(module.chunk, info.constModule);
			builder.compileStaticStorage(collectStaticStorageDeclarations(module.chunk, frontend.getFile(module.path)));
		} catch (error) {
			collectDiagnostics(error, diagnostics);
		}
	}
	// A const module's functions compile once its static values are known, each
	// as a ROM function: it may capture nothing, whatever it executes. Inlining
	// needs compiled callees, so dependencies compile first.
	const constFunctionModules = programModules.filter(module => {
		const constModule = moduleCompileContext.modulesByPath.get(module.path)?.constModule;
		return constModule !== null && constModule !== undefined && constModule.functions.length > 0;
	});
	const staticInitializerRequests = optLevel === 3 ? new Map<string, Set<string>>() : undefined;
	const constFunctionOrder = optLevel === 3
		? orderLuaModuleBodies(constFunctionModules, moduleCompileContext.moduleDependenciesByPath)
		: constFunctionModules;
	for (const module of constFunctionOrder) {
		const info = moduleCompileContext.modulesByPath.get(module.path)!;
		const constModule = info.constModule!;
		try {
			const semantics = frontend.getFile(module.path);
			const staticScope = new FunctionBuilder(programBuilder, null, {
				moduleId: module.path,
				protoId: buildModuleProtoId(module.path),
				functionDisplayName: 'module',
				semantics,
				frontend,
				moduleCompileContext,
				moduleCompileInfo: info,
				staticInitializerRequests,
			});
			staticScope.compileStaticModuleScope(module.chunk, constModule);
			for (const fn of constModule.functions) {
				const protoIndex = compileFunctionExpression(programBuilder, fn.expression, staticScope, fn.protoId, fn.displayName, module.path, semantics, frontend);
				if (!programBuilder.protoHasNoUpvalues(protoIndex)) {
					const capturedLocal = programBuilder.lexicalDeclarations[programBuilder.protoUpvalueBindings[protoIndex][0]];
					throw compileError('const-module', `Const module '${module.path}' function '${fn.displayName}' captures '${capturedLocal.name}', which has no value before the program runs; a const module's functions may capture nothing.`, semantics.locations.range(fn.expression.span));
				}
			}
		} catch (error) {
			collectDiagnostics(error, diagnostics);
		}
	}
	if (programDomain === 'system' && options.publicModules !== undefined) {
		const table = new ProgramStaticTable();
		for (const path of options.publicModules) {
			const constModule = moduleCompileContext.modulesByPath.get(path)?.constModule;
			if (!constModule) {
				throw new Error(`[ProgramCompiler] Public module '${path}' is not a const module of the system program.`);
			}
			table.set({ kind: 'string', value: path }, constModule.value);
		}
		programBuilder.moduleTable = programBuilder.romTableIndex(table);
	}
	if (programDomain === 'system' && options.stringIndexModule !== undefined) {
		const path = options.stringIndexModule;
		const value = moduleCompileContext.modulesByPath.get(path)?.constModule?.value;
		if (value === undefined || value.kind !== 'table' || value.table.kind !== 'program') {
			throw new Error(`[ProgramCompiler] String index module '${path}' is not a const module of the system program that exports a table.`);
		}
		programBuilder.stringIndex = programBuilder.romTableIndex(value.table);
	}
	if (diagnostics.length > 0) throw new LuaCompileError(diagnostics);
	const moduleId = chunk.locations.path;
	const entryProtoId = buildEntryProtoId(moduleId);
	let entryProtoIndex = -1;
	let startupProtoIndex = -1;
	let sectionInitProtoIndex = -1;
	let irqProtoIndex = -1;
	let exceptionProtoIndex = -1;
	const entryBuilder = new FunctionBuilder(programBuilder, null, {
		moduleId,
		protoId: entryProtoId,
		functionDisplayName: 'entry',
		semantics: frontend.getFile(chunk.locations.path),
		frontend,
		moduleCompileContext,
	});
	if (staticInitializerRequests !== undefined) {
		for (const module of constFunctionModules) {
			const roots = staticInitializerRequests.get(module.path);
			if (roots === undefined) continue;
			try {
				for (const path of roots) entryBuilder.markStaticModulePath(path);
			} catch (error) {
				collectDiagnostics(error, diagnostics);
			}
		}
		if (diagnostics.length > 0) throw new LuaCompileError(diagnostics);
	}
	try {
		for (const path of programBuilder.preloadModules) {
			entryBuilder.markStaticModulePath(path);
		}
		entryBuilder.compileChunk(chunk);
		const entryCode = entryBuilder.getCode();
		const entryRanges = entryBuilder.getRanges();
		const entryGlobalSlotRelocs = entryBuilder.getGlobalSlotRelocs();
		const entryLocalSlots = entryBuilder.getLocalDebugSlots();
		entryProtoIndex = programBuilder.addProto({
			entryPC: 0,
			codeLen: entryRanges.length * INSTRUCTION_BYTES,
			numParams: 0,
			isVararg: false,
			maxStack: entryBuilder.getMaxStack(),
			...entryBuilder.getConstants(),
			upvalueDescs: entryBuilder.getUpvalueDescs(),
			programEntry: false,
		}, entryCode, entryRanges, entryBuilder.getInlineCallSites(), entryGlobalSlotRelocs, entryBuilder.getStatementPoints(), entryLocalSlots, entryBuilder.getUpvalueBindings(), entryProtoId, 'entry');
	} catch (error) {
		collectDiagnostics(error, diagnostics);
	}
	for (let i = 0; i < programModules.length; i += 1) {
		const module = programModules[i];
		// A const module's body never runs: its value is static, its functions
		// compiled above.
		const moduleInfo = moduleCompileContext.modulesByPath.get(module.path);
		if (moduleInfo && moduleInfo.constModule) {
			continue;
		}
		const moduleProtoId = buildModuleProtoId(module.path);
		const builder = new FunctionBuilder(programBuilder, null, {
			moduleId: module.path,
			protoId: moduleProtoId,
			functionDisplayName: 'module',
			semantics: frontend.getFile(module.path),
			frontend,
			moduleCompileContext,
			moduleCompileInfo: moduleCompileContext.modulesByPath.get(module.path),
		});
		try {
			builder.compileChunk(module.chunk);
			const code = builder.getCode();
			const ranges = builder.getRanges();
			const globalSlotRelocs = builder.getGlobalSlotRelocs();
			const localSlots = builder.getLocalDebugSlots();
			const protoIndex = programBuilder.addProto({
				entryPC: 0,
				codeLen: ranges.length * INSTRUCTION_BYTES,
				numParams: 0,
				isVararg: false,
				maxStack: builder.getMaxStack(),
				...builder.getConstants(),
				upvalueDescs: builder.getUpvalueDescs(),
				programEntry: false,
			}, code, ranges, builder.getInlineCallSites(), globalSlotRelocs, builder.getStatementPoints(), localSlots, builder.getUpvalueBindings(), moduleProtoId, 'module');
			programBuilder.recordModuleProto(module.path, protoIndex);
		} catch (error) {
			collectDiagnostics(error, diagnostics);
		}
	}
	if (diagnostics.length > 0) throw new LuaCompileError(diagnostics);
	const entrySemantics = frontend.getFile(chunk.locations.path);
	sectionInitProtoIndex = compileSectionInitProto(programBuilder, moduleId, chunk.locations.range(chunk.span), entrySemantics, frontend);
	irqProtoIndex = compileInterruptProto(programBuilder, moduleId, chunk.locations.range(chunk.span), entrySemantics, frontend);
	exceptionProtoIndex = compileExceptionProto(programBuilder, moduleId, chunk.locations.range(chunk.span), entrySemantics, frontend);
	if (programDomain === 'system') {
		for (let index = 0; index < programModules.length; index += 1) {
			entryBuilder.markStaticModulePath(programModules[index].path);
		}
	}
	startupProtoIndex = compileStartupProto(
		programBuilder,
		moduleId,
		chunk.locations.range(chunk.span),
		entrySemantics,
		frontend,
		sectionInitProtoIndex,
		entryProtoIndex,
		programDomain === 'system',
	);
	const {
		program,
		metadata,
		globalSlotRelocs,
		constValueRelocs,
		storageRelocs,
		data,
		bss,
		rodataBytes,
		rodataSymbols,
		staticModulePaths,
	} = programBuilder.buildProgram(frontend);
	if (programDomain === 'system') {
		return {
			domain: 'system',
			program,
			metadata,
			entryProtoIndex,
			startupProtoIndex,
			sectionInitProtoIndex,
			irqProtoIndex,
			exceptionProtoIndex,
			moduleProtoMap: program.moduleProtoMap,
			staticModulePaths,
			globalSlotRelocs,
			constValueRelocs,
			storageRelocs,
			data,
			bss,
			rodataBytes,
			rodataSymbols,
		};
	}
	return {
		domain: 'cart',
		program,
		metadata,
		entryProtoIndex,
		startupProtoIndex,
		sectionInitProtoIndex,
		irqProtoIndex,
		exceptionProtoIndex,
		moduleProtoMap: program.moduleProtoMap,
		staticModulePaths,
		globalSlotRelocs,
		constValueRelocs,
		storageRelocs,
		data,
		bss,
		rodataBytes,
		rodataSymbols,
	};
}
// end normalized-body-acceptable
// end repeated-sequence-acceptable
