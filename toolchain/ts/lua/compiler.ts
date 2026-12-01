import { planDebugWordValues, type DebugWordValues } from './compiler/optimizer/debug_word_values';
import { SourceTypes } from './static/source_types';
import type { ProgramSignature, ProgramFunctionEnvironment } from './compiler/signature';
import { Blua32Effect } from '../../../machine/ts/spec/blua32/type_format';
import { RecordTypeKind, RECORD_NULLABLE, RECORD_HEADER_BYTES, recordBaseKind, recordReferenceTag, recordTypeName, type ProgramRecordType, type ProgramTypeReference } from './compiler/record_types';
import { STOCK_FUNCTION_CONTRACT_ACCEPTS, STOCK_MANAGED_RESERVE, STOCK_MANAGED_PUBLISH, STOCK_MANAGED_BARRIER } from './compiler/program';
import type { ScalarIntrinsic } from './scalar_intrinsics';
import { allocateCallInputs, collectCallInputs, type WordInputSite } from './compiler/optimizer/call_inputs';
import { computeInstructionLivenessAt } from './compiler/optimizer/liveness';
import { isWordArithmetic, lowerBinary32Store, lowerDynamicNegate, lowerWordArithmetic, lowerWordBitwise, isWordBitwise, lowerWordComparison, selectRawFloatProducer, selectWordNumericOperation } from './compiler/word_numeric';
import { emitWordValuePayload, emitWordValueTag } from './compiler/word_values';
import { incomingTupleLifetime, planCallRootMaps } from './compiler/optimizer/word_roots';
import { inferWordHomeTypes, planWordFrame, type WordFrame, type WordLanes } from './compiler/optimizer/word_frame';
import { planWordTagWrites } from './compiler/optimizer/word_tags';
import { boundedReturnCount, returnTypes, inferSsaValueTypes, nullableWordReference, tagMask, SsaValueType, WordValueWidth, wordValueWidth, type SsaValueTypeObserver } from './compiler/optimizer/value_types';
import { layoutPhysicalBranches, resolveStackMapContinuations, type BranchLayoutBody } from './compiler/physical_branch_layout';
import { ValueOperation, NumericOperation, MemoryOperation, TableOperation, ReturnSource, CallOperation, type InstructionOperation, decodeValueCount, encodeFixedValueCount } from './compiler/ir_opcode';
import { ValueTag } from '../../../machine/ts/spec/blua32/value_tag';
import { RegisterJumpMode, ValueMoveKind } from '../../../machine/ts/spec/blua32/instruction_format';
import { orderLuaModuleBodies, selectLuaProgramModules } from './compiler/module_graph';
// start repeated-sequence-acceptable -- Program codegen keeps opcode/slot emission direct; helper extraction would add dispatch in compile hot paths.
// start normalized-body-acceptable -- Resolver/emitter specializations share shapes but preserve distinct compiler ownership.
import type { FileSemanticData } from './semantic/model';
import { FileRegisterLifetimes } from './compiler/register_lifetimes';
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
	type LuaMemberExpression,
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
import { findLuaModuleExport } from './semantic/module_bindings';
import { OPCODE_COUNT, OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { integerConstant, numberConstantKey, numberConstantValue, numberConstantText, type NumberConstant } from './number';
import type { SourcePosition, SourceRange } from './source_range';
import { sourceRangesEqual } from './source_range';
import { sourceRangeKey } from './semantic/source_range';
import type { LuaCaptureLayout } from './compiler/capture_layout';
import type {
	LexicalDeclarationDebug,
	InlineCallSite,
	LocalSlotDebug,
	LocatedLocalSlotDebug,
	OuterBindingDebug,
	LocatedOuterBindingDebug,
	Program,
	ProgramConstant,
	LinkedProgramConstant,
	ProgramFunctionSymbol,
	ProgramInitParticipant,
	ProgramMetadata,
	ProgramModuleExport,
	ProgramModuleProto,
	ProgramResumePoint,
	ProgramSoftwareFrameDebug,
	ProgramStatementPoint,
	Proto,
	ProgramCapture,
} from './compiler/program';
import { buildInitParticipantSlotName, programModuleExportKey, STOCK_GLOBAL_READ, STOCK_SYSTEM_GLOBAL_READ, STOCK_GLOBAL_WRITE, STOCK_SYSTEM_GLOBAL_WRITE, STOCK_INDIRECT_ENTRY, STOCK_CALLBACK_PENDING_ADDRESS, STOCK_CONCAT, STOCK_LENGTH, STOCK_POWER, STOCK_NEGATE, STOCK_FLOAT_DECODE, STOCK_BINARY32_ENCODE, STOCK_BINARY64_ENCODE, STOCK_TABLE_INDEX, STOCK_TABLE_ASSIGNMENT, STOCK_TABLE_CONSTRUCTOR } from './compiler/program';
import { ROOT_INLINE_CALL_SITES } from './compiler/inline_debug';
import { optimizeInstructions, optimizeWordInstructions, removeUnreachable, type Instruction, type PreparedInstructionSet, type OptimizationContext, type OptimizationLevel } from './compiler/optimizer';
import { computeMaxRegister } from './compiler/optimizer/instructions';
import { allocateFrameSlots, type FrameSlotAllocation } from './compiler/optimizer/frame_slots';
import { lowerWindowCalls, type WindowBodyLowering } from './compiler/window_calls';
import { appendProgramWordRange, type ProgramWordRange } from './compiler/word_range';
import { applyInstructionExpansions, isSkipInstruction } from './compiler/control_flow';
import { encodeWideIntegerLoad, MAX_ABX_REGISTER_A } from './compiler/wide_integer';
import { encodeWideConstantLoad } from './compiler/wide_constant';
import { tableLiteralData } from './compiler/table_literal_data';
import { StockTableField } from '../firmware/stock_object_layout';
import { staticLuaTableFieldName } from './syntax/table_fields';
import { predictTableShapes, type TableShapes } from './compiler/table_shapes';
import { lowerTableAccesses } from './compiler/table_access';
import { analyzeTableAccesses } from './compiler/table_access_facts';
import { planTableAccesses, type TableAccessPlan } from './compiler/table_operations';
import {
	buildModuleCompileContext,
	type ConstExportValue,
	type ModuleCompileContext,
	type ModuleCompileInfo,
	type ProgramModule,
} from './compiler/passes/module_contract';
import { extractAssignmentPath } from './compiler/passes/expression_paths';
import { appendModuleExportPathKey, buildModuleExportSlotName, buildModuleInitializedSlotName } from './module_path';
import { collectStaticStorageDeclarations, type StaticStorageDeclaration } from './compiler/passes/static_storage';
import { collectStaticFunctionExports } from './compiler/passes/static_functions';
import { collectLexicalFunctions, type LexicalFunction } from './compiler/passes/lexical_functions';
import { validateInitParticipantPlacement } from './compiler/passes/init_participants';
import { assertStaticFunctionInstructionSet, staticLaneForbiddenOpcodeReason } from './compiler/passes/static_proto_contract';
import { toLuaModulePath } from './module_path';
import {
	encodeProgramObjectSections,
	type ProgramCodeFunctionTarget,
	type ProgramConstValueReloc,
	type ProgramRodataConstReloc,
	type ProgramObjectDataSection,
	type ProgramDataSymbol,
	type ProgramObjectBssSection,
	type ProgramBssSymbol,
	type ProgramRodataSymbol,
	type ProgramCartObjectImage,
	type ProgramObjectImage,
	type ProgramImageConstReloc,
	type ProgramLinkValueExpression,
	type ProgramSystemObjectImage,
} from './compiler/program_object';
import {
	MAX_LOW_OPERAND, MAX_DISPLACED_MEMORY_WORD_OFFSET, EXT_A_BITS, EXT_B_BITS, EXT_BX_BITS, EXT_C_BITS, INSTRUCTION_BYTES, MAX_BX_BITS, MAX_WIDE_RK_CONST, MAX_EXT_CONST, MAX_EXT_REGISTER_BC, MAX_OPERAND_BITS, MAX_SIGNED_BX, MIN_SIGNED_BX, writeInstruction } from '../../../machine/ts/spec/blua32/instruction_format';
import { buildLuaSemanticFrontend, type LuaBoundReference, type LuaSemanticFrontend, type LuaSemanticFrontendFile } from './semantic/frontend';
import { findLuaLexicalBindingAt } from './semantic/scope_query';
import { ValueKindFlowAnalyzer, type SymbolFlowState } from './compiler/compile_value_flow';
import { resolveCompileTimeNumberBinaryOperator } from './compiler/compile_time_number';
import { SYSTEM_ROM_VECTOR_HANDLER_NAME_SET, SYSTEM_STARTUP_MODULE_PATH, type ProgramCompileDomain } from './compiler/system_boot_symbols';
import { getLuaJumpBindings } from './analysis/jumps';
import { LuaSyntaxError } from './errors';
import { stringLiteralValue } from './syntax/literals';
import { buildLuaFileSemanticData, type Decl } from './semantic/model';
import {
	IMPLICIT_SELF_SYMBOL_HANDLE,
	getBoundDeclaration as getResolvedDeclaration,
	getBoundIdentifierReference as getResolvedIdentifierReference,
	getReferenceSymbolHandle as getResolvedReferenceSymbolHandle,
} from './compiler/bound_reference';
import {
	classifyAssignmentTargetPreparation,
	classifyFunctionDeclarationTarget,
} from './compiler/target_semantics';
import { MemoryAccessKind, VALUE_MEMORY_TAG_OFFSET } from '../../../machine/ts/spec/blua32/memory_access_kind';
import { getMemoryAccessKindForName, type SourceMemoryAccessKind } from './memory_access_syntax';
import { StructTypes, indexedStructType, wordArrayType, type StructResolvedType } from './static/struct_types';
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
import {
	COP0_BACKING, COP0_CAPACITY, COP0_EBASIS, COP0_EBACKING, COP0_ECAPACITY, COP0_XBACKING, COP0_XCAPACITY,
	COP0_BAD_ADDRESS, COP0_RAM_END, COP0_CAUSE, COP0_EPC, COP0_EDOMAIN, COP0_EVENT_CYCLES, COP0_SVC_OPERANDS,
	COP0_IRQ_VECTOR, COP0_STATUS, COP0_SYSTEM_VECTOR,
	COP0_STRING_INDEX_TABLE,
} from '../../../machine/ts/spec/blua32/cop0';
import {
	buildProgramDebugPoints,
	buildProgramStatementPoints,
} from './compiler/execution_points';
import {
	mapLuaSourcePosition,
	mapProgramMetadataSourceRanges,
	type LuaSourceMap,
} from './compiler/source_map';

type InitParticipantBinding = ProgramInitParticipant & {
	objectSlot: number;
};

type CompiledProgramBase = {
	program: Program;
	metadata: ProgramMetadata;
	entryProtoIndex: number;
	startupProtoIndex: number;
	sectionInitProtoIndex: number;
	irqProtoIndex: number;
	exceptionProtoIndex: number;
	initProtoIndex: number | null;
	moduleProtoMap: Map<string, number>;
	staticModulePaths: string[];
	constValueRelocs: ProgramConstValueReloc[];
	rodataConstRelocs: ProgramRodataConstReloc[];
	data: ProgramObjectDataSection;
	bss: ProgramObjectBssSection;
	rodataBytes: Uint8Array;
	rodataSymbols: ProgramRodataSymbol[];
	recordTypes: readonly ProgramRecordType[];
	recordImports: readonly ProgramRecordType[];
	signatures: readonly ProgramSignature[];
	signatureImports: readonly ProgramSignature[];
};

export type CompiledSystemProgram = CompiledProgramBase & {
	domain: 'system';
	resetProtoIndex: number;
	managedEntryProtos: ReadonlyMap<string, number>;
	constRelocs: ProgramImageConstReloc[];
};

export type CompiledCartProgram = CompiledProgramBase & {
	domain: 'cart';
	constRelocs: ProgramImageConstReloc[];
};

export type CompiledProgram =
	| CompiledSystemProgram
	| CompiledCartProgram;

export function encodeCompiledProgramObject(compiled: CompiledSystemProgram): ProgramSystemObjectImage;
export function encodeCompiledProgramObject(compiled: CompiledCartProgram): ProgramCartObjectImage;
export function encodeCompiledProgramObject(compiled: CompiledProgram): ProgramObjectImage {
	const vectors = {
		resetProtoIndex: compiled.domain === 'system' ? compiled.resetProtoIndex : compiled.startupProtoIndex,
		sectionInitProtoIndex: compiled.sectionInitProtoIndex,
		irqProtoIndex: compiled.irqProtoIndex,
		exceptionProtoIndex: compiled.exceptionProtoIndex,
		initProtoIndex: compiled.initProtoIndex,
	};
	const sections = encodeProgramObjectSections(
		compiled.program,
		compiled.staticModulePaths,
		compiled.data,
		compiled.bss,
		compiled.rodataBytes,
		compiled.rodataSymbols,
		compiled.recordTypes,
		compiled.recordImports,
		compiled.signatures,
		compiled.signatureImports,
	);
	if (compiled.domain === 'system') {
		return {
			domain: 'system',
			vectors,
			sections,
			link: {
				constRelocs: compiled.constRelocs,
				constValueRelocs: compiled.constValueRelocs,
				rodataConstRelocs: compiled.rodataConstRelocs,
				symbols: {
					protoIds: compiled.metadata.protoIds,
					globalNames: compiled.metadata.globalNames,
					systemGlobalNames: compiled.metadata.systemGlobalNames,
					exportProtoIdBySlot: compiled.metadata.exportProtoIdBySlot,
					initParticipants: compiled.metadata.initParticipants,
				},
			},
		};
	}
	return {
		domain: 'cart',
		vectors,
		sections,
		link: {
			constRelocs: compiled.constRelocs,
			constValueRelocs: compiled.constValueRelocs,
			rodataConstRelocs: compiled.rodataConstRelocs,
			symbols: {
				protoIds: compiled.metadata.protoIds,
				globalNames: compiled.metadata.globalNames,
				systemGlobalNames: compiled.metadata.systemGlobalNames,
				exportProtoIdBySlot: compiled.metadata.exportProtoIdBySlot,
				initParticipants: compiled.metadata.initParticipants,
			},
		},
	};
}

type CompileError = {
	path: string;
	stage: 'entry' | 'module';
	message: string;
};

export type GuestStatementProbe = { modules: ReadonlySet<string>; portModule: string };
type CompileOptionsBase = {
	biosRecordTypes?: readonly ProgramRecordType[];
	biosSignatures?: readonly ProgramSignature[];
	observeValueTypes?: SsaValueTypeObserver;
	statementProbe?: GuestStatementProbe;
	optLevel?: OptimizationLevel;
	entrySource?: string;
	entrySourceMap?: LuaSourceMap;
	/** Authored entry location when a build composes an executable wrapper around it. */
	entryOrigin?: LuaSourceRange;
	traceStatements?: TraceStatementSelection;
	/** Initialize these source modules and their dependencies before entry dependencies. */
	preloadModules?: readonly string[];
	captureLayout?: LuaCaptureLayout;
	/** Keep the String slots of an installed image. Other constants can be rebuilt. */
	installedConstants?: readonly LinkedProgramConstant[];
	/** Preserve addresses of retained BSS declarations in a live build. */
	installedBss?: { byteCount: number; offsets: ReadonlyMap<string, number> };
};

export type ManagedEntry = { readonly symbol: string; readonly path: string; readonly callable?: true; readonly hardware?: true; readonly activationRecord?: string };

export type SystemCompileOptions = CompileOptionsBase & {
	programDomain: 'system';
	/** Authored cold reset vector; never a module initializer. */
	resetModule?: string;
	/** Authored maskable interrupt vector. Top-level return exits the exception. */
	irqModule?: string;
	/** Authored direct System exception vector; top-level return performs RFE. */
	exceptionModule?: string;
	/** Capture-free function bodies entered by software, never module initializers. */
	managedEntries?: readonly ManagedEntry[];
	physicalEntries?: readonly ProgramFunctionSymbol[];
	/** Complete set of static symbols that must accept the language calling convention. */
	linkedStaticExports?: readonly ProgramFunctionSymbol[];
	biosFunctions?: never;
};

type CartCompileOptions = CompileOptionsBase & {
	programDomain?: 'cart';
	biosFunctions?: ReadonlyArray<ProgramFunctionSymbol>;
};

type CompileOptions =
	| SystemCompileOptions
	| CartCompileOptions;

const EMPTY_PROGRAM_MODULES: ReadonlyArray<ProgramModule> = [];
const EMPTY_SYMBOL_FLOW_STATE: SymbolFlowState = new Map();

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
	locals: LocalBinding[];
	range: SourceRange;
};

type LocalBindingKind = 'local' | 'const' | 'parameter' | 'receiver';

type RelocatableConstExportValue = Extract<ConstExportValue, {
	kind: 'bss_addr' | 'data_addr' | 'rodata_addr' | 'link_value';
}>;

type CompileTimeLinkValue = Extract<RelocatableConstExportValue, { kind: 'link_value' }>;
type CompileTimeNumericValue = StaticNumericValue<CompileTimeLinkValue>;

type LocalBinding = {
	cellReg?: number;
	cellType?: ProgramTypeReference;
	scope: ScopeFrame;
	symbolHandle: string;
	name: string;
	reg: number;
	debugSlotIndex: number;
	declarationIndex: number;
	kind: LocalBindingKind;
	constValue: ProgramConstant | null;
	hasConstValue: boolean;
	constNumberValue: NumberConstant;
	hasConstNumberValue: boolean;
	constBooleanValue: boolean;
	hasConstBooleanValue: boolean;
	constRelocValue: RelocatableConstExportValue | null;
	constClosureProtoIndex: number | null;
	moduleBinding: ModuleBinding | null;
	structView: StructView | null;
};

type ModuleBindingBase = {
	modulePath: string;
	exportPathKey: string;
	exportDepth: number;
};

type SourceModuleBinding = ModuleBindingBase & {
	kind: 'source';
	moduleInfo: ModuleCompileInfo;
};

type InstalledModuleBinding = ModuleBindingBase & {
	kind: 'installed';
};

type ModuleBinding = SourceModuleBinding | InstalledModuleBinding;

type RequireModuleBinding = ModuleBinding | {
	kind: 'unshaped';
	modulePath: string;
};

type ModuleFunctionTarget =
	| (ProgramFunctionSymbol & { kind: 'export_proto' })
	| { kind: 'bios_function'; importIndex: number };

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
	rodataConstRelocs: ProgramRodataConstReloc[];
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
	| { kind: 'capture'; capture: ProgramCapture }
	| { kind: 'global'; slot: number; system: boolean }
	| { kind: 'record'; ownerReg: number; offsetReg?: number; byteOffset: number; type: ProgramTypeReference }
	| { kind: 'table'; tableReg: number; keyConst?: number; keyReg?: number }
	| { kind: 'cop0'; register: number }
	| { kind: 'memoryPair'; addrReg: number; addrOffsetBytes: number }
	| { kind: 'memory'; accessKind: SourceMemoryAccessKind; addrConst?: number; addrReg?: number; addrOffsetBytes?: number };

const RK_B = 1;
const RK_C = 2;
const INIT_HAS_VALUE = 1 << 0;
const INIT_HAS_NUMBER = 1 << 1;
const INIT_HAS_BOOLEAN = 1 << 2;
const INIT_HAS_VALUE_REG = 1 << 3;
const INIT_HAS_CLOSURE_PROTO = 1 << 4;
const INIT_HAS_MODULE_BINDING = 1 << 5;


const isSignedBxOp = (op: OpCode): boolean => op === OpCode.KSMI;

const isDisplacedMemoryOp = (op: OpCode): boolean =>
	op === OpCode.LOAD_MEM_D
	|| op === OpCode.STORE_MEM_D
	|| op === OpCode.STORE_MEM_WORDS_D;

const MAX_DISPLACED_MEMORY_BYTE_OFFSET = MAX_DISPLACED_MEMORY_WORD_OFFSET << 2;

const MAX_SPECIALIZED_TABLE_OPERAND = MAX_EXT_REGISTER_BC;

const isSmallSignedImmediate = (value: number): boolean =>
	value >= MIN_SIGNED_BX && value <= MAX_SIGNED_BX;


class ProgramBuilder {
	public readonly activationRecordWords = new Map<number, number>();
	public readonly constPool: ProgramConstant[];
	public readonly optLevel: OptimizationLevel;
	private readonly constSlotByValue: Map<null | boolean | string | number, number>;
	private nextConstantSlot = 0;
	private readonly systemGlobalNames: string[] = [];
	private readonly systemGlobalSlotByName: Map<string, number> = new Map();
	private readonly globalNames: string[] = [];
	private readonly globalSlotByName: Map<string, number> = new Map();
	public readonly protos: Proto[] = [];
	public readonly protoCode: Uint8Array[] = [];
	private readonly physicalCodeOwners: FunctionBuilder[] = [];
	private readonly indirectCodeConstantSlots = new Set<number>();
	public readonly functionDefinitions: Array<SourceRange | null> = [];
	public readonly protoRanges: ReadonlyArray<SourceRange | null>[] = [];
	public readonly protoInlineCallSites: ReadonlyArray<ReadonlyArray<InlineCallSite>>[] = [];
	public readonly protoConstRelocs: ReadonlyArray<ProgramImageConstReloc>[] = [];
	public readonly protoStatementPoints: ReadonlyArray<ProgramStatementPoint>[] = [];
	public readonly protoResumePoints: ReadonlyArray<ProgramResumePoint>[] = [];
	private readonly protoSoftwareFrames: Array<ProgramSoftwareFrameDebug | undefined> = [];
	public readonly protoLocalSlots: ReadonlyArray<LocatedLocalSlotDebug>[] = [];
	public readonly protoOuterBindings: ReadonlyArray<LocatedOuterBindingDebug>[] = [];
	public readonly lexicalDeclarations: LexicalDeclarationDebug[] = [];
	public readonly protoCaptureBindings: ReadonlyArray<number>[] = [];
	public readonly protoInstructionSets: PreparedInstructionSet[] = [];
	public readonly protoIds: string[] = [];
	public readonly protoDisplayNames: string[] = [];
	// These facts only guide same-program optimization; neither enters Proto nor the linked image.
	private readonly protoReturnsOneValue: boolean[] = [];
	private readonly lexicalFunctionProtos = new Set<number>();
	private readonly exportProtoIdBySlot: { [slotName: string]: string } = {};
	private readonly biosFunctionImportIndexBySymbol = new Map<string, number>();
	private readonly biosSoftwareImports = new Map<number, ProgramFunctionSymbol>();
	public readonly bssBindingsBySymbolHandle = new Map<string, BssBinding>();
	public readonly dataBindingsBySymbolHandle = new Map<string, DataBinding>();
	public readonly rodataBindingsBySymbolHandle = new Map<string, RodataBinding>();
	private readonly constValueRelocs: ProgramConstValueReloc[] = [];
	private readonly rodataConstRelocs: ProgramRodataConstReloc[] = [];
	private readonly relocatedConstIndices = new Set<number>();
	/** The linker fixes the payload of these addresses, never their Integer type. */
	public readonly wordAddressConstants = new Set<number>();
	private readonly recordTypeConstants = new Map<string, number>();
	private readonly signatureConstants = new Map<string, number>();
	private readonly functionAddrRelocByProto = new Map<number, number>();
	private readonly codeFunctionRelocSlots = new Map<number | string, number>();
	private readonly linkValueRelocSlotByKey = new Map<string, number>();
	private bssByteCount: number;
	private dataByteCount = 0;
	private dataBytes = new Uint8Array(0);
	private rodataByteCount = 0;
	private rodataBytes = new Uint8Array(0);
	private readonly protoIndexById = new Map<string, number>();
	private readonly registerLifetimesByFile = new WeakMap<FileSemanticData, FileRegisterLifetimes>();
	private readonly protoSemantics = new Map<string, LuaSemanticFrontendFile>();
	private readonly moduleProtoEntries: ProgramModuleProto[] = [];
	private readonly moduleProtoEntrySlotByPath = new Map<string, number>();
	private readonly moduleExportEntries: ProgramModuleExport[] = [];
	private readonly moduleExportEntrySlotByKey = new Map<string, number>();
	private readonly moduleExportPathContractByKey = new Set<string>();
	private readonly modulePathSet = new Set<string>();
	public readonly staticModulePaths: string[] = [];
	private readonly staticModulePathSet: Set<string> = new Set();
	private readonly initParticipantsByModule = new Map<string, InitParticipantBinding[]>();
	public readonly programDomain: ProgramCompileDomain;
	public readonly traceChannels: ReadonlySet<string> | undefined;

	public constructor(
		optLevel: OptimizationLevel,
		programDomain: ProgramCompileDomain,
		public readonly traceStatements: TraceStatementSelection,
		public readonly preloadModules: readonly string[],
		public readonly compiledModulePaths: readonly string[],
		public readonly types: StructTypes,
		public readonly records: SourceTypes,
		public readonly tableShapes: TableShapes | undefined,
		public readonly managedEntries: ReadonlyMap<string, ManagedEntry>,
		public readonly constModulePaths: ReadonlySet<string>,
		public readonly captureLayout?: LuaCaptureLayout,
		installedConstants?: readonly LinkedProgramConstant[],
		public readonly installedBss?: CompileOptionsBase['installedBss'],
		private readonly linkedStaticExports: readonly ProgramFunctionSymbol[] = [],
		public readonly statementProbe?: GuestStatementProbe,
		public readonly observeValueTypes?: SsaValueTypeObserver,
	) {
		this.constPool = [];
		this.optLevel = optLevel;
		this.programDomain = programDomain;
		this.traceChannels = typeof traceStatements === 'string' ? undefined : new Set(traceStatements);
		this.bssByteCount = installedBss?.byteCount ?? 0;
		this.constSlotByValue = new Map();
		if (installedConstants !== undefined) {
			for (let slot = 0; slot < installedConstants.length; ++slot) {
				const value = installedConstants[slot];
				if (typeof value !== 'string') continue;
				while (this.constPool.length < slot) this.constPool.push(null);
				this.constPool.push(value);
				this.constSlotByValue.set(value, slot + 1);
			}
		}
	}

	public registerLifetimes(file: FileSemanticData): FileRegisterLifetimes {
		let facts = this.registerLifetimesByFile.get(file);
		if (facts === undefined) {
			facts = new FileRegisterLifetimes(file);
			this.registerLifetimesByFile.set(file, facts);
		}
		return facts;
	}

	public anonymousProtoId(parentId: string, range: SourceRange): string {
		const previousId = this.captureLayout?.functionId(range);
		if (previousId !== undefined) {
			return previousId;
		}
		const baseId = buildProtoId(parentId, buildAnonymousHint(range));
		let id = baseId;
		let ordinal = 0;
		while (this.captureLayout?.hasFunction(id) || this.protoIndexById.has(id)) {
			ordinal += 1;
			id = `${baseId}#${ordinal}`;
		}
		return id;
	}

	private allocateConstantSlot(value: ProgramConstant): number {
		// Firmware binds Strings by ordinal, not by sparse constant-pool
		// index. Never place a new String in a hole before a retained one.
		if (typeof value === 'string') return this.constPool.push(value) - 1;
		while (typeof this.constPool[this.nextConstantSlot] === 'string') ++this.nextConstantSlot;
		const slot = this.nextConstantSlot++;
		this.constPool[slot] = value;
		return slot;
	}

	public constIndex(value: ProgramConstant): number {
		const key = typeof value === 'string' || typeof value === 'boolean' ? value
			: value === null ? null : numberConstantKey(value);
		const slot = this.constSlotByValue.get(key);
		if (slot) {
			return slot - 1;
		}
		const index = this.allocateConstantSlot(value);
		this.constSlotByValue.set(key, index + 1);
		return index;
	}

	public constValueRelocIndex(
		kind: 'bss_addr' | 'data_addr' | 'data_lma_addr' | 'rodata_addr',
		symbolIndex: number,
		addend: number,
	): number {
		const index = this.allocateConstantSlot(integerConstant(0));
		this.relocatedConstIndices.add(index);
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
		const index = this.allocateConstantSlot(integerConstant(0));
		this.relocatedConstIndices.add(index);
		this.linkValueRelocSlotByKey.set(key, index + 1);
		this.constValueRelocs.push({
			constIndex: index,
			kind: 'link_value',
			modulePath,
			expression,
		});
		return index;
	}

	private readonly globalSlotConstants = new Map<number, number>();
	public globalSlotConstant(system: boolean, objectSlot: number): number {
		const key = system ? ~objectSlot : objectSlot;
		const existing = this.globalSlotConstants.get(key);
		if (existing !== undefined) return existing;
		const index = this.reserveAddressConstant();
		this.constValueRelocs.push({ kind: 'global_slot', system, objectSlot, constIndex: index });
		this.globalSlotConstants.set(key, index);
		return index;
	}

	public signatureConstant(name: string): number {
		const retained = this.signatureConstants.get(name);
		if (retained !== undefined) return retained;
		this.records.namedSignature(name);
		const index = this.reserveAddressConstant();
		this.constValueRelocs.push({ kind: 'signature_addr', constIndex: index, name });
		this.signatureConstants.set(name, index); return index;
	}

	public recordTypeConstant(type: ProgramTypeReference): number {
		const existing = this.recordTypeConstants.get(type.name);
		if (existing !== undefined) return existing;
		this.records.layout(type);
		const index = this.reserveAddressConstant();
		this.constValueRelocs.push({ constIndex: index, kind: 'record_type_addr', name: type.name });
		this.recordTypeConstants.set(type.name, index);
		return index;
	}

	public functionAddrRelocIndex(protoIndex: number): number {
		const existing = this.functionAddrRelocByProto.get(protoIndex);
		if (existing !== undefined) return existing;
		const index = this.allocateConstantSlot(integerConstant(0));
		this.relocatedConstIndices.add(index);
		this.constValueRelocs.push({ kind: 'function_addr', constIndex: index, protoIndex });
		this.functionAddrRelocByProto.set(protoIndex, index);
		return index;
	}

	public codeFunctionRelocIndex(target: ProgramCodeFunctionTarget): number {
		const key = target.kind === 'proto' ? target.protoIndex
			: target.kind === 'export_proto' ? 'export:' + programModuleExportKey(target.path, target.exportPathKey)
				: target.kind === 'module_init' ? 'init:' + target.symbol : 'bios:' + target.importIndex;
		const existing = this.codeFunctionRelocSlots.get(key);
		if (existing !== undefined) return existing;
		const index = this.reserveAddressConstant();
		this.codeFunctionRelocSlots.set(key, index);
		this.constValueRelocs.push({ constIndex: index, kind: 'code_function', target });
		return index;
	}

	public indirectCodeConstantIndex(target: ProgramCodeFunctionTarget): number {
		const slot = this.codeFunctionRelocIndex(target);
		this.indirectCodeConstantSlots.add(slot);
		return slot;
	}

	public relocatedConstIndexSet(): ReadonlySet<number> {
		return this.relocatedConstIndices;
	}

	public reserveAddressConstant(): number {
		const index = this.allocateConstantSlot(integerConstant(0));
		this.relocatedConstIndices.add(index);
		return index;
	}

	public resolveGlobalAccess(name: string): { system: boolean; slot: number } {
		if (SYSTEM_ROM_VECTOR_HANDLER_NAME_SET.has(name)) {
			return this.programDomain === 'system'
				? { system: true, slot: this.resolveSystemGlobalSlot(name) }
				: { system: false, slot: this.resolveGlobalSlot(name) };
		}
		return { system: false, slot: this.resolveGlobalSlot(name) };
	}

	public resolveModuleStorageAccess(slotName: string): { system: boolean; slot: number } {
		return this.programDomain === 'system'
			? { system: true, slot: this.resolveSystemGlobalSlot(slotName) }
			: { system: false, slot: this.resolveGlobalSlot(slotName) };
	}

	public recordBss(symbolHandle: string, moduleId: string, name: string, type: StructResolvedType, installedOffset: number | undefined): BssBinding {
		const existing = this.bssBindingsBySymbolHandle.get(symbolHandle);
		if (existing) {
			return existing;
		}
		const offset = installedOffset ?? this.alignStorageOffset(this.bssByteCount, type.alignment);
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
		this.bssByteCount = Math.max(this.bssByteCount, this.alignStorageOffset(offset + type.size, 4));
		return binding;
	}

	public recordData(symbolHandle: string, moduleId: string, name: string, type: StructResolvedType, bytes: Uint8Array): DataBinding {
		const existing = this.dataBindingsBySymbolHandle.get(symbolHandle);
		if (existing) {
			return existing;
		}
		const offset = this.alignStorageOffset(this.dataByteCount, type.alignment);
		const nextByteCount = this.alignStorageOffset(offset + bytes.byteLength, 4);
		const nextBytes = new Uint8Array(nextByteCount);
		nextBytes.set(this.dataBytes, 0);
		nextBytes.set(bytes, offset);
		this.dataBytes = nextBytes;
		const binding: DataBinding = {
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
		const nextBytes = new Uint8Array(nextByteCount);
		nextBytes.set(this.rodataBytes, 0);
		nextBytes.set(initializer.bytes, offset);
		this.rodataBytes = nextBytes;
		for (let index = 0; index < initializer.rodataConstRelocs.length; index += 1) {
			const reloc = initializer.rodataConstRelocs[index];
			this.rodataConstRelocs.push({ byteOffset: offset + reloc.byteOffset, constIndex: reloc.constIndex });
		}
		const binding: RodataBinding = {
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

	public buildRodataSymbols(): ProgramRodataSymbol[] {
		const symbols: ProgramRodataSymbol[] = [];
		for (const binding of this.rodataBindingsBySymbolHandle.values()) {
			symbols.push({
				name: binding.symbol,
				offset: binding.offset,
				byteCount: binding.byteCount,
				alignment: binding.alignment,
			});
		}
		return symbols;
	}

	public buildDataSection(): ProgramObjectDataSection {
		const symbols: ProgramDataSymbol[] = [];
		for (const binding of this.dataBindingsBySymbolHandle.values()) {
			symbols.push({
				name: binding.symbol,
				offset: binding.offset,
				byteCount: binding.byteCount,
				alignment: binding.alignment,
			});
		}
		return {
			bytes: this.dataBytes,
			symbols,
		};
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

	public reserveLexicalFunctionProto(): number {
		const index = this.protos.length++;
		this.lexicalFunctionProtos.add(index);
		return index;
	}

	public addProto(
		proto: Omit<Proto, 'signature' | 'environmentType'> & Partial<Pick<Proto, 'signature' | 'environmentType'>>,
		physicalCodeOwner: FunctionBuilder,
		captureBindings: ReadonlyArray<number>,
		protoId: string,
		displayName: string,
		instructionSet: PreparedInstructionSet,
		semantics: LuaSemanticFrontendFile,
		definition: SourceRange | null = null,
		reservedIndex?: number,
	): number {
		if (this.protoIndexById.has(protoId)) {
			throw new Error(`[ProgramBuilder] Duplicate proto id '${protoId}'.`);
		}
		const index = reservedIndex ?? this.protos.length;
		this.protoIndexById.set(protoId, index);
		this.protoSemantics.set(protoId, semantics);
		const signature = physicalCodeOwner.getSourceSignature() ?? this.records.syntheticSignature(protoId + '.signature', [], [], 0);
		this.protos[index] = { ...proto, signature: signature.name, environmentType: physicalCodeOwner.getEnvironmentType() };
		this.physicalCodeOwners[index] = physicalCodeOwner;
		this.functionDefinitions[index] = definition;
		this.protoCaptureBindings[index] = captureBindings;
		this.protoInstructionSets[index] = instructionSet;
		this.protoIds[index] = protoId;
		this.protoDisplayNames[index] = displayName;
		let returnsOneValue = true;
		for (let instructionIndex = 0; instructionIndex < instructionSet.instructions.length; instructionIndex += 1) {
			const instruction = instructionSet.instructions[instructionIndex];
			if (instruction.op === CallOperation.Return
				&& (instruction.c === ReturnSource.ExtraArguments || instruction.b !== encodeFixedValueCount(1))) {
				returnsOneValue = false;
				break;
			}
		}
		this.protoReturnsOneValue[index] = returnsOneValue;
		return index;
	}

	public hasModuleContract(path: string): boolean {
		return this.modulePathSet.has(path);
	}

	public hasModuleProto(path: string): boolean {
		return this.moduleProtoEntrySlotByPath.has(path);
	}

	public recordModuleProto(path: string, protoIndex: number): void {
		this.modulePathSet.add(path);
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

	public recordModuleExport(path: string, exportPathKey: string, slotName: string): void {
		this.modulePathSet.add(path);
		this.recordModuleExportPathContract(path, exportPathKey);
		const key = programModuleExportKey(path, exportPathKey);
		const existingSlot = this.moduleExportEntrySlotByKey.get(key);
		if (existingSlot) {
			const existing = existingSlot - 1;
			this.moduleExportEntries[existing] = { path, exportPathKey, slotName };
			return;
		}
		this.moduleExportEntrySlotByKey.set(key, this.moduleExportEntries.length + 1);
		this.moduleExportEntries.push({ path, exportPathKey, slotName });
	}

	private recordModuleExportPathContract(path: string, exportPathKey: string): void {
		this.moduleExportPathContractByKey.add(programModuleExportKey(path, ''));
		this.moduleExportPathContractByKey.add(programModuleExportKey(path, exportPathKey));
		for (let index = exportPathKey.indexOf('.'); index >= 0; index = exportPathKey.indexOf('.', index + 1)) {
			this.moduleExportPathContractByKey.add(programModuleExportKey(path, exportPathKey.substring(0, index)));
		}
	}

	public recordModuleExportSlot(path: string, exportPathKey: string, slotName: string): void {
		this.recordModuleExport(path, exportPathKey, slotName);
		this.resolveModuleStorageAccess(slotName);
	}

	public hasModuleExportPathContract(path: string, exportPathKey: string): boolean {
		return this.moduleExportPathContractByKey.has(programModuleExportKey(path, exportPathKey));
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

	public recordInitParticipant(moduleId: string, functionId: string): InitParticipantBinding {
		const system = this.programDomain === 'system';
		const slotName = buildInitParticipantSlotName(functionId);
		const participant = {
			functionId,
			slotName,
			system,
			objectSlot: system
				? this.resolveSystemGlobalSlot(slotName)
				: this.resolveGlobalSlot(slotName),
		};
		let moduleParticipants = this.initParticipantsByModule.get(moduleId);
		if (moduleParticipants === undefined) {
			moduleParticipants = [];
			this.initParticipantsByModule.set(moduleId, moduleParticipants);
		}
		moduleParticipants.push(participant);
		return participant;
	}

	public orderedInitParticipants(entryModuleId: string): InitParticipantBinding[] {
		for (const [moduleId] of this.initParticipantsByModule) {
			if (moduleId !== entryModuleId && !this.staticModulePathSet.has(moduleId)) {
				throw new Error(`Module '${moduleId}' declares <init> but is not statically required by the program.`);
			}
		}
		const participants: InitParticipantBinding[] = [];
		for (let index = 0; index < this.staticModulePaths.length; index += 1) {
			const moduleParticipants = this.initParticipantsByModule.get(this.staticModulePaths[index]);
			if (moduleParticipants !== undefined) {
				for (let participantIndex = 0; participantIndex < moduleParticipants.length; participantIndex += 1) {
					participants.push(moduleParticipants[participantIndex]);
				}
			}
		}
		const entryParticipants = this.initParticipantsByModule.get(entryModuleId);
		if (entryParticipants !== undefined) {
			for (let participantIndex = 0; participantIndex < entryParticipants.length; participantIndex += 1) {
				participants.push(entryParticipants[participantIndex]);
			}
		}
		return participants;
	}

	public markStaticClosureProto(protoIndex: number): void {
		this.protos[protoIndex].staticClosure = true;
	}

	public protoHasNoCaptures(protoIndex: number): boolean {
		return this.protos[protoIndex].captures.length === 0;
	}

	public protoReturnsOne(protoIndex: number): boolean {
		return this.protoReturnsOneValue[protoIndex];
	}

	// Record that a module export slot is backed by an exported static-closure
	// function (proto id). The linker resolves references to this slot directly to
	// the proto (a link-time symbol) instead of a runtime global-slot load.
	public recordExportProto(slotName: string, protoId: string): void {
		this.exportProtoIdBySlot[slotName] = protoId;
	}

	public exportProtoIndex(path: string, exportPathKey: string): number | undefined {
		const entrySlot = this.moduleExportEntrySlotByKey.get(programModuleExportKey(path, exportPathKey));
		if (entrySlot === undefined) {
			return;
		}
		const protoId = this.exportProtoIdBySlot[this.moduleExportEntries[entrySlot - 1].slotName];
		return this.protoIndexById.get(protoId);
	}

	public recordBiosFunctionImport(symbol: ProgramFunctionSymbol, importIndex: number): void {
		const { path, exportPathKey, softwareWidth } = symbol;
		if (softwareWidth !== undefined) {
			this.biosSoftwareImports.set(importIndex, symbol);
			return;
		}
		this.biosFunctionImportIndexBySymbol.set(
			programModuleExportKey(path, exportPathKey),
			importIndex,
		);
		this.modulePathSet.add(path);
		this.recordModuleExportPathContract(path, exportPathKey);
	}

	public biosFunctionImportIndex(path: string, exportPathKey: string): number | undefined {
		return this.biosFunctionImportIndexBySymbol.get(programModuleExportKey(path, exportPathKey));
	}

	public languageFunctionTarget({ path, exportPathKey }: ProgramFunctionSymbol): ProgramCodeFunctionTarget | undefined {
		if (this.programDomain === 'system') {
			if (this.linkedStaticExports.some(symbol => symbol.path === path && symbol.exportPathKey === exportPathKey))
				return { kind: 'export_proto', path, exportPathKey };
		} else {
			const importIndex = this.biosFunctionImportIndex(path, exportPathKey);
			if (importIndex !== undefined) return { kind: 'bios_function', importIndex };
		}
	}

	public softwareFunctionTarget({ path, exportPathKey }: ProgramFunctionSymbol): ProgramCodeFunctionTarget | undefined {
		if (this.programDomain === 'system') {
			if (this.linkedStaticExports.some(symbol => symbol.softwareResults !== undefined
				&& symbol.path === path && symbol.exportPathKey === exportPathKey))
				return { kind: 'export_proto', path, exportPathKey };
		} else {
			for (const [importIndex, symbol] of this.biosSoftwareImports) {
				if (symbol.path === path && symbol.exportPathKey === exportPathKey) return { kind: 'bios_function', importIndex };
			}
		}
	}

	private resolveLocalCodeSymbol(target: ProgramCodeFunctionTarget): number | undefined {
		if (target.kind === 'proto') return target.protoIndex;
		if (target.kind === 'export_proto') return this.exportProtoIndex(target.path, target.exportPathKey);
		return undefined;
	}

	private lowerPhysicalWindowCalls(frontend: LuaSemanticFrontend, sectionInit: number, hardware: ReadonlySet<number>, assignment: ProgramCodeFunctionTarget | undefined, indexTable: ProgramCodeFunctionTarget | undefined): void {
		const storageExtents = new Map<number, number>();
		const bssSymbols = Array.from(this.bssBindingsBySymbolHandle.values());
		const dataSymbols = Array.from(this.dataBindingsBySymbolHandle.values());
		for (const reloc of this.constValueRelocs) {
			if (reloc.kind !== 'code_function' && reloc.kind !== 'link_value') this.wordAddressConstants.add(reloc.constIndex);
			if (reloc.kind === 'bss_addr' || reloc.kind === 'data_addr') {
				const symbol = (reloc.kind === 'bss_addr' ? bssSymbols : dataSymbols)[reloc.symbolIndex];
				if (reloc.addend >= 0 && reloc.addend < symbol.byteCount)
					storageExtents.set(reloc.constIndex, symbol.byteCount - reloc.addend);
			}
		}
		const escaped = new Set<number>(), staticProtos = new Set([sectionInit, ...this.lexicalFunctionProtos]);
		const externalResults = new Map<number, number>();
		for (const id of Object.values(this.exportProtoIdBySlot)) {
			const index = this.protoIndexById.get(id)!;
			staticProtos.add(index);
		}
		for (const { path, exportPathKey, softwareResults } of this.linkedStaticExports) {
			const index = this.exportProtoIndex(path, exportPathKey);
			if (softwareResults === undefined) {
				if (index !== undefined) escaped.add(index);
			} else {
				if (index === undefined) throw new Error(`Software entry '${path}:${exportPathKey}' is missing from the System program.`);
				externalResults.set(index, softwareResults);
			}
		}
		for (const { path } of this.managedEntries.values()) escaped.add(this.protoIndexById.get(buildModuleProtoId(path))!);
		for (const reloc of this.constValueRelocs) {
			if (reloc.kind === 'function_addr') escaped.add(reloc.protoIndex);
			if (reloc.kind === 'code_function' && this.indirectCodeConstantSlots.has(reloc.constIndex)) {
				const target = this.resolveLocalCodeSymbol(reloc.target);
				if (target !== undefined) escaped.add(target);
			}
		}
		// Inlining consumes logical IR. Only after every export has a linked
		// identity can its ABI constrain numeric lowering and lane allocation.
		const formalTypes: Uint16Array[] = [];
		const wordEntries = new Set([...externalResults.keys(), ...hardware]);
		// Conditional table calls participate in the logical call graph.
		// Each function owns its plans until incoming and result types settle;
		// probe blocks and scratch values belong to per-function codegen.
		allocateCallInputs(this.protos, this.protoInstructionSets,
			index => this.physicalCodeOwners[index].prepareTableOperations(indexTable, assignment, storageExtents),
			staticProtos, escaped, wordEntries,
			target => this.resolveLocalCodeSymbol(target), target => this.protos[target].captures,
			(index, inputs, sites, results, needsResult) => this.physicalCodeOwners[index].analyzeCallValues(inputs, sites, results, needsResult),
			(index, inputs, results) => {
				formalTypes[index] = inputs;
				const owner = this.physicalCodeOwners[index];
				owner.applyCallResultTypes(results);
				owner.lowerTableOperations(inputs, results);
				owner.allocatePhysicalRegisters(inputs);
				this.protos[index].maxStack = owner.getMaxStack();
			});
		const relocationBySlot = new Map(this.constValueRelocs.map(reloc => [reloc.constIndex, reloc]));
		const linkValueTagSlot = (reloc: Extract<ProgramConstValueReloc, { kind: 'link_value' }>) =>
			reloc.tagConstIndex ??= this.allocateConstantSlot(integerConstant(0));
		const bodies = this.protos.map((proto, index) => ({ proto, hardware: hardware.has(index), id: this.protoIds[index], constants: this.constPool, relocationBySlot, linkValueTagSlot,
			reserveWindow: this.protoInstructionSets[index].reserveWindow,
			borrowedTypes: () => this.physicalCodeOwners[index].physicalWordTypes(formalTypes[index]),
			borrowedDebug: (types: ReturnType<typeof inferSsaValueTypes>, lanes: WordLanes) => this.physicalCodeOwners[index].planBorrowedDebugValues(types, lanes),
			instructions: this.physicalCodeOwners[index].physicalInstructions(),
		}));
		const lowered = lowerWindowCalls(bodies, staticProtos, escaped, (index, direct, closed, boundedExtras, wordEntry) => this.physicalCodeOwners[index].allocateWordActivation(this.activationRecordWords.get(index) ?? 0, formalTypes[index], direct || hardware.has(index), closed, hardware.has(index), boundedExtras, wordEntry),
			target => this.resolveLocalCodeSymbol(target), proto => this.protos[proto].captures, proto => this.functionAddrRelocIndex(proto), externalResults,
			this.biosSoftwareImports, this.softwareFunctionTarget(STOCK_INDIRECT_ENTRY), this.observeValueTypes);
		for (const { name, instructions, width } of lowered.transfers) {
			const sectionId = this.protoIds[sectionInit];
			const semantics = this.protoSemantics.get(sectionId)!;
			const protoId = sectionId + '/' + name;
			const functionDisplayName = name;
			const owner = new FunctionBuilder(this, null, { moduleId: sectionId, protoId, functionDisplayName, semantics, frontend });
			const instructionSet = owner.prepareGeneratedBody(instructions, width);
			this.addProto({ entryPC: 0, codeLen: 0, numParams: 0, isVararg: false, maxStack: width,
				captures: [], staticClosure: false }, owner, [], protoId, functionDisplayName, instructionSet, semantics);
		}
		for (const index of externalResults.keys()) {
			if (!lowered.entries.has(index)) throw new Error(`Software entry '${this.protoIds[index]}' cannot be compiled for the physical call ABI.`);
		}

		const encodings = this.physicalCodeOwners.map((owner, index) => owner.preparePhysicalCode(lowered.bodies.get(index)));
		layoutPhysicalBranches(encodings);
		for (const [index, owner] of this.physicalCodeOwners.entries()) {
			const transformed = lowered.bodies.get(index);
			const encoding = encodings[index];
			this.protoSoftwareFrames[index] = owner.encodeWindowBody(transformed, encoding);
			if (transformed?.stackMapContinuations !== undefined)
				this.protos[index].stackMaps = resolveStackMapContinuations(encoding.starts, transformed.stackMapContinuations);
			this.protos[index].maxStack = owner.getMaxStack();
			this.protoCode[index] = owner.getCode();
			this.protos[index].codeLen = this.protoCode[index].length;
			this.protoRanges[index] = owner.getRanges();
			this.protoInlineCallSites[index] = owner.getInlineCallSites();
			this.protoConstRelocs[index] = owner.getConstRelocs();
			this.protoStatementPoints[index] = owner.getStatementPoints();
			this.protoResumePoints[index] = owner.getResumePoints();
			this.protoLocalSlots[index] = owner.getLocalDebugSlots();
			this.protoOuterBindings[index] = owner.getOuterBindingDebug();
		}

		for (let i = 0; i < this.constValueRelocs.length; ++i) {
			const reloc = this.constValueRelocs[i];
			if (reloc.kind !== 'code_function') continue;
			const protoIndex = this.resolveLocalCodeSymbol(reloc.target);
			if (protoIndex !== undefined && lowered.entries.has(protoIndex))
				this.constValueRelocs[i] = { kind: 'text_addr', constIndex: reloc.constIndex, protoIndex };
		}
	}

	public buildProgram(initParticipants: ReadonlyArray<InitParticipantBinding>, frontend: LuaSemanticFrontend, sectionInit: number, hardware: ReadonlySet<number>): { program: Program; metadata: ProgramMetadata; imageConstRelocs: ProgramImageConstReloc[]; constValueRelocs: ProgramConstValueReloc[]; rodataConstRelocs: ProgramRodataConstReloc[]; data: ProgramObjectDataSection; bss: ProgramObjectBssSection; rodataBytes: Uint8Array; rodataSymbols: ProgramRodataSymbol[]; staticModulePaths: string[] } {
		const assignment = this.languageFunctionTarget(STOCK_TABLE_ASSIGNMENT), indexTable = this.languageFunctionTarget(STOCK_TABLE_INDEX);
		this.lowerPhysicalWindowCalls(frontend, sectionInit, hardware, assignment, indexTable);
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
		const imageConstRelocs: ProgramImageConstReloc[] = [];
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
				...proto, entryPC: targetOffsetBytes,
				captures: this.physicalCodeOwners[i].getCaptures(),
			};
			fullCode.set(chunk, targetOffsetBytes);
			for (let j = 0; j < ranges.length; j += 1) {
				fullRanges[targetOffsetWords + j] = ranges[j];
			}
			const inlineCallSites = this.protoInlineCallSites[i];
			for (let j = 0; j < inlineCallSites.length; j += 1) {
				fullInlineCallSites[targetOffsetWords + j] = inlineCallSites[j];
			}
			const relocs = this.protoConstRelocs[i];
			for (let j = 0; j < relocs.length; j += 1) {
				const reloc = relocs[j];
				imageConstRelocs.push({ ...reloc, wordIndex: targetOffsetWords + reloc.wordIndex });
			}
			appendOffsetBytes += chunk.length;
		}
		const metadata: ProgramMetadata = {
			optLevel: this.optLevel,
			staticScopes: buildStaticDebugScopes(protos, fullRanges, fullInlineCallSites, frontend,
				{ protoIds: this.protoIds, localSlotsByProto: this.protoLocalSlots,
					outerBindingsByProto: this.protoOuterBindings, lexicalDeclarations: this.lexicalDeclarations }, this.protoSemantics,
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
			resumePointsByProto: this.protoResumePoints,
			softwareFramesByProto: this.protoSoftwareFrames,
			localSlotsByProto: this.protoLocalSlots,
			outerBindingsByProto: this.protoOuterBindings,
			lexicalDeclarations: this.lexicalDeclarations,
			captureBindingsByProto: this.protoCaptureBindings,
			globalNames: this.globalNames,
			systemGlobalNames: this.systemGlobalNames,
			exportProtoIdBySlot: this.exportProtoIdBySlot,
			initParticipants: initParticipants.map(({ functionId, slotName, system }) => ({
				functionId,
				slotName,
				system,
			})),
		};
		const moduleProtoMap = new Map<string, number>();
		for (let index = 0; index < this.moduleProtoEntries.length; index += 1) {
			const entry = this.moduleProtoEntries[index];
			moduleProtoMap.set(entry.path, entry.protoIndex);
		}
		return {
			program: {
				code: fullCode,
				constPool: this.constPool,
				protos,
				moduleProtos: this.moduleProtoEntries,
				moduleExports: this.moduleExportEntries,
				moduleProtoMap,
			},
			metadata,
			imageConstRelocs,
			constValueRelocs: this.constValueRelocs.slice(),
			rodataConstRelocs: this.rodataConstRelocs.slice(),
			data: this.buildDataSection(),
			bss: this.buildBssSection(),
			rodataBytes: this.rodataBytes,
			rodataSymbols: this.buildRodataSymbols(),
			staticModulePaths: this.staticModulePaths.slice(),
		};
	}

}

function recordModuleExportContracts(
	programBuilder: ProgramBuilder,
	moduleCompileContext: ModuleCompileContext,
): void {
	for (const [, info] of moduleCompileContext.modulesByPath) {
		for (const [exportPathKey, slotName] of info.exportSlotsByPathKey) {
			if (info.constModule) {
				if (info.staticFunctionExportByPathKey.has(exportPathKey)) {
					programBuilder.recordModuleExport(info.path, exportPathKey, slotName);
				}
				continue;
			}
			programBuilder.recordModuleExportSlot(
				info.path,
				exportPathKey,
				slotName,
			);
		}
	}
}

type SplitOperand = {
	low: number;
	ext: number;
	wide: number;
};

const needsWideUnsigned = (value: number, baseBits: number, extBits: number): boolean => {
	const baseTotal = baseBits + extBits;
	const max = (1 << baseTotal) - 1;
	return value > max;
};

const needsWideSigned = (value: number, baseBits: number, extBits: number): boolean => {
	const baseTotal = baseBits + extBits;
	const min = -(1 << (baseTotal - 1));
	const max = (1 << (baseTotal - 1)) - 1;
	return value < min || value > max;
};

const splitUnsignedOperand = (value: number, label: string, baseBits: number, extBits: number, forceWide: boolean): SplitOperand => {
	if (value < 0) {
		throw new Error(`[FunctionBuilder] Negative ${label} operand: ${value}`);
	}
	const baseTotal = baseBits + extBits;
	const totalBits = baseTotal + (forceWide ? MAX_OPERAND_BITS : 0);
	const max = (1 << totalBits) - 1;
	if (value > max) {
		throw new Error(`[FunctionBuilder] ${label} operand exceeds range: ${value}`);
	}
	const baseMask = (1 << baseBits) - 1;
	const extMask = (1 << extBits) - 1;
	return {
		low: value & baseMask,
		ext: (value >> baseBits) & extMask,
		wide: value >> baseTotal,
	};
};

const splitSignedOperand = (value: number, label: string, baseBits: number, extBits: number, forceWide: boolean): SplitOperand => {
	const baseTotal = baseBits + extBits;
	const totalBits = baseTotal + (forceWide ? MAX_OPERAND_BITS : 0);
	const min = -(1 << (totalBits - 1));
	const max = (1 << (totalBits - 1)) - 1;
	if (value < min || value > max) {
		throw new Error(`[FunctionBuilder] ${label} operand exceeds range: ${value}`);
	}
	const mask = (1 << totalBits) - 1;
	const raw = value & mask;
	const baseMask = (1 << baseBits) - 1;
	const extMask = (1 << extBits) - 1;
	return {
		low: raw & baseMask,
		ext: (raw >> baseBits) & extMask,
		wide: raw >> baseTotal,
	};
};

const buildModuleRootId = (moduleId: string): string => `module:${moduleId}`;

const buildEntryProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/entry`;

const buildModuleProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/module`;

const buildSectionInitProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/section_init`;
const buildResetProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/reset`;
const buildStartupProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/startup`;
const buildInitProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/init`;
const buildInterruptProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/irq`;
const buildExceptionProtoId = (moduleId: string): string => `${buildModuleRootId(moduleId)}/exception`;

const buildAnonymousHint = (range: LuaSourceRange): string =>
	`anon:${range.start.line}:${range.start.column}:${range.end.line}:${range.end.column}`;

const buildProtoId = (parentId: string, hint: string): string => {
	if (!hint) throw new Error('Proto hint is required and defensive programming is not allowed.');
	return `${parentId}/${hint}`;
}

type PhysicalCodeEncoding = BranchLayoutBody & {
	instructions: readonly (Instruction & { op: OpCode })[];
	wideLoads: Map<number, Uint8Array> | undefined;
};

class FunctionBuilder implements StaticNumericContext<void, CompileTimeLinkValue> {
	private readonly program: ProgramBuilder;
	private readonly parent: FunctionBuilder | null;
	private readonly semantics: LuaSemanticFrontendFile;
	private readonly frontend: LuaSemanticFrontend;
	private readonly moduleId: string;
	private readonly protoId: string;
	private readonly functionDisplayName: string;
	private readonly moduleCompileContext?: ModuleCompileContext;
	private readonly moduleCompileInfo?: ModuleCompileInfo;
	private readonly staticCallTargetScope: boolean;
	private readonly dispatchesTableMetamethod: boolean;
	private readonly staticInitializerRequests?: Map<string, Set<string>>;
	private readonly exceptionEntry: boolean;
	private readonly rawSystemCode: boolean;
	private readonly code: Instruction[] = [];
	private reserveWindow = false;
	private readonly ranges: Array<SourceRange | null> = [];
	private finalizedCode: Uint8Array | null = null;
	private allocatedFrame: FrameSlotAllocation | undefined;
	private wordFrame: WordFrame | undefined;
	private debugWordValues: DebugWordValues | undefined;
	private tableAccessState: {
		plans: ReadonlyMap<number, TableAccessPlan>;
		indexTable: ProgramCodeFunctionTarget | undefined;
		assignment: ProgramCodeFunctionTarget | undefined;
		storageExtents: ReadonlyMap<number, number>;
		settled: boolean;
	} | undefined;
	private virtualMaxStack = 0;
	private debugOuterBindings: readonly OuterBindingDebug[] = [];
	private finalizedRanges: Array<SourceRange | null> | null = null;
	private finalizedInlineCallSites: Array<ReadonlyArray<InlineCallSite>> | null = null;
	private finalizedConstRelocs: ProgramImageConstReloc[] | null = null;
	private finalizedStatementPoints: ProgramStatementPoint[] | null = null;
	private finalizedResumePoints: ProgramResumePoint[] | null = null;
	private finalizedLocalSlots: LocatedLocalSlotDebug[] | null = null;
	private finalizedOuterBindings: LocatedOuterBindingDebug[] | null = null;
	private readonly localBindings = new Map<string, LocalBinding>();
	private readonly scopeStack: ScopeFrame[] = [];
	private readonly localDebugSlots: LocalSlotDebug[] = [];
	private nextArgumentIndex = 0;
	private readonly captures: ProgramCapture[] = [];
	private readonly captureBindings: number[] = [];
	private sourceSignature: ProgramSignature | undefined;
	private sourceExpression: LuaFunctionExpression | undefined;
	private sourceEnvironment: ProgramFunctionEnvironment | undefined;
	private readonly captureSlotBySymbolHandle = new Map<string, number>();
	private readonly outerDeclarations = new Map<string, number>();
	private readonly loopStack: LoopContext[] = [];
	private readonly labelPositions = new Map<LuaLabelStatement, { index: number; top: number }>();
	private readonly gotoJumps: Array<ScopedJump & { target: LuaLabelStatement }> = [];
	private readonly registerJumps: Array<{ instruction: Instruction; labels: string[] }> = [];
	private jumpBindings!: ReturnType<typeof getLuaJumpBindings>;
	private registerLifetimes!: FileRegisterLifetimes;
	private currentRange: SourceRange | null = null;
	private currentStatementRange: SourceRange | undefined;
	private localCount = 0;
	private reuseScopedRegisters = true;
	private tempTop = 0;
	private maxStack = 1;
	private localFunctionCounters = new Map<string, number>();
	private flowAnalysis: ValueKindFlowAnalyzer | null = null;
	private currentFlowState: SymbolFlowState = EMPTY_SYMBOL_FLOW_STATE;
	private exportRootSymbolHandleResolved = false;
	private exportRootSymbolHandleCache: string | null = null;
	private compileTimeValue: ProgramConstant = null;
	private compileTimeNumberValue: NumberConstant = null;
	private compileTimeHasNumberValue = false;
	private compileTimeBooleanValue = false;
	private compileTimeHasBooleanValue = false;
	private compileTimeRelocValue: RelocatableConstExportValue | null = null;
	private readonly initializerFlags: number[] = [];
	private readonly initializerValues: ProgramConstant[] = [];
	private readonly initializerNumberValues: NumberConstant[] = [];
	private readonly initializerBooleanValues: boolean[] = [];
	private readonly initializerRelocValues: Array<RelocatableConstExportValue | null> = [];
	private readonly initializerValueRegs: number[] = [];
	private readonly initializerClosureProtoIndices: number[] = [];
	private readonly initializerModuleBindings: ModuleBinding[] = [];
	private lexicalFunctions?: ReadonlyMap<string, LexicalFunction & { readonly protoIndex: number }>;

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
			staticCallTargetScope?: boolean;
			dispatchesTableMetamethod?: boolean;
			staticInitializerRequests?: Map<string, Set<string>>;
			exceptionEntry?: boolean;
			rawSystemCode?: boolean;
		},
	) {
		this.program = program;
		this.parent = parent;
		this.lexicalFunctions = parent?.lexicalFunctions;
		this.rawSystemCode = params.rawSystemCode ?? parent?.rawSystemCode ?? false;
		this.semantics = params.semantics;
		this.frontend = params.frontend;
		this.moduleId = params.moduleId;
		this.protoId = params.protoId;
		this.functionDisplayName = params.functionDisplayName;
		this.moduleCompileContext = params.moduleCompileContext;
		this.staticCallTargetScope = !!params.staticCallTargetScope;
		this.dispatchesTableMetamethod = params.dispatchesTableMetamethod === true;
		this.staticInitializerRequests = params.staticInitializerRequests ?? parent?.staticInitializerRequests;
		this.exceptionEntry = params.exceptionEntry === true;
		// Nested functions inherit the module's export info so that references to the
		// module's own exported namespace (e.g. `room.fn` inside another `room.*`
		// function) resolve to the export symbol/slot instead of the namespace table.
		this.moduleCompileInfo = params.moduleCompileInfo;
		if (parent) {
			this.moduleCompileContext = this.moduleCompileContext || parent.moduleCompileContext;
			this.staticCallTargetScope = this.staticCallTargetScope || parent.staticCallTargetScope;
			this.moduleCompileInfo = this.moduleCompileInfo || parent.moduleCompileInfo;
		}
	}

	private bindFunctionBody(body: LuaChunk['body'], expression?: LuaFunctionExpression): void {
		const file = this.frontend.snapshot.getFileData(this.moduleId)!;
		this.registerLifetimes = this.program.registerLifetimes(file);
		this.reuseScopedRegisters = !this.registerLifetimes.hasRawWindow(expression);
		this.jumpBindings = getLuaJumpBindings(body);
		this.flowAnalysis = new ValueKindFlowAnalyzer(body, this.semantics, body.hasJumps);
	}

	public compileChunk(chunk: LuaChunk): void {
		this.bindFunctionBody(chunk.body);

		this.pushScope(chunk.locations.range(chunk.span));
		for (const cursor = chunk.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		this.popScope();
		this.patchGotos();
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

	private resetInitializerScratch(count: number): void {
		this.initializerFlags.length = count;
		this.initializerValues.length = count;
		this.initializerNumberValues.length = count;
		this.initializerBooleanValues.length = count;
		this.initializerRelocValues.length = count;
		this.initializerValueRegs.length = count;
		this.initializerClosureProtoIndices.length = count;
		this.initializerModuleBindings.length = count;
		for (let index = 0; index < count; index += 1) {
			this.initializerFlags[index] = 0;
		}
	}

	private recordCompileTimeInitializer(index: number): void {
		let flags = this.initializerFlags[index] | INIT_HAS_VALUE;
		if (this.compileTimeHasNumberValue) {
			flags |= INIT_HAS_NUMBER;
		}
		if (this.compileTimeHasBooleanValue) {
			flags |= INIT_HAS_BOOLEAN;
		}
		this.initializerFlags[index] = flags;
		this.initializerValues[index] = this.compileTimeValue;
		this.initializerNumberValues[index] = this.compileTimeNumberValue;
		this.initializerBooleanValues[index] = this.compileTimeBooleanValue;
		this.initializerRelocValues[index] = this.compileTimeRelocValue;
	}

	public compileStaticModuleScope(chunk: LuaChunk): void {
		this.pushScope(chunk.locations.range(chunk.span));
		for (const cursor = chunk.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			const statement = cursor.statement;
			if (statement.kind === LuaSyntaxKind.LocalFunctionStatement) {
				const localFunction = statement as LuaLocalFunctionStatement;
				const decl = getResolvedDeclaration(this.semantics, localFunction.name);
				this.declareLocalFromDecl(decl, this.semantics.locations.range(localFunction.name.span));
				continue;
			}
			if (statement.kind !== LuaSyntaxKind.LocalAssignmentStatement) {
				continue;
			}
			const local = statement as LuaLocalAssignmentStatement;
			this.resetInitializerScratch(local.names.length);
			for (let valueIndex = 0; valueIndex < local.values.length && valueIndex < local.names.length; valueIndex += 1) {
				if (local.attributes[valueIndex] !== 'const') {
					continue;
				}
				const moduleBinding = this.resolveConstLocalModuleBinding(local.values[valueIndex]);
				if (moduleBinding) {
					this.initializerFlags[valueIndex] |= INIT_HAS_MODULE_BINDING;
					this.initializerModuleBindings[valueIndex] = moduleBinding;
					if (this.moduleBindingOwnsCompileTimeLocal(moduleBinding)) {
						continue;
					}
				}
				if (this.evaluateCompileTimeExpression(local.values[valueIndex])) {
					this.recordCompileTimeInitializer(valueIndex);
				}
			}
			for (let nameIndex = 0; nameIndex < local.names.length; nameIndex += 1) {
				const localName = local.names[nameIndex];
				const decl = getResolvedDeclaration(this.semantics, localName);
				const flags = this.initializerFlags[nameIndex];
				const moduleBinding = flags & INIT_HAS_MODULE_BINDING
					? this.initializerModuleBindings[nameIndex]
					: null;
				if (flags & INIT_HAS_VALUE) {
					this.declareLocalFromDecl(
						decl,
						this.semantics.locations.range(localName.span),
						undefined,
						this.initializerValues[nameIndex],
						true,
						null,
						moduleBinding,
						this.initializerNumberValues[nameIndex],
						!!(flags & INIT_HAS_NUMBER),
						this.initializerBooleanValues[nameIndex],
						!!(flags & INIT_HAS_BOOLEAN),
						this.initializerRelocValues[nameIndex],
					);
				} else {
					this.declareLocalFromDecl(decl, this.semantics.locations.range(localName.span), undefined, null, false, null, moduleBinding);
				}
			}
		}
	}

	public compileFunctionExpression(expression: LuaFunctionExpression, implicitSelf: boolean, environment: readonly LuaBoundReference[]): void {
		this.sourceExpression = expression;
		this.sourceSignature = this.program.records.signature(expression);
		this.sourceEnvironment = this.program.records.environment(expression);
		for (const capture of this.sourceEnvironment.captures) {
			this.captureSlotBySymbolHandle.set(capture.declaration, this.captures.length);
			this.captures.push(capture);
			let owner = this.parent;
			while (owner !== null && !owner.localBindings.has(capture.declaration)) owner = owner.parent;
			if (owner === null) throw new Error(`Missing lexical owner of '${capture.name}'.`);
			this.captureBindings.push(owner.debugDeclarationIndex(owner.localBindings.get(capture.declaration)!));
		}
		// A function's lexical environment is fixed at its definition, not by
		// which names happened to require GETUP/SETUP during code generation.
		const range = this.semantics.locations.range(expression.span), start = range.start;
		for (const declaration of this.semantics.getVisibleDeclarationsAt(start.line, start.column)) {
			if (declaration.isGlobal || declaration.kind === 'type' || declaration.kind === 'bss'
				|| declaration.kind === 'data' || declaration.kind === 'rodata'
				|| this.lexicalFunctions?.has(declaration.id) || environment.some(capture => capture.decl.id === declaration.id)) continue;
			let owner = this.parent!;
			let binding = owner.localBindings.get(declaration.id);
			while (binding === undefined) {
				owner = owner.parent!;
				binding = owner.localBindings.get(declaration.id);
			}
			this.outerDeclarations.set(declaration.id, owner.debugDeclarationIndex(binding));
		}
		if (!implicitSelf && findLuaLexicalBindingAt(this.frontend.snapshot.getFileData(this.moduleId)!,
			'self', start.line, start.column).kind === 'receiver') {
			let owner = this.parent!;
			let binding = owner.localBindings.get(IMPLICIT_SELF_SYMBOL_HANDLE);
			while (binding === undefined) {
				owner = owner.parent!;
				binding = owner.localBindings.get(IMPLICIT_SELF_SYMBOL_HANDLE);
			}
			this.outerDeclarations.set(IMPLICIT_SELF_SYMBOL_HANDLE, owner.debugDeclarationIndex(binding));
		}
		this.bindFunctionBody(expression.body.body, expression);
		const body = this.semantics.locations.range(expression.body.span);
		this.pushScope(body);
		for (const { decl } of environment) {
			// The compiler owns these incoming Value slots. They are lexical
			// locals for debug/Hot Resume, not authored positional arguments.
			this.declareLocal(decl.id, decl.name, this.semantics.locations.range(decl.span), body.start, body, 'const');
		}
		if (implicitSelf) {
			this.declareLocal(IMPLICIT_SELF_SYMBOL_HANDLE, 'self', range, range.start, range, 'receiver');
		}
		for (let i = 0; i < expression.parameters.length; i += 1) {
			const parameter = expression.parameters[i];
			const decl = getResolvedDeclaration(this.semantics, parameter);
			this.declareLocalFromDecl(decl, this.semantics.locations.range(parameter.span), range);
		}
		for (const binding of this.localBindings.values()) if (binding.kind === 'parameter' || binding.kind === 'receiver') this.initializeLocalCell(binding);
		for (const cursor = expression.body.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		this.popScope();
		this.patchGotos();
		this.withRange(range, () => this.emitDefaultReturn());
	}

	public compileSectionInit(range: LuaSourceRange): void {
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
				this.emitABC(OpCode.IEQ, 1, countReg, zeroReg);
				const jumpOut = this.emitJumpPlaceholder();
				this.emitABC(OpCode.LOAD_MEM, valueReg, srcReg, MemoryAccessKind.Word);
				this.emitABC(OpCode.STORE_MEM, valueReg, dstReg, MemoryAccessKind.Word);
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
					this.emitABC(OpCode.IEQ, 0, countReg, zeroBase);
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
	): void {
		this.withRange(range, () => {
			const callReg = this.allocTemp();
			this.emitFunctionCode(callReg, { kind: 'proto', protoIndex: sectionInitProtoIndex });
			this.emitABC(CallOperation.Call, callReg, encodeFixedValueCount(0), encodeFixedValueCount(0));
			this.emitStaticModuleInitializers(callReg);
			this.emitFunctionCode(callReg, { kind: 'proto', protoIndex: entryProtoIndex });
			this.emitABC(CallOperation.Call, callReg, encodeFixedValueCount(0), encodeFixedValueCount(0));
			const entryCall = this.code[this.code.length - 1];
			entryCall.callProtoIndex = entryProtoIndex;
			if (this.program.statementProbe !== undefined) entryCall.retainCall = true;
			const idle = this.code.length;
			this.emitABC(OpCode.HALT, 0, 0, 0);
			this.emitAsBx(OpCode.JMP, 0, idle - (this.code.length + 1));
		});
	}

	public compileInitVector(
		range: LuaSourceRange,
		participants: ReadonlyArray<InitParticipantBinding>,
	): void {
		this.withRange(range, () => {
			const callReg = this.allocTemp();
			this.emitStaticModuleInitializers(callReg);
			for (let index = 0; index < participants.length; index += 1) {
				const participant = participants[index];
				this.emitGlobalRead(participant.system, participant.objectSlot, callReg);
				this.emitABC(CallOperation.Call, callReg, encodeFixedValueCount(0), encodeFixedValueCount(0));
			}
			this.emitABC(OpCode.KNIL, callReg, 0, 0);
			this.emitABC(CallOperation.Return, callReg, encodeFixedValueCount(1), 0);
		});
	}

	/** Startup and reload share the guest-owned, dependency-ordered module loader. */
	private emitStaticModuleInitializers(callReg: number): void {
		for (const path of this.program.staticModulePaths) {
			const access = this.program.resolveModuleStorageAccess(buildModuleInitializedSlotName(path));
			this.emitGlobalRead(access.system, access.slot, callReg, VALUE_MEMORY_TAG_OFFSET);
			const skip = this.emitTruthJump(callReg, true, true);
			const functionIndex = this.program.moduleProtoIndex(path);
			if (functionIndex === undefined) {
				this.emitFunctionCode(callReg, { kind: 'module_init', symbol: path });
			} else {
				this.emitFunctionCode(callReg, { kind: 'proto', protoIndex: functionIndex });
			}
			this.emitABC(CallOperation.Call, callReg, encodeFixedValueCount(0), encodeFixedValueCount(0));
			if (functionIndex !== undefined) this.code[this.code.length - 1].callProtoIndex = functionIndex;
			// Publish only after a successful return, independently of the export.
			this.emitABC(OpCode.KTRUE, callReg, 0, 0);
			this.emitGlobalWrite(access.system, access.slot, callReg);
			this.patchJump(skip, this.code.length);
		}
	}

	public compileInterruptEntry(range: LuaSourceRange): void {
		this.withRange(range, () => {
			const addrReg = this.allocTemp();
			const flagsReg = this.allocTemp();
			const zeroReg = this.allocTemp();
			this.emitLoadConst(addrReg, integerConstant(IO_IRQ_FLAGS));
			this.emitABC(OpCode.LOAD_MEM, flagsReg, addrReg, MemoryAccessKind.Word);
			this.emitLoadConst(zeroReg, integerConstant(0));
			this.emitABC(OpCode.IEQ, 1, flagsReg, zeroReg);
			const jumpOut = this.emitJumpPlaceholder();
			const callBase = this.allocTempBlock(2);
			const access = this.program.resolveGlobalAccess('irq');
			const cartridge = this.program.programDomain === 'cart';
			// The handler can take a synchronous exception while using the
			// retained cartridge bank. The vector owns its return address.
			if (cartridge) this.emitABC(OpCode.MFC0, addrReg, COP0_EPC, 0);
			this.emitGlobalRead(access.system, access.slot, callBase);
			this.emitABC(OpCode.MOV, callBase + 1, flagsReg, 0);
			this.emitABC(CallOperation.Call, callBase, encodeFixedValueCount(1), encodeFixedValueCount(0));
			if (cartridge) this.emitABC(OpCode.MTC0, addrReg, COP0_EPC, 0);
			this.patchJump(jumpOut, this.code.length);
			this.emitABC(OpCode.RFE, 0, 0, 0);
			// Hidden remap boundary for the last-executed RFE, even when linking
			// changed this generated vector's other instruction words.
			this.code[this.code.length - 1].resumeRange = { path: range.path, start: range.end, end: range.end };
		});
	}

	public compileExceptionEntry(range: LuaSourceRange): void {
		this.withRange(range, () => {
			const callBase = this.allocTemp();
			const access = this.program.resolveGlobalAccess('exception');
			this.emitGlobalRead(access.system, access.slot, callBase);
			this.emitABC(CallOperation.Call, callBase, encodeFixedValueCount(0), encodeFixedValueCount(0));
			this.emitABC(OpCode.RFE, 0, 0, 0);
			// Hidden remap boundary for the last-executed RFE, even when linking
			// changed this generated vector's other instruction words.
			this.code[this.code.length - 1].resumeRange = { path: range.path, start: range.end, end: range.end };
		});
	}

	private resolveStructFieldAddress(base: StructAddress, fieldName: string): StructAddress {
		if (base.type.struct === null) {
			throw new Error(`Cannot select field '${fieldName}' from non-struct type '${base.type.name}'.`);
		}
		const field = base.type.struct.fields.get(fieldName);
		if (field === undefined) {
			throw new Error(`Unknown field '${fieldName}' on struct '${base.type.struct.name}'.`);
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
		return this.finalizedCode!;
	}

	public getRanges(): ReadonlyArray<SourceRange | null> {
		return this.finalizedRanges!;
	}

	public getInlineCallSites(): ReadonlyArray<ReadonlyArray<InlineCallSite>> {
		return this.finalizedInlineCallSites!;
	}

	public getConstRelocs(): ReadonlyArray<ProgramImageConstReloc> {
		return this.finalizedConstRelocs!;
	}

	public getStatementPoints(): ReadonlyArray<ProgramStatementPoint> {
		return this.finalizedStatementPoints!;
	}

	public getResumePoints(): ReadonlyArray<ProgramResumePoint> {
		return this.finalizedResumePoints!;
	}

	public prepareInstructions(): PreparedInstructionSet {
		// Source emission is complete. Per-statement flow snapshots must not
		// remain owned by every function throughout physical lowering.
		this.flowAnalysis = null;
		this.currentFlowState = EMPTY_SYMBOL_FLOW_STATE;
		this.optimizeLogicalRegisters();
		return {
			instructions: this.code,
			ranges: this.ranges,
			reserveWindow: this.reserveWindow,
			virtualFrame: { maxStack: this.virtualMaxStack, localSlots: this.localDebugSlots, outerBindings: this.debugOuterBindings },
		};
	}

	public prepareGeneratedBody(instructions: Instruction[], width: number): PreparedInstructionSet {
		this.code.push(...instructions);
		this.ranges.push(...instructions.map(() => null));
		this.maxStack = width;
		return { instructions, ranges: this.ranges, virtualFrame: { maxStack: width, localSlots: [], outerBindings: [] } };
	}

	public physicalInstructions(): readonly Instruction[] {
		return this.allocatedFrame?.instructions ?? this.code;
	}

	public physicalWordTypes(incomingTypes: Uint16Array) {
		const rows = this.physicalInstructions();
		const resolve = (proto: number) => this.program.protos[proto].captures;
		return inferSsaValueTypes(rows, {
			incomingTypes, wordAddressConstants: this.program.wordAddressConstants,
			constPool: this.program.constPool, relocatedConstIndices: this.program.relocatedConstIndexSet(),
			getClosureCaptures: resolve,
		});
	}

	public planBorrowedDebugValues(types: ReturnType<typeof inferSsaValueTypes>, lanes: WordLanes): void {
		this.debugWordValues = planDebugWordValues(this.physicalInstructions(), types, lanes, undefined,
			this.localDebugSlots, this.debugOuterBindings, this.allocatedFrame);
	}

	public allocateWordActivation(recordWords: number, incomingTypes: Uint16Array, direct: boolean, closed: boolean, hardware: boolean, boundedExtras: number | undefined, wordEntry = false) {
		const rows = this.physicalInstructions();
		const resolve = (proto: number) => this.program.protos[proto].captures;
		const types = this.physicalWordTypes(incomingTypes);
		const count = Math.max(this.maxStack, computeMaxRegister(rows) + 1);
		// Known direct callers already deposited their extras immediately
		// after the dense formals. Reserve that interval in this very frame;
		// no transfer or relocation of the incoming pairs is necessary.
		const inlineExtras = boundedExtras !== undefined && !recordWords;
		const reserved = inlineExtras ? 2 * boundedExtras : recordWords;
		const frame = planWordFrame(rows, types, count, this.nextArgumentIndex, resolve, reserved, direct && !recordWords ? incomingTypes : undefined, closed && !recordWords, hardware);
		this.wordFrame = frame;
		const recordEnd = reserved || inlineExtras ? (frame.bases[this.nextArgumentIndex] ?? frame.wordCount) : frame.scratch.firstLocal;
		const tupleLive = incomingTupleLifetime(rows);
		// Emission only reads these operand facts and continuation roots. Do
		// not keep the SSA graph alive while all other frames are planned.
		const operandTypes = new Uint16Array(rows.length), reachable = new Uint8Array(rows.length);
		const points: number[] = [];
		for (let pc = 0; pc < rows.length; ++pc) {
			const row = rows[pc];
			if (row.op === OpCode.MOV && (row.c === ValueMoveKind.Copy || row.c === ValueMoveKind.Tag
				|| row.c === ValueMoveKind.Payload || row.c === ValueMoveKind.FloatFromBits)) operandTypes[pc] = types.operand(pc, 'b');
			if (!types.ssa!.reachable[types.ssa!.blockForIndex[pc]]) continue;
			reachable[pc] = 1;
			if (row.op === CallOperation.Call
				|| row.op === CallOperation.Return || row.op === OpCode.JMP && row.a !== 0
				|| row.op === OpCode.SVC || row.op === OpCode.JAL || row.op === OpCode.JREG && row.c === RegisterJumpMode.Link) points.push(pc);
		}
		const rootMaps = planCallRootMaps(rows, frame, types, resolve, points, tupleLive, !wordEntry && !hardware);
		const tagWrites = this.program.optLevel === 3 ? planWordTagWrites(rows, frame, types, resolve, rootMaps) : undefined;
		this.debugWordValues = planDebugWordValues(rows, types, frame, tagWrites, this.localDebugSlots, this.debugOuterBindings, this.allocatedFrame);
		this.program.observeValueTypes?.values(rows, types, frame);
		return { frame, operandTypes, reachable, recordEnd, inlineExtras: inlineExtras ? boundedExtras : undefined,
			tupleLive: inlineExtras ? null : tupleLive, rootMaps, tagWrites };
	}

	public encodeWindowBody(lowered: WindowBodyLowering | undefined, encoding: PhysicalCodeEncoding): ProgramSoftwareFrameDebug | undefined {
		if (lowered === undefined) return this.encodePhysicalCode(encoding, this.ranges);
		this.maxStack = lowered.maxStack;
		const ranges = lowered.origins.map(index => this.ranges[index]);
		return this.encodePhysicalCode(encoding, ranges, lowered);
	}

	private optimizationContext(): OptimizationContext {
		return {
			currentFunctionId: this.protoId,
			constPool: this.program.constPool,
			relocatedConstIndices: this.program.relocatedConstIndexSet(),
			constIndex: (value: ProgramConstant) => this.program.constIndex(value),
			getClosureCaptures: (protoIndex: number) => {
				const proto = this.program.protos[protoIndex];
				if (!proto) {
					throw new Error(`[ProgramCompiler] Missing proto for index ${protoIndex}.`);
				}
				return proto.captures;
			},
			getProtoMeta: (protoIndex: number) => {
				const proto = this.program.protos[protoIndex];
				if (!proto) {
					throw new Error(`[ProgramCompiler] Missing proto for index ${protoIndex}.`);
				}
				return proto;
			},
			getProtoInstructionSet: (protoIndex: number) => {
				const instructionSet = this.program.protoInstructionSets[protoIndex];
				return instructionSet === undefined ? null : instructionSet;
			},
			getProtoFunctionId: (protoIndex: number) => this.program.protoIds[protoIndex],
		};
	}

	private optimizeLogicalRegisters(): void {
		const outerBindings: OuterBindingDebug[] = [];
		for (const [symbolHandle, declarationIndex] of this.outerDeclarations) {
			const slot = this.captureSlotBySymbolHandle.get(symbolHandle);
			outerBindings.push({ declarationIndex,
				location: slot === undefined ? null : this.captures[slot],
				inlineCallSites: ROOT_INLINE_CALL_SITES });
		}
		if (this.program.optLevel > 0) {
			const optimized = optimizeInstructions(this.code, this.ranges, this.program.optLevel, this.optimizationContext());
			if (optimized.instructions !== this.code) {
				this.code.length = 0;
				this.code.push(...optimized.instructions);
			}
			if (optimized.ranges !== this.ranges) {
				this.ranges.length = 0;
				this.ranges.push(...optimized.ranges);
			}
			if (optimized.inlineLocalSlots !== undefined) {
				this.localDebugSlots.push(...optimized.inlineLocalSlots);
			}
			if (optimized.inlineOuterBindings !== undefined) {
				outerBindings.push(...optimized.inlineOuterBindings);
			}
			const reservation = Math.max(this.nextArgumentIndex, computeMaxRegister(this.code) + 1);
			this.maxStack = reservation;
		} else if (this.staticCallTargetScope) {
			// Physical ABI inference concerns the reachable returns, including
			// when the source pipeline is not optimizing the authored body.
			const simplified = removeUnreachable({ instructions: this.code, ranges: this.ranges });
			if (simplified.instructions !== this.code) {
				this.code.length = 0;
				this.code.push(...simplified.instructions);
				this.ranges.length = 0;
				this.ranges.push(...simplified.ranges);
			}
		}
		this.virtualMaxStack = this.maxStack;
		this.debugOuterBindings = outerBindings;
	}

	private callValueTypes(incomingTypes: Uint16Array | undefined, callResults: ReadonlyMap<number, Uint16Array>) {
		return inferSsaValueTypes(this.code, {
			incomingTypes, callResults, wordAddressConstants: this.program.wordAddressConstants,
			constPool: this.program.constPool, relocatedConstIndices: this.program.relocatedConstIndexSet(),
			getClosureCaptures: proto => this.program.protos[proto].captures,
		});
	}

	public prepareTableOperations(indexTable: ProgramCodeFunctionTarget | undefined, assignment: ProgramCodeFunctionTarget | undefined,
		storageExtents: ReadonlyMap<number, number>): ReadonlyMap<number, TableAccessPlan> {
		const plans = planTableAccesses(this.code, { constants: this.program.constPool, optLevel: this.program.optLevel, indexTable, assignment });
		if (plans.size !== 0) this.tableAccessState = { plans, indexTable, assignment, storageExtents, settled: false };
		return plans;
	}

	private refineTableOperations(types: ReturnType<typeof inferSsaValueTypes>, callResults: ReadonlyMap<number, Uint16Array>): void {
		const state = this.tableAccessState;
		if (state === undefined) return;
		const proof = this.program.optLevel === 3
			? analyzeTableAccesses(this.code, types, this.optimizationContext(), state.storageExtents) : undefined;
		let facts = proof?.solve();
		while (facts !== undefined) {
			const changed = types.refineTableResults(facts.deltaResultTypes);
			if (changed.length === 0) break;
			facts = proof!.solve(changed);
		}
		state.plans = planTableAccesses(this.code, {
			constants: this.program.constPool, optLevel: this.program.optLevel,
			indexTable: state.indexTable, assignment: state.assignment, types, facts, callResults,
		});
		state.settled = true;
	}

	/** Attach settled signatures before any lowering changes instruction PCs.
	 * Semantic table calls retain theirs on the plan consumed by the emitter. */
	public applyCallResultTypes(results: ReadonlyMap<number, Uint16Array>): void {
		for (const [pc, signature] of results) {
			const row = this.code[pc];
			if (row.op === CallOperation.Call) row.callResultTypes = signature;
			else this.tableAccessState!.plans.get(pc)!.fallback.resultTypes = signature;
		}
	}

	public lowerTableOperations(incomingTypes: Uint16Array, results: ReadonlyMap<number, Uint16Array>): void {
		const state = this.tableAccessState;
		if (state === undefined) return;
		if (!state.settled && this.program.optLevel === 3)
			this.refineTableOperations(this.callValueTypes(incomingTypes, results), results);
		const lowered = lowerTableAccesses({ instructions: this.code, ranges: this.ranges }, {
			plans: state.plans,
			maxStack: this.maxStack,
			optLevel: this.program.optLevel,
			constIndex: value => this.program.constIndex(value),
		});
		this.tableAccessState = undefined;
		// Inlining has already consumed the language IR. Clean the emitted
		// word paths without expanding the cold firmware fallback into them.
		const optimized = optimizeInstructions(lowered.instructions, lowered.ranges,
			this.program.optLevel > 2 ? 2 : this.program.optLevel, this.optimizationContext());
		this.code.length = this.ranges.length = 0;
		this.code.push(...optimized.instructions);
		this.ranges.push(...optimized.ranges);
		this.ensureMaxStack(lowered.maxStack);
		this.virtualMaxStack = this.maxStack;
	}

	public analyzeCallValues(inputs: Uint16Array, sites: WordInputSite, results: ReadonlyMap<number, Uint16Array>, needsResult: boolean) {
		const count = needsResult ? boundedReturnCount(this.code, 'maximum') : undefined;
		if (!sites.size && count === undefined) return;
		const types = this.callValueTypes(inputs, results);
		this.refineTableOperations(types, results);
		if (sites.size) collectCallInputs(this.code, types, sites);
		if (count !== undefined) return returnTypes(this.code, types, count);
	}

	public allocatePhysicalRegisters(incomingTypes: Uint16Array) {
		// All authored and intrinsic call signatures now live on the actual
		// call rows. The logical call graph's earlier PCs are no longer valid.
		const callResults = new Map<number, Uint16Array>();
		let virtualMaxStack = this.maxStack;
		const resolveClosure = (protoIndex: number) => this.program.protos[protoIndex].captures;
		const readsRepresentation = this.code.some(row => row.op === OpCode.MOV
			&& (row.c === ValueMoveKind.Tag || row.c === ValueMoveKind.Payload));
		const lowersNumericWords = this.code.some(row => row.binary32Store || row.op === NumericOperation.Negate || isWordBitwise(row.op) || isWordArithmetic(row));
		const comparesValues = this.code.some(row => row.op === NumericOperation.Equal || row.op === NumericOperation.Less || row.op === NumericOperation.LessEqual);
		const emitWords = readsRepresentation || lowersNumericWords || comparesValues;
		const types = emitWords ? this.callValueTypes(incomingTypes, callResults) : undefined;
		if (types && emitWords) {
			const relocated = this.program.relocatedConstIndexSet();
			const emitted: Instruction[] = [];
			let keep: boolean[] | undefined;
			let wordExpansions: Map<Instruction, Instruction[]> | undefined;
			let liveAtConsumers: ReadonlyMap<number, Uint8Array> | undefined;
			const deadSlot = (at: number, register: number): boolean => {
				if (liveAtConsumers === undefined) {
					const sites: number[] = [];
					for (let pc = 0; pc < this.code.length; ++pc) {
						const { op, c, binary32Store } = this.code[pc];
						const previous = this.code[pc - 1];
						if ((op === OpCode.MOV && c === ValueMoveKind.Payload)
							|| ((op === OpCode.STORE_MEM || op === OpCode.STORE_MEM_D)
								&& (binary32Store || pc === at
									|| (previous?.op === OpCode.MOV && previous.c === ValueMoveKind.Payload)))) sites.push(pc);
					}
					const maxRegister = Math.max(virtualMaxStack - 1, computeMaxRegister(this.code));
					const live = computeInstructionLivenessAt(this.code, maxRegister, sites, resolveClosure, 'out');
					liveAtConsumers = new Map(sites.map((pc, index) => [pc, live[index]]));

				}
				return !liveAtConsumers.get(at)![register];
			};
			for (let i = 0; i < this.code.length; ++i) {
				const row = this.code[i];
				if (isWordArithmetic(row)) {
					const expansion = lowerWordArithmetic(row, types.operand(i, 'b'), types.operand(i, 'c'), virtualMaxStack,
						symbol => this.program.softwareFunctionTarget(symbol),
						tag => this.encodeConstOperand(this.program.constIndex(integerConstant(tag))));
					if (expansion !== undefined) {
						this.ensureMaxStack(expansion.stackEnd);
						(wordExpansions ??= new Map()).set(row, expansion.words);
					}
					continue;
				}
				if (isWordBitwise(row.op)) {
					const expansion = lowerWordBitwise({ ...row, op: row.op }, types.operand(i, 'b'), types.operand(i, 'c'), virtualMaxStack,
						symbol => this.program.softwareFunctionTarget(symbol),
						tag => this.encodeConstOperand(this.program.constIndex(integerConstant(tag))));
					this.ensureMaxStack(expansion.stackEnd);
					(wordExpansions ??= new Map()).set(row, expansion.words);
					continue;
				}
				if (row.op === NumericOperation.Negate) {
					const type = types.operand(i, 'b');
					if (type === SsaValueType.Integer) {
						const zero = this.encodeConstOperand(this.program.constIndex(integerConstant(0)));
						this.code[i] = { ...row, op: OpCode.SUB, b: zero, c: row.b, rkMask: RK_B };
					} else if (type === SsaValueType.Float) {
						(wordExpansions ??= new Map()).set(row, [
							{ ...row, op: OpCode.FNEG },
							{ ...row, op: OpCode.MOV, b: row.a, c: ValueMoveKind.FloatFromBits },
						]);
					} else {
						const base = virtualMaxStack;
						const target = this.program.softwareFunctionTarget(STOCK_NEGATE);
						const float = this.encodeConstOperand(this.program.constIndex(integerConstant(ValueTag.Float)));
						(wordExpansions ??= new Map()).set(row, lowerDynamicNegate(row, base, target, float));
						this.ensureMaxStack(base + 3);
					}
					continue;
				}
				if (row.binary32Store) {
					delete row.binary32Store;
					const value = types.instrUses[i]?.find(use => use.field === 'a');
					const type = value === undefined ? SsaValueType.Any : types.useType(i, value.valueId);
					if (type === SsaValueType.Float) {
						// Float stores already have the binary32 representation. U32LE has
						// the same bus contract without the language-numeric conversion.
						this.code[i] = { ...row, c: MemoryAccessKind.U32LE };
						const graph = types.ssa!;
						const definition = graph.valueDef[value.valueId];
						if (this.program.optLevel === 3 && definition.kind === 'instr' && definition.index === i - 1
							&& graph.blockForIndex[i - 1] === graph.blockForIndex[i]) {
							const producer = this.code[i - 1];
							const bitcast = producer.op === OpCode.MOV && producer.c === ValueMoveKind.FloatFromBits;
							const raw = selectRawFloatProducer(this.code, i - 1, types, this.program.constPool, relocated);
							if (bitcast || raw !== undefined) {
								if (row.b !== producer.a && deadSlot(i, producer.a)) {
									if (bitcast) {
										this.code[i] = { ...row, a: producer.b, c: MemoryAccessKind.U32LE };
										(keep ??= new Array<boolean>(this.code.length).fill(true))[i - 1] = false;
									} else {
										this.code[i - 1] = raw!;
									}
								}
							}
						}
					} else {
						const base = virtualMaxStack;
						const entry = type === SsaValueType.Integer ? undefined : this.program.softwareFunctionTarget(STOCK_BINARY32_ENCODE);
						const expansion = lowerBinary32Store(row, type, base, entry);
						this.ensureMaxStack(expansion.stackEnd);
						(wordExpansions ??= new Map()).set(row, expansion.words);
					}
					continue;
				}
				if (row.op === NumericOperation.Equal || row.op === NumericOperation.Less || row.op === NumericOperation.LessEqual) {
					const left = types.operand(i, 'b'), right = types.operand(i, 'c');
					const selected = selectWordNumericOperation(row.op, left, right);
					if (selected !== undefined) {
						this.code[i] = { ...row, op: selected.opcode };
						continue;
					}
					const equality = row.op === NumericOperation.Equal;
					if (equality && left === right && (left === SsaValueType.String || left === SsaValueType.Table
						|| left === SsaValueType.Closure || left === SsaValueType.Thread || left === SsaValueType.CodeFunction || left === SsaValueType.Record || left === SsaValueType.Array)) {
						this.code[i] = { ...row, op: OpCode.IEQ };
						continue;
					}
					// Different numeric representations can still compare equal.
					const distinct = equality && left !== SsaValueType.Unreached && right !== SsaValueType.Unreached
						&& (left & right) === 0 && !((left & SsaValueType.Number) && (right & SsaValueType.Number));
					const bothNil = equality && left === SsaValueType.Nil && right === SsaValueType.Nil;
					const comparable = row.numericOrderOnly ? SsaValueType.Number : SsaValueType.Number | SsaValueType.String;
					const unordered = !equality && (!(left & comparable) || !(right & comparable));
					if (distinct || bothNil || unordered) {
						const skip = bothNil !== (row.a !== 0);
						if (skip || (i > 0 && isSkipInstruction(this.code[i - 1]))) {
							this.code[i] = { ...row, op: OpCode.JMP, format: 'AsBx',
								a: 0, b: 0, c: 0, rkMask: 0, target: i + (skip ? 2 : 1) };
						} else {
							(keep ??= new Array<boolean>(this.code.length).fill(true))[i] = false;
						}
						continue;
					}
					const expansion = lowerWordComparison(row, left, right, virtualMaxStack,
						symbol => this.program.softwareFunctionTarget(symbol),
						tag => this.encodeConstOperand(this.program.constIndex(integerConstant(tag))));
					this.ensureMaxStack(expansion.stackEnd);
					(wordExpansions ??= new Map()).set(row, expansion.words);
					continue;
				}
				if (row.op !== OpCode.MOV) continue;
				if (row.c === ValueMoveKind.Tag) {
					const type = types.operand(i, 'b');
					const width = wordValueWidth(type);
					// A Boolean proof does not say which of its two tags to emit.
					if (width === WordValueWidth.Pair || type === SsaValueType.Boolean || nullableWordReference(type)) continue;
					emitWordValueTag(emitted, row, row.a, { slot: row.b, width }, type, 0);
				} else if (row.c === ValueMoveKind.Payload) {
					const type = types.operand(i, 'b');
					if (type === SsaValueType.Float && this.program.optLevel === 3) {
						// Fold the consumer into its producer only if the boxed
						// Float cannot be used afterward or through a capture.
						const { blockForIndex } = types.ssa!;
						if (i > 0 && blockForIndex[i - 1] === blockForIndex[i]) {
							const producer = this.code[i - 1];
							if (producer.a === row.b) {
								let raw: Instruction | undefined;
								if (producer.op === OpCode.MOV && producer.c === ValueMoveKind.FloatFromBits
									&& types.operand(i - 1, 'b') === SsaValueType.Integer) {
									raw = { ...producer, c: ValueMoveKind.Copy };
								} else {
									const wordProducer = selectRawFloatProducer(this.code, i - 1, types, this.program.constPool, relocated);
									// Word arithmetic leaves the tag lane untouched. Only
									// bypass the Integer-producing extraction when its
									// result dies at a plain payload store.
									const consumer = this.code[i + 1];
									if (wordProducer !== undefined && consumer !== undefined
										&& blockForIndex[i + 1] === blockForIndex[i]
										&& (consumer.op === OpCode.STORE_MEM || consumer.op === OpCode.STORE_MEM_D)
										&& (consumer.c === MemoryAccessKind.Word || consumer.c === MemoryAccessKind.U32LE)
										&& consumer.a === row.a && deadSlot(i + 1, row.a)) {
										raw = wordProducer;
									}
								}
								if (raw !== undefined && (row.a === row.b || deadSlot(i, row.b))) {
									this.code[i - 1] = { ...raw, a: row.a };
									(keep ??= new Array<boolean>(this.code.length).fill(true))[i] = false;
									continue;
								}
							}
						}
					}
					// A tag guard alone cannot fold the payload of an explicit
					// nil/Boolean pair. Its physical home decides that projection.
					if (type !== SsaValueType.Integer) continue;
					if (row.a === row.b) {
						this.code[i] = { ...row, c: ValueMoveKind.Copy };
						continue;
					}
					emitWordValuePayload(emitted, row, row.a, { slot: row.b, width: wordValueWidth(type) }, type);
				} else continue;
				this.code[i] = { ...row, ...emitted.pop()! };
			}
			if (keep !== undefined || wordExpansions !== undefined) {
				const lowered = applyInstructionExpansions(this.code, this.ranges, keep, wordExpansions);
				this.code.length = 0;
				this.code.push(...lowered.instructions);
				this.ranges.length = 0;
				this.ranges.push(...lowered.ranges);
			}
			if (wordExpansions !== undefined) virtualMaxStack = this.maxStack;
		}
		if (this.program.optLevel === 3) {
			const optimized = optimizeWordInstructions(this.code, this.ranges, this.optimizationContext(), incomingTypes, this.program.wordAddressConstants);
			if (optimized.instructions !== this.code) {
				this.code.length = 0;
				this.code.push(...optimized.instructions);
			}
			if (optimized.ranges !== this.ranges) {
				this.ranges.length = 0;
				this.ranges.push(...optimized.ranges);
			}
		}
		const compact = this.program.optLevel === 3 && this.reuseScopedRegisters;
		// Lowering changes instruction indices; result proofs now belong to
		// the call rows, not to the earlier call-graph analysis's PC map.
		const homeTypes = compact ? inferWordHomeTypes(this.code, this.callValueTypes(incomingTypes, new Map()),
			virtualMaxStack, this.nextArgumentIndex, resolveClosure, incomingTypes) : undefined;
		const allocation = compact
			? allocateFrameSlots(this.code, virtualMaxStack, this.nextArgumentIndex, resolveClosure, homeTypes)
			: undefined;
		if (allocation !== undefined) {
			this.maxStack = allocation.maxStack;
		}
		this.allocatedFrame = allocation;
		this.virtualMaxStack = virtualMaxStack;
	}

	public preparePhysicalCode(lowered: WindowBodyLowering | undefined): PhysicalCodeEncoding {
		const body = lowered?.instructions ?? this.physicalInstructions();
		if (!body.every((row): row is Instruction & { op: OpCode } => row.op >= 0 && row.op < OPCODE_COUNT)) {
			const index = body.findIndex(row => row.op < 0 || row.op >= OPCODE_COUNT);
			throw new Error(`Unlowered guest operation ${body[index].op} in ${this.protoId} at instruction ${index}.`);
		}
		const instructions = body;
		const wordWidths = new Uint8Array(instructions.length);
		let wideLoads: Map<number, Uint8Array> | undefined;
		for (let index = 0; index < instructions.length; index += 1) {
			const instr = instructions[index];

			if ((instr.op === OpCode.KSMI || instr.op === OpCode.LOADK) && instr.a > MAX_ABX_REGISTER_A) {
				// Keep logical constants intact through register and tag selection.
				// Only the final, narrow ABx encoding needs materialization.
				if (instr.symbolicReloc !== undefined) {
					instr.b = this.program.codeFunctionRelocIndex(instr.symbolicReloc);
					instr.symbolicReloc = undefined;
				}
				const skip = index !== 0 && isSkipInstruction(instructions[index - 1]);
				const load = instr.op === OpCode.LOADK ? encodeWideConstantLoad(instr.a, instr.b, skip)
					: encodeWideIntegerLoad(instr.a, instr.b, skip);
				(wideLoads ??= new Map()).set(index, load);
				wordWidths[index] = load.byteLength / INSTRUCTION_BYTES;
				continue;
			}
			if (instr.format === 'ABC') {
				if (isDisplacedMemoryOp(instr.op)) {
					const aWide = needsWideUnsigned(instr.a, MAX_OPERAND_BITS, 0);
					const bWide = needsWideUnsigned(instr.b, MAX_OPERAND_BITS, 0);
					const cWide = needsWideUnsigned(instr.c, MAX_OPERAND_BITS, 0);
					wordWidths[index] = aWide || bWide || cWide ? 2 : 1;
					continue;
				}
				const bWidthValue = instr.b;
				const cWidthValue = instr.c;
				const aWide = needsWideUnsigned(instr.a, MAX_OPERAND_BITS, EXT_A_BITS);
				const signedB = (instr.rkMask & RK_B) !== 0 || (instr.op === OpCode.MOV && instr.c === ValueMoveKind.AddBase);
				const bWide = signedB
					? needsWideSigned(bWidthValue, MAX_OPERAND_BITS, EXT_B_BITS)
					: needsWideUnsigned(bWidthValue, MAX_OPERAND_BITS, EXT_B_BITS);
				const cWide = (instr.rkMask & RK_C) !== 0
					? needsWideSigned(cWidthValue, MAX_OPERAND_BITS, EXT_C_BITS)
					: needsWideUnsigned(cWidthValue, MAX_OPERAND_BITS, EXT_C_BITS);
				wordWidths[index] = aWide || bWide || cWide ? 2 : 1;
				continue;
			}
			if (instr.format === 'ABx') {
				// Linking changes the value stored in this pool slot, not its index.
				if (instr.symbolicReloc !== undefined) {
					instr.b = this.program.codeFunctionRelocIndex(instr.symbolicReloc);
					instr.symbolicReloc = undefined;
				}
				const bxWidthValue = instr.b;
				const aWide = needsWideUnsigned(instr.a, MAX_OPERAND_BITS, 0);
				const bxWide = isSignedBxOp(instr.op)
					? needsWideSigned(bxWidthValue, MAX_BX_BITS, EXT_BX_BITS)
					: needsWideUnsigned(bxWidthValue, MAX_BX_BITS, EXT_BX_BITS);
				wordWidths[index] = aWide || bxWide ? 2 : 1;
				continue;
			}
			wordWidths[index] = needsWideUnsigned(instr.a, MAX_OPERAND_BITS, 0) ? 2 : 1;
		}
		return { instructions, wordWidths, wideLoads, starts: new Uint32Array(instructions.length + 1) };
	}

	private encodePhysicalCode({ instructions, wordWidths, wideLoads, starts: instrStartIndex }: PhysicalCodeEncoding,
		ranges: ReadonlyArray<SourceRange | null>, lowered?: WindowBodyLowering): ProgramSoftwareFrameDebug | undefined {
		const endIndex = instrStartIndex[instructions.length];
		const code = new Uint8Array(endIndex * INSTRUCTION_BYTES);
		const finalRanges: Array<SourceRange | null> = new Array(endIndex);
		const finalInlineCallSites: Array<ReadonlyArray<InlineCallSite>> = new Array(endIndex);
		const constRelocs: ProgramImageConstReloc[] = [];
		const tailJumps: ProgramSoftwareFrameDebug['tailJumps'][number][] = [];
		let cursor = 0;
		for (let index = 0; index < instructions.length; index += 1) {
			const instr = instructions[index];
			const width = wordWidths[index];
			const range = ranges[index];
			const load = wideLoads?.get(index);
			if (load !== undefined) {
				code.set(load, cursor * INSTRUCTION_BYTES);
				finalRanges.fill(range, cursor, cursor + width);
				cursor += width;
				continue;
			}
			const hasWide = width === 2;
			if (instr.format === 'ABC') {
				if (isDisplacedMemoryOp(instr.op)) {
					const aSplit = splitUnsignedOperand(instr.a, 'A', MAX_OPERAND_BITS, 0, hasWide);
					const bSplit = splitUnsignedOperand(instr.b, 'B', MAX_OPERAND_BITS, 0, hasWide);
					const cSplit = splitUnsignedOperand(instr.c, 'C', MAX_OPERAND_BITS, 0, hasWide);
					const disp = instr.disp ?? 0;
					if (disp < 0 || disp > MAX_DISPLACED_MEMORY_WORD_OFFSET) {
						throw new Error(`[FunctionBuilder] Displacement operand exceeds range: ${disp}`);
					}
					if (hasWide) {
						writeInstruction(code, cursor, OpCode.WIDE, aSplit.wide, bSplit.wide, cSplit.wide);
						finalRanges[cursor] = range;
						cursor += 1;
					}
					writeInstruction(code, cursor, instr.op, aSplit.low, bSplit.low, cSplit.low, disp);
					finalRanges[cursor] = range;
					cursor += 1;
					continue;
				}
				const aSplit = splitUnsignedOperand(instr.a, 'A', MAX_OPERAND_BITS, EXT_A_BITS, hasWide);
				const bSplit = (instr.rkMask & RK_B) !== 0 || (instr.op === OpCode.MOV && instr.c === ValueMoveKind.AddBase)
					? splitSignedOperand(instr.b, 'B', MAX_OPERAND_BITS, EXT_B_BITS, hasWide)
					: splitUnsignedOperand(instr.b, 'B', MAX_OPERAND_BITS, EXT_B_BITS, hasWide);
				const cSplit = (instr.rkMask & RK_C)
					? splitSignedOperand(instr.c, 'C', MAX_OPERAND_BITS, EXT_C_BITS, hasWide)
					: splitUnsignedOperand(instr.c, 'C', MAX_OPERAND_BITS, EXT_C_BITS, hasWide);
				const ext = (aSplit.ext << 6) | (bSplit.ext << 3) | cSplit.ext;
				if (hasWide) {
					writeInstruction(code, cursor, OpCode.WIDE, aSplit.wide, bSplit.wide, cSplit.wide);
					finalRanges[cursor] = range;
					cursor += 1;
				}
				writeInstruction(code, cursor, instr.op, aSplit.low, bSplit.low, cSplit.low, ext);
				finalRanges[cursor] = range;
				cursor += 1;
				continue;
			}
			if (instr.format === 'ABx') {
				const aSplit = splitUnsignedOperand(instr.a, 'A', MAX_OPERAND_BITS, 0, hasWide);
				const operand = instr.b;
				const bxSplit = isSignedBxOp(instr.op)
					? splitSignedOperand(operand, 'Bx', MAX_BX_BITS, EXT_BX_BITS, hasWide)
					: splitUnsignedOperand(operand, 'Bx', MAX_BX_BITS, EXT_BX_BITS, hasWide);
				if (hasWide) {
					writeInstruction(
						code,
						cursor,
						OpCode.WIDE,
						(instr.a >>> MAX_OPERAND_BITS) & MAX_LOW_OPERAND,
						bxSplit.wide,
						0,
					);
					finalRanges[cursor] = range;
					cursor += 1;
				}
				writeInstruction(code, cursor, instr.op, aSplit.low, (bxSplit.low >>> 6) & 0x3f, bxSplit.low & 0x3f, bxSplit.ext);
				finalRanges[cursor] = range;
				cursor += 1;
				continue;
			}

			const aSplit = splitUnsignedOperand(instr.a, 'A', MAX_OPERAND_BITS, 0, hasWide);
			const sbx = instr.jumpProtoIndex === undefined ? instrStartIndex[instr.target!] - instrStartIndex[index + 1] : 0;
			const bxSplit = splitSignedOperand(sbx, 'sBx', MAX_BX_BITS, EXT_BX_BITS, hasWide);
			if (hasWide) {
				writeInstruction(code, cursor, OpCode.WIDE, aSplit.wide, bxSplit.wide, 0);
				finalRanges[cursor] = range;
				cursor += 1;
			}
			writeInstruction(code, cursor, instr.op,
				aSplit.low, (bxSplit.low >>> 6) & 0x3f, bxSplit.low & 0x3f, bxSplit.ext);
			if (instr.jumpProtoIndex !== undefined) {
				constRelocs.push({ wordIndex: cursor, kind: 'jump', protoIndex: instr.jumpProtoIndex, wide: hasWide });
				if (instr.op === OpCode.JMP) tailJumps.push({ wordOffset: instrStartIndex[index], targetProto: instr.jumpProtoIndex });
			}
			finalRanges[cursor] = range;
			cursor += 1;
		}
		for (let index = 0; index < instructions.length; index += 1) {
			const inlineCallSites = instructions[index].inlineCallSites ?? ROOT_INLINE_CALL_SITES;
			const start = instrStartIndex[index];
			finalInlineCallSites.fill(inlineCallSites, start, start + wordWidths[index]);
		}

		this.finalizedCode = code;
		this.finalizedRanges = finalRanges;
		this.finalizedInlineCallSites = finalInlineCallSites;
		this.finalizedConstRelocs = constRelocs;
		this.finalizedStatementPoints = buildProgramStatementPoints(
			instructions,
			instrStartIndex,
		);
		const softwareCallLiveness = lowered !== undefined && lowered.softwareCalls.length !== 0
			? new Map<number, readonly number[]>(lowered.softwareCalls.map(call => [call.origin + 1, []])) : undefined;
		const debugPoints = buildProgramDebugPoints(
			this.code, index => instructions[lowered === undefined ? index : lowered.starts[index]].op,
			this.ranges,
			lowered === undefined ? instrStartIndex : this.code.map((_instruction, index) => instrStartIndex[lowered.starts[index]]),
			code.length / INSTRUCTION_BYTES,
			this.localDebugSlots,
			this.virtualMaxStack,
			protoIndex => this.program.protos[protoIndex].captures,
			this.debugOuterBindings,
			this.allocatedFrame,
			lowered?.registerBias,
			softwareCallLiveness,
			this.wordFrame,
			this.debugWordValues,
		);
		this.finalizedResumePoints = debugPoints.resumePoints;
		this.finalizedLocalSlots = debugPoints.localSlots;
		this.finalizedOuterBindings = debugPoints.outerBindings;
		if (lowered === undefined || (!lowered.softwareEntry && lowered.softwareCalls.length === 0)) return;
		return {
			entry: lowered.softwareEntry,
			calls: lowered.softwareCalls.map(({ origin, start, jump, end, baseDelta, targets, targetLive, biosTarget }) => {
				const continuationWordOffset = instrStartIndex[jump + 1];
				const targetLiveWordRanges: ProgramWordRange[] = [];
				for (const pc of targetLive) {
					const first = instrStartIndex[lowered.starts[pc]];
					// JREG consumes the raw target at the same retirement
					// that writes the link into its slot.
					const last = pc === origin ? continuationWordOffset : instrStartIndex[lowered.starts[pc + 1]];
					appendProgramWordRange(targetLiveWordRanges, first, last);
				}
				return {
					startWordOffset: instrStartIndex[start], wordOffset: instrStartIndex[jump], continuationWordOffset,
					endWordOffset: instrStartIndex[end],
					baseDelta, targetProtos: targets, biosTarget,
					liveAfter: softwareCallLiveness!.get(origin + 1)!, targetLiveWordRanges,
				};
			}),
			linkSlots: lowered.linkSlots.filter(({ instruction }) => instruction < instructions.length)
				.map(({ instruction, slot }) => ({ wordOffset: instrStartIndex[instruction], slot })),
			tailJumps,
		};
	}


	public getSourceSignature(): ProgramSignature | undefined { return this.sourceSignature; }
	public getEnvironmentType(): string | undefined { return this.captures.length === 0 ? undefined : this.sourceEnvironment!.name; }

	public getCaptures(): ProgramCapture[] {
		return this.captures;
	}

	public getCaptureBindings(): ReadonlyArray<number> {
		return this.captureBindings;
	}

	public getLocalDebugSlots(): ReadonlyArray<LocatedLocalSlotDebug> {
		return this.finalizedLocalSlots!;
	}

	public getOuterBindingDebug(): ReadonlyArray<LocatedOuterBindingDebug> {
		return this.finalizedOuterBindings!;
	}

	public getMaxStack(): number {
		return this.maxStack;
	}

	private pushScope(range: LuaSourceRange): void {
		this.scopeStack.push({
			parent: this.scopeStack[this.scopeStack.length - 1],
			localTop: this.localCount,
			locals: [],
			range,
		});
	}

	private popScope(): ScopeFrame {
		const scope = this.scopeStack.pop()!;
		for (let i = scope.locals.length - 1; i >= 0; i -= 1) {
			this.localBindings.delete(scope.locals[i].symbolHandle);
		}
		if (this.reuseScopedRegisters) this.localCount = scope.localTop;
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
		if (this.registerJumps.length === 0) return;
		const labels = new Map<string, number>();
		for (const [statement, target] of this.labelPositions) {
			labels.set(statement.label, labels.has(statement.label) ? -1 : target.index);
		}
		for (const { instruction, labels: destinations } of this.registerJumps) {
			const branchTargets = destinations.map(label => {
				const target = labels.get(label);
				if (target === undefined || target < 0) throw new Error(`Register branch label '${label}' must name a unique local label.`);
				return target;
			});
			if (instruction.op === OpCode.JAL) instruction.target = branchTargets[0];
			else instruction.branchTargets = branchTargets;
		}
	}

	private patchScopedJump(jump: ScopedJump, target: number, targetTop: number): void {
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
		moduleBinding: ModuleBinding | null = null,
		constNumberValue: NumberConstant = null,
		hasConstNumberValue = false,
		constBooleanValue = false,
		hasConstBooleanValue = false,
		constRelocValue: RelocatableConstExportValue | null = null,
	): number {
		if (getMemoryAccessKindForName(name) !== null) {
			throw new Error(`'${name}' is a reserved memory map name and cannot be used as a local or parameter.`);
		}
		if (isReservedIntrinsicName(name)) {
			throw new Error(`'${name}' is a reserved intrinsic name and cannot be used as a local or parameter.`);
		}
		const reg = this.allocLocal();
		const scope = this.scopeStack[this.scopeStack.length - 1];
		const binding: LocalBinding = {
			scope,
			symbolHandle,
			name,
			reg,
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
			moduleBinding,
			structView: null,
		};
		this.localBindings.set(symbolHandle, binding);
		scope.locals.push(binding);
		const effectiveScopeRange = scopeRange ?? scope.range;
		const declaration = this.frontend.snapshot.symbolResolver.getDeclaration(symbolHandle);
		const type = kind === 'receiver' ? this.sourceSignature!.parameters[0] : this.program.records.declared(declaration);
		const scalarType = type.kind === RecordTypeKind.U32 ? RecordTypeKind.U32 : undefined;
		this.localDebugSlots.push({
			type,
			scalarType,
			argumentIndex: kind === 'parameter' || kind === 'receiver' ? this.nextArgumentIndex++ : -1,
			name,
			isConst: kind === 'const',
			registerIndex: reg,
			definition: definitionRange,
			// The register can contain initializer temporaries before the binding
			// exists. Publish the binder's visibility boundary, not the whole block.
			scope: { path: effectiveScopeRange.path, start: scopeStart, end: effectiveScopeRange.end },
			inlineCallSites: ROOT_INLINE_CALL_SITES,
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
		moduleBinding: ModuleBinding | null = null,
		constNumberValue: NumberConstant = null,
		hasConstNumberValue = false,
		constBooleanValue = false,
		hasConstBooleanValue = false,
		constRelocValue: RelocatableConstExportValue | null = null,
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
			this.semantics.locations.position(decl.visibleFrom.unit, decl.visibleFrom.offset + 1),
			scopeRange,
			kind,
			constValue,
			hasConstValue,
			constClosureProtoIndex,
			moduleBinding,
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
		return binding.cellReg === undefined ? binding.reg : null;
	}

	private debugDeclarationIndex(binding: LocalBinding): number {
		if (binding.declarationIndex === -1) {
			const local = this.localDebugSlots[binding.debugSlotIndex];
			binding.declarationIndex = this.program.lexicalDeclarations.length;
			this.program.lexicalDeclarations.push({
				type: local.type,
				scalarType: local.scalarType,
				functionId: this.protoId,
				name: local.name,
				kind: binding.kind === 'receiver' ? LexicalDeclarationKind.Receiver
					: binding.kind === 'parameter' ? LexicalDeclarationKind.Parameter : LexicalDeclarationKind.Local,
				isConst: local.isConst,
				definition: local.definition,
			});
		}
		return binding.declarationIndex;
	}

	private resolveCapture(symbolHandle: string): ProgramCapture | null {
		const slot = this.captureSlotBySymbolHandle.get(symbolHandle);
		return slot === undefined ? null : this.captures[slot];
	}

	private initializeLocalCell(binding: LocalBinding, value = binding.reg): void {
		if (binding.cellReg !== undefined) { this.emitManagedStore(binding.cellReg, 16, this.program.records.layout(binding.cellType!).fields[0].type, value, true); return; }
		const mutable = binding.kind === 'receiver' ? this.program.records.receiverCapturedMutable(this.sourceExpression!)
			: this.program.records.capturedMutable(binding.symbolHandle as Decl['id']);
		if (!mutable) return;
		const type = this.localDebugSlots[binding.debugSlotIndex].type, cellType = this.program.records.cellType(type);
		const register = this.allocLocal();
		binding.cellReg = register; binding.cellType = cellType;
		this.localDebugSlots[binding.debugSlotIndex] = { ...this.localDebugSlots[binding.debugSlotIndex], registerIndex: register, cellType: cellType.name };
		this.tempTop = Math.max(this.tempTop, this.localCount);
		const cell = this.emitRecordAllocation(cellType, [{ offset: 0, type, register: value }]);
		this.emitABC(OpCode.MOV, register, cell, ValueMoveKind.Copy);
	}

	private captureStorage(capture: ProgramCapture): { ownerReg: number; byteOffset: number; type: ProgramTypeReference } {
		const environment = this.allocTemp();
		this.emitABC(CallOperation.ReadCallable, environment, 0, 0);
		this.code[this.code.length - 1].valueResultType = SsaValueType.Closure;
		if (!capture.mutable) return { ownerReg: environment, byteOffset: 16 + capture.offset, type: capture.type };
		const cell = this.allocTemp();
		this.emitManagedLoad(cell, environment, 16 + capture.offset, capture.type);
		return { ownerReg: cell, byteOffset: 16, type: this.program.records.layout(capture.type).fields[0].type };
	}

	private emitCapturedValue(capture: ProgramCapture, target: number): void {
		const local = this.localBindings.get(capture.declaration);
		if (local !== undefined) {
			if (capture.mutable) {
				if (local.cellReg === undefined) throw new Error('A captured mutable binding must publish its typed cell before closure construction.');
				this.emitABC(OpCode.MOV, target, local.cellReg, ValueMoveKind.Copy);
			} else this.emitABC(OpCode.MOV, target, local.reg, ValueMoveKind.Copy);
			return;
		}
		const inherited = this.resolveCapture(capture.declaration);
		if (inherited === null) throw new Error(`Closure capture '${capture.name}' has no lexical owner.`);
		const environment = this.allocTemp();
		this.emitABC(CallOperation.ReadCallable, environment, 0, 0);
		this.code[this.code.length - 1].valueResultType = SsaValueType.Closure;
		this.emitManagedLoad(target, environment, 16 + inherited.offset, inherited.type);
	}

	private resolveVisibleBinding(symbolHandle: string): LocalBinding | null {
		const localBinding = this.localBindings.get(symbolHandle);
		if (localBinding) {
			return localBinding;
		}
		if (!this.parent) {
			return null;
		}
		return this.parent.resolveVisibleBinding(symbolHandle);
	}

	private resolveCompileTimeConstBinding(symbolHandle: string): LocalBinding | null {
		const binding = this.resolveVisibleBinding(symbolHandle);
		if (!binding || binding.kind !== 'const' || !binding.hasConstValue) {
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

	private getReferenceName(reference: LuaBoundReference): string {
		return reference.ref.name;
	}

	private resolveReferenceVisibleBinding(reference: LuaBoundReference): LocalBinding | null {
		const symbolHandle = getResolvedReferenceSymbolHandle(reference);
		if (!symbolHandle) {
			return null;
		}
		return this.resolveVisibleBinding(symbolHandle);
	}

	private resolveReferenceLocal(reference: LuaBoundReference): number | null {
		const symbolHandle = getResolvedReferenceSymbolHandle(reference);
		if (!symbolHandle) {
			return null;
		}
		return this.resolveLocal(symbolHandle);
	}

	private resolveReferenceCapture(reference: LuaBoundReference): ProgramCapture | null {
		const symbolHandle = getResolvedReferenceSymbolHandle(reference);
		if (!symbolHandle) {
			return null;
		}
		return this.resolveCapture(symbolHandle);
	}

	private resolveReferenceConstBinding(reference: LuaBoundReference): LocalBinding | null {
		const symbolHandle = getResolvedReferenceSymbolHandle(reference);
		if (!symbolHandle) {
			return null;
		}
		return this.resolveCompileTimeConstBinding(symbolHandle);
	}

	private resolveReferenceBssBinding(reference: LuaBoundReference): BssBinding | undefined {
		const decl = reference.decl;
		if (decl && decl.kind === 'bss') {
			return this.program.bssBindingsBySymbolHandle.get(decl.id);
		}
		const symbolHandle = getResolvedReferenceSymbolHandle(reference);
		if (!symbolHandle) {
			return;
		}
		return this.program.bssBindingsBySymbolHandle.get(symbolHandle);
	}

	private resolveReferenceDataBinding(reference: LuaBoundReference): DataBinding | undefined {
		const decl = reference.decl;
		if (decl && decl.kind === 'data') {
			return this.program.dataBindingsBySymbolHandle.get(decl.id);
		}
		const symbolHandle = getResolvedReferenceSymbolHandle(reference);
		if (!symbolHandle) {
			return;
		}
		return this.program.dataBindingsBySymbolHandle.get(symbolHandle);
	}

	private resolveReferenceRodataBinding(reference: LuaBoundReference): RodataBinding | undefined {
		const decl = reference.decl;
		if (decl && decl.kind === 'rodata') {
			return this.program.rodataBindingsBySymbolHandle.get(decl.id);
		}
		const symbolHandle = getResolvedReferenceSymbolHandle(reference);
		if (!symbolHandle) {
			return;
		}
		return this.program.rodataBindingsBySymbolHandle.get(symbolHandle);
	}

	private resolveReferenceConstClosureBinding(reference: LuaBoundReference): LocalBinding | null {
		const symbolHandle = getResolvedReferenceSymbolHandle(reference);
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
			let roots = pending.get(this.moduleId);
			if (roots === undefined) pending.set(this.moduleId, roots = new Set());
			roots.add(path);
			return;
		}
		visiting ??= new Set();
		if (visiting.has(path)) {
			throw new Error(`Compile-time require cycle includes module '${path}'.`);
		}
		visiting.add(path);
		const dependencies = context.moduleDependenciesByPath.get(path);
		if (dependencies) {
			for (let index = 0; index < dependencies.length; index += 1) {
				this.markStaticModulePath(dependencies[index], visiting);
			}
		}
		visiting.delete(path);
		this.program.recordStaticModulePath(path);
	}

	private resolveKnownModulePath(name: string): string {
		const canonicalName = toLuaModulePath(name);
		const context = this.moduleCompileContext;
		if (context) {
			if (context.modulePaths.has(name)) {
				return name;
			}
			if (context.modulePaths.has(canonicalName)) {
				return canonicalName;
			}
		}
		if (this.program.hasModuleContract(name)) {
			return name;
		}
		if (this.program.hasModuleContract(canonicalName)) {
			return canonicalName;
		}
		throw new Error(`Compile-time require module '${name}' was not provided to the program compiler.`);
	}

	private resolveRequireModuleBinding(expression: LuaExpression): RequireModuleBinding | undefined {
		if (expression.kind !== LuaSyntaxKind.CallExpression) {
			return;
		}
		const call = expression as LuaCallExpression;
		if (call.callee.kind !== LuaSyntaxKind.IdentifierExpression) {
			return;
		}
		const callee = call.callee as LuaIdentifierExpression;
		if (callee.name !== 'require') {
			return;
		}
		const reference = getResolvedIdentifierReference(this.semantics, callee);
		if (reference.kind === 'lexical') {
			return;
		}
		if (call.method !== null || call.arguments.length !== 1 || call.arguments[0].kind !== LuaSyntaxKind.StringLiteralExpression) {
			throw new Error('Compile-time require expects exactly one literal module path.');
		}
		const moduleName = (call.arguments[0] as LuaStringLiteralExpression).value;
		const modulePath = this.resolveKnownModulePath(moduleName);
		const context = this.moduleCompileContext;
		if (context) {
			const moduleInfo = context.modulesByPath.get(modulePath);
			if (moduleInfo) {
				return {
					kind: 'source',
					modulePath,
					exportPathKey: '',
					exportDepth: 0,
					moduleInfo,
				};
			}
			if (context.modulePaths.has(modulePath)) {
				return {
					kind: 'unshaped',
					modulePath,
				};
			}
		}
		return {
			kind: 'installed',
			modulePath,
			exportPathKey: '',
			exportDepth: 0,
		};
	}

	private resolveStaticModuleBinding(expression: LuaExpression, allowRequireRoot: boolean): ModuleBinding | undefined {
		/*
			BLua32 uses flat machine instructions. Live Lua module tables are not
			part of that ABI. Compile-time system-ROM modules contribute initializer
			paths to the object image; unresolved exports become link relocations
			that are rewritten before the image enters ROM.

			This resolves shaped source modules and installed compiler modules.
			Plain unshaped modules are handled by require lowering.
		 */
		if (allowRequireRoot) {
			const requireBinding = this.resolveRequireModuleBinding(expression);
			if (requireBinding && (requireBinding.kind === 'source' || requireBinding.kind === 'installed')) {
				return requireBinding;
			}
		}
		if (expression.kind === LuaSyntaxKind.IdentifierExpression) {
			const reference = getResolvedIdentifierReference(this.semantics, expression as LuaIdentifierExpression);
			const moduleInfo = this.moduleCompileInfo;
			if (moduleInfo) {
				const exportRootSymbolHandle = this.getExportRootSymbolHandle();
				if (exportRootSymbolHandle
					&& this.protoId !== buildModuleProtoId(moduleInfo.path)
					&& getResolvedReferenceSymbolHandle(reference) === exportRootSymbolHandle) {
					return {
						kind: 'source',
						modulePath: moduleInfo.path,
						exportPathKey: '',
						exportDepth: 0,
						moduleInfo,
					};
				}
			}
			const visibleBinding = this.resolveReferenceVisibleBinding(reference);
			if (visibleBinding && visibleBinding.moduleBinding) {
				return visibleBinding.moduleBinding;
			}
			return;
		}
		if (expression.kind !== LuaSyntaxKind.MemberExpression && expression.kind !== LuaSyntaxKind.IndexExpression) {
			return;
		}
		const isMemberExpression = expression.kind === LuaSyntaxKind.MemberExpression;
		const baseExpression = isMemberExpression
			? (expression as LuaMemberExpression).base
			: (expression as LuaIndexExpression).base;
		const baseBinding = this.resolveStaticModuleBinding(baseExpression, allowRequireRoot);
		if (!baseBinding) {
			return;
		}
		const key = isMemberExpression
			? (expression as LuaMemberExpression).member.name
			: stringLiteralValue((expression as LuaIndexExpression).index);
		if (key == null) {
			return;
		}
		const exportPathKey = appendModuleExportPathKey(baseBinding.exportPathKey, key);
		if (this.moduleBindingExportsPath(baseBinding, exportPathKey)) {
			return this.repathModuleBinding(baseBinding, exportPathKey);
		}
		if (baseBinding.kind === 'installed' || this.moduleBindingOwnsCompileTimeLocal(baseBinding)) {
			const member = isMemberExpression
				? (expression as LuaMemberExpression).member
				: (expression as LuaIndexExpression).index;
			const range = this.semantics.locations.range(member.span);
			throw new LuaSyntaxError(
				`Module '${baseBinding.modulePath}' has no export '${exportPathKey}'.`,
				range.path,
				range.start.line,
				range.start.column,
			);
		}
	}

	private repathModuleBinding(binding: ModuleBinding, exportPathKey: string): ModuleBinding {
		switch (binding.kind) {
			case 'source':
				return {
					kind: 'source',
					modulePath: binding.modulePath,
					exportPathKey,
					exportDepth: binding.exportDepth + 1,
					moduleInfo: binding.moduleInfo,
				};
			case 'installed':
				return {
					kind: 'installed',
					modulePath: binding.modulePath,
					exportPathKey,
					exportDepth: binding.exportDepth + 1,
				};
		}
	}

	private moduleBindingExportsPath(binding: ModuleBinding, exportPathKey: string): boolean {
		switch (binding.kind) {
			case 'source':
				return binding.moduleInfo.exportSlotsByPathKey.has(exportPathKey);
			case 'installed':
				return this.program.hasModuleExportPathContract(binding.modulePath, exportPathKey);
		}
	}

	private isStaticFunctionModuleBinding(binding: ModuleBinding): boolean {
		return binding.kind === 'source' && binding.moduleInfo.staticFunctionExportByPathKey.has(binding.exportPathKey);
	}

	private resolveStaticFunctionExportCallTarget(binding: ModuleBinding): ModuleFunctionTarget | undefined {
		switch (binding.kind) {
			case 'source':
				if (binding.moduleInfo.staticFunctionExportByPathKey.has(binding.exportPathKey)) {
					return {
						kind: 'export_proto',
						path: binding.modulePath,
						exportPathKey: binding.exportPathKey,
					};
				}
				return;
			case 'installed': {
				const importIndex = this.program.biosFunctionImportIndex(
					binding.modulePath,
					binding.exportPathKey,
				);
				if (importIndex === undefined) {
					return;
				}
				return {
					kind: 'bios_function',
					importIndex,
				};
			}
		}
	}

	private moduleBindingOwnsCompileTimeLocal(binding: ModuleBinding): boolean {
		if (this.resolveStaticFunctionExportCallTarget(binding)) {
			return true;
		}
		// A shaped const export without a leaf value is a namespace. Retaining its
		// path lets subsequent member reads resolve directly to the exported leaf.
		if (binding.kind === 'source'
			&& binding.moduleInfo.constModule
			&& !binding.moduleInfo.exportConstValueByPathKey.has(binding.exportPathKey)) {
			return true;
		}
		return binding.exportDepth === 0 && (binding.kind === 'installed'
			|| binding.moduleInfo.constModule
			|| binding.moduleInfo.staticFunctionExportByPathKey.has(''));
	}

	// Resolve a const module export (e.g. `assets.data_x_addr`) to its compile-time
	// constant value. Returns a wrapper so a `nil`/`false`/`0` export is distinguished
	// from "not a const export". The value is inlined at the use site.
	private resolveModuleExportConstValue(expression: LuaExpression): { binding: ModuleBinding; value: ConstExportValue } | undefined {
		const binding = this.resolveStaticModuleBinding(expression, true);
		if (binding && binding.kind === 'source' && binding.exportDepth !== 0 && binding.moduleInfo.constModule) {
			const value = binding.moduleInfo.exportConstValueByPathKey.get(binding.exportPathKey);
			if (value) {
				return { binding, value };
			}
		}
	}

	private emitLoadConstExportValue(target: number, value: ConstExportValue): void {
		switch (value.kind) {
			case 'nil':
				this.emitLoadConst(target, null);
				return;
			case 'boolean':
			case 'number':
				this.emitLoadConst(target, value.value);
				return;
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

	private resolveConstLocalModuleBinding(expression: LuaExpression): ModuleBinding | undefined {
		const binding = this.resolveStaticModuleBinding(expression, true);
		if (binding && this.moduleBindingOwnsCompileTimeLocal(binding)) {
			return binding;
		}
		if (binding && binding.exportDepth === 0) {
			if (expression.kind === LuaSyntaxKind.CallExpression) return binding;
			if (expression.kind === LuaSyntaxKind.IdentifierExpression) {
				const reference = getResolvedIdentifierReference(this.semantics, expression as LuaIdentifierExpression);
				if (this.resolveReferenceVisibleBinding(reference)?.moduleBinding === binding) return binding;
			}
		}
	}

	private failStaticFunctionExportRuntimeValue(symbol: string): never {
		throw new Error(`Static function export '${symbol}' is a call target, not a Lua runtime value.`);
	}

	private failConstModuleValueCall(binding: ModuleBinding): never {
		throw new Error(`Const module '${binding.modulePath}' value export '${binding.exportPathKey}' is not a call target.`);
	}

	private resolveModuleExportCallTarget(expression: LuaExpression): ModuleFunctionTarget | undefined {
		const binding = this.resolveStaticModuleBinding(expression, true);
		return binding ? this.resolveStaticFunctionExportCallTarget(binding) : undefined;
	}

	private resolveOwnStaticFunctionExportCallTarget(expression: LuaExpression): ModuleFunctionTarget | undefined {
		if (expression.kind !== LuaSyntaxKind.IdentifierExpression || this.moduleCompileInfo === undefined) {
			return undefined;
		}
		const reference = getResolvedIdentifierReference(this.semantics, expression as LuaIdentifierExpression);
		const symbolHandle = getResolvedReferenceSymbolHandle(reference);
		if (!symbolHandle) {
			return undefined;
		}
		const exportPathKey = this.moduleCompileInfo.staticFunctionExportPathBySymbolHandle.get(symbolHandle);
		if (exportPathKey === undefined) {
			return undefined;
		}
		return {
			kind: 'export_proto',
			path: this.moduleCompileInfo.path,
			exportPathKey,
		};
	}

	private resolveStaticCallChoice(expression: LuaExpression) {
		if (expression.kind !== LuaSyntaxKind.BinaryExpression || expression.operator !== LuaBinaryOperator.Or) return;
		const first = expression.left;
		if (first.kind !== LuaSyntaxKind.BinaryExpression || first.operator !== LuaBinaryOperator.And) return;
		const truthy = this.resolveModuleExportCallTarget(first.right) ?? this.resolveOwnStaticFunctionExportCallTarget(first.right);
		const falsy = this.resolveModuleExportCallTarget(expression.right) ?? this.resolveOwnStaticFunctionExportCallTarget(expression.right);
		// The two addresses are linker names in call position, not source
		// values that can be stored, inspected or observed by table dispatch.
		if (truthy?.kind === 'export_proto' && falsy?.kind === 'export_proto') return { condition: first.left, truthy, falsy };
	}

	private resolveLexicalFunction(expression: LuaExpression) {
		if (this.lexicalFunctions === undefined || expression.kind !== LuaSyntaxKind.IdentifierExpression) return;
		const reference = getResolvedIdentifierReference(this.semantics, expression);
		if (reference.kind === 'lexical') return this.lexicalFunctions.get(reference.decl.id);
	}

	private resolveCallProtoIndex(expression: LuaCallExpression): number | null {
		if (expression.method !== null) {
			return null;
		}
		if (expression.callee.kind === LuaSyntaxKind.IdentifierExpression) {
			const lexical = this.resolveLexicalFunction(expression.callee);
			if (lexical !== undefined) {
				const index = lexical.protoIndex;
				// Link forward/self references, but only inline a body after it exists.
				return this.program.protoInstructionSets[index] === undefined ? null : index;
			}
			const binding = this.resolveReferenceConstClosureBinding(getResolvedIdentifierReference(this.semantics, expression.callee));
			if (binding !== null) {
				return binding.constClosureProtoIndex;
			}
		}
		const target = this.resolveModuleExportCallTarget(expression.callee)
			?? this.resolveOwnStaticFunctionExportCallTarget(expression.callee);
		if (target !== undefined && target.kind === 'export_proto') {
			const protoIndex = this.program.exportProtoIndex(target.path, target.exportPathKey);
			if (protoIndex !== undefined) {
				return protoIndex;
			}
		}
		return null;
	}

	private failCompileTimeModuleRootRuntimeUse(modulePath: string): never {
		throw new Error(`Module '${modulePath}' root is compile-time only; access an exported field instead of using the module table as a runtime value.`);
	}

	private emitReferenceLoad(reference: LuaBoundReference, target: number, pairOffset?: Instruction['softwarePairSelection']): true | void {
		const name = this.getReferenceName(reference);
		const binding = this.resolveReferenceVisibleBinding(reference);
		if (binding && binding.moduleBinding) {
			const compileTimeModuleRoot = binding.moduleBinding;
			if (this.moduleBindingOwnsCompileTimeLocal(compileTimeModuleRoot)) {
				const functionTarget = this.resolveStaticFunctionExportCallTarget(compileTimeModuleRoot);
				if (functionTarget) {
					this.failStaticFunctionExportRuntimeValue(`${compileTimeModuleRoot.modulePath}:${compileTimeModuleRoot.exportPathKey}`);
				}
				this.failCompileTimeModuleRootRuntimeUse(compileTimeModuleRoot.modulePath);
			}
		}
		if (binding?.cellReg !== undefined && this.localBindings.has(binding.symbolHandle)) {
			this.emitManagedLoad(target, binding.cellReg, 16, this.program.records.layout(binding.cellType!).fields[0].type);
			return;
		}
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
				this.emitLoadConstExportValue(target, constBinding.constRelocValue);
			} else {
				this.emitLoadConst(target, constBinding.constValue);
			}
			return;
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
		if (binding && binding.moduleBinding) {
			const functionTarget = this.resolveStaticFunctionExportCallTarget(binding.moduleBinding);
			if (functionTarget) {
				this.failStaticFunctionExportRuntimeValue(`${binding.moduleBinding.modulePath}:${binding.moduleBinding.exportPathKey}`);
			}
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
		// Const member snapshots and mutable aliases still use ordinary cells.
		if (binding?.moduleBinding?.kind === 'source' && binding.moduleBinding.exportDepth === 0) {
			this.compileRequireExpression(binding.moduleBinding, target, 1);
			return;
		}
		const capture = this.resolveReferenceCapture(reference);
		if (capture !== null) {
			const storage = this.captureStorage(capture);
			this.emitManagedLoad(target, storage.ownerReg, storage.byteOffset, storage.type);
			return;
		}
		if (reference.kind === 'map') {
			throw new Error(`'${name}' is a reserved memory map. Use direct indexing syntax like ${name}[addr].`);
		}
		if (reference.kind === 'reserved_intrinsic') {
			throw new Error(`'${name}' is a reserved intrinsic.`);
		}
		if (reference.kind === 'unresolved') {
			throw new Error(`'${name}' is not defined.`);
		}
		const access = this.program.resolveGlobalAccess(name);
		this.emitGlobalRead(access.system, access.slot, target, pairOffset);
		if (pairOffset !== undefined) return true;
	}

	private emitModuleSlotRelocLoad(slotName: string, target: number): void {
		const access = this.program.resolveModuleStorageAccess(slotName);
		this.emitGlobalRead(access.system, access.slot, target);
	}

	private emitGlobalRead(system: boolean, slot: number, target: number, pairOffset?: Instruction['softwarePairSelection']): void {
		const entry = this.program.softwareFunctionTarget(system ? STOCK_SYSTEM_GLOBAL_READ : STOCK_GLOBAL_READ);
		if (entry === undefined) throw new Error('Global lookup requires the linked BIOS global bank.');
		const top = this.tempTop;
		const base = this.allocTempBlock(2);
		this.emitABx(OpCode.LOADK, base + 1, this.program.globalSlotConstant(system, slot));
		this.emitABC(CallOperation.Call, base, encodeFixedValueCount(1), encodeFixedValueCount(2));
		this.code[this.code.length - 1].softwareCall = entry;
		if (pairOffset !== undefined) this.emitABC(OpCode.MOV, target, base + (pairOffset >> 2), ValueMoveKind.Copy);
		else this.emitABC(ValueOperation.FromWords, target, base, base + 1);
		this.tempTop = top;
	}

	private emitGlobalWrite(system: boolean, slot: number, value: number): void {
		const entry = this.program.softwareFunctionTarget(system ? STOCK_SYSTEM_GLOBAL_WRITE : STOCK_GLOBAL_WRITE);
		if (entry === undefined) throw new Error('Global assignment requires the linked BIOS global bank.');
		const top = this.tempTop;
		const base = this.allocTempBlock(4);
		this.emitABC(OpCode.MOV, base + 2, value, ValueMoveKind.Payload);
		this.emitABC(OpCode.MOV, base + 3, value, ValueMoveKind.Tag);
		this.emitABx(OpCode.LOADK, base + 1, this.program.globalSlotConstant(system, slot));
		this.emitABC(CallOperation.Call, base, encodeFixedValueCount(3), encodeFixedValueCount(0));
		this.code[this.code.length - 1].softwareCall = entry;
		this.tempTop = top;
	}

	private emitModuleExportStore(slotName: string, valueReg: number): void {
		const access = this.program.resolveModuleStorageAccess(slotName);
		this.emitGlobalWrite(access.system, access.slot, valueReg);
	}

	private emitReferenceStore(reference: LuaBoundReference, valueReg: number): void {
		const name = this.getReferenceName(reference);
		const symbolHandle = getResolvedReferenceSymbolHandle(reference);
		const localBinding = symbolHandle ? this.localBindings.get(symbolHandle) : undefined;
		if (localBinding !== undefined) {
			if (localBinding.kind === 'const') {
				throw new Error(`'${name}' is a constant local and cannot be assigned.`);
			}
			if (localBinding.cellReg !== undefined) this.emitManagedStore(localBinding.cellReg, 16, this.program.records.layout(localBinding.cellType!).fields[0].type, valueReg, true);
			else this.emitABC(OpCode.MOV, localBinding.reg, valueReg, 0);
			return;
		}
		const visibleBinding = this.resolveReferenceVisibleBinding(reference);
		if (visibleBinding !== null && visibleBinding.kind === 'const') {
			throw new Error(`'${name}' is a constant local and cannot be assigned.`);
		}
		if (this.resolveReferenceBssBinding(reference)) {
			throw new Error(`'${name}' is .bss storage; assign through a typed pointer or field.`);
		}
		if (this.resolveReferenceDataBinding(reference)) {
			throw new Error(`'${name}' is .data storage; assign through a typed pointer or field.`);
		}
		if (this.resolveReferenceRodataBinding(reference)) {
			throw new Error(`'${name}' is .rodata storage and cannot be assigned.`);
		}
		const capture = this.resolveReferenceCapture(reference);
		if (capture !== null) {
			if (!capture.mutable) throw new Error('An immutable capture cannot be assigned.');
			const storage = this.captureStorage(capture);
			this.emitManagedStore(storage.ownerReg, storage.byteOffset, storage.type, valueReg, true);
			return;
		}
		if (reference.kind === 'map') {
			throw new Error(`'${name}' is a reserved memory map. Use direct indexing syntax like ${name}[addr].`);
		}
		if (reference.kind === 'reserved_intrinsic') {
			throw new Error(`'${name}' is a reserved intrinsic.`);
		}
		if (reference.kind === 'unresolved') {
			throw new Error(`'${name}' is not defined.`);
		}
		const access = this.program.resolveGlobalAccess(name);
		this.emitGlobalWrite(access.system, access.slot, valueReg);
	}

	private allocTemp(): number {
		const reg = this.tempTop;
		this.tempTop += 1;
		if (this.tempTop > this.maxStack) {
			this.maxStack = this.tempTop;
		}
		return reg;
	}

	private allocTempBlock(count: number): number {
		const base = this.tempTop;
		this.tempTop += count;
		if (this.tempTop > this.maxStack) {
			this.maxStack = this.tempTop;
		}
		return base;
	}

	private allocLocal(): number {
		const reg = this.localCount;
		this.localCount += 1;
		if (this.tempTop < this.localCount) {
			this.tempTop = this.localCount;
		}
		if (this.tempTop > this.maxStack) {
			this.maxStack = this.tempTop;
		}
		return reg;
	}

	private reserveTempRange(base: number, count: number): void {
		const end = base + count;
		if (end > this.tempTop) {
			this.tempTop = end;
		}
		if (end > this.maxStack) {
			this.maxStack = end;
		}
	}

	private ensureMaxStack(end: number): void {
		if (end > this.maxStack) {
			this.maxStack = end;
		}
	}

	private withRange(range: LuaSourceRange, fn: () => void): void {
		const previous = this.currentRange;
		this.currentRange = range;
		fn();
		this.currentRange = previous;
	}

	private staticCallTargetForbiddenLoadKReason(op: InstructionOperation, bx: number, symbolicReloc: Instruction['symbolicReloc']): string | null {
		if (op !== OpCode.LOADK) {
			return null;
		}
		if (symbolicReloc) {
			return null;
		}
		return typeof this.program.constPool[bx] === 'string' ? 'Lua string constant' : null;
	}

	private assertStaticCallTargetCanEmit(op: InstructionOperation, bx: number = 0, symbolicReloc?: Instruction['symbolicReloc']): void {
		if (!this.staticCallTargetScope) {
			return;
		}
		const reason = staticLaneForbiddenOpcodeReason(op) ?? this.staticCallTargetForbiddenLoadKReason(op, bx, symbolicReloc);
		if (reason !== null) {
			throw new Error(`Static function export '${this.protoId}' cannot emit forbidden static operation: ${reason}. Static function exports use numeric and boolean constants, parameters, function-local words, static calls, branches, and memory loads/stores only.`);
		}
	}

	private emitABC(op: InstructionOperation, a: number, b: number, c: number, rkMask: number = 0, fieldGrowthSlots?: number): void {
		this.assertStaticCallTargetCanEmit(op);
		this.code.push({
			op,
			a,
			b,
			c,
			format: 'ABC',
			rkMask,
			fieldGrowthSlots,
			target: null,
			statementRange: this.currentStatementRange,
			resumeRange: this.currentStatementRange,
		});
		this.ranges.push(this.currentRange);
	}

	private emitABCd(op: OpCode, a: number, b: number, c: number, disp: number): void {
		this.assertStaticCallTargetCanEmit(op);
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
			resumeRange: this.currentStatementRange,
		});
		this.ranges.push(this.currentRange);
	}

	private emitABx(op: OpCode, a: number, bx: number, symbolicReloc?: Instruction['symbolicReloc']): void {
		this.assertStaticCallTargetCanEmit(op, bx, symbolicReloc);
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
			resumeRange: this.currentStatementRange,
		});
		this.ranges.push(this.currentRange);
	}

	private emitLocalFunctionValue(target: number, proto: number): void {
		const definition = this.program.protos[proto], functionType = { kind: RecordTypeKind.Fn, name: definition.signature };
		const mark = this.tempTop, prototype = this.allocTemp();
		this.emitRelocatedPoolLoad(prototype, this.program.indirectCodeConstantIndex({ kind: 'proto', protoIndex: proto }));
		if (definition.captures.length === 0) {
			this.emitABC(OpCode.BOR, target, prototype, this.encodeConstOperand(this.program.constIndex(integerConstant(1))), RK_C);
			this.emitSourceType(target, target, functionType);
		} else {
			const boundPrototype = this.allocTemp(), code = this.allocTemp(), socket = this.allocTemp();
			this.emitMetadataAddress(boundPrototype, prototype);
			this.emitMemoryLoad(code, MemoryAccessKind.U32LE, undefined, boundPrototype, 0);
			this.emitABC(OpCode.BAND, socket, prototype, this.encodeConstOperand(this.program.constIndex(integerConstant(0x80000000))), RK_C);
			this.emitABC(OpCode.BOR, code, code, socket);
			const addressType = { kind: RecordTypeKind.Addr, name: '' };
			const values = [{ offset: 0, type: addressType, register: boundPrototype }, { offset: 4, type: addressType, register: code }];
			for (const capture of definition.captures) {
				const register = this.allocTemp();
				this.emitCapturedValue(capture, register);
				values.push({ offset: capture.offset, type: capture.type, register });
			}
			const environment = { kind: RecordTypeKind.Record, name: definition.environmentType! };
			const publication = this.emitRecordAllocation(environment, values, definition.captures.length);
			this.emitSourceType(target, publication, functionType);
		}
		this.tempTop = mark;
	}

	/** Bind a mapped metadata word using its Function owner, without changing ROM. */
	private emitMetadataAddress(target: number, source: number): void {
		const mapped = this.allocTemp();
		this.emitABC(OpCode.BAND, mapped, source, this.encodeConstOperand(this.program.constIndex(integerConstant(0x3fffffff))), RK_C);
		this.emitABC(OpCode.MOV, target, source, ValueMoveKind.Payload);
		this.emitABC(OpCode.LTU, 1, mapped, this.encodeConstOperand(this.program.constIndex(integerConstant(0x10000000))), RK_C);
		const system = this.emitJumpPlaceholder();
		this.emitABC(OpCode.BOR, target, target, this.encodeConstOperand(this.program.constIndex(integerConstant(0x40000000))), RK_C);
		this.patchJump(system, this.code.length);
	}

	private emitFunctionCode(target: number, binding: ProgramCodeFunctionTarget): void {
		if (target <= MAX_ABX_REGISTER_A) {
			this.emitABx(OpCode.LOADK, target, 0, binding);
		} else {
			this.emitRelocatedPoolLoad(target, this.program.indirectCodeConstantIndex(binding));
		}
	}

	private emitRelocatedPoolLoad(target: number, constant: number): void {
		if (target <= MAX_ABX_REGISTER_A) {
			this.emitABx(OpCode.LOADK, target, constant);
		} else {
			this.emitLoadConst(target, integerConstant(constant));
			this.emitABC(OpCode.LOADKR, target, target, 0);
		}
	}


	private emitAsBx(op: OpCode, a: number, sbx: number): void {
		this.assertStaticCallTargetCanEmit(op);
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
			resumeRange: this.currentStatementRange,
		});
		this.ranges.push(this.currentRange);
	}

	private emitTableGetConst(target: number, tableReg: number, keyConst: number): void {
		const keyValue = this.program.constPool[keyConst];
		if (typeof keyValue === 'string') {
			if (keyConst <= MAX_SPECIALIZED_TABLE_OPERAND) {
				this.emitABC(TableOperation.GetField, target, tableReg, keyConst);
				return;
			}
			this.emitABC(TableOperation.Get, target, tableReg, this.encodeConstOperand(keyConst), RK_C);
			return;
		}
		switch (keyValue) {
			case null:
			case false:
			case true:
				break;
			default:
				if (keyValue.kind !== 'integer') break;
				const integer = keyValue.word | 0;
				if (integer >= 1 && integer <= MAX_SPECIALIZED_TABLE_OPERAND) {
					this.emitABC(TableOperation.GetInteger, target, tableReg, integer);
					return;
				}
		}
		this.emitABC(TableOperation.Get, target, tableReg, this.encodeConstOperand(keyConst), RK_C);
	}

	private emitTableSetConst(tableReg: number, keyConst: number, valueReg: number, fieldGrowthSlots?: number): void {
		const keyValue = this.program.constPool[keyConst];
		if (typeof keyValue === 'string' && keyConst <= MAX_SPECIALIZED_TABLE_OPERAND) {
			this.emitABC(TableOperation.SetField, tableReg, keyConst, valueReg, RK_C, fieldGrowthSlots);
			return;
		}
		// A __newindex callback observes the original tagged key (including 2.0).
		if (keyValue !== null && typeof keyValue === 'object' && keyValue.kind === 'integer') {
			const integer = keyValue.word | 0;
			if (integer >= 1 && integer <= MAX_SPECIALIZED_TABLE_OPERAND) {
				this.emitABC(TableOperation.SetInteger, tableReg, integer, valueReg, RK_C);
				return;
			}
		}
		// SETT is lowered before encoding. Keep wide constant keys visible to the stock hash probe.
		this.emitABC(TableOperation.Set, tableReg, keyConst <= MAX_WIDE_RK_CONST ? -1 - keyConst : this.encodeConstOperand(keyConst), valueReg, RK_B | RK_C);
	}

	private emitJumpPlaceholder(op: OpCode = OpCode.JMP, a: number = 0): number {
		this.assertStaticCallTargetCanEmit(op);
		const index = this.code.length;
		this.code.push({
			op,
			a,
			b: 0,
			c: 0,
			format: 'AsBx',
			rkMask: 0,
			target: null,
		});
		this.ranges.push(this.currentRange);
		return index;
	}

	private emitTruthJump(source: number, jumpOnTruthy: boolean, sourceIsTag = false): number {
		const saved = this.tempTop;
		let tag = source;
		if (!sourceIsTag) {
			tag = this.allocTemp();
			this.emitABC(OpCode.MOV, tag, source, ValueMoveKind.Tag);
		}
		const threshold = this.encodeConstOperand(this.program.constIndex(integerConstant(ValueTag.True)));
		this.emitABC(OpCode.ILT, jumpOnTruthy ? 0 : 1, tag, threshold, RK_C);
		this.tempTop = saved;
		return this.emitJumpPlaceholder();
	}

	private patchJump(index: number, target: number): void {
		const instr = this.code[index];
		instr.target = target;
	}

	private emitLoadNil(target: number, count = 1): void {
		if (count === 1) {
			this.emitABC(OpCode.KNIL, target, 0, 0);
			return;
		}
		this.emitABC(OpCode.LOADNIL, target, count, 0);
	}

	private emitLoadBool(target: number, value: boolean): void {
		this.emitABC(value ? OpCode.KTRUE : OpCode.KFALSE, target, 0, 0);
	}

	private emitLoadConst(target: number, value: ProgramConstant): void {
		if (value === null) {
			this.emitABC(OpCode.KNIL, target, 0, 0);
			return;
		}
		if (typeof value === 'boolean') {
			this.emitABC(value ? OpCode.KTRUE : OpCode.KFALSE, target, 0, 0);
			return;
		}
		if (typeof value === 'string') {
			this.emitABx(OpCode.LOADK, target, this.program.constIndex(value));
			return;
		}
		if (value.kind === 'integer') {
			const integer = value.word | 0;
			if (integer === 0 || integer === 1) {
				this.emitABC(integer === 0 ? OpCode.K0 : OpCode.K1, target, 0, 0); return;
			}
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
		this.emitRelocatedPoolLoad(target, index);
	}

	private compileExpressionWithStaticClosureProto(
		expression: LuaExpression,
		target: number,
		resultCount: number,
		protoIdHint: string | null = null,
		functionDisplayNameHint: string | null = null,
		_immutableBinding = false,
	): number | null {
		let closureProtoIndex: number | null = null;
		this.withRange(this.semantics.locations.range(expression.span), () => {
			if (expression.kind === LuaSyntaxKind.FunctionExpression) {
				const protoId = protoIdHint === null
					? this.program.anonymousProtoId(this.protoId, this.semantics.locations.range(expression.span))
					: buildProtoId(this.protoId, protoIdHint);
				const displayName = functionDisplayNameHint ?? `${this.functionDisplayName}.<anonymous>`;
				closureProtoIndex = compileFunctionExpression(this.program, expression as LuaFunctionExpression, this, false, protoId, displayName, this.moduleId, this.semantics, this.frontend);
				this.emitLocalFunctionValue(target, closureProtoIndex);
				this.emitBoundaryConversions(expression, target, resultCount);
				return;
			}
			if (expression.kind === LuaSyntaxKind.IdentifierExpression) {
				const binding = this.resolveReferenceConstClosureBinding(getResolvedIdentifierReference(this.semantics, expression as LuaIdentifierExpression));
				if (binding) {
					closureProtoIndex = binding.constClosureProtoIndex;
				}
			}
			this.compileExpressionInto(expression, target, resultCount, protoIdHint, functionDisplayNameHint);
		});
		return closureProtoIndex;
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

	private setCompileTimeRelocValue(value: RelocatableConstExportValue): boolean {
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

	private setCompileTimeConstExportValue(value: ConstExportValue): boolean {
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
		const literal = this.program.records.literalConstant(expression);
		if (literal !== undefined && !this.isUnsigned(expression)) return this.setCompileTimeNumberValue(literal);
		if (this.program.records.hasUnsigned()) {
			if (this.program.records.expression(this.moduleId, expression).kind === RecordTypeKind.U32) return false;
			if (expression.kind === LuaSyntaxKind.BinaryExpression && (this.isUnsigned(expression.left) || this.isUnsigned(expression.right))) return false;
		}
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
				const binding = this.resolveReferenceConstBinding(getResolvedIdentifierReference(this.semantics, expression as LuaIdentifierExpression));
				return !!binding && this.setCompileTimeBindingValue(binding);
			}
			case LuaSyntaxKind.MemberExpression:
			case LuaSyntaxKind.IndexExpression: {
				const exported = this.resolveModuleExportConstValue(expression);
				return !!exported && this.setCompileTimeConstExportValue(exported.value);
			}
			case LuaSyntaxKind.UnaryExpression:
				return this.evaluateCompileTimeUnaryExpression(expression as LuaUnaryExpression);
			case LuaSyntaxKind.BinaryExpression:
				return this.evaluateCompileTimeBinaryExpression(expression as LuaBinaryExpression);
			case LuaSyntaxKind.SizeOfExpression:
				return this.setCompileTimeNumberValue(integerConstant(this.program.types.resolve(this.moduleId, (expression as LuaSizeOfExpression).typeRef).size));
			case LuaSyntaxKind.OffsetOfExpression: {
				const offsetOf = expression as LuaOffsetOfExpression;
				return this.setCompileTimeNumberValue(integerConstant(this.program.types.offsetOf(this.moduleId, offsetOf)));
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
			case LuaUnaryOperator.StringId:
				return this.evaluateCompileTimeExpression(expression.operand) && typeof this.compileTimeValue === 'string';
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
			const binding = this.resolveReferenceConstBinding(getResolvedIdentifierReference(this.semantics, expression));
			if (binding && binding.hasConstNumberValue) return { kind: 'number', value: binding.constNumberValue };
			return binding?.constRelocValue?.kind === 'link_value' ? binding.constRelocValue : undefined;
		}
		const value = this.resolveModuleExportConstValue(expression)?.value;
		return value?.kind === 'number' || value?.kind === 'link_value' ? value : undefined;
	}

	public numericLength(_scope: void, expression: LuaExpression): number | undefined {
		const length = this.resolveStaticStorageArrayLength(expression);
		if (length !== undefined) return length;
		return this.evaluateCompileTimeExpression(expression) && typeof this.compileTimeValue === 'string'
			? this.compileTimeValue.length : undefined;
	}

	public numericSize(_scope: void, expression: LuaSizeOfExpression): number {
		return this.program.types.resolve(this.moduleId, expression.typeRef).size;
	}

	public numericOffset(_scope: void, expression: LuaOffsetOfExpression): number {
		return this.program.types.offsetOf(this.moduleId, expression);
	}

	public numericLinkUnary(operator: LuaUnaryOperator.Negate | LuaUnaryOperator.BitwiseNot, operand: CompileTimeLinkValue): CompileTimeLinkValue {
		return { kind: 'link_value', modulePath: operand.modulePath,
			expression: { kind: 'unary', operator, operand: operand.expression } };
	}

	public numericLinkBinary(operator: LuaBinaryOperator, link: CompileTimeLinkValue, other: CompileTimeNumericValue,
		linkOnLeft: boolean): CompileTimeLinkValue | undefined {
		if (other.kind === 'link_value' && other.modulePath !== link.modulePath) return;
		const numericOperator = resolveCompileTimeNumberBinaryOperator(operator);
		if (numericOperator === undefined) return;
		const otherExpression = other.kind === 'number' ? { kind: 'number' as const, value: other.value } : other.expression;
		return { kind: 'link_value', modulePath: link.modulePath, expression: { kind: 'binary', operator: numericOperator,
			left: linkOnLeft ? link.expression : otherExpression, right: linkOnLeft ? otherExpression : link.expression } };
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

	private compileStatement(statement: LuaStatement): void {
		if (this.flowAnalysis) {
			this.currentFlowState = this.flowAnalysis.getFlowStateAt(statement);
		}
		const previousStatementRange = this.currentStatementRange;
		this.currentStatementRange = this.semantics.locations.range(statement.span);
		this.withRange(this.semantics.locations.range(statement.span), () => {
			const probe = this.program.statementProbe;
			if (probe?.modules.has(this.semantics.locations.path)) {
				const savedTop = this.tempTop;
				const base = this.allocTemp();
				const command = this.program.linkValueRelocIndex(probe.portModule, { kind: 'export', exportPath: 'command', value: integerConstant(0) });
				this.emitMemoryLoad(base, MemoryAccessKind.Word, command, undefined, undefined);
				this.emitABC(OpCode.IEQ, 1, base, this.encodeConstOperand(this.program.constIndex(integerConstant(0))), RK_C);
				const idle = this.emitJumpPlaceholder();
				const handler = this.program.resolveModuleStorageAccess(buildModuleExportSlotName(probe.portModule, []));
				this.emitGlobalRead(handler.system, handler.slot, base);
				this.emitABC(CallOperation.Call, base, encodeFixedValueCount(0), encodeFixedValueCount(0));
				this.patchJump(idle, this.code.length);
				this.tempTop = savedTop;
			}
			switch (statement.kind) {
				case LuaSyntaxKind.LocalAssignmentStatement:
					this.compileLocalAssignment(statement as LuaLocalAssignmentStatement);
					return;
				case LuaSyntaxKind.AssignmentStatement:
					this.compileAssignment(statement as LuaAssignmentStatement);
					return;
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
					this.pushScope(this.semantics.locations.range(statement.block.span));
					for (const cursor = statement.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
						this.compileStatement(cursor.statement);
						this.resetTemps();
					}
					this.popScope();
					return;
				case LuaSyntaxKind.HaltUntilIrqStatement: {
					this.emitABC(OpCode.HALT, 0, 0, 0);
					this.emitCallbackPoll('halt');
					return;
				}
				case LuaSyntaxKind.BreakStatement:
					this.compileBreak();
					return;
				case LuaSyntaxKind.LocalFunctionStatement:
					this.compileLocalFunction(statement);
					return;
				case LuaSyntaxKind.FunctionDeclarationStatement:
					this.compileFunctionDeclaration(statement);
					return;
				case LuaSyntaxKind.GotoStatement:
					this.compileGoto(statement as LuaGotoStatement);
					return;
				case LuaSyntaxKind.LabelStatement:
					this.compileLabel(statement as LuaLabelStatement);
					return;
				case LuaSyntaxKind.StructDeclarationStatement:
				case LuaSyntaxKind.RecordDeclarationStatement:
				case LuaSyntaxKind.TypeImportStatement:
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
		this.currentStatementRange = previousStatementRange;
	}

	private compileBssDeclaration(statement: LuaBssDeclarationStatement): void {
		this.recordBssDeclaration(statement, getResolvedDeclaration(this.semantics, statement.name));
	}

	private recordBssDeclaration(statement: LuaBssDeclarationStatement, declaration: Decl): void {
		const type = this.program.types.storage(declaration);
		let installedOffset: number | undefined;
		if (this.program.installedBss !== undefined) {
			const definition = this.semantics.locations.range(declaration.span);
			installedOffset = this.program.installedBss.offsets.get(`${definition.path}:${sourceRangeKey(definition)}`);
		}
		this.program.recordBss(declaration.id, this.moduleId, statement.name.name, type, installedOffset);
	}

	private compileDataDeclaration(statement: LuaDataDeclarationStatement): void {
		this.recordDataDeclaration(statement, getResolvedDeclaration(this.semantics, statement.name));
	}

	private recordDataDeclaration(statement: LuaDataDeclarationStatement, declaration: Decl): void {
		const type = this.program.types.storage(declaration);
		const initializer = this.encodeStorageInitializer(type, statement.initializer, '.data');
		this.program.recordData(declaration.id, this.moduleId, statement.name.name, type, initializer.bytes);
	}

	private compileRodataDeclaration(statement: LuaRodataDeclarationStatement): void {
		this.recordRodataDeclaration(statement, getResolvedDeclaration(this.semantics, statement.name));
	}

	private recordRodataDeclaration(statement: LuaRodataDeclarationStatement, declaration: Decl): void {
		const type = this.program.types.storage(declaration);
		this.program.recordRodata(declaration.id, this.moduleId, statement.name.name, type, this.encodeStorageInitializer(type, statement.initializer, '.rodata'));
	}

	private encodeStorageInitializer(type: StructResolvedType, expression: LuaExpression, sectionName: '.data' | '.rodata'): StaticStorageInitializer {
		const bytes = new Uint8Array(type.size);
		const rodataConstRelocs: ProgramRodataConstReloc[] = [];
		const out = new DataView(bytes.buffer);
		visitStaticStorageShape(this.frontend.snapshot.getFileData(this.moduleId)!, type, expression, sectionName,
			(byteOffset, scalar, initializer) => this.writeStorageScalar(out, rodataConstRelocs, byteOffset, scalar, initializer, sectionName));
		return { bytes, rodataConstRelocs };
	}

	private writeStorageScalar(out: DataView, rodataConstRelocs: ProgramRodataConstReloc[], byteOffset: number, type: StructResolvedType, expression: LuaExpression, sectionName: '.data' | '.rodata'): void {
		const access = type.access!;
		if (access.kind === 'const_pool') {
			if (sectionName !== '.rodata') {
				throw new Error(`Static string fields are only valid in .rodata storage.`);
			}
			if (!this.evaluateCompileTimeExpression(expression) || typeof this.compileTimeValue !== 'string') {
				throw new Error('.rodata string initializer must be a compile-time string.');
			}
			const constIndex = this.program.constIndex(this.compileTimeValue);
			out.setUint32(byteOffset, constIndex, true);
			rodataConstRelocs.push({ byteOffset, constIndex });
			return;
		}
		const numeric = evaluateStaticNumeric(this, undefined, expression);
		if (numeric?.kind !== 'number') throw new Error(`${sectionName} primitive initializer must be a compile-time number.`);
		const value = numberConstantValue(numeric.value);
		switch (access.memoryKind) {
			case 'binary32':
				if (numeric.value.kind === 'float') out.setUint32(byteOffset, numeric.value.word, true);
				else out.setFloat32(byteOffset, value, true);
				return;
			case 'binary64':
				out.setFloat64(byteOffset, value, true); return;
		}
		if (!Number.isInteger(value)) {
			throw new Error(`${sectionName} primitive initializer must be a compile-time integer.`);
		}
		switch (access.memoryKind) {
			case MemoryAccessKind.U8:
				out.setUint8(byteOffset, value);
				return;
			case MemoryAccessKind.U16LE:
				out.setUint16(byteOffset, value, true);
				return;
			case MemoryAccessKind.U32LE:
			case MemoryAccessKind.Word:
				out.setUint32(byteOffset, value, true);
				return;
			default:
				throw new Error(`${sectionName} v1 does not support '${type.name}' initializers.`);
		}
	}

	private compileLocalAssignment(statement: LuaLocalAssignmentStatement): void {
		const tempsBase = this.tempTop;
		const names = statement.names;
		const attributes = statement.attributes;
		const pointerTypeRefs = statement.pointerTypeRefs;
		const values = statement.values;
		if (names.length === 1) {
			const lexical = this.lexicalFunctions?.get(getResolvedDeclaration(this.semantics, names[0]).id);
			if (lexical !== undefined) {
				if (values[0] === lexical.expression)
					this.compileLexicalFunction(lexical, this.createLocalFunctionHint(lexical.name));
				return;
			}
		}
		if (isRecursiveConstClosureDeclaration(statement)) {
			const decl = getResolvedDeclaration(this.semantics, names[0]);
			const name = decl.name;
			const target = this.declareLocalFromDecl(decl, this.semantics.locations.range(names[0].span));
			const hint = this.createLocalFunctionHint(name);
			const closureProtoIndex = this.compileExpressionWithStaticClosureProto(values[0], target, 1, hint, name, true);
			(this.localBindings.get(decl.id) as LocalBinding).constClosureProtoIndex = closureProtoIndex;
			if (closureProtoIndex || closureProtoIndex === 0) {
				this.program.markStaticClosureProto(closureProtoIndex);
			}
			this.tempTop = Math.max(this.tempTop, tempsBase);
			return;
		}
		this.resetInitializerScratch(names.length);
		if (values.length > 0) {
			const lastIndex = values.length - 1;
			for (let i = 0; i < lastIndex; i += 1) {
				// Folded initializers still occupy result positions. Later RHS
				// temporaries must not overlap an earlier local's publication slot.
				this.reserveTempRange(this.localCount, Math.min(i, names.length));
				const expr = values[i];
				if (i < names.length && attributes[i] === 'const') {
					const moduleBinding = this.resolveConstLocalModuleBinding(expr);
					if (moduleBinding) {
						this.initializerFlags[i] |= INIT_HAS_MODULE_BINDING;
						this.initializerModuleBindings[i] = moduleBinding;
						if (this.moduleBindingOwnsCompileTimeLocal(moduleBinding)) {
							continue;
						}
					}
				}
				if (this.evaluateCompileTimeExpression(expr)) {
					if (i < names.length) {
						this.recordCompileTimeInitializer(i);
					}
					continue;
				}
				const reg = this.allocTemp();
				const name = i < names.length
					? getResolvedDeclaration(this.semantics, names[i]).name
					: '';
				const namedFunction = expr.kind === LuaSyntaxKind.FunctionExpression && i < names.length;
				const hint = namedFunction
					? this.createLocalFunctionHint(name)
					: null;
				const closureProtoIndex = this.compileExpressionWithStaticClosureProto(
					expr,
					reg,
					1,
					hint,
					namedFunction ? name : null,
					attributes[i] === 'const',
				);
				if (i < names.length) {
					this.initializerFlags[i] |= INIT_HAS_VALUE_REG;
					this.initializerValueRegs[i] = reg;
					if (attributes[i] === 'const' && (closureProtoIndex || closureProtoIndex === 0)) {
						this.initializerFlags[i] |= INIT_HAS_CLOSURE_PROTO;
						this.initializerClosureProtoIndices[i] = closureProtoIndex;
						this.program.markStaticClosureProto(closureProtoIndex);
					}
				}
			}
			this.reserveTempRange(this.localCount, Math.min(lastIndex, names.length));
			const lastExpr = values[lastIndex];
			const remaining = names.length - lastIndex;
			const wantsMulti = remaining > 1 && this.isMultiReturnExpression(lastExpr);
			const lastHasName = lastIndex < names.length;
			let compileLastInitializerExpression = true;
			if (lastHasName && attributes[lastIndex] === 'const' && !wantsMulti) {
				const moduleBinding = this.resolveConstLocalModuleBinding(lastExpr);
				if (moduleBinding) {
					this.initializerFlags[lastIndex] |= INIT_HAS_MODULE_BINDING;
					this.initializerModuleBindings[lastIndex] = moduleBinding;
					compileLastInitializerExpression = !this.moduleBindingOwnsCompileTimeLocal(moduleBinding);
				}
			}
			if (compileLastInitializerExpression) {
				if (this.evaluateCompileTimeExpression(lastExpr) && !wantsMulti) {
					if (lastHasName) {
						this.recordCompileTimeInitializer(lastIndex);
					}
				} else {
					const lastReg = this.allocTemp();
					const lastName = lastHasName
						? getResolvedDeclaration(this.semantics, names[lastIndex]).name
						: '';
					const resultCount = wantsMulti ? remaining : 1;
					const lastIsNamedFunction = lastExpr.kind === LuaSyntaxKind.FunctionExpression && lastHasName;
					const lastHint = lastIsNamedFunction
						? this.createLocalFunctionHint(lastName)
						: null;
					const closureProtoIndex = this.compileExpressionWithStaticClosureProto(
						lastExpr,
						lastReg,
						resultCount,
						lastHint,
						lastIsNamedFunction ? lastName : null,
						attributes[lastIndex] === 'const',
					);
					if (lastHasName) {
						this.initializerFlags[lastIndex] |= INIT_HAS_VALUE_REG;
						this.initializerValueRegs[lastIndex] = lastReg;
						if (attributes[lastIndex] === 'const' && (closureProtoIndex || closureProtoIndex === 0)) {
							this.initializerFlags[lastIndex] |= INIT_HAS_CLOSURE_PROTO;
							this.initializerClosureProtoIndices[lastIndex] = closureProtoIndex;
							this.program.markStaticClosureProto(closureProtoIndex);
						}
					}
					if (wantsMulti) {
						this.reserveTempRange(lastReg, remaining);
						for (let i = 1; i < remaining && lastIndex + i < names.length; i += 1) {
							this.initializerFlags[lastIndex + i] |= INIT_HAS_VALUE_REG;
							this.initializerValueRegs[lastIndex + i] = lastReg + i;
						}
					}
				}
			}
		}
		for (let i = 0; i < names.length; i += 1) {
			const decl = getResolvedDeclaration(this.semantics, names[i]);
			const name = decl.name;
			const attribute = attributes[i];
			const lastIndex = values.length - 1;
			const hasInitializer = values.length > 0 && (i < lastIndex || i === lastIndex || (i > lastIndex && this.isMultiReturnExpression(values[lastIndex])));
			if (attribute === 'const' && !hasInitializer) {
				throw new Error(`Constant local '${name}' must have an initializer.`);
			}
			const flags = this.initializerFlags[i];
			const hasInitializerValue = flags & INIT_HAS_VALUE;
			let initializerClosureProtoIndex: number | null = null;
			let initializerModuleBinding: ModuleBinding | null = null;
			if (attribute === 'const') {
				if (flags & INIT_HAS_CLOSURE_PROTO) {
					initializerClosureProtoIndex = this.initializerClosureProtoIndices[i];
				}
				if (flags & INIT_HAS_MODULE_BINDING) {
					initializerModuleBinding = this.initializerModuleBindings[i];
				}
			}
			let constValue: ProgramConstant | null = null;
			let initializerNumberValue: NumberConstant = null;
			let initializerHasNumberValue = false;
			let initializerBooleanValue = false;
			let initializerHasBooleanValue = false;
			let initializerRelocValue: RelocatableConstExportValue | null = null;
			if (hasInitializerValue) {
				constValue = this.initializerValues[i];
				initializerNumberValue = this.initializerNumberValues[i];
				initializerHasNumberValue = !!(flags & INIT_HAS_NUMBER);
				initializerBooleanValue = this.initializerBooleanValues[i];
				initializerHasBooleanValue = !!(flags & INIT_HAS_BOOLEAN);
				initializerRelocValue = this.initializerRelocValues[i];
			}
			const target = this.declareLocal(
				decl.id,
				decl.name,
				this.semantics.locations.range(names[i].span),
				this.semantics.locations.position(decl.visibleFrom.unit, decl.visibleFrom.offset + 1),
				undefined,
				attribute === 'const' ? 'const' : 'local',
				constValue,
				!!hasInitializerValue && attribute === 'const',
				initializerClosureProtoIndex,
				initializerModuleBinding,
				initializerNumberValue,
				initializerHasNumberValue,
				initializerBooleanValue,
				initializerHasBooleanValue,
				attribute === 'const' ? initializerRelocValue : null,
			);
			const pointerTypeRef = pointerTypeRefs[i];
			if (pointerTypeRef) {
				(this.localBindings.get(decl.id) as LocalBinding).structView = {
					type: this.program.types.resolve(this.moduleId, pointerTypeRef),
				};
			}
			if (hasInitializerValue) {
				if (initializerRelocValue !== null) {
					this.emitLoadConstExportValue(target, initializerRelocValue);
				} else {
					this.emitLoadConst(target, this.initializerValues[i]);
				}
				continue;
			}
			if (initializerModuleBinding && this.moduleBindingOwnsCompileTimeLocal(initializerModuleBinding)) {
				continue;
			}
			if (flags & INIT_HAS_VALUE_REG) {
				const valueReg = this.initializerValueRegs[i];
				if (valueReg !== target) {
					this.emitABC(OpCode.MOV, target, valueReg, 0);
				}
			} else {
				this.emitLoadNil(target, 1);
			}
		}
		for (const name of names) this.initializeLocalCell(this.localBindings.get(getResolvedDeclaration(this.semantics, name).id)!);
		this.tempTop = Math.max(this.tempTop, tempsBase);
	}

	private compileAssignment(statement: LuaAssignmentStatement): void {
		if (this.lexicalFunctions !== undefined && statement.left.length === 1) {
			const lexical = this.resolveLexicalFunction(statement.left[0]);
			if (lexical !== undefined && statement.right[0] === lexical.expression) {
				this.compileLexicalFunction(lexical, buildAssignmentHint([lexical.name]));
				return;
			}
		}
		const targets = this.compileAssignmentTargets(statement.left);
		const pairTarget = targets.find(target => target.kind === 'memoryPair');
		if (pairTarget) {
			if (targets.length !== 1 || statement.right.length !== 1 || statement.operator !== LuaAssignmentOperator.Assign)
				throw new Error('A typed pair copy requires one destination and one source.');
			const source = this.resolveStructAddress(statement.right[0]);
			if (source?.type.name !== 'pair' || source.type.dimensions.length !== 0)
				throw new Error('A typed pair copy requires a pair source.');
			const destination = this.emitOffsetAddress(pairTarget.addrReg, pairTarget.addrOffsetBytes);
			this.emitABC(MemoryOperation.CopyPair, destination, this.emitOffsetAddress(source.baseReg, source.byteOffset), 0);
			return;
		}
		if (targets.length === 1 && targets[0].kind === 'table' && statement.right.length === 1
			&& statement.operator === LuaAssignmentOperator.Assign) {
			const rhs = this.getConstIndex(statement.right[0]);
			if (rhs !== undefined && rhs <= MAX_WIDE_RK_CONST) {
				this.assignTarget(targets[0], -1 - rhs, this.program.tableShapes?.growth.get(statement));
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
			if (statement.operator !== LuaAssignmentOperator.Assign) {
				this.applyCompoundAssignment(target, statement.operator, valueReg, this.isUnsigned(statement.left[i]));
				continue;
			}
			this.assignTarget(target, valueReg, this.program.tableShapes?.growth.get(statement));
		}
	}

	private compileAssignmentTargets(expressions: ReadonlyArray<LuaExpression>): AssignmentTarget[] {
		const targets: AssignmentTarget[] = [];
		for (let i = 0; i < expressions.length; i += 1) {
			const expr = expressions[i] as LuaAssignableExpression;
			this.rejectRecordIndex(expr);
			const record = this.resolveManagedStorage(expr);
			if (record !== undefined) { targets.push({ kind: 'record', ...record }); continue; }
			if (expr.kind === LuaSyntaxKind.MemberExpression) {
				const cop0Register = this.resolveCop0Register(expr as LuaMemberExpression);
				if (cop0Register) {
					if (cop0Register !== COP0_STATUS && cop0Register !== COP0_EPC
						&& cop0Register !== COP0_RAM_END && cop0Register !== COP0_SYSTEM_VECTOR
						&& cop0Register !== COP0_IRQ_VECTOR && cop0Register !== COP0_EDOMAIN
						&& (cop0Register < COP0_EBASIS || cop0Register > COP0_XCAPACITY)
						&& cop0Register !== COP0_STRING_INDEX_TABLE) {
						throw new Error(`cop0.${(expr as LuaMemberExpression).member.name} is read-only.`);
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
						throw new Error('Cannot assign to .rodata storage.');
					}
					if (structAddress.type.name === 'pair' && structAddress.type.dimensions.length === 0) {
						targets.push({ kind: 'memoryPair', addrReg: structAddress.baseReg, addrOffsetBytes: structAddress.byteOffset });
						continue;
					}
					if (!structAddress.type.access) {
						throw new Error(`Whole-struct assignment is not supported for '${structAddress.type.name}'; assign scalar fields directly.`);
					}
					if (structAddress.type.access.kind === 'const_pool') {
						throw new Error('Static string references are immutable.');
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
					throw new LuaSyntaxError(
						'Pointer dereference assignment requires a typed pointer.',
						this.semantics.locations.range(expr.span).path,
						this.semantics.locations.range(expr.span).start.line,
						this.semantics.locations.range(expr.span).start.column,
					);
				}
			}
			const targetPreparation = classifyAssignmentTargetPreparation(this.semantics, expr);
			if (targetPreparation.kind === 'identifier') {
				const identifier = expr as LuaIdentifierExpression;
				const reference = getResolvedIdentifierReference(this.semantics, identifier);
				const symbolHandle = getResolvedReferenceSymbolHandle(reference);
				const name = this.getReferenceName(reference);
				const localBinding = symbolHandle ? this.localBindings.get(symbolHandle) : undefined;
				if (localBinding !== undefined) {
					if (localBinding.kind === 'const') {
						throw new Error(`'${name}' is a constant local and cannot be assigned.`);
					}
					if (localBinding.cellReg !== undefined) targets.push({ kind: 'record', ownerReg: localBinding.cellReg, byteOffset: 16, type: this.program.records.layout(localBinding.cellType!).fields[0].type });
					else targets.push({ kind: 'local', reg: localBinding.reg });
					continue;
				}
				const visibleBinding = this.resolveReferenceVisibleBinding(reference);
				if (visibleBinding !== null && visibleBinding.kind === 'const') {
					throw new Error(`'${name}' is a constant local and cannot be assigned.`);
				}
				if (this.resolveReferenceBssBinding(reference)) {
					throw new Error(`'${name}' is .bss storage; assign through a typed pointer or field.`);
				}
				const capture = this.resolveReferenceCapture(reference);
				if (capture !== null) {
					if (!capture.mutable) throw new Error('An immutable capture cannot be assigned.');
					targets.push({ kind: 'record', ...this.captureStorage(capture) });
					continue;
				}
				if (reference.kind === 'map') {
					throw new Error(`'${name}' is a reserved memory map. Use direct indexing syntax like ${name}[addr].`);
				}
				if (reference.kind === 'reserved_intrinsic') {
					throw new Error(`'${name}' is a reserved intrinsic.`);
				}
				if (reference.kind === 'unresolved') {
					throw new Error(`'${name}' is not defined.`);
				}
				const access = this.program.resolveGlobalAccess(name);
				targets.push({ kind: 'global', slot: access.slot, system: access.system });
				continue;
			}
			if (targetPreparation.kind === 'member') {
				const member = expr as LuaMemberExpression;
				const baseReg = this.allocTemp();
				this.compileExpressionInto(targetPreparation.base, baseReg, 1);
				const keyConst = this.program.constIndex(member.member.name);
				targets.push({ kind: 'table', tableReg: baseReg, keyConst });
				continue;
			}
			if (targetPreparation.kind === 'memory') {
				targets.push(this.compileMemoryTarget(targetPreparation));
				continue;
			}
			if (targetPreparation.kind === 'index') {
				const baseReg = this.allocTemp();
				this.compileExpressionInto(targetPreparation.base, baseReg, 1);
				const keyConst = this.getConstIndex(targetPreparation.index);
				if (keyConst !== undefined) {
					targets.push({ kind: 'table', tableReg: baseReg, keyConst });
					continue;
				}
				const keyReg = this.allocTemp();
				this.compileExpressionInto(targetPreparation.index, keyReg, 1);
				targets.push({ kind: 'table', tableReg: baseReg, keyReg });
				continue;
			}
			throw new Error(`Unsupported assignment target: ${expr.kind}`);
		}
		return targets;
	}

	private compileAssignmentValues(expressions: ReadonlyArray<LuaExpression>, targetCount: number, targetPaths: ReadonlyArray<ReadonlyArray<string> | null>): number[] {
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
			this.compileExpressionInto(expr, reg, 1, hint, displayName);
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
		this.compileExpressionInto(
			lastExpr,
			baseReg,
			resultCount,
			lastHint,
			lastDisplayName,
		);
		values.push(baseReg);
		if (wantsMulti) {
			this.reserveTempRange(baseReg, remaining);
			for (let i = 1; i < remaining; i += 1) {
				values.push(baseReg + i);
			}
		}
		return values;
	}

	private assignTarget(target: AssignmentTarget, valueReg: number, fieldGrowthSlots?: number): void {
		switch (target.kind) {
			case 'local':
				this.emitABC(OpCode.MOV, target.reg, valueReg, 0);
				return;
			case 'global':
				this.emitGlobalWrite(target.system, target.slot, valueReg);
				return;
			case 'table': {
				if (target.keyConst !== undefined) {
					this.emitTableSetConst(target.tableReg, target.keyConst, valueReg, fieldGrowthSlots);
					return;
				}
				this.emitABC(TableOperation.Set, target.tableReg, target.keyReg, valueReg, RK_B | RK_C);
				return;
			}
			case 'cop0':
				this.emitABC(OpCode.MTC0, valueReg, target.register, 0);
				return;
			case 'record':
				this.emitManagedStore(target.ownerReg, target.byteOffset, target.type, valueReg, true, target.offsetReg);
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
		unsigned = false,
	): void {
		const temp = this.allocTemp();
		switch (target.kind) {
			case 'local':
				this.emitCompoundOperation(operator, temp, target.reg, valueReg, unsigned);
				this.emitABC(OpCode.MOV, target.reg, temp, 0);
				return;
			case 'global': {
				this.emitGlobalRead(target.system, target.slot, temp);
				this.emitCompoundOperation(operator, temp, temp, valueReg, unsigned);
				this.emitGlobalWrite(target.system, target.slot, temp);
				return;
			}
			case 'table': {
				if (target.keyConst !== undefined) {
					this.emitTableGetConst(temp, target.tableReg, target.keyConst);
				} else {
					this.emitABC(TableOperation.Get, temp, target.tableReg, target.keyReg, RK_C);
				}
				this.emitCompoundOperation(operator, temp, temp, valueReg, unsigned);
				if (target.keyConst !== undefined) {
					this.emitTableSetConst(target.tableReg, target.keyConst, temp);
					return;
				}
				this.emitABC(TableOperation.Set, target.tableReg, target.keyReg, temp, RK_B | RK_C);
				return;
			}
			case 'cop0':
				if (target.register === COP0_RAM_END) {
					throw new Error('cop0.ram_end does not support compound assignment.');
				}
				this.emitABC(OpCode.MFC0, temp, target.register, 0);
				this.emitCompoundOperation(operator, temp, temp, valueReg, unsigned);
				this.emitABC(OpCode.MTC0, temp, target.register, 0);
				return;
			case 'record':
				this.emitManagedLoad(temp, target.ownerReg, target.byteOffset, target.type, target.offsetReg);
				this.emitCompoundOperation(operator, temp, temp, valueReg, unsigned);
				this.emitManagedStore(target.ownerReg, target.byteOffset, target.type, temp, true, target.offsetReg);
				return;
			case 'memory':
				this.emitMemoryLoad(temp, target.accessKind, target.addrConst, target.addrReg, target.addrOffsetBytes);
				this.emitCompoundOperation(operator, temp, temp, valueReg, unsigned);
				this.emitMemoryStore(target.accessKind, target.addrConst, target.addrReg, target.addrOffsetBytes, temp);
				return;
			default:
				throw new Error('Unsupported compound assignment target.');
		}
	}

	private emitCompoundOperation(operator: LuaAssignmentOperator, target: number, left: number, right: number, unsigned = false): void {
		if (unsigned) { this.emitUnsignedArithmetic(opForAssignment(operator), target, left, right); return; }
		const symbol = operator === LuaAssignmentOperator.ExponentAssign ? STOCK_POWER : undefined;
		if (symbol === undefined) {
			this.emitLanguageArithmetic(opForAssignment(operator), target, left, right);
			return;
		}
		const mark = this.tempTop;
		const call = this.allocTempBlock(5);
		this.emitABC(OpCode.MOV, call + 2, left, ValueMoveKind.Tag);
		this.emitABC(OpCode.MOV, call + 1, left, ValueMoveKind.Payload);
		this.emitABC(OpCode.MOV, call + 4, right, ValueMoveKind.Tag);
		this.emitABC(OpCode.MOV, call + 3, right, ValueMoveKind.Payload);
		this.emitBinaryPairCall(symbol, call, target);
		this.tempTop = mark;
	}

	private emitBinaryPairCall(symbol: ProgramFunctionSymbol, call: number, target: number): void {
		const binding = this.program.softwareFunctionTarget(symbol);
		if (binding === undefined) throw new Error(`Numeric operator requires the linked BIOS software entry '${symbol.path}:${symbol.exportPathKey}'.`);
		this.emitABC(CallOperation.Call, call, encodeFixedValueCount(4), encodeFixedValueCount(symbol.softwareResults!));
		this.code[this.code.length - 1].softwareCall = binding;
		if (symbol.softwareResults === 1) {
			this.emitABC(OpCode.MOV, target, call, ValueMoveKind.FloatFromBits);
		} else {
			this.emitABC(OpCode.MOV, target, call, ValueMoveKind.Copy);
			const float = this.encodeConstOperand(this.program.constIndex(integerConstant(ValueTag.Float)));
			this.emitABC(OpCode.IEQ, 1, call + 1, float, RK_C);
			this.emitABC(OpCode.MOV, target, call, ValueMoveKind.FloatFromBits);
		}
	}

	private compileCallStatement(expression: LuaCallExpression): void {
		if (this.compileBlua32Statement(expression)) {
			return;
		}
		const requireBinding = this.resolveRequireModuleBinding(expression);
		if (requireBinding) {
			this.compileRequireStatement(requireBinding);
			return;
		}
		const reg = this.allocTemp();
		this.compileCallExpression(expression, reg, encodeFixedValueCount(0));
	}

	private compileBlua32Statement(expression: LuaCallExpression): boolean {
		const operation = this.resolveBlua32Operation(expression);
		if (operation === 'reserve_window') {
			if (expression.arguments.length !== 0 || this.program.programDomain !== 'system')
				throw new Error('blua32.reserve_window expects no arguments and a System software entry.');
			this.reserveWindow = true;
			return true;
		}
		if (operation === 'jump_link' || operation === 'jump_register') {
			const link = operation === 'jump_link';
			const [operand, ...destinations] = expression.arguments;
			if (operand?.kind !== LuaSyntaxKind.IdentifierExpression || destinations.length === 0
				|| (link && destinations.length !== 1))
				throw new Error(`blua32.${operation} expects a register local and ${link ? 'one' : 'one or more'} literal labels.`);
			const reference = getResolvedIdentifierReference(this.semantics, operand);
			const binding = this.resolveReferenceVisibleBinding(reference);
			if (!binding || binding.moduleBinding !== null || (link && binding.kind === 'const'))
				throw new Error(`blua32.${operation} requires ${link ? 'a writable' : 'a'} register local.`);
			const labels = destinations.map(label => {
				if (label.kind !== LuaSyntaxKind.StringLiteralExpression) throw new Error('Register branch labels must be string literals.');
				return label.value;
			});
			if (link) this.emitJumpPlaceholder(OpCode.JAL, binding.reg);
			else this.emitABC(OpCode.JREG, binding.reg, 0, 0);
			this.registerJumps.push({ instruction: this.code[this.code.length - 1], labels });
			return true;
		}
		if (operation === 'rfe') {
			if (expression.arguments.length !== 0) throw new Error('blua32.rfe expects 0 arguments.');
			this.emitABC(OpCode.RFE, 0, 0, 0);
			return true;
		}
		if (operation === 'svc' || operation === 'svc_resumable') {
			const resumable = operation === 'svc_resumable';
			if (resumable && (expression.arguments.length !== 1 || this.program.programDomain !== 'system'))
				throw new Error('blua32.svc_resumable expects one System argument.');
			if (expression.arguments.length === 1) {
				const source = this.allocTemp();
				this.compileExpressionInto(expression.arguments[0], source, 1);
				this.emitABC(OpCode.SVC, source, 0, 0);
			} else {
				this.emitSupervisorWindow(expression.arguments, this.tempTop);
			}
			if (resumable) {
				const request = this.code[this.code.length - 1];
				request.inlineSupervisorWindow = true;
				request.resumableSupervisorCall = true;
			}
			return true;
		}
		if (operation === 'fault') {
			const argc = expression.arguments.length;
			if ((argc !== 2 && argc !== 3) || this.program.programDomain !== 'system')
				throw new Error('blua32.fault expects a System fault token, reason and optional deadline.');
			const top = this.tempTop, base = this.allocTempBlock(argc + 1);
			this.compileExpressionInto(expression.arguments[0], base, 1);
			this.compileExpressionInto(expression.arguments[1], base + 1, 1);
			this.emitABC(CallOperation.ReadLink, base + 2, 0, 0);
			if (argc === 3) this.compileExpressionInto(expression.arguments[2], base + 3, 1);
			this.emitABC(OpCode.SVC, base, argc + 1, 0);
			this.code[this.code.length - 1].inlineSupervisorWindow = true;
			this.tempTop = top;
			return true;
		}
		if (operation !== 'trace' && operation !== 'trace_sink') {
			return false;
		}
		const trace = operation === 'trace';
		const expectedMinimum = trace ? 2 : 3;
		if (expression.arguments.length < expectedMinimum
			|| (!trace && expression.arguments.length !== expectedMinimum)) {
			throw new Error(trace
				? 'blua32.trace expects a subject, channel and optional record values.'
				: 'blua32.trace_sink expects a subject, channel and sink.');
		}
		const channelExpression = expression.arguments[1];
		if (channelExpression.kind !== LuaSyntaxKind.StringLiteralExpression) {
			throw new Error(`${operation} channel must be a string literal.`);
		}
		const channel = (channelExpression as LuaStringLiteralExpression).value;
		const selection = this.program.traceStatements;
		if (selection === 'erase' || (selection !== 'emit' && !this.program.traceChannels!.has(channel))) {
			return true;
		}
		const sinkField = this.program.constIndex(traceSinkFieldName(channel));
		if (!trace) {
			const subject = this.allocTemp();
			this.compileExpressionInto(expression.arguments[0], subject, 1);
			const sink = this.allocTemp();
			this.compileExpressionInto(expression.arguments[2], sink, 1);
			this.emitTableSetConst(subject, sinkField, sink);
			return true;
		}

		const payloadCount = expression.arguments.length - 2;
		const callBase = this.allocTempBlock(payloadCount + 2);
		this.compileExpressionInto(expression.arguments[0], callBase, 1);
		this.emitTableGetConst(callBase, callBase, sinkField);
		const skip = this.emitTruthJump(callBase, false);
		const recordField = this.program.constIndex('record');
		this.emitABC(OpCode.MOV, callBase + 1, callBase, ValueMoveKind.Copy);
		this.emitTableGetConst(callBase, callBase + 1, recordField);
		const argBase = callBase + 2;
		for (let index = 0; index < payloadCount; index += 1) {
			const argument = this.allocTemp();
			this.compileExpressionInto(expression.arguments[index + 2], argument, 1);
			const destination = argBase + index;
			if (argument !== destination) {
				this.emitABC(OpCode.MOV, destination, argument, 0);
			}
		}
		this.emitABC(CallOperation.Call, callBase, encodeFixedValueCount(payloadCount + 1), encodeFixedValueCount(0));
		this.patchJump(skip, this.code.length);
		return true;
	}

	private compileReturn(expressions: ReadonlyArray<LuaExpression>): void {
		if (this.exceptionEntry) {
			if (expressions.length !== 0) throw new Error('An interrupt vector cannot return values.');
			this.emitDefaultReturn();
			return;
		}
		if (expressions.length === 0) {
			this.emitABC(CallOperation.Return, 0, encodeFixedValueCount(0), 0);
			return;
		}
		const expression = expressions[0];
		if (expressions.length === 1 && expression.kind === LuaSyntaxKind.CallExpression && expression.expandsResults
			&& expression !== this.moduleCompileInfo?.returnExpression
			&& this.resolveBlua32Operation(expression) === 'argument_suffix') {
			if (expression.arguments.length !== 1) throw new Error('blua32.argument_suffix expects 1 argument.');
			const start = this.allocTemp();
			this.compileExpressionInto(expression.arguments[0], start, 1);
			this.emitABC(CallOperation.Return, start, 0, ReturnSource.ExtraArguments);
			return;
		}
		if (expressions.length === 1 && expressions[0].kind === LuaSyntaxKind.IdentifierExpression
			&& expressions[0] !== this.moduleCompileInfo?.returnExpression && this.program.records.conversions(expressions[0]) === undefined) {
			const reference = getResolvedIdentifierReference(this.semantics, expressions[0]);
			const symbol = getResolvedReferenceSymbolHandle(reference);
			const binding = symbol === null ? undefined : this.localBindings.get(symbol);
			if (binding !== undefined && binding.moduleBinding === null && binding.cellReg === undefined) {
				this.emitABC(CallOperation.Return, binding.reg, encodeFixedValueCount(1), 0);
				return;
			}
		}
		const base = this.allocTemp();
		const wantsMulti = expressions.length === 1 && this.isMultiReturnExpression(expressions[0]);
		if (expressions.length === 1) {
			if (this.moduleCompileInfo !== undefined && expressions[0] === this.moduleCompileInfo.returnExpression) {
				// A module publishes one root value, including a factory's first result.
				this.compileExpressionInto(expressions[0], base, 1);
				const rootSlot = this.moduleCompileInfo.exportSlotsByPathKey.get('');
				if (rootSlot !== undefined) {
					this.emitModuleExportStore(rootSlot, base);
				}
				this.emitABC(CallOperation.Return, base, encodeFixedValueCount(1), 0);
				return;
			}
			this.compileExpressionInto(expressions[0], base, wantsMulti ? 0 : 1);
			this.emitABC(CallOperation.Return, base, wantsMulti ? 0 : encodeFixedValueCount(1), 0);
			return;
		}
		const lastIndex = expressions.length - 1;
		const lastWantsMulti = this.isMultiReturnExpression(expressions[lastIndex]);
		this.reserveTempRange(base, expressions.length);
		const fixedCount = lastWantsMulti ? lastIndex : expressions.length;
		for (let i = 0; i < fixedCount; i += 1) {
			this.compileExpressionInto(expressions[i], base + i, 1);
		}
		if (lastWantsMulti) {
			this.compileExpressionInto(expressions[lastIndex], base + lastIndex, 0);
			this.emitABC(CallOperation.Return, base, 0, 0);
			return;
		}
		this.emitABC(CallOperation.Return, base, encodeFixedValueCount(expressions.length), 0);
	}

	private compileIf(statement: LuaIfStatement): void {
		const endJumps: number[] = [];
		for (let i = 0; i < statement.clauses.length; i += 1) {
			const clause = statement.clauses[i];
			if (clause.condition) {
				const jumpsToNext: number[] = [];
				this.compileConditionJumps(clause.condition, false, jumpsToNext);
				this.pushScope(this.semantics.locations.range(clause.block.span));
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
			this.pushScope(this.semantics.locations.range(clause.block.span));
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

	private emitCallbackPoll(site: 'halt' | 'backedge', completedBody?: LuaWhileStatement['block']): void {
		if (this.sourceSignature !== undefined && !(this.sourceSignature.effects & Blua32Effect.Callback)) return;
		if (completedBody !== undefined) {
			const statements = completedBody.body;
			if (statements.length !== 0 && statements.get(statements.length - 1).kind === LuaSyntaxKind.HaltUntilIrqStatement) return;
		}
		const delivery = this.program.programDomain === 'cart'
			? this.program.biosFunctionImportIndex('kernel/vblank_irq', 'dispatch') : undefined;
		if (delivery === undefined) return;
		const savedTop = this.tempTop;
		const base = this.allocTempBlock(3);
		this.emitMemoryLoad(base, MemoryAccessKind.Word, this.program.constIndex(integerConstant(STOCK_CALLBACK_PENDING_ADDRESS)), undefined, undefined);
		this.emitABC(OpCode.IEQ, 1, base, this.encodeConstOperand(this.program.constIndex(integerConstant(0))), RK_C);
		const clear = this.emitJumpPlaceholder();
		this.emitFunctionCode(base + 1, { kind: 'bios_function', importIndex: delivery });
		this.emitABC(site === 'halt' ? OpCode.K1 : OpCode.K0, base + 2, 0, 0);
		this.emitABC(CallOperation.Call, base + 1, encodeFixedValueCount(1), encodeFixedValueCount(1));
		const idle = this.emitTruthJump(base + 1, false);
		const handler = this.program.resolveGlobalAccess('irq');
		this.emitGlobalRead(handler.system, handler.slot, base);
		const unhandled = this.emitTruthJump(base, false);
		this.emitABC(CallOperation.Call, base, encodeFixedValueCount(1), encodeFixedValueCount(0));
		this.patchJump(unhandled, this.code.length);
		this.patchJump(idle, this.code.length);
		this.patchJump(clear, this.code.length);
		this.tempTop = savedTop;
	}

	private compileWhile(statement: LuaWhileStatement): void {
		const loopStart = this.code.length;
		const jumpsOut: number[] = [];
		this.compileConditionJumps(statement.condition, false, jumpsOut);
		const ctx: LoopContext = { breakJumps: [], exitTop: this.localCount };
		this.loopStack.push(ctx);
		this.pushScope(this.semantics.locations.range(statement.block.span));
		for (const cursor = statement.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		this.emitCallbackPoll('backedge', statement.block);
		const body = this.popScope();
		this.loopStack.pop();
		this.emitAsBx(OpCode.JMP, 0, loopStart - (this.code.length + 1));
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
		this.pushScope(this.semantics.locations.range(statement.span));
		for (const cursor = statement.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		this.emitCallbackPoll('backedge', statement.block);
		const repeatJumps: number[] = [];
		this.compileConditionJumps(statement.condition, false, repeatJumps);
		this.popScope();
		this.loopStack.pop();
		for (const jump of repeatJumps) this.patchJump(jump, loopStart);
		for (let i = 0; i < ctx.breakJumps.length; i += 1) {
			this.patchScopedJump(ctx.breakJumps[i], this.code.length, ctx.exitTop);
		}
	}

	private compileForNumeric(statement: LuaForNumericStatement): void {
		const exitTop = this.localCount;
		const bodyRange = this.semantics.locations.range(statement.block.span);
		this.pushScope(bodyRange);
		const loopDecl = getResolvedDeclaration(this.semantics, statement.variable);
		const separateControl = this.program.captureLayout !== undefined
			|| this.registerLifetimes.separateNumericControls.has(loopDecl.id);
		const definition = this.semantics.locations.range(statement.variable.span);
		const indexReg = separateControl ? this.allocLocal() : this.declareLocalFromDecl(loopDecl, definition);
		this.compileExpressionInto(statement.start, indexReg, 1);
		const limitReg = this.allocLocal();
		this.compileExpressionInto(statement.limit, limitReg, 1);
		const stepReg = this.allocLocal();
		if (statement.step) {
			this.compileExpressionInto(statement.step, stepReg, 1);
		} else {
			this.emitLoadConst(stepReg, integerConstant(1));
		}
		const loopStart = this.code.length;
		const zeroConst = this.program.constIndex(integerConstant(0));
		const zeroOperand = this.encodeConstOperand(zeroConst);
		this.emitABC(NumericOperation.Less, 0, zeroOperand, stepReg, RK_B | RK_C);
		this.code[this.code.length - 1].numericOrderOnly = true;
		const jumpToNegativeCheck = this.emitJumpPlaceholder();
		this.emitABC(NumericOperation.Less, 1, limitReg, indexReg, RK_B | RK_C);
		this.code[this.code.length - 1].numericOrderOnly = true;
		const jumpOutPositive = this.emitJumpPlaceholder();
		const jumpToBody = this.emitJumpPlaceholder();
		this.patchJump(jumpToNegativeCheck, this.code.length);
		this.emitABC(NumericOperation.Less, 1, indexReg, limitReg, RK_B | RK_C);
		this.code[this.code.length - 1].numericOrderOnly = true;
		const jumpOutNegative = this.emitJumpPlaceholder();
		this.patchJump(jumpToBody, this.code.length);
		const ctx: LoopContext = { breakJumps: [], exitTop };
		this.loopStack.push(ctx);
		this.pushScope(bodyRange);
		if (separateControl) {
			const visible = this.declareLocalFromDecl(loopDecl, definition);
			this.emitABC(OpCode.MOV, visible, indexReg, 0);
		}
		for (const cursor = statement.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		this.popScope();
		this.loopStack.pop();
		this.emitLanguageArithmetic(OpCode.ADD, indexReg, indexReg, stepReg);
		this.emitCallbackPoll('backedge', statement.block);
		this.emitAsBx(OpCode.JMP, 0, loopStart - (this.code.length + 1));
		this.patchJump(jumpOutPositive, this.code.length);
		this.patchJump(jumpOutNegative, this.code.length);
		for (let i = 0; i < ctx.breakJumps.length; i += 1) {
			this.patchScopedJump(ctx.breakJumps[i], this.code.length, ctx.exitTop);
		}
		this.popScope();
	}

	private compileForGeneric(statement: LuaForGenericStatement): void {
		if (this.staticCallTargetScope) {
			throw new Error(`Static function export '${this.protoId}' cannot call a dynamic iterator.`);
		}
		const exitTop = this.localCount;
		const bodyRange = this.semantics.locations.range(statement.block.span);
		this.pushScope(bodyRange);
		const valueTargets: Array<ReadonlyArray<string> | null> = new Array(statement.iterators.length).fill(null);
		const iteratorValues = this.compileAssignmentValues(statement.iterators, 3, valueTargets);
		const iteratorReg = this.allocLocal();
		const stateReg = this.allocLocal();
		const controlReg = this.allocLocal();
		const iteratorDefaults = [iteratorReg, stateReg, controlReg];
		for (let i = 0; i < iteratorDefaults.length; i += 1) {
			const targetReg = iteratorDefaults[i];
			const valueReg = iteratorValues[i];
			if (valueReg !== undefined) {
				this.emitABC(OpCode.MOV, targetReg, valueReg, 0);
			} else {
				this.emitLoadNil(targetReg, 1);
			}
		}

		this.resetTemps();
		this.pushScope(bodyRange);
		const loopVars: number[] = [];
		for (let i = 0; i < statement.variables.length; i += 1) {
			const variable = statement.variables[i];
			const decl = getResolvedDeclaration(this.semantics, variable);
			loopVars.push(this.declareLocalFromDecl(decl, this.semantics.locations.range(variable.span)));
		}

		const resultCount = loopVars.length;
		const argCount = 2;
		const callBlockSize = Math.max(resultCount, argCount + 1);
		const callBase = this.allocTempBlock(callBlockSize);
		const loopStart = this.code.length;
		this.emitABC(OpCode.MOV, callBase, iteratorReg, 0);
		this.emitABC(OpCode.MOV, callBase + 1, stateReg, 0);
		this.emitABC(OpCode.MOV, callBase + 2, controlReg, 0);
		this.emitABC(CallOperation.Call, callBase, encodeFixedValueCount(argCount), encodeFixedValueCount(resultCount));

		const nilConst = this.program.constIndex(null);
		const nilOperand = this.encodeConstOperand(nilConst);
		this.emitABC(NumericOperation.Equal, 1, callBase, nilOperand, RK_B | RK_C);
		const jumpOut = this.emitJumpPlaceholder();

		for (let i = 0; i < resultCount; i += 1) this.emitABC(OpCode.MOV, loopVars[i], callBase + i, 0);
		this.emitABC(OpCode.MOV, controlReg, loopVars[0], 0);

		const ctx: LoopContext = { breakJumps: [], exitTop };
		this.loopStack.push(ctx);
		for (const cursor = statement.block.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
			this.compileStatement(cursor.statement);
			this.resetTemps();
		}
		this.emitCallbackPoll('backedge', statement.block);
		const body = this.popScope();
		this.loopStack.pop();
		this.emitAsBx(OpCode.JMP, 0, loopStart - (this.code.length + 1));
		this.patchJump(jumpOut, this.code.length);
		for (let i = 0; i < ctx.breakJumps.length; i += 1) {
			this.patchScopedJump(ctx.breakJumps[i], this.code.length, ctx.exitTop);
		}
		this.popScope();
	}

	private compileGoto(statement: LuaGotoStatement): void {
		if (this.labelPositions.has(this.jumpBindings.targets.get(statement)!)) this.emitCallbackPoll('backedge');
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

	private compileBreak(): void {
		const ctx = this.loopStack[this.loopStack.length - 1];
		if (!ctx) {
			throw new Error('Break outside of loop.');
		}
		ctx.breakJumps.push({
			index: this.emitJumpPlaceholder(),
			scope: this.scopeStack[this.scopeStack.length - 1],
			top: this.localCount,
		});
	}

	private compileLexicalFunction(lexical: LexicalFunction & { readonly protoIndex: number }, hint: string): void {
		const id = buildProtoId(this.protoId, hint);
		compileFunctionExpression(this.program, lexical.expression, this, false, id, lexical.name, this.moduleId,
			this.semantics, this.frontend, lexical.protoIndex, lexical.environment);
	}

	private compileLocalFunction(statement: LuaLocalFunctionStatement): void {
		const decl = getResolvedDeclaration(this.semantics, statement.name);
		const name = decl.name;
		const lexical = this.lexicalFunctions?.get(decl.id);
		if (lexical !== undefined) {
			this.compileLexicalFunction(lexical, this.createLocalFunctionHint(name));
			return;
		}
		const reg = this.declareLocalFromDecl(decl, this.semantics.locations.range(statement.name.span));
		const hint = this.createLocalFunctionHint(name);
		const protoId = buildProtoId(this.protoId, hint);
		const protoIndex = compileFunctionExpression(this.program, statement.functionExpression, this, false, protoId, name, this.moduleId, this.semantics, this.frontend);
		this.emitLocalFunctionValue(reg, protoIndex);
		if (statement.attribute === 'init') {
			const participant = this.program.recordInitParticipant(this.moduleId, protoId);
			this.emitGlobalWrite(participant.system, participant.objectSlot, reg);
		}
	}

	private compileFunctionDeclaration(statement: LuaFunctionDeclarationStatement): void {
		const fnExpr = statement.functionExpression;
		const method = statement.name.method;
		const path = statement.name.path;
		const identifiers = new Array<string>(path.length);
		for (let index = 0; index < path.length; index += 1) {
			identifiers[index] = path[index].name;
		}
		const target = classifyFunctionDeclarationTarget(this.semantics, statement);
		const hint = buildDeclarationHint(identifiers, method);
		const protoId = buildProtoId(this.protoId, hint);
		const displayName = method === null
			? buildNamePath(identifiers)
			: `${buildNamePath(identifiers)}.${method.name}`;
		const protoIndex = compileFunctionExpression(this.program, fnExpr, this, method !== null, protoId, displayName, this.moduleId, this.semantics, this.frontend);
		const closureReg = this.allocTemp();
		this.emitLocalFunctionValue(closureReg, protoIndex);
		if (target.kind === 'simple') {
			this.emitReferenceStore(target.finalReference, closureReg);
			return;
		}

		const baseReg = this.allocTemp();
		this.emitReferenceLoad(target.baseReference, baseReg);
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

	// The symbol handle of this module's exported namespace local: the local that the
	// module returns (e.g. `room` in `return room`). null when the module does not
	// return a bare local. Cached because it is consulted per export definition.
	private getExportRootSymbolHandle(): string | null {
		if (this.exportRootSymbolHandleResolved) {
			return this.exportRootSymbolHandleCache;
			}
			let handle: string | null = null;
			const moduleInfo = this.moduleCompileInfo;
			const ret = moduleInfo && moduleInfo.returnExpression;
			if (ret && ret.kind === LuaSyntaxKind.IdentifierExpression) {
				const ref = getResolvedIdentifierReference(this.semantics, ret as LuaIdentifierExpression);
				if (ref) {
					handle = getResolvedReferenceSymbolHandle(ref);
			}
		}
		this.exportRootSymbolHandleCache = handle;
		this.exportRootSymbolHandleResolved = true;
		return handle;
	}

	private compileExpressionInto(
		expression: LuaExpression,
		target: number,
		resultCount: number,
		protoIdHint: string | null = null,
		functionDisplayNameHint: string | null = null,
		applyConversions = true,
	): void {
		this.withRange(this.semantics.locations.range(expression.span), () => {
			const literal = this.program.records.literalConstant(expression);
			if (literal !== undefined) { this.emitLoadConst(target, literal); return; }
			switch (expression.kind) {
				case LuaSyntaxKind.NumericLiteralExpression:
					this.emitLoadConst(target, expression.value);
					return;
				case LuaSyntaxKind.StringLiteralExpression:
					this.emitLoadConst(target, expression.value);
					return;
				case LuaSyntaxKind.BooleanLiteralExpression:
					this.emitLoadBool(target, expression.value);
					return;
				case LuaSyntaxKind.NilLiteralExpression:
					this.emitLoadNil(target, 1);
					return;
				case LuaSyntaxKind.IdentifierExpression:
					this.emitReferenceLoad(getResolvedIdentifierReference(this.semantics, expression as LuaIdentifierExpression), target);
					return;
				case LuaSyntaxKind.TableConstructorExpression:
					this.compileTableConstructor(expression as LuaTableConstructorExpression, target);
					return;
				case LuaSyntaxKind.UnaryExpression:
					this.compileUnaryExpression(expression as LuaUnaryExpression, target, resultCount);
					return;
				case LuaSyntaxKind.BinaryExpression:
					this.compileBinaryExpression(expression, target);
					return;
				case LuaSyntaxKind.CallExpression:
					this.compileCallExpression(expression as LuaCallExpression, target, resultCount === 0 ? 0 : encodeFixedValueCount(resultCount));
					return;
				case LuaSyntaxKind.MemberExpression:
					this.compileMemberExpression(expression, target);
					return;
				case LuaSyntaxKind.IndexExpression:
					this.compileIndexExpression(expression, target);
					return;
				case LuaSyntaxKind.SizeOfExpression:
					this.emitLoadConst(target, integerConstant(this.program.types.resolve(this.moduleId, (expression as LuaSizeOfExpression).typeRef).size));
					return;
				case LuaSyntaxKind.OffsetOfExpression: {
					const offsetOf = expression as LuaOffsetOfExpression;
					this.emitLoadConst(target, integerConstant(this.program.types.offsetOf(this.moduleId, offsetOf)));
					return;
				}
				case LuaSyntaxKind.VarargExpression:
					this.emitABC(CallOperation.Varargs, target, resultCount === 0 ? 0 : encodeFixedValueCount(resultCount), 0);
					return;
				case LuaSyntaxKind.FunctionExpression: {
					const protoId = protoIdHint === null
						? this.program.anonymousProtoId(this.protoId, this.semantics.locations.range(expression.span))
						: buildProtoId(this.protoId, protoIdHint);
					const displayName = functionDisplayNameHint ?? `${this.functionDisplayName}.<anonymous>`;
					const protoIndex = compileFunctionExpression(this.program, expression as LuaFunctionExpression, this, false, protoId, displayName, this.moduleId, this.semantics, this.frontend);
					this.emitLocalFunctionValue(target, protoIndex);
					return;
				}
				default: {
					throw new Error(`Unsupported expression kind: ${(expression as LuaExpression).kind}`);
				}
			}
		});
		if (resultCount > 0) {
			const types = expression.kind === LuaSyntaxKind.CallExpression
				? this.program.records.callResults(this.moduleId, expression) : [this.program.records.expression(this.moduleId, expression)];
			for (let lane = 0; lane < Math.min(types.length, resultCount); ++lane) {
				const type = types[lane], kind = recordBaseKind(type);
				if (kind === RecordTypeKind.U32 || kind === RecordTypeKind.Word || kind === RecordTypeKind.Addr || kind === RecordTypeKind.Fn)
					this.emitSourceType(target + lane, target + lane, type);
			}
			if (applyConversions) this.emitBoundaryConversions(expression, target, resultCount);
		}
	}

	private emitBoundaryConversions(expression: LuaExpression, target: number, count: number): void {
		const conversions = this.program.records.conversions(expression);
		if (conversions === undefined) return;
		for (let lane = 0; lane < Math.min(count, conversions.length); ++lane) {
			const conversion = conversions[lane];
			if (conversion === undefined) continue;
			const mark = this.tempTop;
			if (conversion.kind === 'box') this.emitSourceBox(target + lane, target + lane, conversion.source);
			else this.emitManagedUnbox(target + lane, target + lane, conversion.target);
			this.tempTop = mark;
		}
	}

	private readonly inlineManagedValues = new Map<number, readonly { offset: number; type: ProgramTypeReference; register: number }[]>();

	private isUnsigned(expression: LuaExpression): boolean {
		return this.program.records.hasUnsigned() && this.program.records.expression(this.moduleId, expression).kind === RecordTypeKind.U32;
	}

	private emitSourceType(target: number, source: number, type: ProgramTypeReference): void {
		this.emitABC(ValueOperation.FromPayload, target, source, ValueTag.Integer);
		this.code[this.code.length - 1].valueResultType = this.managedValueType(type);
	}

	private emitSourceBox(target: number, source: number, type: ProgramTypeReference): void {
		const payload = this.allocTemp(), tag = this.allocTemp();
		if (recordBaseKind(type) === RecordTypeKind.Fn) {
			this.emitABC(OpCode.MOV, payload, source, ValueMoveKind.Payload);
			this.emitABC(OpCode.BAND, tag, payload, this.encodeConstOperand(this.program.constIndex(integerConstant(1))), RK_C);
			this.emitABC(OpCode.IEQ, 1, tag, this.encodeConstOperand(this.program.constIndex(integerConstant(0))), RK_C);
			const closure = this.emitJumpPlaceholder();
			this.emitABC(OpCode.BAND, payload, payload, this.encodeConstOperand(this.program.constIndex(integerConstant(-2))), RK_C);
			this.emitLoadConst(tag, integerConstant(ValueTag.CodeFunction));
			const done = this.emitJumpPlaceholder();
			this.patchJump(closure, this.code.length);
			this.emitLoadConst(tag, integerConstant(ValueTag.Closure));
			if (type.kind & RECORD_NULLABLE) {
				this.emitABC(OpCode.IEQ, 0, payload, this.encodeConstOperand(this.program.constIndex(integerConstant(0))), RK_C);
				const nonnil = this.emitJumpPlaceholder();
				this.emitLoadConst(tag, integerConstant(ValueTag.Nil));
				this.patchJump(nonnil, this.code.length);
			}
			this.patchJump(done, this.code.length);
		} else {
			this.emitABC(OpCode.MOV, tag, source, ValueMoveKind.Tag);
			this.emitABC(OpCode.MOV, payload, source, ValueMoveKind.Payload);
		}
		this.emitABC(ValueOperation.FromWords, target, payload, tag);
	}

	private emitUnsignedType(target: number, source: number): void {
		this.emitABC(ValueOperation.FromPayload, target, source, ValueTag.Integer);
		this.code[this.code.length - 1].valueResultType = SsaValueType.Unsigned;
	}

	private emitSignedUnsignedRangeCheck(source: number): void {
		// Both checked i32->u32 and u32->i32 accept exactly the low half.
		this.emitABC(OpCode.LTU, 1, source, this.encodeConstOperand(this.program.constIndex(integerConstant(0x80000000))), RK_C);
		const valid = this.emitJumpPlaceholder();
		this.emitInvalidArgument();
		this.patchJump(valid, this.code.length);
	}

	private compileScalarCall(expression: LuaCallExpression, scalar: ScalarIntrinsic, target: number, resultCount: number): void {
		const mark = this.tempTop, source = this.allocTemp();
		this.compileExpressionInto(expression.arguments[0], source, 1);
		const from = recordBaseKind(this.program.records.expression(this.moduleId, expression.arguments[0]));
		if (scalar === 'f32.from_bits') this.emitABC(OpCode.MOV, target, source, ValueMoveKind.FloatFromBits);
		else if (scalar.endsWith('.bits')) this.emitABC(OpCode.MOV, target, source, ValueMoveKind.Payload);
		else if (scalar === 'f32') {
			if (from === RecordTypeKind.F32) this.emitABC(OpCode.MOV, target, source, ValueMoveKind.Copy);
			else {
				if (from === RecordTypeKind.U32) this.emitABC(OpCode.UTOF, target, source, 0);
				else this.emitABC(OpCode.ITOF, target, source, 0);
				this.emitABC(OpCode.MOV, target, target, ValueMoveKind.FloatFromBits);
			}
		} else if (from === RecordTypeKind.F32) {
			if (scalar === 'u32') this.emitABC(OpCode.FTOU, target, source, 0);
			else this.emitABC(OpCode.FTOI, target, source, 0);
		} else {
			if (from !== (scalar === 'u32' ? RecordTypeKind.U32 : RecordTypeKind.I32)) this.emitSignedUnsignedRangeCheck(source);
			this.emitABC(OpCode.MOV, target, source, ValueMoveKind.Payload);
		}
		if (scalar === 'u32' || scalar === 'u32.bits' || scalar === 'f32.bits') this.emitUnsignedType(target, target);
		this.tempTop = mark;
		for (let index = 1; index < resultCount; ++index) this.emitLoadNil(target + index, 1);
	}

	private managedValueType(type: ProgramTypeReference): SsaValueType {
		const kind = recordBaseKind(type);
		const value = kind === RecordTypeKind.I32 ? SsaValueType.Integer : kind === RecordTypeKind.U32 ? SsaValueType.Unsigned : kind === RecordTypeKind.F32 ? SsaValueType.Float
			: kind === RecordTypeKind.Bool ? SsaValueType.Boolean : kind === RecordTypeKind.Nil ? SsaValueType.Nil
			: kind === RecordTypeKind.String ? SsaValueType.String : kind === RecordTypeKind.Table ? SsaValueType.Table
			: kind === RecordTypeKind.Thread ? SsaValueType.Thread : kind === RecordTypeKind.Record ? SsaValueType.Record
			: kind === RecordTypeKind.Array ? SsaValueType.Array : kind === RecordTypeKind.Fn ? SsaValueType.Callable
			: kind === RecordTypeKind.Word ? SsaValueType.Word : kind === RecordTypeKind.Addr ? SsaValueType.Address : SsaValueType.Any;
		return type.kind & RECORD_NULLABLE ? value | SsaValueType.Nil : value;
	}

	private emitManagedLoad(target: number, ownerReg: number, byteOffset: number, type: ProgramTypeReference, offsetReg?: number): void {
		const kind = recordBaseKind(type);
		if (kind === RecordTypeKind.Struct) {
			const values: { offset: number; type: ProgramTypeReference; register: number }[] = [];
			const load = (type: ProgramTypeReference, offset: number): void => {
				for (const field of this.program.records.layout(type).fields) {
					if (recordBaseKind(field.type) === RecordTypeKind.Struct) load(field.type, offset + field.offset);
					else {
						const register = this.allocTemp();
						this.emitManagedLoad(register, ownerReg, byteOffset + offset + field.offset, field.type, offsetReg);
						values.push({ offset: offset + field.offset, type: field.type, register });
					}
				}
			};
			load(type, 0); this.inlineManagedValues.set(target, values); return;
		}
		const address = this.managedAddress(ownerReg, offsetReg);
		const payload = this.allocTemp();
		this.emitMemoryLoad(payload, MemoryAccessKind.U32LE, undefined, address, byteOffset);
		if (kind === RecordTypeKind.I32) this.emitABC(OpCode.MOV, target, payload, ValueMoveKind.Copy);
		else if (kind === RecordTypeKind.U32 || kind === RecordTypeKind.Fn || kind === RecordTypeKind.Word || kind === RecordTypeKind.Addr) this.emitSourceType(target, payload, type);
		else if (kind === RecordTypeKind.F32) this.emitABC(OpCode.MOV, target, payload, ValueMoveKind.FloatFromBits);
		else if (kind === RecordTypeKind.Bool) {
			const tag = this.allocTemp(), zero = this.allocTemp();
			this.emitABC(OpCode.ADD, tag, payload, this.encodeConstOperand(this.program.constIndex(integerConstant(1))), RK_C);
			this.emitLoadConst(zero, integerConstant(0));
			this.emitABC(ValueOperation.FromWords, target, zero, tag);
			this.code[this.code.length - 1].valueResultType = SsaValueType.Boolean;
		} else if (kind === RecordTypeKind.Value) {
			const tag = this.allocTemp();
			this.emitMemoryLoad(tag, MemoryAccessKind.U32LE, undefined, address, byteOffset + 4);
			this.emitABC(ValueOperation.FromWords, target, payload, tag);
		} else {
			this.emitABC(ValueOperation.FromPayload, target, payload, recordReferenceTag(type));
			this.code[this.code.length - 1].valueResultType = this.managedValueType(type);
		}
	}

	private emitManagedStore(owner: number, byteOffset: number, type: ProgramTypeReference, value: number, barrier: boolean, offsetReg?: number): void {
		const kind = recordBaseKind(type);
		if (kind === RecordTypeKind.Struct) {
			const leaves = this.inlineManagedValues.get(value);
			if (leaves === undefined) throw new Error('Inline struct assignment requires an evaluated managed payload.');
			for (const leaf of leaves) this.emitManagedStore(owner, byteOffset + leaf.offset, leaf.type, leaf.register, barrier, offsetReg);
			return;
		}
		const payload = this.allocTemp(), tag = this.allocTemp();
		if (kind === RecordTypeKind.Bool) {
			this.emitABC(OpCode.MOV, tag, value, ValueMoveKind.Tag);
			this.emitABC(OpCode.SUB, payload, tag, this.encodeConstOperand(this.program.constIndex(integerConstant(ValueTag.False))), RK_C);
		} else this.emitABC(OpCode.MOV, payload, value, ValueMoveKind.Payload);
		if (kind === RecordTypeKind.Value) this.emitABC(OpCode.MOV, tag, value, ValueMoveKind.Tag);
		const edge = kind === RecordTypeKind.Value ? 255 : kind === RecordTypeKind.Fn ? 16 : kind === RecordTypeKind.Record || kind === RecordTypeKind.Array || kind === RecordTypeKind.String
			|| kind === RecordTypeKind.Table || kind === RecordTypeKind.Thread ? recordReferenceTag(type) : 0;
		if (barrier && edge !== 0) {
			const call = this.allocTempBlock(5);
			this.emitABC(OpCode.MOV, call + 1, owner, ValueMoveKind.Payload);
			this.emitLoadConst(call + 2, integerConstant(edge));
			this.emitABC(OpCode.MOV, call + 3, payload, ValueMoveKind.Copy);
			if (edge === 255) this.emitABC(OpCode.MOV, call + 4, tag, ValueMoveKind.Copy);
			else this.emitLoadConst(call + 4, integerConstant(edge));
			this.emitManagedFirmwareCall(STOCK_MANAGED_BARRIER, call, 4, 0);
		}
		const address = this.managedAddress(owner, offsetReg);
		this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, address, byteOffset, payload);
		if (kind === RecordTypeKind.Value) this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, address, byteOffset + 4, tag);
	}

	private emitManagedFirmwareCall(symbol: ProgramFunctionSymbol, base: number, inputs: number, outputs: number, resultTag?: ValueTag.Record | ValueTag.Array | ValueTag.Closure): void {
		const binding = this.program.softwareFunctionTarget(symbol);
		if (binding === undefined) throw new Error(`Managed objects require linked BIOS entry '${symbol.path}:${symbol.exportPathKey}'.`);
		this.emitABC(CallOperation.Call, base, encodeFixedValueCount(inputs), encodeFixedValueCount(outputs));
		this.code[this.code.length - 1].softwareCall = binding;
		if (resultTag !== undefined) this.code[this.code.length - 1].softwareResultTag = resultTag;
	}

	private recordInitializer(type: ProgramTypeReference, expression: LuaExpression): readonly { offset: number; type: ProgramTypeReference; register: number }[] {
		const values: { offset: number; type: ProgramTypeReference; register: number }[] = [];
		if (expression.kind !== LuaSyntaxKind.CallExpression || this.program.records.constructorType(this.moduleId, expression) === undefined) {
			const target = this.allocTemp();
			this.compileExpressionInto(expression, target, 1);
			const leaves = this.inlineManagedValues.get(target);
			if (leaves === undefined) throw new Error('Inline initialization requires the same declared struct type.');
			return leaves;
		}
		const initializer = expression.arguments[0] as LuaTableConstructorExpression;
		const layout = this.program.records.layout(type);
		for (const field of initializer.fields) {
			if (field.kind !== LuaTableFieldKind.IdentifierKey) throw new Error('Managed initializers require named fields.');
			const declared = layout.fields.find(candidate => candidate.name === field.name)!;
			if (recordBaseKind(declared.type) === RecordTypeKind.Struct) {
				for (const leaf of this.recordInitializer(declared.type, field.value))
					values.push({ ...leaf, offset: declared.offset + leaf.offset });
			} else {
				const register = this.allocTemp();
				this.compileExpressionInto(field.value, register, 1);
				values.push({ offset: declared.offset, type: declared.type, register });
			}
		}
		return values;
	}

	private compileArrayConstructor(expression: LuaCallExpression, type: ProgramTypeReference, target: number, resultCount: number,
		buffer?: ProgramTypeReference): void {
		const mark = this.tempTop, layout = this.program.records.layout(type), element = layout.elementType!;
		const length = this.allocTemp();
		const literal = expression.argumentList === null ? expression.arguments[0] as LuaTableConstructorExpression : undefined;
		const leaves: { offset: number; type: ProgramTypeReference; register: number }[] = [];
		const initialize = (value: LuaExpression, offset: number): void => {
			if (recordBaseKind(element) === RecordTypeKind.Struct) {
				for (const leaf of this.recordInitializer(element, value)) leaves.push({ ...leaf, offset: offset + leaf.offset });
			} else {
				const register = this.allocTemp();
				this.compileExpressionInto(value, register, 1);
				leaves.push({ offset, type: element, register });
			}
		};
		if (literal !== undefined) {
			this.emitLoadConst(length, integerConstant(literal.fields.length));
			for (let index = 0; index < literal.fields.length; ++index) initialize(literal.fields[index].value, index * layout.stride);
		} else {
			this.compileExpressionInto(expression.arguments[0], length, 1);
			if (expression.arguments.length === 2) initialize(expression.arguments[1], 0);
		}
		let count = length;
		if (buffer !== undefined) {
			this.emitBufferLengthCheck(length);
			count = this.allocTemp();
			this.emitABC(OpCode.MOV, count, length, ValueMoveKind.Payload);
		}
		const data = this.emitArrayAllocation(type, count, leaves, literal?.fields.length, expression.arguments.length === 2);
		const result = buffer === undefined ? data : this.emitRecordAllocation(buffer, [
			{ offset: 0, type, register: data }, { offset: 4, type: { kind: RecordTypeKind.U32, name: '' }, register: length },
		]);
		this.emitABC(OpCode.MOV, target, result, ValueMoveKind.Copy);
		this.tempTop = mark;
		for (let index = 1; index < resultCount; ++index) this.emitLoadNil(target + index, 1);
	}

	private emitArrayAllocation(type: ProgramTypeReference, length: number,
		leaves: readonly { offset: number; type: ProgramTypeReference; register: number }[], literalLength: number | undefined, fill: boolean,
		prefix?: { data: number; length: number }): number {
		const layout = this.program.records.layout(type);
		// Every initializer is now an ordinary typed root. Reservation validates
		// length/extent before allocation and may assist, collect or suspend.
		this.reserveWindow = true;
		const descriptor = this.allocTemp();
		this.emitABx(OpCode.LOADK, descriptor, this.program.recordTypeConstant(type));
		const reservation = this.allocTempBlock(3);
		this.emitABC(OpCode.MOV, reservation + 1, descriptor, ValueMoveKind.Copy);
		this.emitABC(OpCode.MOV, reservation + 2, length, ValueMoveKind.Copy);
		this.emitManagedFirmwareCall(STOCK_MANAGED_RESERVE, reservation, 2, 2);
		// Private initialization below consists solely of word operations, memory
		// stores and bounded extent loops. No callback poll is emitted here.
		const zero = this.allocTemp();
		this.emitLoadConst(zero, integerConstant(0));
		const storeLeaves = (offsetReg?: number): Set<number> => {
			const occupied = new Set<number>();
			for (const leaf of leaves) {
				this.emitManagedStore(reservation, RECORD_HEADER_BYTES + leaf.offset, leaf.type, leaf.register, false, offsetReg);
				occupied.add(leaf.offset);
				if (recordBaseKind(leaf.type) === RecordTypeKind.Value) occupied.add(leaf.offset + 4);
			}
			return occupied;
		};
		if (literalLength !== undefined) {
			const occupied = storeLeaves();
			const payloadBytes = Math.ceil(literalLength * layout.stride / 8) * 8;
			for (let offset = 0; offset < payloadBytes; offset += 4) if (!occupied.has(offset))
				this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, reservation, RECORD_HEADER_BYTES + offset, zero);
		} else if (layout.stride !== 0) {
			const payloadBytes = this.allocTemp(), offset = this.allocTemp();
			this.emitABC(OpCode.MUL, payloadBytes, length, this.encodeConstOperand(this.program.constIndex(integerConstant(layout.stride))), RK_C);
			this.emitLoadConst(offset, integerConstant(0));
			if (prefix !== undefined) {
				const copiedBytes = this.allocTemp(), word = this.allocTemp();
				this.emitABC(OpCode.MOV, copiedBytes, length, ValueMoveKind.Copy);
				this.emitABC(OpCode.ILT, 0, prefix.length, length);
				const shorter = this.emitJumpPlaceholder();
				this.emitABC(OpCode.MOV, copiedBytes, prefix.length, ValueMoveKind.Copy);
				this.patchJump(shorter, this.code.length);
				this.emitABC(OpCode.MUL, copiedBytes, copiedBytes, this.encodeConstOperand(this.program.constIndex(integerConstant(layout.stride))), RK_C);
				const copy = this.code.length;
				this.emitABC(OpCode.ILT, 0, offset, copiedBytes);
				const copied = this.emitJumpPlaceholder();
				this.emitMemoryLoad(word, MemoryAccessKind.U32LE, undefined, this.managedAddress(prefix.data, offset), RECORD_HEADER_BYTES);
				this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, this.managedAddress(reservation, offset), RECORD_HEADER_BYTES, word);
				this.emitABC(OpCode.ADD, offset, offset, this.encodeConstOperand(this.program.constIndex(integerConstant(4))), RK_C);
				this.emitAsBx(OpCode.JMP, 0, copy - (this.code.length + 1));
				this.patchJump(copied, this.code.length);
			}
			if (!fill) {
				this.emitABC(OpCode.ADD, payloadBytes, payloadBytes, this.encodeConstOperand(this.program.constIndex(integerConstant(7))), RK_C);
				this.emitABC(OpCode.BAND, payloadBytes, payloadBytes, this.encodeConstOperand(this.program.constIndex(integerConstant(-8))), RK_C);
			}
			const loop = this.code.length;
			this.emitABC(OpCode.ILT, 0, offset, payloadBytes);
			const complete = this.emitJumpPlaceholder();
			if (fill) {
				const occupied = storeLeaves(offset);
				for (let padding = 0; padding < layout.stride; padding += 4) if (!occupied.has(padding))
					this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, this.managedAddress(reservation, offset), RECORD_HEADER_BYTES + padding, zero);
			} else this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, this.managedAddress(reservation, offset), RECORD_HEADER_BYTES, zero);
			this.emitABC(OpCode.ADD, offset, offset, this.encodeConstOperand(this.program.constIndex(integerConstant(fill ? layout.stride : 4))), RK_C);
			this.emitAsBx(OpCode.JMP, 0, loop - (this.code.length + 1));
			this.patchJump(complete, this.code.length);
			if (fill && layout.stride % 8 !== 0) {
				const padding = this.allocTemp();
				this.emitABC(OpCode.BAND, padding, payloadBytes, this.encodeConstOperand(this.program.constIndex(integerConstant(7))), RK_C);
				this.emitABC(OpCode.IEQ, 1, padding, zero);
				const aligned = this.emitJumpPlaceholder();
				this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, this.managedAddress(reservation, payloadBytes), RECORD_HEADER_BYTES, zero);
				this.patchJump(aligned, this.code.length);
			}
		}
		const publication = this.allocTempBlock(5);
		this.emitABC(OpCode.MOV, publication + 1, reservation, ValueMoveKind.Copy);
		this.emitABC(OpCode.MOV, publication + 2, descriptor, ValueMoveKind.Copy);
		this.emitABC(OpCode.MOV, publication + 3, length, ValueMoveKind.Copy);
		this.emitABC(OpCode.MOV, publication + 4, reservation + 1, ValueMoveKind.Copy);
		this.emitManagedFirmwareCall(STOCK_MANAGED_PUBLISH, publication, 4, 1, ValueTag.Array);
		return publication;
	}

	private emitBufferLengthCheck(length: number): void {
		this.emitABC(OpCode.LTU, 1, length, this.encodeConstOperand(this.program.constIndex(integerConstant(0x80000000))), RK_C);
		const valid = this.emitJumpPlaceholder();
		this.emitManagedFault(9);
		this.patchJump(valid, this.code.length);
	}

	private compileBufferResize(expression: LuaCallExpression, target: number, resultCount: number): void {
		const mark = this.tempTop, records = this.program.records;
		const ownerType = records.expression(this.moduleId, expression.arguments[0]), dataType = records.bufferArrayType(ownerType)!;
		const element = records.layout(dataType).elementType!;
		const owner = this.allocTemp(), length = this.allocTemp(), data = this.allocTemp(), oldLength = this.allocTemp();
		this.compileExpressionInto(expression.arguments[0], owner, 1);
		this.compileExpressionInto(expression.arguments[1], length, 1);
		const fill = expression.arguments[2], leaves: { offset: number; type: ProgramTypeReference; register: number }[] = [];
		if (fill !== undefined) {
			if (recordBaseKind(element) === RecordTypeKind.Struct) leaves.push(...this.recordInitializer(element, fill));
			else {
				const register = this.allocTemp();
				this.compileExpressionInto(fill, register, 1);
				leaves.push({ offset: 0, type: element, register });
			}
		}
		this.emitBufferLengthCheck(length);
		const count = this.allocTemp();
		this.emitABC(OpCode.MOV, count, length, ValueMoveKind.Payload);
		// Evaluate every argument before reading the current data: an argument
		// may itself resize this owner. The retained owner is an ordinary root.
		this.emitManagedLoad(data, owner, RECORD_HEADER_BYTES, dataType);
		this.emitMemoryLoad(oldLength, MemoryAccessKind.U32LE, undefined, data, 12);
		if (fill === undefined && !records.defaultable(element)) {
			this.emitABC(OpCode.ILE, 1, count, oldLength);
			const valid = this.emitJumpPlaceholder();
			this.emitInvalidArgument();
			this.patchJump(valid, this.code.length);
		}
		const replacement = this.emitArrayAllocation(dataType, count, leaves, undefined, fill !== undefined, { data, length: oldLength });
		this.emitManagedStore(owner, RECORD_HEADER_BYTES, dataType, replacement, true);
		this.emitManagedStore(owner, RECORD_HEADER_BYTES + 4, { kind: RecordTypeKind.U32, name: '' }, length, false);
		this.tempTop = mark;
		if (resultCount !== 0) this.emitLoadNil(target, resultCount);
	}

	private emitRecordAllocation(type: ProgramTypeReference,
		values: readonly { offset: number; type: ProgramTypeReference; register: number }[], length = 0): number {
		const layout = this.program.records.layout(type);
		// Reserve the complete physical caller/callee extent before the private
		// allocation. All RHS references remain ordinary rooted values below A.
		this.reserveWindow = true;
		const descriptor = this.allocTemp();
		this.emitABx(OpCode.LOADK, descriptor, this.program.recordTypeConstant(type));
		const reservation = this.allocTempBlock(3);
		this.emitABC(OpCode.MOV, reservation + 1, descriptor, ValueMoveKind.Copy);
		this.emitLoadConst(reservation + 2, integerConstant(length));
		this.emitManagedFirmwareCall(STOCK_MANAGED_RESERVE, reservation, 2, 2);
		const occupied = new Set<number>();
		for (const leaf of values) {
			this.emitManagedStore(reservation, RECORD_HEADER_BYTES + leaf.offset, leaf.type, leaf.register, false);
			occupied.add(leaf.offset);
			if (recordBaseKind(leaf.type) === RecordTypeKind.Value) occupied.add(leaf.offset + 4);
		}
		const zero = this.allocTemp();
		this.emitLoadConst(zero, integerConstant(0));
		for (let offset = 0; offset < layout.bodyBytes - RECORD_HEADER_BYTES; offset += 4)
			if (!occupied.has(offset)) this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, reservation, RECORD_HEADER_BYTES + offset, zero);
		const publication = this.allocTempBlock(5);
		this.emitABC(OpCode.MOV, publication + 1, reservation, ValueMoveKind.Copy);
		this.emitABC(OpCode.MOV, publication + 2, descriptor, ValueMoveKind.Copy);
		this.emitLoadConst(publication + 3, integerConstant(length));
		this.emitABC(OpCode.MOV, publication + 4, reservation + 1, ValueMoveKind.Copy);
		this.emitManagedFirmwareCall(STOCK_MANAGED_PUBLISH, publication, 4, 1, layout.descriptorKind === 3 ? ValueTag.Closure : ValueTag.Record);
		return publication;
	}

	private compileManagedCall(expression: LuaCallExpression, target: number, resultCount: number): boolean {
		if (!this.program.records.active(this.moduleId)) return false;
		const scalar = this.program.records.scalarIntrinsic(this.moduleId, expression);
		if (scalar !== undefined) { this.compileScalarCall(expression, scalar, target, resultCount); return true; }
		const array = this.program.records.arrayConstructorType(this.moduleId, expression);
		if (array !== undefined) { this.compileArrayConstructor(expression, array, target, resultCount); return true; }
		const buffer = this.program.records.bufferConstructorType(this.moduleId, expression);
		if (buffer !== undefined) {
			this.compileArrayConstructor(expression, this.program.records.bufferArrayType(buffer)!, target, resultCount, buffer);
			return true;
		}
		if (this.program.records.isBufferResize(this.moduleId, expression)) {
			this.compileBufferResize(expression, target, resultCount);
			return true;
		}
		const type = this.program.records.constructorType(this.moduleId, expression);
		if (type !== undefined) {
			const mark = this.tempTop;
			const values = this.recordInitializer(type, expression);
			if (recordBaseKind(type) === RecordTypeKind.Struct) { this.inlineManagedValues.set(target, values); return true; }
			const publication = this.emitRecordAllocation(type, values);
			this.emitABC(OpCode.MOV, target, publication, ValueMoveKind.Copy);
			this.tempTop = mark;
			for (let index = 1; index < resultCount; ++index) this.emitLoadNil(target + index, 1);
			return true;
		}
		const intrinsic = this.program.records.intrinsicName(this.moduleId, expression);
		if (intrinsic !== 'word' && intrinsic !== 'addr') return false;
		this.compileExpressionInto(expression.arguments[0], target, 1);
		this.emitSourceType(target, target, { kind: intrinsic === 'word' ? RecordTypeKind.Word : RecordTypeKind.Addr, name: '' });
		return true;
	}

	private rejectRecordIndex(expression: LuaExpression): void {
		if (this.program.records.active(this.moduleId) && expression.kind === LuaSyntaxKind.IndexExpression) {
			const type = this.program.records.expression(this.moduleId, expression.base);
			if (recordBaseKind(type) === RecordTypeKind.Record || recordBaseKind(type) === RecordTypeKind.Struct)
				throw new Error('Managed record fields require a declared field name.');
		}
	}

	/** Retain the actual owner across RHS calls; an interior address is never a root. */
	private resolveManagedStorage(expression: LuaExpression): { ownerReg: number; offsetReg?: number; byteOffset: number; type: ProgramTypeReference } | undefined {
		if (!this.program.records.active(this.moduleId)) return undefined;
		if (expression.kind === LuaSyntaxKind.IndexExpression) {
			const base = this.program.records.expression(this.moduleId, expression.base);
			if (recordBaseKind(base) !== RecordTypeKind.Array) return undefined;
			const layout = this.program.records.layout(base), ownerReg = this.allocTemp(), index = this.allocTemp(), length = this.allocTemp();
			this.compileExpressionInto(expression.base, ownerReg, 1);
			this.compileExpressionInto(expression.index, index, 1);
			this.emitMemoryLoad(length, MemoryAccessKind.U32LE, undefined, ownerReg, 12);
			const offsetReg = this.allocTemp();
			this.emitABC(OpCode.SUB, offsetReg, index, this.encodeConstOperand(this.program.constIndex(integerConstant(1))), RK_C);
			// Unsigned (index - 1) < length rejects zero, negatives and the upper bound.
			this.emitABC(OpCode.LTU, 1, offsetReg, length);
			const valid = this.emitJumpPlaceholder();
			this.emitInvalidArgument();
			this.patchJump(valid, this.code.length);
			this.emitABC(OpCode.MUL, offsetReg, offsetReg, this.encodeConstOperand(this.program.constIndex(integerConstant(layout.stride))), RK_C);
			return { ownerReg, offsetReg, byteOffset: RECORD_HEADER_BYTES, type: layout.elementType! };
		}
		if (expression.kind !== LuaSyntaxKind.MemberExpression) return undefined;
		const baseType = this.program.records.expression(this.moduleId, expression.base), kind = recordBaseKind(baseType);
		if (kind !== RecordTypeKind.Record && kind !== RecordTypeKind.Struct && kind !== RecordTypeKind.Array) return undefined;
		if (baseType.kind & RECORD_NULLABLE) throw new Error('Unbox a nullable reference before accessing managed storage.');
		if (kind === RecordTypeKind.Array) {
			const ownerReg = this.allocTemp();
			this.compileExpressionInto(expression.base, ownerReg, 1);
			return { ownerReg, byteOffset: 12, type: { kind: RecordTypeKind.I32, name: '' } };
		}
		const field = this.program.records.layout(baseType).fields.find(field => field.name === expression.member.name)!;
		if (kind === RecordTypeKind.Struct) {
			const base = this.resolveManagedStorage(expression.base);
			if (base === undefined) throw new Error('Inline managed structs are accessed through their containing managed object.');
			return { ...base, byteOffset: base.byteOffset + field.offset, type: field.type };
		}
		const ownerReg = this.allocTemp();
		this.compileExpressionInto(expression.base, ownerReg, 1);
		return { ownerReg, byteOffset: RECORD_HEADER_BYTES + field.offset, type: field.type };
	}
	private managedAddress(owner: number, offset?: number): number {
		if (offset === undefined) return owner;
		const address = this.allocTemp();
		this.emitABC(OpCode.ADD, address, owner, offset);
		return address;
	}
	private emitInvalidArgument(): void {
		this.emitManagedFault(10);
	}
	private emitManagedFault(code: number): void {
		const fault = this.allocTempBlock(2);
		this.emitLoadConst(fault, integerConstant(0x10024));
		this.emitLoadConst(fault + 1, integerConstant(code));
		this.emitABC(OpCode.SVC, fault, 2, 0);
		this.code[this.code.length - 1].inlineSupervisorWindow = true;
	}
	private emitCallableUnbox(target: number, source: number, type: ProgramTypeReference): void {
		const payload = this.allocTemp(), tag = this.allocTemp(), handle = this.allocTemp(), prototype = this.allocTemp();
		this.emitABC(OpCode.MOV, payload, source, ValueMoveKind.Payload);
		this.emitABC(OpCode.MOV, tag, source, ValueMoveKind.Tag);
		const done: number[] = [];
		if (type.kind & RECORD_NULLABLE) {
			this.emitABC(OpCode.IEQ, 0, tag, this.encodeConstOperand(this.program.constIndex(integerConstant(ValueTag.Nil))), RK_C);
			const nonnil = this.emitJumpPlaceholder();
			this.emitLoadConst(handle, integerConstant(0)); done.push(this.emitJumpPlaceholder());
			this.patchJump(nonnil, this.code.length);
		}
		this.emitABC(OpCode.IEQ, 0, tag, this.encodeConstOperand(this.program.constIndex(integerConstant(ValueTag.CodeFunction))), RK_C);
		const closure = this.emitJumpPlaceholder();
		this.emitABC(OpCode.BOR, handle, payload, this.encodeConstOperand(this.program.constIndex(integerConstant(1))), RK_C);
		this.emitMetadataAddress(prototype, payload);
		const check = this.emitJumpPlaceholder();
		this.patchJump(closure, this.code.length);
		this.emitABC(OpCode.IEQ, 1, tag, this.encodeConstOperand(this.program.constIndex(integerConstant(ValueTag.Closure))), RK_C);
		const valid = this.emitJumpPlaceholder(); this.emitInvalidArgument(); this.patchJump(valid, this.code.length);
		this.emitABC(OpCode.MOV, handle, payload, ValueMoveKind.Copy);
		this.emitMemoryLoad(prototype, MemoryAccessKind.U32LE, undefined, payload, 16);
		this.patchJump(check, this.code.length);
		this.emitSourceType(handle, handle, { kind: RecordTypeKind.Fn, name: type.name });
		const actual = this.allocTemp(), expected = this.allocTemp(), owner = this.allocTemp();
		this.emitMemoryLoad(actual, MemoryAccessKind.U32LE, undefined, prototype, 32);
		this.emitABC(OpCode.BAND, owner, prototype, this.encodeConstOperand(this.program.constIndex(integerConstant(0xc0000000))), RK_C);
		this.emitABC(OpCode.BOR, actual, actual, owner);
		this.emitABx(OpCode.LOADK, expected, this.program.signatureConstant(type.name));
		const call = this.allocTempBlock(3);
		this.emitABC(OpCode.MOV, call + 1, actual, ValueMoveKind.Payload);
		this.emitABC(OpCode.MOV, call + 2, expected, ValueMoveKind.Payload);
		this.emitManagedFirmwareCall(STOCK_FUNCTION_CONTRACT_ACCEPTS, call, 2, 1);
		this.emitABC(OpCode.IEQ, 1, call, this.encodeConstOperand(this.program.constIndex(integerConstant(1))), RK_C);
		const accepted = this.emitJumpPlaceholder(); this.emitInvalidArgument(); this.patchJump(accepted, this.code.length);
		for (const jump of done) this.patchJump(jump, this.code.length);
		this.emitSourceType(target, handle, type);
	}

	private emitManagedUnbox(target: number, source: number, type: ProgramTypeReference): void {
		const kind = recordBaseKind(type);
		if (kind === RecordTypeKind.Fn) { this.emitCallableUnbox(target, source, type); return; }
		if (kind === RecordTypeKind.Value || kind === RecordTypeKind.Struct) throw new Error(`Cannot unbox to '${recordTypeName(type)}'.`);
		const payload = this.allocTemp(), tag = this.allocTemp();
		this.emitABC(OpCode.MOV, payload, source, ValueMoveKind.Payload);
		this.emitABC(OpCode.MOV, tag, source, ValueMoveKind.Tag);
		const good: number[] = [], bad: number[] = [];
		if (type.kind & RECORD_NULLABLE) {
			this.emitABC(OpCode.IEQ, 0, tag, this.encodeConstOperand(this.program.constIndex(integerConstant(ValueTag.Nil))), RK_C);
			const nonNil = this.emitJumpPlaceholder();
			this.emitLoadConst(payload, integerConstant(0));
			good.push(this.emitJumpPlaceholder());
			this.patchJump(nonNil, this.code.length);
		}
		const expected = kind === RecordTypeKind.I32 ? ValueTag.Integer : kind === RecordTypeKind.F32 ? ValueTag.Float
			: kind === RecordTypeKind.Bool ? ValueTag.False : kind === RecordTypeKind.Nil ? ValueTag.Nil : recordReferenceTag(type);
		if (kind === RecordTypeKind.Bool) {
			this.emitABC(OpCode.IEQ, 1, tag, this.encodeConstOperand(this.program.constIndex(integerConstant(ValueTag.True))), RK_C);
			good.push(this.emitJumpPlaceholder());
		}
		this.emitABC(OpCode.IEQ, 0, tag, this.encodeConstOperand(this.program.constIndex(integerConstant(expected))), RK_C);
		bad.push(this.emitJumpPlaceholder());
		if (kind === RecordTypeKind.Record || kind === RecordTypeKind.Array) {
			const actual = this.allocTemp(), wanted = this.allocTemp();
			this.emitMemoryLoad(actual, MemoryAccessKind.U32LE, undefined, payload, 8);
			this.emitABx(OpCode.LOADK, wanted, this.program.recordTypeConstant(type));
			this.emitABC(OpCode.IEQ, 0, actual, wanted);
			bad.push(this.emitJumpPlaceholder());
		}
		good.push(this.emitJumpPlaceholder());
		for (const jump of bad) this.patchJump(jump, this.code.length);
		this.emitInvalidArgument();
		for (const jump of good) this.patchJump(jump, this.code.length);
		if (kind === RecordTypeKind.Nil) this.emitLoadNil(target, 1);
		else if (kind === RecordTypeKind.Bool) this.emitABC(ValueOperation.FromWords, target, payload, tag);
		else this.emitABC(ValueOperation.FromPayload, target, payload, expected);
		this.code[this.code.length - 1].valueResultType = this.managedValueType(type);
	}
	private compileMemberExpression(expression: LuaMemberExpression, target: number): void {
		const record = this.resolveManagedStorage(expression);
		if (record !== undefined) {
			this.emitManagedLoad(target, record.ownerReg, record.byteOffset, record.type, record.offsetReg);
			return;
		}
		const cop0Register = this.resolveCop0Register(expression as LuaMemberExpression);
		if (cop0Register) {
			this.emitABC(OpCode.MFC0, target, cop0Register, 0);
			return;
		}
		const constExport = this.resolveModuleExportConstValue(expression as LuaMemberExpression);
		if (constExport) {
			this.emitLoadConstExportValue(target, constExport.value);
			return;
		}
		const binding = this.resolveStaticModuleBinding(expression, true);
		if (binding) {
			const symbol = this.resolveStaticFunctionExportCallTarget(binding);
			if (symbol) {
				this.failStaticFunctionExportRuntimeValue(`${binding.modulePath}:${binding.exportPathKey}`);
			}
		}
		const structAddress = this.resolveStructScalarAddress(expression as LuaMemberExpression);
		if (structAddress) {
			this.emitStructScalarLoad(target, structAddress);
			return;
		}
		const baseReg = this.allocTemp();
		this.compileExpressionInto(expression.base, baseReg, 1);
		const key = this.program.constIndex(expression.member.name);
		this.emitTableGetConst(target, baseReg, key);
	}
	private resolveCop0Register(expression: LuaMemberExpression): number | undefined {
		if (expression.base.kind !== LuaSyntaxKind.IdentifierExpression) {
			return undefined;
		}
		const reference = getResolvedIdentifierReference(this.semantics, expression.base as LuaIdentifierExpression);
		if (reference.kind !== 'reserved_intrinsic' || reference.ref.name !== 'cop0') {
			return undefined;
		}
		switch (expression.member.name) {
			case 'backing': return COP0_BACKING;
			case 'capacity': return COP0_CAPACITY;
			case 'ebasis': return COP0_EBASIS;
			case 'ebacking': return COP0_EBACKING;
			case 'ecapacity': return COP0_ECAPACITY;
			case 'xbacking': return COP0_XBACKING;
			case 'xcapacity': return COP0_XCAPACITY;
			case 'bad_address': return COP0_BAD_ADDRESS;
			case 'status': return COP0_STATUS;
			case 'cause': return COP0_CAUSE;
			case 'epc': return COP0_EPC;
			case 'svc_operands': return COP0_SVC_OPERANDS;
			case 'edomain': return COP0_EDOMAIN;
			case 'event_cycles': return COP0_EVENT_CYCLES;
			case 'ram_end': return COP0_RAM_END;
			case 'system_vector': return COP0_SYSTEM_VECTOR;
			case 'irq_vector': return COP0_IRQ_VECTOR;
			case 'string_index_table': return COP0_STRING_INDEX_TABLE;
			default: throw new Error(`Unknown cop0 register '${expression.member.name}'.`);
		}
	}

	private compileIndexExpression(expression: LuaIndexExpression, target: number): void {
		const managed = this.resolveManagedStorage(expression);
		if (managed !== undefined) {
			this.emitManagedLoad(target, managed.ownerReg, managed.byteOffset, managed.type, managed.offsetReg);
			return;
		}
		this.rejectRecordIndex(expression);
		const constExport = this.resolveModuleExportConstValue(expression as LuaIndexExpression);
		if (constExport) {
			this.emitLoadConstExportValue(target, constExport.value);
			return;
		}
		const binding = this.resolveStaticModuleBinding(expression, true);
		if (binding) {
			const symbol = this.resolveStaticFunctionExportCallTarget(binding);
			if (symbol) {
				this.failStaticFunctionExportRuntimeValue(`${binding.modulePath}:${binding.exportPathKey}`);
			}
		}
		const structAddress = this.resolveStructScalarAddress(expression as LuaIndexExpression);
		if (structAddress) {
			this.emitStructScalarLoad(target, structAddress);
			return;
		}
		const targetPreparation = classifyAssignmentTargetPreparation(this.semantics, expression as LuaIndexExpression);
		if (targetPreparation.kind === 'memory') {
			const memoryTarget = this.compileMemoryTarget(targetPreparation);
			this.emitMemoryLoad(target, memoryTarget.accessKind, memoryTarget.addrConst, memoryTarget.addrReg, memoryTarget.addrOffsetBytes);
			return;
		}
		const baseReg = this.allocTemp();
		this.compileExpressionInto(expression.base, baseReg, 1);
		const keyConst = this.getConstIndex(expression.index);
		if (keyConst !== undefined) {
			this.emitTableGetConst(target, baseReg, keyConst);
			return;
		}
		const keyReg = this.allocTemp();
		this.compileExpressionInto(expression.index, keyReg, 1);
		this.emitABC(TableOperation.Get, target, baseReg, keyReg, RK_C);
	}

	// Snapshot each value in source order, then construct the unpublished
	// record. Calls remain in the ordinary path: they can collect or inspect
	// the heap while the constructor is in progress.
	private preparedRecordKeys(expression: LuaTableConstructorExpression): string[] | undefined {
		if (this.program.optLevel !== 3 || !this.reuseScopedRegisters
			|| expression.fields.length < 2 || expression.fields.length > 8) return undefined;
		const keys: string[] = [];
		for (const field of expression.fields) {
			const key = staticLuaTableFieldName(field);
			if (key === null || keys.includes(key)) return undefined;
			const value = field.value;
			const leaf = value.kind === LuaSyntaxKind.MemberExpression ? value.base : value;
			switch (leaf.kind) {
				case LuaSyntaxKind.IdentifierExpression: {
					const reference = getResolvedIdentifierReference(this.semantics, leaf);
					if (reference.kind !== 'lexical' && reference.kind !== 'implicit_self') return undefined;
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

	private emitTableCreation(target: number, base: number, arraySize: number, hashSize: number): void {
		if (this.staticCallTargetScope) {
			throw new Error(`Static function export '${this.protoId}' cannot construct a Table.`);
		}
		const binding = this.program.softwareFunctionTarget(STOCK_TABLE_CONSTRUCTOR);
		if (binding === undefined) throw new Error('Table construction requires a linked BIOS software entry.');
		this.emitLoadConst(base + 1, integerConstant(arraySize));
		this.emitLoadConst(base + 2, integerConstant(hashSize));
		this.emitABC(CallOperation.Call, base, 3, 2);
		const construction = this.code[this.code.length - 1];
		construction.tableConstructor = true;
		construction.softwareResultTag = ValueTag.Table;
		construction.softwareCall = binding;
		if (base !== target) this.emitABC(OpCode.MOV, target, base, ValueMoveKind.Copy);
	}

	private compileTableConstructor(expression: LuaTableConstructorExpression, target: number): void {
		const tempBase = this.tempTop;
		const useTarget = target >= this.localCount && target === tempBase - 1;
		const creation = useTarget ? target : tempBase;
		if (expression.fields.length === 0) {
			this.reserveTempRange(creation, 3);
			const shape = this.program.tableShapes?.fresh.get(expression);
			this.emitTableCreation(target, creation, shape?.array ?? 0, shape?.hash ?? 0);
			this.tempTop = tempBase;
			return;
		}
		const keys = this.preparedRecordKeys(expression);
		if (keys !== undefined) {
			const base = this.allocTempBlock(keys.length);
			const afterValues = this.tempTop;
			for (let i = 0; i < keys.length; i += 1) {
				this.compileExpressionInto(expression.fields[i].value, base + i, 1);
				this.tempTop = afterValues;
			}
			// Construction retires with top at its result. Keep pre-evaluated
			// RHSs below it so an intervening collection can still trace them.
			const call = this.allocTempBlock(3);
			this.emitTableCreation(call, call, 0, keys.length);
			for (let i = 0; i < keys.length; i += 1) {
				this.emitTableSetConst(call, this.program.constIndex(keys[i]), base + i);
				this.code[this.code.length - 1].freshReceiver = 'distinctField';
			}
			this.emitABC(OpCode.MOV, target, call, ValueMoveKind.Copy);
			this.tempTop = tempBase;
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
		if (arrayCount > MAX_EXT_REGISTER_BC || hashCount > MAX_EXT_REGISTER_BC)
			throw new Error(`Table constructor capacity exceeds ${MAX_EXT_REGISTER_BC} slots per storage lane.`);
		this.reserveTempRange(creation, 3);
		// A field expression can read the destination local (also via a
		// capture). Publish the new table only after its last field store.
		const receiver = target < this.localCount ? creation : target;
		this.emitTableCreation(receiver, creation, arrayCount, hashCount);
		const fieldBase = Math.max(tempBase, receiver + 1);
		this.tempTop = fieldBase;
		// Literal operands are immutable; the new table is not. Use the
		// installed image's pool bindings, never ROM addresses as String IDs.
		const keyed = arrayCount === 0;
		const literal = this.program.optLevel === 3 && expression.fields.length >= 8 && (keyed || hashCount === 0)
			? tableLiteralData(expression, keyed, value => this.program.constIndex(value)) : undefined;
		if (literal) {
			const type = wordArrayType(literal.bytes.length / 4);
			const name = `$literal:${this.protoId}:${this.code.length}`;
			const binding = this.program.recordRodata(name, this.moduleId, name, type, literal);
			const address = this.allocTemp(), control = this.allocTemp(), element = this.allocTemp();
			const key = keyed ? this.allocTemp() : control;
			const tag = this.allocTemp();
			this.emitLoadRodataAddress(address, binding, 0);
			if (keyed) this.emitLoadRodataAddress(control, binding, literal.bytes.length);
			else this.emitLoadConst(control, integerConstant(1));
			const loop = this.code.length;
			if (keyed) {
				this.emitMemoryLoad(key, MemoryAccessKind.U32LE, undefined, address, 0);
				this.emitABC(OpCode.LOADKR, key, key, 0);
				this.emitABC(ValueOperation.FromPayload, key, key, ValueTag.String);
			}
			this.emitMemoryLoad(element, MemoryAccessKind.U32LE, undefined, address, keyed ? 4 : 0);
			this.emitABC(OpCode.LOADKR, element, element, 0);
			this.emitMemoryLoad(tag, MemoryAccessKind.U32LE, undefined, address, literal.stride - 4);
			this.emitABC(ValueOperation.FromWords, element, element, tag);
			this.emitABC(TableOperation.Set, receiver, key, element, RK_B | RK_C);
			this.code[this.code.length - 1].scalarLiteralList = literal.scalarList;
			if (!keyed) this.code[this.code.length - 1].literalArrayCapacity = arrayCount;
			this.code[this.code.length - 1].literalKeyLane = keyed ? 'string' : literal.denseList ? 'denseSequence' : 'sequence';
			this.code[this.code.length - 1].freshReceiver = true;
			this.emitABC(OpCode.ADD, address, address, this.encodeConstOperand(this.program.constIndex(integerConstant(literal.stride))), RK_B | RK_C);
			if (keyed) this.emitABC(OpCode.LTU, 1, address, control, RK_B | RK_C);
			else {
				this.emitABC(OpCode.ADD, control, control, this.encodeConstOperand(this.program.constIndex(integerConstant(1))), RK_B | RK_C);
				this.emitABC(OpCode.LEU, 1, control, this.encodeConstOperand(this.program.constIndex(integerConstant(arrayCount))), RK_B | RK_C);
			}
			this.emitAsBx(OpCode.JMP, 0, loop - (this.code.length + 1));
			if (!keyed) {
				// Literal list initialization has no authored calls or aliases.
				// Its length frontier is known even when false or nil occurs;
				// publish it once after the payload and tag planes are filled.
				this.emitABC(OpCode.MOV, address, receiver, ValueMoveKind.Payload);
				this.emitLoadConst(control, integerConstant(literal.prefix));
				this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, address, StockTableField.LengthHint, control);
			}
			if (receiver !== target) this.emitABC(OpCode.MOV, target, receiver, ValueMoveKind.Copy);
			this.tempTop = tempBase;
			return;
		}
		let arrayIndex = 1;
		for (let i = 0; i < expression.fields.length; i += 1) {
			const field = expression.fields[i];
			if (field.kind === LuaTableFieldKind.Array) {
				const valueReg = this.allocTemp();
				this.compileExpressionInto(field.value, valueReg, 1);
				if (arrayIndex <= MAX_SPECIALIZED_TABLE_OPERAND) {
					this.emitABC(TableOperation.SetInteger, receiver, arrayIndex, valueReg, RK_C);
				} else {
					const keyConst = this.program.constIndex(integerConstant(arrayIndex));
					this.emitTableSetConst(receiver, keyConst, valueReg);
				}
				this.code[this.code.length - 1].freshReceiver = true;
				// A pure list cannot rehash its unpublished receiver between fields.
				if (hashCount === 0) this.code[this.code.length - 1].literalArrayCapacity = arrayCount;
				arrayIndex += 1;
				this.tempTop = fieldBase;
				continue;
			}
			const valueIsFunction = field.value.kind === LuaSyntaxKind.FunctionExpression;
			if (field.kind === LuaTableFieldKind.IdentifierKey) {
				const valueReg = this.allocTemp();
				this.compileExpressionInto(
					field.value,
					valueReg,
					1,
					null,
					valueIsFunction ? field.name : null,
				);
				const keyConst = this.program.constIndex(field.name);
				this.emitTableSetConst(receiver, keyConst, valueReg);
				this.code[this.code.length - 1].freshReceiver = true;
				this.tempTop = fieldBase;
				continue;
			}
			const keyConst = this.getConstIndex(field.key);
			if (keyConst !== undefined) {
				const valueReg = this.allocTemp();
				let functionDisplayName: string | null = null;
				if (valueIsFunction) {
					const keyName = stringLiteralValue(field.key);
					if (keyName !== undefined) {
						functionDisplayName = keyName;
					}
				}
				this.compileExpressionInto(
					field.value,
					valueReg,
					1,
					null,
					functionDisplayName,
				);
				this.emitTableSetConst(receiver, keyConst, valueReg);
				this.code[this.code.length - 1].freshReceiver = true;
				this.tempTop = fieldBase;
				continue;
			}
			const keyReg = this.allocTemp();
			this.compileExpressionInto(field.key, keyReg, 1);
			const valueReg = this.allocTemp();
			this.compileExpressionInto(field.value, valueReg, 1);
			this.emitABC(TableOperation.Set, receiver, keyReg, valueReg, RK_B | RK_C);
			this.code[this.code.length - 1].freshReceiver = true;
			this.tempTop = fieldBase;
		}
		if (receiver !== target) this.emitABC(OpCode.MOV, target, receiver, ValueMoveKind.Copy);
		this.tempTop = tempBase;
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
			const reference = getResolvedIdentifierReference(this.semantics, expression);
			if (reference.kind !== 'lexical') return false;
			const writes = this.semantics.declarationValuesByDeclaration.get(reference.decl.id);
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
				return true;
			default:
				return false;
		}
	}

	private compileDisplacedAddress(expression: LuaExpression): { baseReg: number; byteOffset: number } | null {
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
		const baseReg = this.allocTemp();
		this.compileExpressionInto(base, baseReg, 1);
		const bytes = offset.value.word | 0;
		return { baseReg, byteOffset: operator === LuaBinaryOperator.Subtract ? -bytes : bytes };
	}

	private compileMemoryTarget(target: Extract<ReturnType<typeof classifyAssignmentTargetPreparation>, { kind: 'memory' }>): Extract<AssignmentTarget, { kind: 'memory' }> {
		const addrConst = this.getNumericConstIndex(target.index);
		if (addrConst !== undefined) {
			return { kind: 'memory', accessKind: target.accessKind, addrConst };
		}
		const displaced = this.compileDisplacedAddress(target.index);
		if (displaced !== null) {
			return {
				kind: 'memory',
				accessKind: target.accessKind,
				addrReg: displaced.baseReg,
				addrOffsetBytes: displaced.byteOffset,
			};
		}
		const addrReg = this.allocTemp();
		this.compileExpressionInto(target.index, addrReg, 1);
		return { kind: 'memory', accessKind: target.accessKind, addrReg };
	}

	private compileStructIndexAddress(base: StructAddress, indexExpression: LuaExpression): StructAddress {
		let elementType: StructResolvedType;
		if (base.type.dimensions.length > 0) {
			elementType = indexedStructType(base.type);
		} else {
			if (!base.pointerIndex) {
				throw new Error(`Type '${base.type.name}' is not an array.`);
			}
			elementType = base.type;
		}
		const stride = elementType.size;
		const staticIndex = this.evaluateCompileTimeNumber(indexExpression);
		if (staticIndex !== undefined) {
			if (!Number.isInteger(staticIndex)) {
				throw new Error('Struct array index must be an integer when used as a compile-time offset.');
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
		this.compileExpressionInto(indexValue, indexReg, 1);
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
				const reference = getResolvedIdentifierReference(this.semantics, expression as LuaIdentifierExpression);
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
						this.emitReferenceLoad(reference, baseReg);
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
				return this.resolveStructFieldAddress(base, member.member.name);
			}
			case LuaSyntaxKind.IndexExpression: {
				const index = expression as LuaIndexExpression;
				const base = this.resolveStructAddress(index.base);
				if (!base) {
					return;
				}
				return this.compileStructIndexAddress(base, index.index);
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
			const reference = getResolvedIdentifierReference(this.semantics, expression as LuaIdentifierExpression);
			const binding = this.resolveReferenceBssBinding(reference)
				?? this.resolveReferenceDataBinding(reference)
				?? this.resolveReferenceRodataBinding(reference);
			if (!binding || binding.type.dimensions.length === 0) {
				return undefined;
			}
			return binding.type.dimensions[0];
		}
		const exported = this.resolveModuleExportConstValue(expression);
		if (!exported) {
			return undefined;
		}
		const value = exported.value;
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
			throw new Error(`Struct expression '${address.type.name}' is an address range; use '&' to pass its address or select a scalar field.`);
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
		this.emitABC(ValueOperation.FromPayload, target, target, ValueTag.String);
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

	private emitOffsetAddress(baseReg: number, byteOffset: number): number {
		if (byteOffset === 0) {
			return baseReg;
		}
		const addrReg = this.allocTemp();
		const offsetOperand = this.encodeConstOperand(this.program.constIndex(integerConstant(byteOffset)));
		this.emitABC(OpCode.ADD, addrReg, baseReg, offsetOperand, RK_C);
		return addrReg;
	}

	private emitMemoryLoad(target: number, accessKind: SourceMemoryAccessKind, addrConst: number | undefined, addrReg: number | undefined, addrOffsetBytes: number | undefined): void {
		if (accessKind === 'value') {
			if (this.program.programDomain !== 'system') throw new Error('A typed Value view is only available to System ROM code.');
			let base = addrReg;
			if (addrConst !== undefined) {
				base = this.allocTemp();
				this.emitABx(OpCode.LOADK, base, addrConst);
			}
			this.emitABC(MemoryOperation.ReadPair, target, this.emitOffsetAddress(base!, addrOffsetBytes ?? 0), 0);
			return;
		}
		const byteOffset = addrOffsetBytes ?? 0;
		if (accessKind === 'binary64') {
			const binding = this.program.softwareFunctionTarget(STOCK_FLOAT_DECODE);
			if (binding === undefined) throw new Error('Binary64 reads require the linked BIOS number decoder.');
			const mark = this.tempTop;
			let base = addrReg;
			if (addrConst !== undefined) {
				base = this.allocTemp();
				this.emitABx(OpCode.LOADK, base, addrConst);
			}
			const call = this.allocTempBlock(4);
			// The bus reads the little-endian words in address order.
			this.emitMemoryLoad(call + 2, MemoryAccessKind.U32LE, undefined, base, byteOffset);
			this.emitMemoryLoad(call + 1, MemoryAccessKind.U32LE, undefined, base, byteOffset + 4);
			this.emitLoadConst(call + 3, integerConstant(8));
			this.emitABC(CallOperation.Call, call, encodeFixedValueCount(3), encodeFixedValueCount(1));
			this.code[this.code.length - 1].softwareCall = binding;
			this.code[this.code.length - 1].softwareResultTag = ValueTag.Float;
			if (target !== call) this.emitABC(OpCode.MOV, target, call, ValueMoveKind.Copy);
			this.tempTop = mark;
			return;
		}
		// A typed binary32 load reads the bus word. Its interpretation belongs
		// to the source-level value, not to a memory access mode.
		const kind = accessKind === 'binary32' ? MemoryAccessKind.U32LE : accessKind;
		if (addrReg !== undefined && this.canUseDisplacedMemoryOpcode(byteOffset)) {
			this.emitABCd(OpCode.LOAD_MEM_D, target, addrReg, kind, byteOffset >> 2);
		} else if (addrConst !== undefined) {
			this.emitABC(OpCode.LOAD_MEM, target, this.encodeConstOperand(addrConst), kind, RK_B);
		} else {
			this.emitABC(OpCode.LOAD_MEM, target, this.emitOffsetAddress(addrReg!, byteOffset), kind, 0);
		}
		if (accessKind === 'binary32')
			this.emitABC(OpCode.MOV, target, target, ValueMoveKind.FloatFromBits);
	}

	private emitMemoryStore(accessKind: SourceMemoryAccessKind, addrConst: number | undefined, addrReg: number | undefined, addrOffsetBytes: number | undefined, valueReg: number): void {
		if (accessKind === 'value')
			throw new Error('A typed Value view is read-only; store explicit words through a pair view.');
		const byteOffset = addrOffsetBytes ?? 0;
		if (accessKind === 'binary64') {
			const binding = this.program.softwareFunctionTarget(STOCK_BINARY64_ENCODE);
			if (binding === undefined) throw new Error('Binary64 writes require the linked BIOS number encoder.');
			const mark = this.tempTop;
			let base = addrReg;
			if (addrConst !== undefined) {
				base = this.allocTemp();
				this.emitABx(OpCode.LOADK, base, addrConst);
			}
			const call = this.allocTempBlock(3);
			this.emitABC(OpCode.MOV, call + 1, valueReg, ValueMoveKind.Payload);
			this.emitABC(OpCode.MOV, call + 2, valueReg, ValueMoveKind.Tag);
			this.emitABC(CallOperation.Call, call, encodeFixedValueCount(2), encodeFixedValueCount(2));
			this.code[this.code.length - 1].softwareCall = binding;
			this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, base, byteOffset, call);
			this.emitMemoryStore(MemoryAccessKind.U32LE, undefined, base, byteOffset + 4, call + 1);
			this.tempTop = mark;
			return;
		}
		const kind = accessKind === 'binary32' ? MemoryAccessKind.U32LE : accessKind;
		if (addrReg !== undefined && this.canUseDisplacedMemoryOpcode(byteOffset)) {
			this.emitABCd(OpCode.STORE_MEM_D, valueReg, addrReg, kind, byteOffset >> 2);
		} else if (addrConst !== undefined) {
			this.emitABC(OpCode.STORE_MEM, valueReg, this.encodeConstOperand(addrConst), kind, RK_B);
		} else {
			this.emitABC(OpCode.STORE_MEM, valueReg, this.emitOffsetAddress(addrReg!, byteOffset), kind, 0);
		}
		if (accessKind === 'binary32') this.code[this.code.length - 1].binary32Store = true;
	}

	private compileStringIdUnaryExpression(expression: LuaUnaryExpression, target: number, resultCount: number): void {
		const structAddress = this.resolveStructAddress(expression.operand);
		if (structAddress) {
			this.emitStructAddressValue(structAddress, target, resultCount);
			return;
		}
		const valueKind = this.flowAnalysis!.evaluateExpressionValueKind(expression.operand, this.currentFlowState);
		switch (valueKind) {
			case 'string':
			case 'string_id':
			case 'unknown':
				break;
			default:
				throw new LuaSyntaxError(
					`& expects a string value (got: ${valueKind}).`,
					this.semantics.locations.range(expression.operand.span).path,
					this.semantics.locations.range(expression.operand.span).start.line,
					this.semantics.locations.range(expression.operand.span).start.column,
				);
		}
		const tempBase = this.tempTop;
		const valueTarget = resultCount > 0 ? target : this.allocTemp();
		this.compileExpressionInto(expression.operand, valueTarget, 1);
		if (resultCount > 1) {
			this.emitLoadNil(target + 1, resultCount - 1);
		}
		if (resultCount === 0) {
			this.tempTop = tempBase;
		}
	}

	private compileRKOperand(expression: LuaExpression): number {
		const constIndex = this.getConstIndex(expression);
		if (constIndex !== undefined) {
			return this.encodeConstOperand(constIndex);
		}
		const reg = this.allocTemp();
		this.compileExpressionInto(expression, reg, 1);
		return reg;
	}

	private compileUnaryExpression(expression: LuaUnaryExpression, target: number, resultCount: number): void {
		const compileTimeValue = evaluateStaticNumeric(this, undefined, expression);
		if (compileTimeValue?.kind === 'link_value') {
			this.emitLoadConstExportValue(target, compileTimeValue);
			if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
			return;
		}
		if (expression.operator === LuaUnaryOperator.Length) {
			if (this.program.records.active(this.moduleId)
				&& recordBaseKind(this.program.records.expression(this.moduleId, expression.operand)) === RecordTypeKind.Array) {
				const owner = this.allocTemp();
				this.compileExpressionInto(expression.operand, owner, 1);
				this.emitMemoryLoad(target, MemoryAccessKind.U32LE, undefined, owner, 12);
				if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
				return;
			}
			const arrayLength = this.resolveStaticStorageArrayLength(expression.operand);
			if (arrayLength !== undefined) {
				this.emitLoadConst(target, integerConstant(arrayLength));
				if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
				return;
			}
		}
		if (expression.operator === LuaUnaryOperator.StringId) {
			this.compileStringIdUnaryExpression(expression, target, resultCount);
			return;
		}
		if (expression.operator === LuaUnaryOperator.Dereference) {
			const structAddress = this.resolveStructScalarAddress(expression);
			if (!structAddress) {
				throw new LuaSyntaxError(
					'Pointer dereference requires a typed pointer.',
					this.semantics.locations.range(expression.span).path,
					this.semantics.locations.range(expression.span).start.line,
					this.semantics.locations.range(expression.span).start.column,
				);
			}
			this.emitStructScalarLoad(target, structAddress);
			if (resultCount > 1) {
				this.emitLoadNil(target + 1, resultCount - 1);
			}
			return;
		}
		if (expression.operator === LuaUnaryOperator.Length) {
			const binding = this.program.softwareFunctionTarget(STOCK_LENGTH);
			if (binding === undefined) throw new Error('Length requires a linked BIOS software entry.');
			const operand = this.allocTemp();
			this.compileExpressionInto(expression.operand, operand, 1);
			const call = this.allocTempBlock(3);
			this.emitABC(OpCode.MOV, call + 1, operand, ValueMoveKind.Payload);
			this.emitABC(OpCode.MOV, call + 2, operand, ValueMoveKind.Tag);
			this.emitABC(CallOperation.Call, call, encodeFixedValueCount(2), encodeFixedValueCount(2));
			this.code[this.code.length - 1].softwareCall = binding;
			const zero = this.encodeConstOperand(this.program.constIndex(integerConstant(0)));
			this.emitABC(OpCode.IEQ, 1, call + 1, zero, RK_C);
			const plain = this.emitJumpPlaceholder();
			this.emitABC(ValueOperation.FromWords, call, call, call + 1);
			this.emitABC(OpCode.MOV, call + 1, operand, ValueMoveKind.Copy);
			this.emitABC(OpCode.MOV, call + 2, operand, ValueMoveKind.Copy);
			this.emitABC(CallOperation.Call, call, 3, 2);
			this.patchJump(plain, this.code.length);
			this.emitABC(OpCode.MOV, target, call, ValueMoveKind.Copy);
			return;
		}
		if (expression.operator === LuaUnaryOperator.Not) {
			const truthy: number[] = [];
			this.compileConditionJumps(expression.operand, true, truthy);
			this.emitLoadBool(target, true);
			const done = this.emitJumpPlaceholder();
			for (const jump of truthy) this.patchJump(jump, this.code.length);
			this.emitLoadBool(target, false);
			this.patchJump(done, this.code.length);
			return;
		}
		const operandReg = this.allocTemp();
		this.compileExpressionInto(expression.operand, operandReg, 1);
		if (this.isUnsigned(expression.operand)) {
			if (expression.operator === LuaUnaryOperator.Negate)
				this.emitABC(OpCode.SUB, target, this.encodeConstOperand(this.program.constIndex(integerConstant(0))), operandReg, RK_B);
			else this.emitABC(OpCode.BNOT, target, operandReg, 0);
			this.emitUnsignedType(target, target);
			return;
		}
		switch (expression.operator) {
			case LuaUnaryOperator.Negate:
				this.emitABC(NumericOperation.Negate, target, operandReg, 0);
				return;
			case LuaUnaryOperator.BitwiseNot:
				this.emitABC(NumericOperation.BitwiseNot, target, operandReg, 0);
				return;
			default:
				throw new Error(`Unsupported unary operator: ${expression.operator}`);
		}
	}

	private compileBinaryExpression(expression: LuaBinaryExpression, target: number): void {
		const compileTimeValue = evaluateStaticNumeric(this, undefined, expression as LuaBinaryExpression);
		if (compileTimeValue?.kind === 'link_value') {
			this.emitLoadConstExportValue(target, compileTimeValue);
			return;
		}
		switch (expression.operator) {
			case LuaBinaryOperator.And:
			case LuaBinaryOperator.Or:
				this.compileLogicalExpression(expression, target);
				return;
			case LuaBinaryOperator.Equal:
				this.compileComparisonValue(NumericOperation.Equal, expression.left, expression.right, target, true);
				return;
			case LuaBinaryOperator.NotEqual:
				this.compileComparisonValue(NumericOperation.Equal, expression.left, expression.right, target, false);
				return;
			case LuaBinaryOperator.LessThan:
				this.compileComparisonValue(NumericOperation.Less, expression.left, expression.right, target, true);
				return;
			case LuaBinaryOperator.LessEqual:
				this.compileComparisonValue(NumericOperation.LessEqual, expression.left, expression.right, target, true);
				return;
			case LuaBinaryOperator.GreaterThan:
				this.compileComparisonValue(NumericOperation.Less, expression.left, expression.right, target, true, true);
				return;
			case LuaBinaryOperator.GreaterEqual:
				this.compileComparisonValue(NumericOperation.LessEqual, expression.left, expression.right, target, true, true);
				return;
			case LuaBinaryOperator.BitwiseOr:
				this.compileArithmetic(NumericOperation.BitwiseOr, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.BitwiseXor:
				this.compileArithmetic(NumericOperation.BitwiseXor, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.BitwiseAnd:
				this.compileArithmetic(NumericOperation.BitwiseAnd, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.ShiftLeft:
				this.compileArithmetic(NumericOperation.ShiftLeft, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.ShiftRight:
				this.compileArithmetic(NumericOperation.ShiftRight, expression.left, expression.right, target);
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
			case LuaBinaryOperator.Concat:
				this.compileConcatExpression(expression, target);
				return;
			case LuaBinaryOperator.Divide:
				this.compileArithmetic(NumericOperation.Divide, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.FloorDivide:
				this.compileArithmetic(NumericOperation.FloorDivide, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.Modulus:
				this.compileArithmetic(NumericOperation.Modulus, expression.left, expression.right, target);
				return;
			case LuaBinaryOperator.Exponent: {
				const mark = this.tempTop;
				const call = this.allocTempBlock(5);
				this.compileNumericPair(expression.left, call + 1);
				this.compileNumericPair(expression.right, call + 3);
				this.emitBinaryPairCall(STOCK_POWER, call, target);
				this.tempTop = mark;
				return;
			}
			default:
				throw new Error(`Unsupported binary operator: ${expression.operator}`);
		}
	}

	private compileNumericPair(expression: LuaExpression, payload: number): void {
		this.compileExpressionInto(expression, payload, 1);
		if (this.isUnsigned(expression)) {
			this.emitABC(OpCode.UTOF, payload, payload, 0);
			this.emitLoadConst(payload + 1, integerConstant(ValueTag.Float));
			return;
		}
		this.emitABC(OpCode.MOV, payload + 1, payload, ValueMoveKind.Tag);
		this.emitABC(OpCode.MOV, payload, payload, ValueMoveKind.Payload);
	}

	private projectTableRead(target: number, first: number, offset: NonNullable<Instruction['softwarePairSelection']>): true | void {
		if (this.code.length === first) return;
		const read = this.code[this.code.length - 1];
		if (read.a === target && (read.op === TableOperation.Get
			|| read.op === TableOperation.GetField || read.op === TableOperation.GetInteger)) {
			read.softwarePairSelection = offset;
			return true;
		}
	}

	private compileArithmetic(op: OpCode | NumericOperation, left: LuaExpression, right: LuaExpression, target: number): void {
		if (this.isUnsigned(left)) {
			const l = this.allocTemp(), r = this.allocTemp();
			this.compileExpressionInto(left, l, 1);
			this.compileExpressionInto(right, r, 1);
			this.emitUnsignedArithmetic(op, target, l, r);
			return;
		}
		const leftOperand = this.compileRKOperand(left);
		const rightOperand = this.compileRKOperand(right);
		this.emitLanguageArithmetic(op, target, leftOperand, rightOperand);
	}

	private emitUnsignedArithmetic(op: OpCode | NumericOperation, target: number, left: number, right: number): void {
		if (op === NumericOperation.FloorDivide || op === NumericOperation.Modulus) {
			this.emitABC(op === NumericOperation.FloorDivide ? OpCode.UDIV : OpCode.UMOD, target, left, right, RK_B | RK_C);
		} else if (op === NumericOperation.Divide) {
			const l = this.allocTemp(), r = this.allocTemp();
			this.emitABC(OpCode.UTOF, l, left, 0);
			this.emitABC(OpCode.UTOF, r, right, 0);
			this.emitABC(OpCode.FDIV, target, l, r);
			this.emitABC(OpCode.MOV, target, target, ValueMoveKind.FloatFromBits);
			return;
		} else {
			const opcode = op === NumericOperation.BitwiseAnd ? OpCode.BAND : op === NumericOperation.BitwiseOr ? OpCode.BOR
				: op === NumericOperation.BitwiseXor ? OpCode.BXOR : op === NumericOperation.ShiftLeft ? OpCode.SHL
				: op === NumericOperation.ShiftRight ? OpCode.SHR : op;
			this.emitABC(opcode, target, left, right, RK_B | RK_C);
		}
		this.emitUnsignedType(target, target);
	}

	private emitLanguageArithmetic(op: OpCode | NumericOperation, target: number, left: number, right: number): void {
		this.emitABC(op, target, left, right, RK_B | RK_C);
		if (op === OpCode.ADD || op === OpCode.SUB || op === OpCode.MUL)
			this.code[this.code.length - 1].languageArithmetic = true;
	}

	private emitComparisonBranches(op: OpCode | NumericOperation, left: LuaExpression, right: LuaExpression, expected: boolean, jumps: number[], reverse = false): void {
		const l = this.compileRKOperand(left), r = this.compileRKOperand(right);
		if (this.isUnsigned(left)) op = op === NumericOperation.Equal ? OpCode.IEQ : op === NumericOperation.Less ? OpCode.LTU : OpCode.LEU;
		this.emitABC(op, +expected, reverse ? r : l, reverse ? l : r, RK_B | RK_C);
		jumps.push(this.emitJumpPlaceholder());
	}

	private compileComparisonValue(
		op: OpCode | NumericOperation,
		left: LuaExpression,
		right: LuaExpression,
		target: number,
		trueComparisonResult: boolean,
		reverse = false,
	): void {
		this.emitLoadBool(target, true);
		const matches: number[] = [];
		this.emitComparisonBranches(op, left, right, trueComparisonResult, matches, reverse);
		this.emitLoadBool(target, false);
		for (const jump of matches) this.patchJump(jump, this.code.length);
	}

	private emitSourceTruthJump(source: number, type: ProgramTypeReference, truthy: boolean, jumps: number[]): void {
		const kind = recordBaseKind(type);
		if (kind === RecordTypeKind.Bool || kind === RecordTypeKind.Value) {
			jumps.push(this.emitTruthJump(source, truthy)); return;
		}
		if (type.kind & RECORD_NULLABLE) {
			const mark = this.tempTop, payload = this.allocTemp();
			this.emitABC(OpCode.MOV, payload, source, ValueMoveKind.Payload);
			this.emitABC(OpCode.IEQ, +!truthy, payload, this.encodeConstOperand(this.program.constIndex(integerConstant(0))), RK_C);
			jumps.push(this.emitJumpPlaceholder()); this.tempTop = mark; return;
		}
		if ((kind !== RecordTypeKind.Nil) === truthy) jumps.push(this.emitJumpPlaceholder());
	}

	private compileConditionJumps(expression: LuaExpression, truthy: boolean, jumps: number[]): void {
		const mark = this.tempTop;
		this.withRange(this.semantics.locations.range(expression.span), () => {
			if (this.evaluateCompileTimeExpression(expression)) {
				if (!this.compileTimeValueIsFalsey() === truthy) jumps.push(this.emitJumpPlaceholder());
				return;
			}
			if (expression.kind === LuaSyntaxKind.UnaryExpression && expression.operator === LuaUnaryOperator.Not) {
				this.compileConditionJumps(expression.operand, !truthy, jumps); return;
			}
			if (expression.kind === LuaSyntaxKind.BinaryExpression) {
				const { operator, left, right } = expression;
				if (operator === LuaBinaryOperator.And || operator === LuaBinaryOperator.Or) {
					const shortCircuit = operator === LuaBinaryOperator.Or;
					if (truthy === shortCircuit) {
						this.compileConditionJumps(left, truthy, jumps); this.compileConditionJumps(right, truthy, jumps);
					} else {
						const skipped: number[] = [];
						this.compileConditionJumps(left, shortCircuit, skipped); this.compileConditionJumps(right, truthy, jumps);
						for (const jump of skipped) this.patchJump(jump, this.code.length);
					}
					return;
				}
				switch (operator) {
					case LuaBinaryOperator.Equal: this.emitComparisonBranches(NumericOperation.Equal, left, right, truthy, jumps); return;
					case LuaBinaryOperator.NotEqual: this.emitComparisonBranches(NumericOperation.Equal, left, right, !truthy, jumps); return;
					case LuaBinaryOperator.LessThan: this.emitComparisonBranches(NumericOperation.Less, left, right, truthy, jumps); return;
					case LuaBinaryOperator.LessEqual: this.emitComparisonBranches(NumericOperation.LessEqual, left, right, truthy, jumps); return;
					case LuaBinaryOperator.GreaterThan: this.emitComparisonBranches(NumericOperation.Less, left, right, truthy, jumps, true); return;
					case LuaBinaryOperator.GreaterEqual: this.emitComparisonBranches(NumericOperation.LessEqual, left, right, truthy, jumps, true); return;
				}
			}
			const value = this.allocTemp();
			this.compileExpressionInto(expression, value, 1, null, null, false);
			this.emitSourceTruthJump(value, this.program.records.expression(this.moduleId, expression), truthy, jumps);
		});
		this.tempTop = mark;
	}

	private compileLogicalExpression(expression: LuaBinaryExpression, target: number): void {
		const mark = this.tempTop, left = this.allocTemp(), selectedLeft: number[] = [];
		this.compileExpressionInto(expression.left, left, 1, null, null, false);
		this.emitSourceTruthJump(left, this.program.records.expression(this.moduleId, expression.left), expression.operator === LuaBinaryOperator.Or, selectedLeft);
		this.compileExpressionInto(expression.right, target, 1);
		const done = this.emitJumpPlaceholder();
		for (const jump of selectedLeft) this.patchJump(jump, this.code.length);
		this.emitBoundaryConversions(expression.left, left, 1);
		this.emitABC(OpCode.MOV, target, left, ValueMoveKind.Copy);
		this.patchJump(done, this.code.length);
		this.tempTop = mark;
	}

	private collectConcatOperands(expression: LuaExpression, out: LuaExpression[]): void {
		if (expression.kind === LuaSyntaxKind.BinaryExpression) {
			if (expression.operator === LuaBinaryOperator.Concat) {
				this.collectConcatOperands(expression.left, out);
				this.collectConcatOperands(expression.right, out);
				return;
			}
		}
		out.push(expression);
	}

	private compileConcatExpression(expression: LuaBinaryExpression, target: number): void {
		if (this.staticCallTargetScope) {
			throw new Error(`Static function export '${this.protoId}' cannot construct a String by concatenation.`);
		}
		const binding = this.program.softwareFunctionTarget(STOCK_CONCAT);
		if (binding === undefined) throw new Error('String concatenation requires a linked BIOS software entry.');
		const operands: LuaExpression[] = [];
		this.collectConcatOperands(expression, operands);
		const tempBase = this.tempTop;
		if (target >= this.localCount && target === tempBase - 1) this.tempTop = target;
		for (const operand of operands) {
			const slot = this.allocTemp();
			this.compileExpressionInto(operand, slot, 1);
			this.tempTop = slot + 1;
		}
		const call = this.allocTempBlock(2);
		this.emitLoadConst(call + 1, integerConstant(operands.length));
		this.emitABC(CallOperation.Call, call, 2, 2);
		const concat = this.code[this.code.length - 1];
		concat.softwareCall = binding;
		// Preserve the original operands as roots while the ABI borrows
		// the explicit pairs nearest the callee's basis.
		concat.borrowedPairs = operands.length;
		concat.softwareResultTag = ValueTag.String;
		if (target !== call) this.emitABC(OpCode.MOV, target, call, ValueMoveKind.Copy);
		this.tempTop = tempBase;
	}

	private compileRequireStatement(binding: RequireModuleBinding): void {
		switch (binding.kind) {
			case 'installed':
				return;
			case 'unshaped':
				this.markStaticModulePath(binding.modulePath);
				return;
			case 'source':
				if (binding.moduleInfo.constModule) {
					return;
				}
				this.markStaticModulePath(binding.modulePath);
				return;
		}
	}

	private compileRequireExpression(binding: RequireModuleBinding, target: number, resultCount: number): void {
		switch (binding.kind) {
			case 'installed':
				if (this.program.biosFunctionImportIndex(binding.modulePath, '') !== undefined) {
					this.failStaticFunctionExportRuntimeValue(`${binding.modulePath}:`);
				}
				this.failCompileTimeModuleRootRuntimeUse(binding.modulePath);
			case 'unshaped':
				this.markStaticModulePath(binding.modulePath);
				this.emitLoadBool(target, true);
				if (resultCount > 1) {
					this.emitLoadNil(target + 1, resultCount - 1);
				}
				return;
			case 'source': {
				if (this.isStaticFunctionModuleBinding(binding)) {
					this.failStaticFunctionExportRuntimeValue(`${binding.modulePath}:${binding.exportPathKey}`);
				}
				if (binding.moduleInfo.constModule) {
					this.failCompileTimeModuleRootRuntimeUse(binding.modulePath);
				}
				this.markStaticModulePath(binding.modulePath);
				const rootSlot = binding.moduleInfo.exportSlotsByPathKey.get('');
				if (rootSlot) {
					this.emitModuleSlotRelocLoad(rootSlot, target);
				} else {
					this.emitLoadBool(target, true);
				}
				if (resultCount > 1) {
					this.emitLoadNil(target + 1, resultCount - 1);
				}
				return;
			}
		}
	}

	private compileCallExpression(expression: LuaCallExpression, target: number, resultOperand: number): void {
		const resultCount = decodeValueCount(resultOperand, 0);
		if (this.compileManagedCall(expression, target, resultCount)) return;
		const requireBinding = this.resolveRequireModuleBinding(expression);
		if (requireBinding) {
			this.compileRequireExpression(requireBinding, target, resultCount);
			return;
		}
		if (this.compileBlua32ValueCall(expression, target, resultCount, resultOperand === 0)) {
			return;
		}
		const methodName = expression.method?.name;
		const constModuleValueCallee = methodName ? undefined : this.resolveModuleExportConstValue(expression.callee);
		const moduleCallTarget = methodName ? undefined : this.resolveModuleExportCallTarget(expression.callee);
		const ownStaticFunctionExportTarget = methodName ? undefined : this.resolveOwnStaticFunctionExportCallTarget(expression.callee);
		const lexicalFunction = methodName ? undefined : this.resolveLexicalFunction(expression.callee);
		const targetChoice = methodName ? undefined : this.resolveStaticCallChoice(expression.callee);
		if (constModuleValueCallee) {
			this.failConstModuleValueCall(constModuleValueCallee.binding);
		}
		if (this.staticCallTargetScope && !this.dispatchesTableMetamethod && moduleCallTarget === undefined && ownStaticFunctionExportTarget === undefined && targetChoice === undefined) {
			throw new Error(`Static function export '${this.protoId}' cannot call a dynamic value. Static function exports call other static exports through link-time symbols.`);
		}
		const callProtoIndex = this.resolveCallProtoIndex(expression);
		const argCount = expression.arguments.length;
		const lastArg = argCount > 0 ? expression.arguments[argCount - 1] : null;
		const hasVarArg = lastArg !== null && this.isMultiReturnExpression(lastArg);
		const fixedArgCount = hasVarArg ? argCount - 1 : argCount;
		const resultSlots = resultCount > 0 ? resultCount : 1;
		const tempBase = this.tempTop;
		// Open tuples own the complete temporary suffix. Fixed calls may reuse only
		// the newest temporary; live locals and earlier expression values stay below A.
		const useTarget = resultOperand === 0 || (target >= this.localCount && target === tempBase - 1);
		const callBase = useTarget ? target : this.allocTemp();
		this.tempTop = callBase + 1;
		if (methodName) {
			this.compileExpressionInto(expression.callee, callBase, 1);
			this.reserveTempRange(callBase, 2);
			const methodKey = this.program.constIndex(methodName);
			this.emitABC(OpCode.MOV, callBase + 1, callBase, ValueMoveKind.Copy);
			this.emitTableGetConst(callBase, callBase + 1, methodKey);
		} else if (moduleCallTarget !== undefined) {
			this.emitFunctionCode(callBase, moduleCallTarget);
		} else if (ownStaticFunctionExportTarget !== undefined) {
			this.emitFunctionCode(callBase, ownStaticFunctionExportTarget);
		} else if (targetChoice !== undefined) {
			const falseJumps: number[] = [];
			this.compileConditionJumps(targetChoice.condition, false, falseJumps);
			this.emitFunctionCode(callBase, targetChoice.truthy);
			const done = this.emitJumpPlaceholder();
			for (const jump of falseJumps) this.patchJump(jump, this.code.length);
			this.emitFunctionCode(callBase, targetChoice.falsy);
			this.patchJump(done, this.code.length);
		} else if (lexicalFunction !== undefined) {
			this.emitFunctionCode(callBase, { kind: 'proto', protoIndex: lexicalFunction.protoIndex });
		} else {
			this.compileExpressionInto(expression.callee, callBase, 1);
		}
		const argBase = callBase + (methodName ? 2 : 1);
		this.tempTop = argBase;
		if (lexicalFunction !== undefined) {
			for (const capture of lexicalFunction.environment) this.emitReferenceLoad(capture, this.allocTemp());
		}
		for (let i = 0; i < fixedArgCount; i += 1) {
			const argReg = this.allocTemp();
			this.compileExpressionInto(expression.arguments[i], argReg, 1);
			this.tempTop = argReg + 1;
		}
		let callArgs = fixedArgCount + (methodName ? 1 : 0) + (lexicalFunction?.environment.length ?? 0);
		if (hasVarArg) {
			const argReg = this.allocTemp();
			this.compileExpressionInto(expression.arguments[argCount - 1], argReg, 0);
			callArgs = 0;
		}
		const signature = this.program.records.callSignature(this.moduleId, expression);
		if (!hasVarArg && signature !== undefined) while (callArgs < signature.parameters.length) {
			this.emitLoadNil(this.allocTemp(), 1); callArgs++;
		}
		this.ensureMaxStack(callBase + resultSlots);
		this.emitABC(CallOperation.Call, callBase, hasVarArg ? 0 : encodeFixedValueCount(callArgs), resultOperand);
		if (signature !== undefined) this.code[this.code.length - 1].callResultTypes = Uint16Array.from(signature.results, type => this.managedValueType(type));
		if (callProtoIndex !== null) this.code[this.code.length - 1].callProtoIndex = callProtoIndex;
		if (!useTarget) {
			for (let i = 0; i < resultCount; i += 1) {
				this.emitABC(OpCode.MOV, target + i, callBase + i, 0);
			}
			this.tempTop = tempBase;
		} else {
			this.tempTop = callBase + resultSlots;
		}
	}

	private resolveBlua32Operation(expression: LuaCallExpression): string | undefined {
		if (expression.method !== null
			|| expression.callee.kind !== LuaSyntaxKind.MemberExpression) {
			return undefined;
		}
		const callee = expression.callee;
		if (callee.base.kind !== LuaSyntaxKind.IdentifierExpression) {
			return undefined;
		}
		const reference = getResolvedIdentifierReference(this.semantics, callee.base);
		if (reference.kind === 'reserved_intrinsic' && reference.ref.name === 'blua32') {
			return callee.member.name;
		}
	}

	private emitSupervisorWindow(arguments_: readonly LuaExpression[], base: number): void {
		if (arguments_.length === 0) throw new Error('A supervisor window requires an operand.');
		for (let i = 0; i < arguments_.length; i += 1) {
			this.reserveTempRange(base + i, 1);
			this.compileExpressionInto(arguments_[i], base + i, 1);
			this.tempTop = base + i + 1;
		}
		this.emitABC(OpCode.SVC, base, arguments_.length, 0);
	}

	private compileBlua32ValueCall(expression: LuaCallExpression, target: number, resultCount: number, open: boolean): boolean {
		const operation = this.resolveBlua32Operation(expression);
		if (operation === undefined) return false;
		if (operation === 'reserve_window' || operation === 'trace' || operation === 'trace_sink' || operation === 'svc' || operation === 'rfe' || operation === 'fault') {
			throw new Error(`blua32.${operation} is a statement-only compiler intrinsic.`);
		}
		if (operation === 'argument_suffix') {
			throw new Error('blua32.argument_suffix must be the sole expression of a return statement.');
		}
		if (operation === 'svc_value' || operation === 'svc_values' || operation === 'svc_resumable') {
			const resumable = operation === 'svc_resumable';
			if (resumable && this.program.programDomain !== 'system')
				throw new Error('blua32.svc_resumable requires System code.');
			// The vector borrows the issuer's slots for both inputs and outputs.
			const multi = operation === 'svc_values' || resumable;
			const tempBase = this.tempTop, useTarget = target >= this.localCount && target === tempBase - 1;
			const base = (multi && open) || useTarget ? target : this.allocTemp();
			this.emitSupervisorWindow(expression.arguments, base);
			const request = this.code[this.code.length - 1];
			if (resumable) request.inlineSupervisorWindow = true;
			if (multi) request.resumableSupervisorCall = true;
			const copied = Math.min(resultCount, multi ? expression.arguments.length : 1);
			if (base !== target) for (let i = 0; i < copied; i++)
				this.emitABC(OpCode.MOV, target + i, base + i, ValueMoveKind.Copy);
			this.tempTop = tempBase;
			if (resultCount > copied) this.emitLoadNil(target + copied, resultCount - copied);
			return true;
		}
		const wordArithmetic = operation === 'iadd' ? OpCode.ADD
			: operation === 'isub' ? OpCode.SUB : operation === 'imul' ? OpCode.MUL : operation === 'mulhu' ? OpCode.MULHU
			: operation === 'fneg_bits' ? OpCode.FNEG
			: operation === 'fadd_bits' ? OpCode.FADD
			: operation === 'fsub_bits' ? OpCode.FSUB
				: operation === 'fmul_bits' ? OpCode.FMUL
					: operation === 'fdiv_bits' ? OpCode.FDIV
						: operation === 'itof_bits' ? OpCode.ITOF
							: operation === 'idiv' ? OpCode.FLOORDIV : operation === 'imod' ? OpCode.MOD : undefined;
		if (wordArithmetic !== undefined) {
			const unary = wordArithmetic === OpCode.ITOF || wordArithmetic === OpCode.FNEG;
			const arity = unary ? 1 : 2;
			if (expression.arguments.length !== arity || this.program.programDomain !== 'system')
				throw new Error(`blua32.${operation} expects ${arity} word operand(s) in System code.`);
			const mark = this.tempTop;
			const left = this.allocTemp();
			this.compileExpressionInto(expression.arguments[0], left, 1);
			const right = unary ? 0 : this.allocTemp();
			if (!unary) this.compileExpressionInto(expression.arguments[1], right, 1);
			this.emitABC(wordArithmetic, left, left, right);
			this.emitABC(OpCode.MOV, target, left, ValueMoveKind.Payload);
			this.tempTop = mark;
			if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
			return true;
		}
		const predicate = operation === 'word_eq' ? OpCode.IEQ : operation === 'word_lt' ? OpCode.ILT : operation === 'word_le' ? OpCode.ILE
				: operation === 'flt_bits' ? OpCode.FLT : operation === 'fle_bits' ? OpCode.FLE
					: operation === 'feq_bits' ? OpCode.FEQ : undefined;
		if (predicate !== undefined) {
			if (expression.arguments.length !== 2) throw new Error(`blua32.${operation} expects two operands.`);
			if ((predicate === OpCode.FLT || predicate === OpCode.FLE || predicate === OpCode.FEQ)
				&& this.program.programDomain !== 'system') throw new Error(`blua32.${operation} requires System code.`);
			const base = this.tempTop, l = this.allocTemp(), r = this.allocTemp();
			this.compileExpressionInto(expression.arguments[0], l, 1);
			this.compileExpressionInto(expression.arguments[1], r, 1);
			this.emitLoadBool(target, false);
			this.emitABC(predicate, 1, l, r);
			this.emitLoadBool(target, true);
			this.tempTop = base;
			if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
			return true;
		}
		if (operation === 'register_basis') {
			if (expression.arguments.length !== 0) throw new Error(`blua32.${operation} expects 0 arguments.`);
			this.emitABC(OpCode.MOV, target, 0, ValueMoveKind.ReadBase);
			if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
			return true;
		}
		if (operation === 'argument_count') {
			if (expression.arguments.length !== 0) throw new Error('blua32.argument_count expects 0 arguments.');
			this.emitABC(CallOperation.ArgumentCount, target, 0, 0);
			if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
			return true;
		}
		if (operation === 'value_from_words') {
			if (this.program.programDomain !== 'system' || expression.arguments.length !== 2)
				throw new Error('blua32.value_from_words expects payload and tag words in System code.');
			const tag = evaluateStaticNumeric(this, undefined, expression.arguments[1]);
			const word = tag?.kind === 'number' && tag.value.kind === 'integer' ? tag.value.word : undefined;
			const type = word === undefined ? undefined : tagMask(word);
			if (type !== undefined && type !== SsaValueType.Boolean && wordValueWidth(type) === WordValueWidth.Single) {
				this.compileExpressionInto(expression.arguments[0], target, 1);
				this.emitABC(ValueOperation.FromPayload, target, target, word!);
			} else {
				const mark = this.tempTop;
				const base = this.allocTempBlock(2);
				this.compileExpressionInto(expression.arguments[0], base, 1);
				this.compileExpressionInto(expression.arguments[1], base + 1, 1);
				this.emitABC(ValueOperation.FromWords, target, base, base + 1);
				this.tempTop = mark;
			}
			if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
			return true;
		}
		if (operation === 'string_from_id') {
			if (this.program.programDomain !== 'system' || expression.arguments.length !== 1)
				throw new Error('blua32.string_from_id expects one interned string id in System code.');
			this.compileExpressionInto(expression.arguments[0], target, 1);
			this.emitABC(ValueOperation.FromPayload, target, target, ValueTag.String);
			if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
			return true;
		}
		if (operation === 'tag' || operation === 'payload' || operation === 'float_bits' || operation === 'float_from_bits') {
			if (expression.arguments.length !== 1) throw new Error(`blua32.${operation} expects one argument.`);
			const argument = expression.arguments[0];
			if (this.evaluateCompileTimeExpression(argument) && this.compileTimeRelocValue === null) {
				const value = this.compileTimeValue;
				if (operation === 'tag') {
					const tag = value === null ? ValueTag.Nil : value === false ? ValueTag.False
						: value === true ? ValueTag.True : typeof value === 'string' ? ValueTag.String
							: value.kind === 'integer' ? ValueTag.Integer : ValueTag.Float;
					this.emitLoadConst(target, integerConstant(tag));
					if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
					return true;
				}
				// A String payload is the linked ROM address, not a source-level constant word.
				if (typeof value !== 'string') {
					const word = value === null || value === false || value === true ? 0 : value.word;
					this.emitLoadConst(target, operation === 'float_from_bits' ? { kind: 'float', word } : integerConstant(word));
					if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
					return true;
				}
			}
			let source = target;
			const pairOffset = operation === 'tag' ? VALUE_MEMORY_TAG_OFFSET : operation === 'float_from_bits' ? undefined : 0;
			let wordOnly: true | void = undefined;
			if (argument.kind === LuaSyntaxKind.IdentifierExpression) {
				const reference = getResolvedIdentifierReference(this.semantics, argument);
				if (!this.resolveReferenceVisibleBinding(reference)?.moduleBinding)
					source = this.resolveReferenceLocal(reference) ?? target;
				if (source === target) {
					if (pairOffset !== undefined) this.withRange(this.semantics.locations.range(argument.span), () => {
						wordOnly = this.emitReferenceLoad(reference, target, pairOffset);
					});
					else this.compileExpressionInto(argument, target, 1);
				}
			} else {
				const first = this.code.length;
				this.compileExpressionInto(argument, target, 1);
				if (pairOffset !== undefined && (argument.kind === LuaSyntaxKind.MemberExpression || argument.kind === LuaSyntaxKind.IndexExpression))
					wordOnly = this.projectTableRead(target, first, pairOffset);
			}
			if (!wordOnly) {
				const mode = operation === 'tag' ? ValueMoveKind.Tag
					: operation === 'float_from_bits' ? ValueMoveKind.FloatFromBits : ValueMoveKind.Payload;
				this.emitABC(OpCode.MOV, target, source, mode);
			}
			if (resultCount > 1) this.emitLoadNil(target + 1, resultCount - 1);
			return true;
		}
		throw new Error(`Unknown blua32 operation '${operation}'.`);
	}

	private encodeConstOperand(constIndex: number): number {
		if (constIndex <= MAX_EXT_CONST) {
			return -constIndex - 1;
		}
		const reg = this.allocTemp();
		this.emitABx(OpCode.LOADK, reg, constIndex);
		return reg;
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
		if (this.resolveRequireModuleBinding(expression)) return false;
		if (this.program.records.active(this.moduleId)) {
			if (this.program.records.scalarIntrinsic(this.moduleId, expression) !== undefined) return false;
			if (this.program.records.constructorType(this.moduleId, expression) !== undefined) return false;
			if (expression.callee.kind === LuaSyntaxKind.IdentifierExpression && this.frontend.snapshot.getFileData(this.moduleId)!.referencesBySyntax.get(expression.callee)?.referenceKind === 'intrinsic') return false;
		}
		const operation = this.resolveBlua32Operation(expression);
		if (operation !== undefined) return operation === 'svc_values' || operation === 'svc_resumable';
		if (this.program.optLevel >= 2) {
			const protoIndex = this.resolveCallProtoIndex(expression);
			if (protoIndex !== null && this.program.protoReturnsOne(protoIndex)) {
				return false;
			}
		}
		return true;
	}

	private emitDefaultReturn(): void {
		if (this.exceptionEntry) this.emitABC(OpCode.RFE, 0, 0, 0);
		else this.emitABC(CallOperation.Return, 0, encodeFixedValueCount(0), 0);
	}

	private createLocalFunctionHint(name: string): string {
		const count = (this.localFunctionCounters.get(name) ?? 0) + 1;
		this.localFunctionCounters.set(name, count);
		if (count === 1) {
			return `local:${name}`;
		}
		return `local:${name}#${count}`;
	}

}

function opForAssignment(operator: LuaAssignmentOperator): OpCode | NumericOperation {
	switch (operator) {
		case LuaAssignmentOperator.DivideAssign:
			return NumericOperation.Divide;
		case LuaAssignmentOperator.ModulusAssign:
			return NumericOperation.Modulus;
		case LuaAssignmentOperator.AddAssign:
			return OpCode.ADD;
		case LuaAssignmentOperator.SubtractAssign:
			return OpCode.SUB;
		case LuaAssignmentOperator.MultiplyAssign:
			return OpCode.MUL;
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

const toCompileError = (
	error: unknown,
	path: string,
	stage: CompileError['stage'],
	sourceMaps: ReadonlyMap<string, LuaSourceMap>,
): CompileError => {
	if (error instanceof LuaSyntaxError) {
		const mapped = mapLuaSourcePosition(
			sourceMaps,
			error.path,
			{ line: error.line, column: error.column },
		);
		return {
			path: mapped.displayPath,
			stage,
			message: `${mapped.line}:${mapped.column}: ${error.message}`,
		};
	}
	if (error instanceof Error) {
		return { path, stage, message: error.message };
	}
	throw new Error(`[ProgramCompiler] Unexpected compile failure for ${path}.`);
};

const buildCompileFailureMessage = (errors: ReadonlyArray<CompileError>): string => {
	const lines: string[] = [`Compilation failed with ${errors.length} error(s):`];
	for (let index = 0; index < errors.length; index += 1) {
		const error = errors[index];
		lines.push(`[${index + 1}/${errors.length}] ${error.stage} ${error.path}: ${error.message}`);
	}
	return lines.join('\n');
};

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

function canonicalizeProgramModules(modules: ReadonlyArray<ProgramModule>, label: string): ReadonlyArray<ProgramModule> {
	if (modules.length === 0) {
		return modules;
	}
	const seenPaths = new Set<string>();
	let canonicalModules: ProgramModule[] | null = null;
	let sorted = true;
	let previousPath = '';
	for (let index = 0; index < modules.length; index += 1) {
		const module = modules[index];
		const path = toLuaModulePath(module.path);
		if (seenPaths.has(path)) {
			throw new Error(`[ProgramCompiler] Duplicate ${label} module path '${path}'.`);
		}
		seenPaths.add(path);
		if (index !== 0 && path < previousPath) {
			sorted = false;
		}
		previousPath = path;
		if (path === module.path) {
			if (canonicalModules !== null) {
				canonicalModules.push(module);
			}
			continue;
		}
		if (canonicalModules === null) {
			canonicalModules = modules.slice(0, index);
		}
		const canonicalModule: ProgramModule = {
			path,
			chunk: module.chunk,
		};
		if (module.source !== undefined) {
			canonicalModule.source = module.source;
		}
		if (module.sourceMap !== undefined) {
			canonicalModule.sourceMap = module.sourceMap;
		}
		if (module.linkValues) {
			canonicalModule.linkValues = module.linkValues;
		}
		canonicalModules.push(canonicalModule);
	}
	const canonical = canonicalModules ?? modules;
	if (sorted) {
		return canonical;
	}
	return canonical.slice().sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
}

function buildCompilerSemanticFrontend(
	entryChunk: LuaChunk,
	modules: ReadonlyArray<ProgramModule>,
	options: CompileOptions,
): LuaSemanticFrontend {
	const entrySource = requireEntrySource(options, entryChunk.locations.path);
	const sources = [{
		path: entryChunk.locations.path,
		source: entrySource,
		chunk: entryChunk,
		analysis: buildLuaFileSemanticData(entrySource, entryChunk.locations.path, undefined, entryChunk),
	}];
	const moduleFiles = new Map<string, string>();
	const linkExports = new Map<string, ReadonlySet<string>>();
	for (let index = 0; index < modules.length; index += 1) {
		const module = modules[index];
		const source = requireModuleSource(module);
		moduleFiles.set(module.path, module.path);
		if (module.linkValues !== undefined) linkExports.set(module.path, new Set(module.linkValues.keys()));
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
			const target = moduleFiles.get(reference.value) ?? moduleFiles.get(toLuaModulePath(reference.value));
			if (target !== undefined) moduleBindings.set(reference.value, target);
		}
	}
	return buildLuaSemanticFrontend(sources, new Map(sources.map(source => [source.path, moduleBindings])), {
		linkExports,
	});
}

function collectSemanticCompileErrors(
	frontend: LuaSemanticFrontend,
	entryPath: string,
	sourceMaps: ReadonlyMap<string, LuaSourceMap>,
): CompileError[] {
	const compileErrors: CompileError[] = [];
	const files = frontend.snapshot.files;
	for (let fileIndex = 0; fileIndex < files.length; fileIndex += 1) {
		const path = files[fileIndex].file;
		const file = frontend.getFile(path);
		if (file.diagnostics.length === 0) {
			continue;
		}
		const stage: CompileError['stage'] = path === entryPath ? 'entry' : 'module';
		for (let diagnosticIndex = 0; diagnosticIndex < file.diagnostics.length; diagnosticIndex += 1) {
			const diagnostic = file.diagnostics[diagnosticIndex];
			const mapped = mapLuaSourcePosition(
				sourceMaps,
				path,
				{ line: diagnostic.row + 1, column: diagnostic.startColumn + 1 },
			);
			compileErrors.push({
				path: mapped.displayPath,
				stage,
				message: `${mapped.line}:${mapped.column}: ${diagnostic.message}`,
			});
		}
	}
	return compileErrors;
}

function compileFunctionExpression(
	program: ProgramBuilder,
	expression: LuaFunctionExpression,
	parent: FunctionBuilder | null,
	implicitSelf: boolean,
	protoId: string,
	functionDisplayName: string,
	moduleId: string,
	semantics: LuaSemanticFrontendFile,
	frontend: LuaSemanticFrontend,
	reservedIndex?: number,
	environment: readonly LuaBoundReference[] = [],
	dispatchesTableMetamethod = false,
): number {
	const builder = new FunctionBuilder(program, parent, {
		moduleId,
		protoId,
		functionDisplayName,
		semantics,
		frontend,
		dispatchesTableMetamethod,
	});
	builder.compileFunctionExpression(expression, implicitSelf, environment);

	const captures = builder.getCaptures();
	if (reservedIndex !== undefined && captures.length !== 0) {
		throw new Error(`Internal compiler error: lexical code symbol '${protoId}' still has an activation capture.`);
	}
	const instructionSet = builder.prepareInstructions();

	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: 0,
		numParams: environment.length + expression.parameters.length + (implicitSelf ? 1 : 0),
			isVararg: expression.hasVararg,
			maxStack: builder.getMaxStack(),
			captures,
			staticClosure: reservedIndex !== undefined,
	}, builder, builder.getCaptureBindings(), protoId, functionDisplayName, instructionSet, semantics, semantics.locations.range(expression.span), reservedIndex);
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
	const instructionSet = builder.prepareInstructions();
	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: 0,
		numParams: 0,
		isVararg: false,
		maxStack: builder.getMaxStack(),
		captures: [],
		staticClosure: true,
	}, builder, [], protoId, functionDisplayName, instructionSet, semantics);
	program.markStaticClosureProto(protoIndex);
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
): number {
	const protoId = buildStartupProtoId(moduleId);
	const functionDisplayName = 'startup';
	const builder = new FunctionBuilder(program, null, { moduleId, protoId, functionDisplayName, semantics, frontend });
	// The generated reset thunk belongs to the entry location, not a body range
	// that can cross several authored/generated sources in a composed program.
	const entryLocation = { path: range.path, start: range.start, end: range.start };
	builder.compileStartup(entryLocation, sectionInitProtoIndex, entryProtoIndex);
	const instructionSet = builder.prepareInstructions();
	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: 0,
		numParams: 0,
		isVararg: false,
		maxStack: builder.getMaxStack(),
		captures: [],
		staticClosure: true,
	}, builder, [], protoId, functionDisplayName, instructionSet, semantics);
	program.markStaticClosureProto(protoIndex);
	return protoIndex;
}

function compileInitProto(
	program: ProgramBuilder,
	moduleId: string,
	range: LuaSourceRange,
	semantics: LuaSemanticFrontendFile,
	frontend: LuaSemanticFrontend,
	participants: ReadonlyArray<InitParticipantBinding>,
): number {
	const protoId = buildInitProtoId(moduleId);
	const functionDisplayName = 'init';
	const builder = new FunctionBuilder(program, null, { moduleId, protoId, functionDisplayName, semantics, frontend });
	builder.compileInitVector(range, participants);
	const instructionSet = builder.prepareInstructions();
	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: 0,
		numParams: 0,
		isVararg: false,
		maxStack: builder.getMaxStack(),
		captures: [],
		staticClosure: true,
	}, builder, [], protoId, functionDisplayName, instructionSet, semantics);
	program.markStaticClosureProto(protoIndex);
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
	const instructionSet = builder.prepareInstructions();
	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: 0,
		numParams: 0,
		isVararg: false,
		maxStack: builder.getMaxStack(),
		captures: [],
		staticClosure: true,
	}, builder, [], protoId, functionDisplayName, instructionSet, semantics);
	program.markStaticClosureProto(protoIndex);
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
	const instructionSet = builder.prepareInstructions();
	const protoIndex = program.addProto({
		entryPC: 0,
		codeLen: 0,
		numParams: 0,
		isVararg: false,
		maxStack: builder.getMaxStack(),
		captures: [],
		staticClosure: true,
	}, builder, [], protoId, functionDisplayName, instructionSet, semantics);
	program.markStaticClosureProto(protoIndex);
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
	const canonicalModules = canonicalizeProgramModules(modules, 'program');
	const resetPath = options.programDomain === 'system' ? options.resetModule : undefined;
	const irqPath = options.programDomain === 'system' ? options.irqModule : undefined;
	const exceptionPath = options.programDomain === 'system' ? options.exceptionModule : undefined;
	if ((irqPath !== undefined && irqPath === resetPath)
		|| (exceptionPath !== undefined && (exceptionPath === resetPath || exceptionPath === irqPath))) {
		throw new Error('System reset, interrupt and exception vectors must name separate source bodies.');
	}
	const managedEntries = options.programDomain === 'system' ? options.managedEntries : undefined;
	const managedEntryByPath = new Map<string, ManagedEntry>();
	const managedEntryBySymbol = new Map<string, ManagedEntry>();
	const managedEntryProtos = new Map<string, number>();
	if (managedEntries !== undefined) {
		for (const entry of managedEntries) {
			const { path, symbol } = entry;
			if (path === resetPath || path === irqPath || path === exceptionPath || managedEntryByPath.has(path) || managedEntryBySymbol.has(symbol))
				throw new Error(`Managed System entry '${symbol}' must name a distinct source body and symbol.`);
			managedEntryByPath.set(path, entry);
			managedEntryBySymbol.set(symbol, entry);
		}
	}
	// Type imports select semantic/layout owners only. Their runtime require
	// dependencies and initializer bodies do not become executable roots.
	const runtimeRoots = [...(options.preloadModules ?? [])];
	if (options.programDomain === 'system') {
		for (const path of [resetPath, irqPath, exceptionPath]) if (path !== undefined) runtimeRoots.push(path);
		for (const entry of managedEntries ?? []) runtimeRoots.push(entry.path);
		for (const entry of options.linkedStaticExports ?? []) runtimeRoots.push(entry.path);
	}
	const runtimeModules = selectLuaProgramModules(chunk, canonicalModules, runtimeRoots, false);
	const compiledModulePaths = [toLuaModulePath(chunk.locations.path), ...runtimeModules.map(module => module.path)];
	const sourceMaps = new Map<string, LuaSourceMap>();
	if (options.entrySourceMap !== undefined) {
		sourceMaps.set(options.entrySourceMap.generatedPath, options.entrySourceMap);
	}
	for (let index = 0; index < canonicalModules.length; index += 1) {
		const sourceMap = canonicalModules[index].sourceMap;
		if (sourceMap !== undefined) {
			sourceMaps.set(sourceMap.generatedPath, sourceMap);
		}
	}
	const frontend = buildCompilerSemanticFrontend(chunk, canonicalModules, options);
	const semanticErrors = collectSemanticCompileErrors(frontend, chunk.locations.path, sourceMaps);
	if (semanticErrors.length > 0) {
		throw new Error(buildCompileFailureMessage(semanticErrors));
	}
	const moduleCompileContext = buildModuleCompileContext(runtimeModules, frontend);
	const compileErrors: CompileError[] = [];
	try {
		validateInitParticipantPlacement(chunk);
	} catch (error) {
		compileErrors.push(toCompileError(error, chunk.locations.path, 'entry', sourceMaps));
	}
	for (let index = 0; index < runtimeModules.length; index += 1) {
		const module = runtimeModules[index];
		try {
			const moduleInfo = moduleCompileContext.modulesByPath.get(module.path);
			validateInitParticipantPlacement(
				module.chunk,
				module.chunk.constModule || (moduleInfo !== undefined && moduleInfo.constModule),
			);
		} catch (error) {
			compileErrors.push(toCompileError(error, module.path, 'module', sourceMaps));
		}
	}
	if (compileErrors.length > 0) {
		throw new Error(buildCompileFailureMessage(compileErrors));
	}
	const tableShapes: TableShapes | undefined = optLevel === 3 ? { fresh: new Map(), growth: new Map() } : undefined;
	if (tableShapes !== undefined) {
		predictTableShapes(chunk, frontend.getFile(chunk.locations.path), tableShapes);
		for (const module of runtimeModules) predictTableShapes(module.chunk, frontend.getFile(module.path), tableShapes);
	}
	const records = new SourceTypes(frontend.snapshot, options.biosRecordTypes, options.biosSignatures,
		options.programDomain === 'cart' ? options.biosFunctions : []);
	records.validate();
	const programBuilder = new ProgramBuilder(
		optLevel,
		programDomain,
		options.traceStatements ?? 'erase',
		options.preloadModules ?? [],
		compiledModulePaths,
		new StructTypes(frontend.snapshot, createCompilerStaticBindings(frontend.snapshot, moduleCompileContext)),
		records,
		tableShapes,
		managedEntryBySymbol,
		new Set([...moduleCompileContext.modulesByPath.values()].filter(info => info.constModule).map(info => info.path)),
		options.captureLayout,
		options.installedConstants,
		options.installedBss,
		// Cartridges do not export a linked calling convention to another image.
		options.programDomain === 'system' ? options.linkedStaticExports : [],
		options.statementProbe,
		options.observeValueTypes,
	);
	if (programDomain === 'cart') {
		const biosFunctions = options.biosFunctions;
		if (biosFunctions) {
			for (let index = 0; index < biosFunctions.length; index += 1) {
				const symbol = biosFunctions[index];
				if (moduleCompileContext.modulePaths.has(symbol.path)) {
					throw new Error(`BIOS import module '${symbol.path}' conflicts with a source module.`);
				}
				programBuilder.recordBiosFunctionImport(symbol, index);
			}
		}
	}
	recordModuleExportContracts(programBuilder, moduleCompileContext);
	for (let index = 0; index < runtimeModules.length; index += 1) {
		const module = runtimeModules[index];
		if (managedEntryByPath.has(module.path)) continue;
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
			builder.compileStaticModuleScope(module.chunk);
			builder.compileStaticStorage(collectStaticStorageDeclarations(module.chunk, frontend.getFile(module.path)));
		} catch (error) {
			compileErrors.push(toCompileError(error, module.path, 'module', sourceMaps));
		}
	}
	const staticFunctionModules = runtimeModules.filter(module => {
		const info = moduleCompileContext.modulesByPath.get(module.path);
		return !managedEntryByPath.has(module.path) && info !== undefined && info.staticFunctionExportByPathKey.size > 0;
	});
	// Inlining needs the compiled body; names alone are already declared by
	// recordModuleExportContracts. Runtime init roots are published separately.
	const staticInitializerRequests = optLevel === 3 ? new Map<string, Set<string>>() : undefined;
	const staticBodyOrder = optLevel === 3
		? orderLuaModuleBodies(staticFunctionModules, moduleCompileContext.moduleDependenciesByPath)
		: staticFunctionModules;
	for (const module of staticBodyOrder) {
		const info = moduleCompileContext.modulesByPath.get(module.path)!;
		try {
			const semantics = frontend.getFile(module.path);
			const moduleProtoId = buildModuleProtoId(module.path);
			const staticScope = new FunctionBuilder(programBuilder, null, {
				moduleId: module.path,
				protoId: moduleProtoId,
				functionDisplayName: 'module',
				semantics,
				frontend,
				moduleCompileContext,
				moduleCompileInfo: info,
				staticCallTargetScope: true,
				staticInitializerRequests,
			});
			staticScope.compileStaticModuleScope(module.chunk);
			const exports = collectStaticFunctionExports(module.chunk, semantics, info.staticFunctionExportByPathKey);
			for (let exportIndex = 0; exportIndex < exports.length; exportIndex += 1) {
				const fn = exports[exportIndex];
				// Semantic handles contain parser-local span units. A physical
				// function uses its exported linkage name, not those identities.
				const protoId = options.captureLayout?.functionId(module.chunk.locations.range(fn.expression.span))
					?? buildProtoId(moduleProtoId, `static:${fn.slotNames[0]}`);
				const dispatchesTableMetamethod = options.programDomain === 'system' && (
					(module.path === STOCK_TABLE_INDEX.path
						&& info.staticFunctionExportByPathKey.get(STOCK_TABLE_INDEX.exportPathKey)?.symbolHandle === fn.symbolHandle)
					|| (module.path === STOCK_TABLE_ASSIGNMENT.path
						&& info.staticFunctionExportByPathKey.get(STOCK_TABLE_ASSIGNMENT.exportPathKey)?.symbolHandle === fn.symbolHandle));
				const protoIndex = compileFunctionExpression(programBuilder, fn.expression, staticScope, false, protoId, fn.displayName,
					module.path, semantics, frontend, undefined, [], dispatchesTableMetamethod);
				if (!programBuilder.protoHasNoCaptures(protoIndex)) {
					const capturedLocal = programBuilder.lexicalDeclarations[programBuilder.protoCaptureBindings[protoIndex][0]];
					throw new Error(`Const module '${module.path}' function export '${fn.symbolHandle}' captures runtime local '${capturedLocal.name}'; function exports may use compile-time constants, parameters, function-local declarations, static calls, and static storage only.`);
				}
				assertStaticFunctionInstructionSet(module.path, fn.symbolHandle, programBuilder.protoInstructionSets[protoIndex], programBuilder.constPool);
				programBuilder.markStaticClosureProto(protoIndex);
				for (let slotIndex = 0; slotIndex < fn.slotNames.length; slotIndex += 1) {
					programBuilder.recordExportProto(fn.slotNames[slotIndex], protoId);
				}
			}
		} catch (error) {
			compileErrors.push(toCompileError(error, module.path, 'module', sourceMaps));
		}
	}
	if (compileErrors.length > 0) {
		throw new Error(buildCompileFailureMessage(compileErrors));
	}
	const moduleId = chunk.locations.path;
	const entryProtoId = buildEntryProtoId(moduleId);
	let entryProtoIndex = -1;
	let startupProtoIndex = -1;
	let resetProtoIndex: number | undefined;
	let sectionInitProtoIndex = -1;
	let irqProtoIndex = -1;
	let exceptionProtoIndex = -1;
	let initProtoIndex: number | null = null;
	const entryBuilder = new FunctionBuilder(programBuilder, null, {
		moduleId,
		protoId: entryProtoId,
		functionDisplayName: 'entry',
		semantics: frontend.getFile(chunk.locations.path),
		frontend,
		moduleCompileContext,
	});
	if (staticInitializerRequests !== undefined) {
		for (const module of staticFunctionModules) {
			const roots = staticInitializerRequests.get(module.path);
			if (roots === undefined) continue;
			try {
				for (const path of roots) entryBuilder.markStaticModulePath(path);
			} catch (error) {
				compileErrors.push(toCompileError(error, module.path, 'module', sourceMaps));
			}
		}
		if (compileErrors.length > 0) throw new Error(buildCompileFailureMessage(compileErrors));
	}
	try {
		for (const path of programBuilder.preloadModules) {
			entryBuilder.markStaticModulePath(path);
		}
		entryBuilder.compileChunk(chunk);
		const entryInstructionSet = entryBuilder.prepareInstructions();
		entryProtoIndex = programBuilder.addProto({
			entryPC: 0,
			codeLen: 0,
			numParams: 0,
			isVararg: false,
			maxStack: entryBuilder.getMaxStack(),
			captures: entryBuilder.getCaptures(),
			staticClosure: false,
		}, entryBuilder, entryBuilder.getCaptureBindings(), entryProtoId, 'entry', entryInstructionSet, frontend.getFile(chunk.locations.path));
	} catch (error) {
		compileErrors.push(toCompileError(error, chunk.locations.path, 'entry', sourceMaps));
	}
	for (let i = 0; i < runtimeModules.length; i += 1) {
		const module = runtimeModules[i];
		const managedEntry = managedEntryByPath.get(module.path);
		if (managedEntry !== undefined) {
			const { symbol: managedSymbol } = managedEntry;
			try {
				const expression = findLuaModuleExport(module.chunk)?.expressions[0];
				if (module.chunk.constModule || expression?.kind !== LuaSyntaxKind.FunctionExpression)
					throw new Error(`Managed System entry '${managedSymbol}' must return a function body.`);
				const semantics = frontend.getFile(module.path);
				const id = buildModuleProtoId(module.path);
				let staticScope: FunctionBuilder | null = null;
				if (module.chunk.body.length > 1) {
					for (const cursor = module.chunk.body.cursor(); cursor.statement !== undefined; cursor.advance()) {
						if (cursor.statement.kind === LuaSyntaxKind.ReturnStatement) continue;
						if (cursor.statement.kind !== LuaSyntaxKind.LocalAssignmentStatement)
							throw new Error(`Managed System entry '${managedSymbol}' admits only immutable module imports before its function body.`);
						const statement = cursor.statement as LuaLocalAssignmentStatement;
						const value = statement.values[0];
						if (statement.names.length !== 1
							|| statement.attributes[0] !== 'const' || statement.values.length !== 1
							|| value?.kind !== LuaSyntaxKind.CallExpression || value.callee.kind !== LuaSyntaxKind.IdentifierExpression
							|| value.callee.name !== 'require' || value.method !== null || value.arguments.length !== 1
							|| value.arguments[0].kind !== LuaSyntaxKind.StringLiteralExpression
							|| !moduleCompileContext.modulesByPath.get(toLuaModulePath(value.arguments[0].value))?.constModule)
							throw new Error(`Managed System entry '${managedSymbol}' admits only immutable module imports before its function body.`);
					}
					staticScope = new FunctionBuilder(programBuilder, null, {
						moduleId: module.path, protoId: id, functionDisplayName: managedSymbol,
						semantics, frontend, moduleCompileContext,
					});
					staticScope.compileStaticModuleScope(module.chunk);
				}
				const index = compileFunctionExpression(programBuilder, expression, staticScope, false,
					id, managedSymbol, module.path, semantics, frontend);
				if (!programBuilder.protoHasNoCaptures(index))
					throw new Error(`Managed System entry '${managedSymbol}' cannot capture runtime values.`);
				if (managedEntry.activationRecord !== undefined) {
					const record = programBuilder.types.resolve(module.path, { name: managedEntry.activationRecord, arrayLengths: [], span: expression.span });
					programBuilder.activationRecordWords.set(index, (record.size + 3) >>> 2);
				}
				if (managedEntry.callable) programBuilder.markStaticClosureProto(index);
				managedEntryProtos.set(managedSymbol, index);
			} catch (error) {
				compileErrors.push(toCompileError(error, module.path, 'module', sourceMaps));
			}
			continue;
		}
		// Const modules are compile-time symbol tables: their exports are inlined at
		// use sites, so they carry no runtime proto and are never statically initialized.
		const moduleInfo = moduleCompileContext.modulesByPath.get(module.path);
		if (moduleInfo && moduleInfo.constModule) {
			continue;
		}
		const reset = module.path === resetPath;
		const irq = module.path === irqPath, exception = module.path === exceptionPath;
		const moduleProtoId = reset ? buildResetProtoId(module.path) : irq ? buildInterruptProtoId(module.path)
			: exception ? buildExceptionProtoId(module.path) : buildModuleProtoId(module.path);
		const name = reset ? 'reset' : irq ? 'irq' : exception ? 'exception' : 'module';
		const builder = new FunctionBuilder(programBuilder, null, {
			moduleId: module.path,
			protoId: moduleProtoId,
			functionDisplayName: name,
			semantics: frontend.getFile(module.path),
			frontend,
			moduleCompileContext,
			// A hardware entry is a body, not an initializer publishing a module value.
			moduleCompileInfo: reset || irq || exception ? undefined : moduleInfo,
			exceptionEntry: irq || exception,
			rawSystemCode: reset || irq || exception,
		});
		try {
			builder.compileChunk(module.chunk);
			const instructionSet = builder.prepareInstructions();
			const protoIndex = programBuilder.addProto({
				entryPC: 0,
				codeLen: 0,
				numParams: 0,
				isVararg: false,
				maxStack: builder.getMaxStack(),
				captures: builder.getCaptures(),
				staticClosure: reset || irq || exception,
			}, builder, builder.getCaptureBindings(), moduleProtoId, name, instructionSet, frontend.getFile(module.path));
			if (reset) resetProtoIndex = protoIndex;
			else if (irq) irqProtoIndex = protoIndex;
			else if (exception) exceptionProtoIndex = protoIndex;
			else programBuilder.recordModuleProto(module.path, protoIndex);
		} catch (error) {
			compileErrors.push(toCompileError(error, module.path, 'module', sourceMaps));
		}
	}
	if (compileErrors.length > 0) {
		throw new Error(buildCompileFailureMessage(compileErrors));
	}
	const entrySemantics = frontend.getFile(chunk.locations.path);
	sectionInitProtoIndex = compileSectionInitProto(programBuilder, moduleId, chunk.locations.range(chunk.span), entrySemantics, frontend);
	if (irqPath === undefined) {
		irqProtoIndex = compileInterruptProto(programBuilder, moduleId, chunk.locations.range(chunk.span), entrySemantics, frontend);
	} else {
		if (irqProtoIndex < 0) throw new Error(`System interrupt module '${irqPath}' must be an authored executable source.`);
		if (programBuilder.staticModulePaths.includes(irqPath))
			throw new Error(`System interrupt module '${irqPath}' cannot be initialized as an ordinary module.`);
	}
	if (exceptionPath === undefined) {
		exceptionProtoIndex = compileExceptionProto(programBuilder, moduleId, chunk.locations.range(chunk.span), entrySemantics, frontend);
	} else {
		if (exceptionProtoIndex < 0) throw new Error(`System exception module '${exceptionPath}' must be an authored executable source.`);
		if (programBuilder.staticModulePaths.includes(exceptionPath))
			throw new Error(`System exception module '${exceptionPath}' cannot be initialized as an ordinary module.`);
	}
	if (programDomain === 'system') {
		for (let index = 0; index < runtimeModules.length; index += 1) {
			const path = runtimeModules[index].path;
			if (path !== resetPath && path !== irqPath && path !== exceptionPath && !managedEntryByPath.has(path))
				entryBuilder.markStaticModulePath(path);
		}
		if (managedEntries !== undefined) {
			for (const { path, symbol } of managedEntries) {
				if (!managedEntryProtos.has(symbol)) throw new Error(`Managed System entry '${symbol}' has no source body at '${path}'.`);
				if (programBuilder.staticModulePaths.includes(path))
					throw new Error(`Managed System entry '${symbol}' cannot be initialized as an ordinary module.`);
			}
		}
	}
	if (resetPath !== undefined) {
		if (resetProtoIndex === undefined) throw new Error(`System reset module '${resetPath}' must be an authored executable source.`);
		if (programBuilder.staticModulePaths.includes(resetPath))
			throw new Error(`System reset module '${resetPath}' cannot be initialized as an ordinary module.`);
	}
	const initParticipants = programBuilder.orderedInitParticipants(moduleId);
	if (initParticipants.length !== 0 || programBuilder.staticModulePaths.length !== 0) {
		initProtoIndex = compileInitProto(
			programBuilder,
			moduleId,
			chunk.locations.range(chunk.span),
			entrySemantics,
			frontend,
			initParticipants,
		);
	}
	startupProtoIndex = compileStartupProto(
		programBuilder,
		moduleId,
		options.entryOrigin ?? chunk.locations.range(chunk.span),
		entrySemantics,
		frontend,
		sectionInitProtoIndex,
		entryProtoIndex,
	);
	const {
		program,
		metadata: generatedMetadata,
		imageConstRelocs,
		constValueRelocs,
		rodataConstRelocs,
		data,
		bss,
		rodataBytes,
		rodataSymbols,
		staticModulePaths,
	} = programBuilder.buildProgram(initParticipants, frontend, sectionInitProtoIndex, new Set([startupProtoIndex, resetProtoIndex ?? startupProtoIndex, irqProtoIndex, exceptionProtoIndex,
		...(managedEntries ?? []).filter(entry => entry.hardware).map(entry => managedEntryProtos.get(entry.symbol)!),
		...(options.programDomain === 'system' ? options.physicalEntries ?? [] : []).map(entry => programBuilder.exportProtoIndex(entry.path, entry.exportPathKey)!),
	]));
	const metadata = mapProgramMetadataSourceRanges(generatedMetadata, sourceMaps);
	if (programDomain === 'system') {
		return {
			domain: 'system',
			program,
			metadata,
			entryProtoIndex,
			startupProtoIndex,
			resetProtoIndex: resetProtoIndex ?? startupProtoIndex,
			managedEntryProtos,
			sectionInitProtoIndex,
			irqProtoIndex,
			exceptionProtoIndex,
			initProtoIndex,
			moduleProtoMap: program.moduleProtoMap,
			staticModulePaths,
			recordTypes: records.ownTypes(), recordImports: records.importedTypes(), signatures: records.ownSignatures(), signatureImports: records.importedSignatures(),
			constRelocs: imageConstRelocs,
			constValueRelocs,
			rodataConstRelocs,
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
		initProtoIndex,
		moduleProtoMap: program.moduleProtoMap,
		staticModulePaths,
		recordTypes: records.ownTypes(), recordImports: records.importedTypes(), signatures: records.ownSignatures(), signatureImports: records.importedSignatures(),
		constRelocs: imageConstRelocs,
		constValueRelocs,
		rodataConstRelocs,
		data,
		bss,
		rodataBytes,
		rodataSymbols,
	};
}
// end normalized-body-acceptable
// end repeated-sequence-acceptable
