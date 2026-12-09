import { prepareNumericFor, advanceNumericFor } from './numeric_for';
import { formatFloatLiteral } from '../../common/number_format';
import { GcHeap, GcRootBank } from './gc_heap';
import { ConcatBuffer } from './concat_buffer';
import { drawRandom, seedRandom, LUA_RANDOM_STATE_BYTES } from './lua_random';
import { PendingMemoryKind, type PendingMemoryOperation } from './memory_operation';
import { valueAdd, valueSubtract, valueMultiply, valueDivide, valueFloorDivide, valueModulo, valuePower, valueNegate, integerOperand, wordOperand, } from './value_arithmetic';
import { numberToF32Bits } from '../../common/float32';
import { CART_ROM_BASE, CART_ROM_END, MAIN_RAM_SIZE, RAM_BASE, RAM_RECORD_WORD_MASK, SYSTEM_ROM_BASE, SYSTEM_ROM_SIZE } from '../../spec/bmsx/memory_map';
import { libraryString, libraryInteger, libraryToInteger, StringRange } from './string_library';
import { putTable } from './join_buffer';
import { PatternMatcher } from './string_pattern';
import { StringFormatter } from './string_format';
import { isRamStringId, StringPool, type StringId } from './string_pool';
import {
	NO_BLOCKED_MAPPED_WRITE,
	type MappedPageInvalidator,
	type Memory,
	type MemoryByteView,
} from '../memory/memory';
import {
	MAPPED_BUS_MASTER_CPU,
	mappedBusSignalsForCartridgeSlot,
	type MappedBusSignals,
} from '../memory/bus_signals';
import { readLE32 } from '../../common/endian';
import type { IrqController } from '../devices/irq/controller';
import { OpCode, decodeValueCount, encodeFixedValueCount, opcodeHasBranchTarget } from '../../spec/blua32/opcode';
import {
	BC_ARITH_FIRST_KV, BC_ARITH_FIRST_VV, BC_COUNT, BC_COMPARE_EXPECTED, BC_COMPARE_FIRST_KV, BC_COMPARE_FIRST_VK,
	BC_COMPARE_FIRST_VV, BC_COMPARE_OPERATIONS, BC_COMPARE_COUNT, BC_CYCLES, BC_MEMORY_KINDS, BC_LOAD_FIRST, BC_STORE_FIRST, Bc,
	type DecodedOperation,
} from '../../spec/blua32/bytecode';
import {
	cop0FieldImplemented,
	COP0_BAD_ADDRESS,
	COP0_CAUSE,
	COP0_EPC,
	COP0_EXEC,
	COP0_LUA_FAULT_REASON,
	COP0_STATUS,
	CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD,
	CPU_CAUSE_CODE_ADDRESS_ERROR_STORE,
	CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR,
	CPU_CAUSE_CODE_DATA_BUS_ERROR,
	CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE,
	CPU_CAUSE_CODE_RESERVED_INSTRUCTION,
	CPU_CAUSE_CODE_TRAP,
	CPU_CAUSE_IRQ,
	CPU_CAUSE_NMI,
	CPU_STATUS_CART_ENTRY,
	CPU_STATUS_INTERRUPT_ENABLE_CURRENT,
	CPU_STATUS_MODE_STACK_MASK,
	CPU_STATUS_RFE_RESTORE_MASK,
	CPU_STATUS_SYSTEM_ENTRY,
	CPU_STATUS_USER_MODE_CURRENT,
	LUA_FAULT_REASON_ASSIGN_NON_TABLE,
	LUA_FAULT_REASON_CALL_NON_FUNCTION,
	LUA_FAULT_REASON_EXPLICIT_ERROR,
	LUA_FAULT_REASON_INDEX_NAN,
	LUA_FAULT_REASON_INDEX_NIL,
	LUA_FAULT_REASON_INDEX_NON_TABLE,
	LUA_FAULT_REASON_INVALID_ARGUMENT,
	LUA_FAULT_REASON_INVALID_NEXT_KEY,
	LUA_FAULT_REASON_ITERATE_NON_TABLE,
	LUA_FAULT_REASON_METATABLE_LOOP,
	LUA_FAULT_REASON_OUT_OF_MEMORY,
	LUA_FAULT_REASON_UNKNOWN,
	LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION,
} from '../../spec/blua32/cop0';
import {
	INSTRUCTION_BYTES, instructionA, instructionB, instructionC, instructionD, instructionJ, instructionOp,
} from '../../spec/blua32/instruction_format';
import {
	BLUA32_CONSTANT_PAYLOAD_OFFSET,
	BLUA32_CONSTANT_RECORD_SIZE,
	BLUA32_CONSTANT_TAG_OFFSET,
	BLUA32_FUNCTION_ALIGNMENT,
	BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET,
	BLUA32_FUNCTION_RECORD_SIZE,
	BLUA32_FUNCTION_STATIC,
	BLUA32_FUNCTION_VARARG,
	BLUA32_GLOBAL_NAME_ADDRESS_OFFSET,
	BLUA32_GLOBAL_NAME_RECORD_SIZE,
	BLUA32_IMAGE_CONSTANT_COUNT_OFFSET,
	BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET,
	BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_HEADER_SIZE,
	BLUA32_IMAGE_MAGIC,
	BLUA32_IMAGE_MAGIC_OFFSET,
	BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET,
	BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET,
	BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET,
	BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET,
	BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET,
	BLUA32_TABLE_TEMPLATE_ARRAY_COUNT_OFFSET,
	BLUA32_TABLE_TEMPLATE_ENTRY_COUNT_OFFSET,
	BLUA32_TABLE_TEMPLATE_HEADER_SIZE,
	BLUA32_TABLE_TEMPLATE_KEYED_FIELD_COUNT_OFFSET,
	BLUA32_TABLE_TEMPLATE_VALUE_PAYLOAD_OFFSET,
	BLUA32_TABLE_TEMPLATE_VALUE_SIZE,
	BLUA32_TABLE_TEMPLATE_VALUE_TAG_OFFSET,
	blua32TableTemplateBytes,
	BLUA32_UPVALUE_INDEX_MASK,
	BLUA32_UPVALUE_IN_STACK_MASK,
	BLUA32_UPVALUE_IMMUTABLE_MASK,
	BLUA32_UPVALUE_RECORD_SIZE,
	Blua32ConstantTag,
} from '../../spec/blua32/image_format';
import {
	ExecutionAddressSpace,
	type Blua32ExecutionBoot,
} from '../execution_address_space';
import {
	EXECUTION_DOMAIN_COUNT,
	executionDomainBit,
	SYSTEM_EXECUTION_DOMAIN_ID,
	type ExecutionDomainId,
	type ExecutionDomainMask,
} from '../../spec/blua32/execution_domain';
import { MEMORY_ACCESS_KIND_ALIGNMENT_MASKS, MemoryAccessKind } from '../../spec/blua32/memory_access_kind';
import { ScratchBuffer } from '../../common/scratchbuffer';
import { luaFloatResultBits, luaShiftLeft, luaShiftRight, NumericOrder } from '../../spec/blua32/numeric';
import {
	MAPPED_PAGE_BYTE_MASK,
	MAPPED_PAGE_BYTE_SHIFT,
	mappedPageDomainIndex,
} from '../memory/mapped_page';
import { BuiltinFunctionId, BUILTIN_CYCLES, LUA_BOOT_PRIMITIVES } from '../../spec/blua32/builtin';
import {
	EMPTY_CALL_ARGS,
	VALUE_BYTES, ValueTag,
	valueTable, valueClosure, valueNil, valueInteger, valuePayload, valueFromTag, valueToByteString, isConcatOperand,
	canonicalTableKey, valueIsInteger, valueIsFloat, valueIsNumber, tableKeyIsGcIdentity, asInteger, asFloat, compareNumbers, valuesEqual, valueBuiltinFunction, valueString, valueBool, valueThread, asThread,
	isNil, isTruthy, valueTag, valueToInteger, valueFloatBits, valueIsNaN,
	valueTypeNameForLuaTag,
	type Value,
} from './value';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError, LuaThrownValueError } from './errors';
import {
	TableRecords, TableHeader, HASH_NODE_BYTES, TABLE_HASH_UNPROBED, HASH_STORE_DECLINED, TableLookupStatus, type TableLookupResult, type TableTemplate,
} from './table';
import * as Closure from './closure';
import { CLOSURE_BINDING_FLAGS, CLOSURE_CANONICAL, CLOSURE_PROTOTYPE_ADDRESS, sameFunctionPrototype, type FunctionPrototype } from './closure';
import { StaticClosureIndex } from './static_closure_index';
import * as Upvalue from './upvalue';
import { ValueSlots } from './value_slots';
import { GlobalBank, type GlobalBankState } from './global_bank';
import { BuiltinArgsView, BuiltinResults } from './builtin_values';
import {
	DISPATCH_CYCLES,
	DispatchOp,
	createPreparedCode,
	decodePreparedCode,
	decodePreparedWord,
	preparedWordCycles,
	readFunctionRecord,
	readPublishedPrototype,
	romFunctionVersionLane, closureVersionLane,
	RomFunctionLane,
	readRomFunctionDirectory,
	publishedFunctionAdmitsPc,
	FusionFirst, fusionFirst, arithmeticOperation,
	verifyInstructionWord, functionRegisterCapacity,
	type Blua32ExecutionImage,
	type ExecutionImageRelocation,
	type Blua32FunctionRecordLatch,
	type PreparedCode,
} from './execution_image';
import { FRAME_DETACHED_SLOTS, FRAME_SPECIAL_RETURN, FRAME_TYPE_DETACHED, FRAME_TYPE_MASK, frameLinkFlags, FRAME_IMPLICIT_RESULT, FRAME_NMI, FRAME_SLOT_CALLER_BASE, FRAME_SLOT_ENTRY_MULTRES, FRAME_SLOT_RECEIVER_BASE, FRAME_SLOT_RECEIVER_WORD, frameDetachedWord, FRAME_LINK_INDEX_SHIFT, FRAME_LINK_SLOT_SHIFT, frameLinkWord, FRAME_SLOT_TAG_MASK, FRAME_TYPE_VARG, PROTECTED_CALL_BYTES, FRAME_COMPLETION, FRAME_EXCEPTION, ProtectedCallKind, ProtectedField, PROTECTED_CALL_KIND_MASK, PROTECTED_HANDLER_SHIFT, MAX_MESSAGE_HANDLER_DEPTH, PROTECTED_VALUE_TAG_SHIFT, PROTECTED_CALL_PARENT, CONCAT_RESULT_BASE, concatResultBase, concatResultWord, PREDICATE_RESULT_BASE, CALL_RESULT_IMPLICIT, SINGLE_CALL_RESULT, DISCARD_CALL_RESULT, selectedCallResultCount, RESULT_FIELD_MASK, CallFrame } from './call_state';
import { Thread, ThreadStatus, THREAD_RECORD_KIND } from './thread';
import { FrameCursor, ThreadField, ThreadLayout, THREAD_CONTROL_COUNT_MASK, MAX_THREAD_VALUE_SLOTS } from './thread_record';
import { VALUE_SLOT_BYTES, VALUE_SLOT_WORDS } from './value_storage';
import { LuaAllocationMode, LuaHeap } from './lua_heap';
import { HeapAllocator } from './heap_allocator';
import {
	CpuExecutionBackend, CompiledBlockExit, COMPILED_BLOCK_THRESHOLD, COMPILED_SIDE_EXIT_THRESHOLD, COMPILED_SIDE_EXIT_TRIES,
	compiledBlockEndsBlock, compiledBlockComparison, compiledBlockHasContinuation, compiledBlockAdmits,
	type CompiledBlockExitSite,
} from './compiled_block';
import { CompiledCodeCache, compiledBlocksOf, linkCompiledBlock, setDispatchOp } from './compiled_code_cache';
import { CompiledSourceGraph, SourceWord } from './compiled_source_graph';
import { compileJavaScriptRegion, type CompiledRegion, type CompiledRegionRunState } from './compiled_region';

// start repeated-sequence-acceptable -- Lua VM/table/register hot paths deliberately keep short copy/update sequences inline.
// start normalized-body-acceptable -- Specialized Lua VM accessors stay split so the fast paths avoid dispatch helpers.



// Main RAM owns language heap and stack records; this state is CPU latches only.
export type CpuRuntimeState = {
	executionCartridgeSlot: ExecutionDomainId;
	programExecutionDomainId: ExecutionDomainId;
	systemGlobals: GlobalBankState;
	globals: GlobalBankState;
	executionResidencyMask: ExecutionDomainMask;
	constantPoolBases: number[];
	globalMapBases: number[];
	hardHalted: boolean;
	stringIndexTable: Value;
	rootThreadAddress: number;
	activeThreadAddress: number;
	completionThreadAddress: number;
	completionValues: Value[];
	lastExecutionDomainId: ExecutionDomainId;
	lastPc: number;
	/** The base of the frame that executed HALT; 0 without a latch. */
	/** HALT executed and no interrupt has been accepted since. */
	waitingForInterrupt: boolean;
	interruptEventPending: boolean;
	memoryWriteBlocked: boolean;
	memoryWriteBlockedAddress: number;
	pendingMemory: PendingMemoryOperation;
	pendingAllocation: PendingAllocation | null;
	statusWord: number;
	causeWord: number;
	epcWord: number;
	badAddressWord: number;
	luaFaultReasonWord: number;
	exceptionDomainWord: number;
	nmiReturnCauseWord: number;
	nmiReturnEpcWord: number;
	nmiReturnBadAddressWord: number;
	nmiReturnLuaFaultReasonWord: number;
	nmiReturnExceptionDomainWord: number;
	nonMaskableInterruptPending: boolean;
	yieldRequested: boolean;
};

export const enum AcceptedInterruptKind {
	None,
	Maskable,
	NonMaskable,
}

export const enum RunResult {
	Halted,
	Yielded,
	ExecutionStopped,
	ParkedAllocation,
	/** A completion frame returned to a live caller. */
	Returned,
}

export const enum CpuRunKind { Idle, Direct, Scheduled }

export const enum AllocationRecovery { None, Current, RetryCurrent, Fresh, RetryFresh }
export const enum PendingAllocationKind { TableAssignment, TableCreation, TemplateCopy }
type PendingAllocationOperands =
	| { kind: PendingAllocationKind.TableAssignment; receiver: number; key: Value; value: Value }
	| { kind: PendingAllocationKind.TableCreation; destination: number; arraySize: number; hashSize: number }
	// TDUP of the frame's image template with this ordinal.
	| { kind: PendingAllocationKind.TemplateCopy; destination: number; ordinal: number };

export type PendingAllocation = PendingAllocationOperands & {
	recovery: AllocationRecovery;
	instructionPc: number;
	lastPc: number;
	nextPc: number;
};
// Destination register of an unread concat prefix in a placement base word.
const CONCAT_DEST_MASK = 0x3fff;
const ALLOCATION_PARKED = Symbol('AllocationParked');
const SCALAR_DISPATCH = Symbol('ScalarDispatch');
const NO_COMPILED_REGIONS: ReadonlySet<CompiledRegion> = new Set();

/** Host-only configuration. Borrowed registers are read-only; never retain them or execute guest code. */
export type InstructionObserverBinding = {
	readonly points: readonly [ReadonlySet<number>, ReadonlySet<number>, ReadonlySet<number>];
	readonly observe: (domain: ExecutionDomainId, pc: number, registers: ValueSlots) => void;
};

export type ExecutionHook = (
	executionDomainId: ExecutionDomainId,
	pc: number,
) => boolean;


export class CPU implements MappedPageInvalidator {
	/** Current run grant; consumed by the caller, not checkpoint state. */
	public instructionBudgetRemaining: number = 0;
	public lastPc: number = 0;
	public readonly rootThread: Thread;
	public activeThread: Thread;
	private unpublishedRomMask: ExecutionDomainMask = 0;
	private readonly threadBanks: readonly Thread[];
	private completionThread = 0;
	private readonly inspectionThreadLayout = new ThreadLayout();
	private readonly inspectionThreadValues = new ValueSlots(0);
	// One cursor for a read of one frame, one for a walk over all of them: a visitor may read a frame.
	private readonly indexedFrame: FrameCursor;
	private readonly walkedFrame: FrameCursor;
	private readonly countedFrame: FrameCursor;
	public readonly memory: Memory;

	public readonly luaHeap: LuaHeap;
	public readonly heapAllocator: HeapAllocator;
	public readonly gc: GcHeap;
	public readonly stringPool: StringPool;
	private readonly stringRange: StringRange;
	private readonly patternMatcher: PatternMatcher;
	private readonly stringFormatter: StringFormatter;
	private concatKey!: StringId;
	private closeKey!: StringId;
	private callKey!: StringId;
	private equalKey!: StringId;
	private lessKey!: StringId;
	private lessEqualKey!: StringId;
	private metatableKey!: StringId;
	private toStringKey!: StringId;
	private nameKey!: StringId;
	private packCountKey!: StringId;
	private modeKey!: StringId;
	/** HALT is a state of the CPU, as WFI is on a conventional one: it ends when an exception is
	 * entered or a host call begins, whichever frame executed it. Guest code re-tests its condition. */
	private waitingForInterrupt = false;
	/** A completion frame returned to a live caller: the run ends (executeSpecialReturn). */
	private boundaryReturned = false;
	private interruptEventPending = false;
	private memoryWriteBlocked = false;
	private memoryWriteBlockedAddress = 0;
	private pendingAllocation: PendingAllocation | null = null;
	private runKind = CpuRunKind.Idle;
	private readonly concatBuffer = new ConcatBuffer();
	// Transient handoff while unwinding a method; never guest execution state.
	private returnedConcatBase = 0; private returnedConcatWord = 0;
	private readonly pendingMemory: PendingMemoryOperation = { kind: PendingMemoryKind.None, instructionPc: 0, nextPc: 0, address: 0, accessKind: MemoryAccessKind.Word, registerIndex: 0, wordCount: 0 };
	private currentInstructionPc = 0;
	private lastExecutionDomainId: ExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	private hardHalted = false;
	private readonly cop0Words = new Uint32Array(COP0_EXEC + 1);
	private exceptionDomainWord = 0;
	private nmiReturnCauseWord = 0;
	private nmiReturnEpcWord = 0;
	private nmiReturnBadAddressWord = 0;
	private nmiReturnLuaFaultReasonWord = 0;
	private nmiReturnExceptionDomainWord = 0;
	private nonMaskableInterruptPending = false;
	private systemExceptionFunctionAddress = 0;
	private yieldRequested = false;
	private threadSwitchRequested = false;
	private executionHook: ExecutionHook | null = null;
	private instructionObserver: InstructionObserverBinding | null = null;
	private executionHookDomainMask: ExecutionDomainMask = 0;
	private preMaskableInterruptExecutionHookDomainMask: ExecutionDomainMask = 0;
	private runEntry = this.runNormal;
	private compiledSourceGraph: CompiledSourceGraph | null = null;
	private readonly compiledCodeCache = new CompiledCodeCache();
	private readonly compiledRunState: CompiledRegionRunState = {
		remainingCycles: 0, memoryAddress: 0,
	};
	private readonly registerBuiltinArgsScratch = new ScratchBuffer<BuiltinArgsView>(
		() => new BuiltinArgsView(),
		1,
	);
	private registerBuiltinArgsScratchIndex = 0;
	private readonly builtinResultsScratch = new ScratchBuffer<BuiltinResults>(
		() => new BuiltinResults(),
		1,
	);
	private builtinResultsScratchIndex = 0;
	private readonly localRoots: Value[] = [];
	private localRootScopeDepth = 0;

	private readonly executionImagesByDomain: Array<Blua32ExecutionImage | null> =
		new Array<Blua32ExecutionImage | null>(EXECUTION_DOMAIN_COUNT).fill(null);
	private systemImage!: Blua32ExecutionImage;
	private activeExecutionImage!: Blua32ExecutionImage;
	private activeExecutionDomainId: ExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	private programExecutionDomainId: ExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	private executionBusSignals: MappedBusSignals = MAPPED_BUS_MASTER_CPU;
	private readonly functionRecordLatch: Blua32FunctionRecordLatch = {
		image: null!,
		busSignals: MAPPED_BUS_MASTER_CPU,
		romBacked: false,
		functionAddress: 0,
		codeAddress: 0,
		codeByteCount: 0,
		numParams: 0,
		maxStack: 0,
		flags: 0,
		upvalueTableAddress: 0,
		recordUpvalueCount: 0,
		executionDomainId: SYSTEM_EXECUTION_DOMAIN_ID,
	};
	private readonly executionReadView: MemoryByteView = {
		bytes: new Uint8Array(0),
		byteOffset: 0,
		byteLength: 0,
	};
	private readonly executionTableView: MemoryByteView = {
		bytes: new Uint8Array(0),
		byteOffset: 0,
		byteLength: 0,
	};
	private readonly latchedCallEntry: Closure.FunctionEntry = { codeAddress: 0, codeByteCount: 0, numParams: 0, maxStack: 0, flags: 0 };
	private readonly positionEntry: Closure.FunctionEntry = { codeAddress: 0, codeByteCount: 0, numParams: 0, maxStack: 0, flags: 0 };
	private readonly framePositions = (thread: number, index: number): number => this.readThreadFramePc(thread, index);
	// Operands decoded on demand for native compilation.
	private readonly decodedOperation: DecodedOperation = { op: OpCode.MOV, a: 0, b: 0, c: 0, bx: 0 };
	private readonly canonicalBinding: FunctionPrototype = { functionAddress: 0, codeAddress: 0, codeByteCount: 0, numParams: 0, maxStack: 0, flags: 0, upvalueTableAddress: 0, recordUpvalueCount: 0, executionDomainId: SYSTEM_EXECUTION_DOMAIN_ID };
	private readonly staticClosures = new StaticClosureIndex();
	private readonly systemGlobalBank: GlobalBank;
	private readonly globalBank: GlobalBank;
	private completionValueSlots = new ValueSlots(8);
	private completionValueCount = 0;
	private readonly luaFaultErrorStringIds: StringId[] = [];
	private readonly errorInErrorHandlingStringId: StringId;

	constructor(
		memory: Memory,
		private readonly irqController: IrqController,
		private readonly executionAddressSpace: ExecutionAddressSpace,
		// The interpreter is the default: on BMSX's high-level opcodes the
		// generated JavaScript costs more time, memory and warm-up than it saves.
		private readonly executionBackend = CpuExecutionBackend.Interpreter,
	) {
		this.memory = memory;
		this.indexedFrame = new FrameCursor(memory);
		this.walkedFrame = new FrameCursor(memory);
		this.countedFrame = new FrameCursor(memory);
		this.cop0Words[COP0_STATUS] = CPU_STATUS_CART_ENTRY;
		this.heapAllocator = new HeapAllocator(memory);
		this.luaHeap = new LuaHeap(this);
		this.stringPool = new StringPool(this.luaHeap, this.memory, this.heapAllocator);
		this.stringRange = new StringRange(this.stringPool);
		const indexKey = this.stringPool.intern('__index');
		const newIndexKey = this.stringPool.intern('__newindex');
		const lengthKey = this.stringPool.intern('__len');
		this.concatKey = this.stringPool.intern('__concat');
		this.closeKey = this.stringPool.intern('__close');
		this.callKey = this.stringPool.intern('__call');
		this.equalKey = this.stringPool.intern('__eq');
		this.lessKey = this.stringPool.intern('__lt');
		this.lessEqualKey = this.stringPool.intern('__le');
		this.metatableKey = this.stringPool.intern('__metatable');
		this.toStringKey = this.stringPool.intern('__tostring');
		this.nameKey = this.stringPool.intern('__name');
		this.packCountKey = this.stringPool.intern('n');
		this.modeKey = this.stringPool.intern('__mode');
		this.gc = new GcHeap(this, this.luaHeap, memory, this.heapAllocator, this.modeKey, indexKey, newIndexKey, lengthKey);
		this.patternMatcher = new PatternMatcher(this.stringPool);
		this.stringFormatter = new StringFormatter(this.gc, this.stringPool, this.concatBuffer, this.toStringKey, this.nameKey);
		this.systemGlobalBank = new GlobalBank(memory, this.gc);
		this.globalBank = new GlobalBank(memory, this.gc);
		this.errorInErrorHandlingStringId = this.stringPool.intern('error in error handling');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_UNKNOWN] = this.stringPool.intern('Attempted to get length of an unsupported value.');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_CALL_NON_FUNCTION] = this.stringPool.intern('Attempted to call a non-function value.');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_INDEX_NON_TABLE] = this.stringPool.intern('Attempted to index field on a non-table value.');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_ASSIGN_NON_TABLE] = this.stringPool.intern('Attempted to assign to a non-table value.');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_INDEX_NIL] = this.stringPool.intern('Table index is nil.');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_METATABLE_LOOP] = this.stringPool.intern('Metatable index chain too long.');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_ITERATE_NON_TABLE] = this.stringPool.intern('Attempted to iterate a non-table value.');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION] = this.stringPool.intern('xpcall error handler must be a function.');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_EXPLICIT_ERROR] = this.stringPool.intern('<no error object>');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_OUT_OF_MEMORY] = this.stringPool.intern('Out of memory.');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_INVALID_ARGUMENT] = this.stringPool.intern('Invalid argument.');
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_INVALID_NEXT_KEY] = this.stringPool.intern("invalid key to 'next'");
		this.luaFaultErrorStringIds[LUA_FAULT_REASON_INDEX_NAN] = this.stringPool.intern('Table index is NaN.');
		this.rootThread = new Thread(this.gc);
		this.threadBanks = [this.rootThread, new Thread(this.gc), new Thread(this.gc)];
		this.rootThread.bindAddress(this.createThread(0));
		this.rootThread.bindStack();
		this.rootThread.status = ThreadStatus.Running;
		this.activeThread = this.rootThread;
		this.completionThread = this.rootThread.address;
		this.memory.attachMappedPageInvalidator(this);
	}

	public createTable(arraySize: number = 0, hashSize: number = 0): number {
		return this.allocateTable(arraySize, hashSize, LuaAllocationMode.Direct);
	}

	// The record and both parts in one admission (lj_tab.c newtab).
	private reserveTableRecord(arraySize: number, hashNodes: number, mode: LuaAllocationMode): number {
		return this.luaHeap.allocateRecord(TableRecords.HEADER_BYTES, true, VALUE_BYTES * arraySize,
			TableHeader.ArrayStorage, valueNil(), valueNil(), valueNil(), TableRecords.HEADER_BYTES + TableRecords.storageBytes(arraySize, hashNodes), mode, TableRecords.hashStorageBytes(hashNodes), TableHeader.HashStorage);
	}

	public allocateTable(arraySize: number, hashSize: number, mode: LuaAllocationMode): number {
		const hashCapacity = TableRecords.hashCapacity(hashSize);
		const address = this.reserveTableRecord(arraySize, hashCapacity, mode);
		if (address === 0) return 0;
		this.gc.tables.initialize(address, arraySize, hashCapacity);
		this.gc.publishObject(address);
		if (this.localRootScopeDepth > 0) this.localRoots.push(valueTable(address));
		return address;
	}

	// lj_tab.c lj_tab_dup.
	public allocateTemplateTable(source: TableTemplate, mode: LuaAllocationMode): number {
		const address = this.reserveTableRecord(source.arraySize, source.hashSize, mode);
		if (address === 0) return 0;
		this.gc.tables.initializeFromTemplate(address, source);
		this.gc.publishObject(address);
		if (this.localRootScopeDepth > 0) this.localRoots.push(valueTable(address));
		return address;
	}

	/** Synchronous host materialization owns roots until VM call admission. */
	public acquireLocalRoots(): number {
		const base = this.localRoots.length;
		this.stringPool.beginLocalRoots();
		this.localRootScopeDepth += 1;
		return base;
	}

	public releaseLocalRoots(base: number): void {
		this.localRoots.length = base;
		this.localRootScopeDepth -= 1;
		this.stringPool.endLocalRoots();
	}

	private ensureStackCapacity(size: number, root: Value): void {
		const thread = this.activeThread, current = thread.stackRegisters.capacity();
		if (size > current) thread.resizeStack(Math.max(8, 1 << (32 - Math.clz32(size - 1))), root);
	}

	private clearCompletionValues(): void {
		this.completionValueSlots.clear(this.completionValueCount);
		this.completionValueCount = 0;
	}

	private latchCompletionValues(
		source: ValueSlots,
		sourceBase: number,
		sourceCount: number,
	): void {
		if (sourceCount > this.completionValueSlots.capacity()) {
			let capacity = this.completionValueSlots.capacity() * 2;
			while (capacity < sourceCount) {
				capacity *= 2;
			}
			this.completionValueSlots = new ValueSlots(capacity);
		} else {
			this.completionValueSlots.clear(this.completionValueCount);
		}
		source.copyRangeTo(this.completionValueSlots, 0, sourceBase, sourceCount);
		this.completionValueCount = sourceCount;
	}

	private acquireRegisterBuiltinArgs(): BuiltinArgsView {
		const args = this.registerBuiltinArgsScratch.get(this.registerBuiltinArgsScratchIndex);
		this.registerBuiltinArgsScratchIndex += 1;
		return args;
	}

	private releaseRegisterBuiltinArgs(args: BuiltinArgsView): void {
		args.clear();
		this.registerBuiltinArgsScratchIndex -= 1;
	}

	private acquireBuiltinResults(): BuiltinResults {
		const results = this.builtinResultsScratch.get(this.builtinResultsScratchIndex);
		this.builtinResultsScratchIndex += 1;
		return results;
	}

	private releaseBuiltinResults(results: BuiltinResults): void {
		results.clear();
		this.builtinResultsScratchIndex -= 1;
	}

	private finishTableRead(frame: CallFrame, destination: number, key: Value, result: TableLookupResult): boolean {
		if (result.status === TableLookupStatus.NonTable) throw new LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
		if (result.status === TableLookupStatus.ChainExhausted) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
		if (result.status === TableLookupStatus.Resolved) {
			frame.registers.set(destination, result.value);
			return false;
		}
		if (this.invokeImplicit(frame, result.value, destination, SINGLE_CALL_RESULT, valueTable(result.receiver), key)) this.finishConcatReturns();
		return true;
	}
	private registerClosingSlot(frame: CallFrame, a: number): void {
		const tag = frame.registers.getTag(a);
		if (tag <= ValueTag.False) return;
		if (tag !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const address = frame.registers.getPayload(a);
		if (isNil(this.gc.tables.metafield(address, this.closeKey)))
			throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		frame.thread.pushProtectedCall(ProtectedCallKind.ClosingSlot, false, a, 0, valueTable(address));
	}

	private invokeCallableTable(frame: CallFrame, dest: number, result: number, target: Value, base: number, count: number,
		continuation: number, adjacent: boolean, detached?: ValueSlots): boolean {
		const first = this.localRoots.length;
		let scratch: BuiltinResults | undefined;
		try {
			do {
				if (this.localRoots.length - first === 15) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
				this.localRoots.push(target);
				target = this.gc.tables.metafield(valuePayload(target), this.callKey);
			} while (valueTag(target) === ValueTag.Table);
			const tag = valueTag(target);
			if (tag !== ValueTag.Closure && tag !== ValueTag.BuiltinFunction) throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
			const depth = this.localRoots.length - first;
			this.localRoots.push(target);
			if (!detached && frame.stackBase + base + count > frame.thread.stackRegisters.capacity())
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			if (adjacent && depth === 1) {
				// f(...) already has f before its arguments. A builtin handler borrows
				// [f,args] as they lie. A closure handler needs its frame slot below
				// its first argument, which is f itself: the arguments move up by one
				// inside the caller's window (LuaJIT lj_meta_call).
				if (tag === ValueTag.Closure) {
					const registers = this.ensureRegisterCapacity(frame, base + count, target);
					registers.copyRangeTo(registers, base, base - 1, count + 1);
				} else --base;
				++count;
			} else {
				scratch = this.acquireBuiltinResults();
				const slots = scratch.slots;
				slots.reserveCapacity(depth + count);
				for (let i = 0; i < depth; ++i) slots.set(i, this.localRoots[first + depth - 1 - i]);
				(detached ?? frame.thread.stackRegisters).copyRangeTo(slots, depth, detached ? base : frame.stackBase + base, count);
				detached = slots; base = 0; count += depth;
			}
			if (continuation >= 0) { this.invokeProtectedTarget(continuation, target, base, count, detached); return false; }
			if (tag === ValueTag.Closure) {
				// A push on the caller's registers is the ordinary CALL path: its receiver
				// is the CALL word. An implicit invocation never borrows registers.
				this.pushFrame(valuePayload(target), detached ?? frame, 0, base, count, dest, result);
				return true;
			}
			if (this.runBuiltinFunction(valuePayload(target), frame, dest, result, count, detached, base)) this.finishConcatReturns();
			return false;
		} finally {
			if (scratch) this.releaseBuiltinResults(scratch);
			this.localRoots.length = first;
		}
	}

	private invokeImplicit(frame: CallFrame, method: Value, destination: number, result: number,
		receiver: Value, operand?: Value, assignment?: Value): boolean {
		const args = this.acquireRegisterBuiltinArgs();
		const rootBase = this.localRoots.length;
		this.localRoots.push(method, receiver);
		if (operand !== undefined) this.localRoots.push(operand);
		if (assignment !== undefined) this.localRoots.push(assignment);
		args.bindDetached(receiver, operand, assignment);
		try {
			switch (valueTag(method)) {
				case ValueTag.Closure: {
					const closure = valuePayload(method);
					this.pushFrame(closure, args.registers, 0, 0, args.length, destination, result);
					return false;
				}
				case ValueTag.BuiltinFunction:
					return this.runBuiltinFunction(valuePayload(method), frame, destination, result, args.length, args.registers, 0);
				case ValueTag.Table:
					this.invokeCallableTable(frame, destination, result, method, 0, args.length, -1, false, args.registers);
					return false;
				default: throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
			}
		} finally {
			this.localRoots.length = rootBase;
			this.releaseRegisterBuiltinArgs(args);
		}
	}
	private loadTableIndex(base: Value, key: Value, frame: CallFrame, targetIndex: number): boolean {
		const result = this.gc.tables.lookup;
		this.gc.tables.resolveIndex(base, key, result);
		return this.finishTableRead(frame, targetIndex, key, result);
	}
	private storeTableIndex(frame: CallFrame, base: Value, key: Value, value: Value): boolean {
		if (valueTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
		const tables = this.gc.tables;
		const integerKey = valueToInteger(key);
		if (integerKey !== null && tables.storeIntegerArrayKey(valuePayload(base), integerKey, valueTag(value), valuePayload(value))) return false;
		const assignment = this.gc.tables.lookup;
		tables.resolveAssignment(base, key, assignment);
		if (this.finishTableAssignment(frame, key, value, assignment)) return true;
		const receiver = assignment.receiver;
		if (this.runKind === CpuRunKind.Scheduled) {
			if (tables.assignScheduled(receiver, key, value, valueTag(key) === ValueTag.String ? assignment.slot : TABLE_HASH_UNPROBED) === HASH_STORE_DECLINED)
				return this.parkTableWrite(frame, receiver, key, value);
		} else if (valueTag(key) === ValueTag.String) tables.storeStringKey(receiver, valuePayload(key), valueTag(value), valuePayload(value), assignment.slot);
		else tables.set(receiver, key, value);
		return false;
	}
	public allocationParked(): boolean { return this.pendingAllocation !== null; }

	private retireNewTable(frame: CallFrame, destination: number, address: number): void {
		frame.registers.setTable(destination, address);
	}

	private executeSetList(frame: CallFrame, a: number, offset: number): void {
		const registers = frame.registers;
		if (registers.getTag(a) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const count = frame.top - a - 1;
		// An open SETLIST consumes MULTRES; it does not produce one, so Top is
		// left as is (C++ CPU::executeSetList).
		if (count > 0) this.gc.tables.writeArrayRange(registers.getPayload(a), offset, registers, a + 1, count);
	}

	private executeNewTable(frame: CallFrame, destination: number, arraySize: number, hashSize: number): boolean {
		const mode = this.runKind === CpuRunKind.Scheduled ? LuaAllocationMode.Scheduled : LuaAllocationMode.Direct;
		const address = this.allocateTable(arraySize, hashSize, mode);
		if (address !== 0) {
			this.retireNewTable(frame, destination, address);
			return true;
		}
		this.parkAllocation(frame, { kind: PendingAllocationKind.TableCreation, destination, arraySize, hashSize });
		return false;
	}

	private executeTemplateCopy(frame: CallFrame, destination: number, ordinal: number): boolean {
		const mode = this.runKind === CpuRunKind.Scheduled ? LuaAllocationMode.Scheduled : LuaAllocationMode.Direct;
		const address = this.allocateTemplateTable(frame.executionImage.tableTemplates[ordinal], mode);
		if (address !== 0) {
			this.retireNewTable(frame, destination, address);
			return true;
		}
		this.parkAllocation(frame, { kind: PendingAllocationKind.TemplateCopy, destination, ordinal });
		return false;
	}

	private markPendingAllocationRoots(heap: GcHeap, pending: PendingAllocation): void {
		if (pending.kind !== PendingAllocationKind.TableAssignment) return;
		heap.markValue(valueTable(pending.receiver));
		heap.markValue(pending.key);
		heap.markValue(pending.value);
	}

	private parkTableWrite(frame: CallFrame, receiver: number, key: Value, value: Value): boolean {
		this.parkAllocation(frame, { kind: PendingAllocationKind.TableAssignment, receiver, key: canonicalTableKey(key), value });
		return true;
	}

	private parkAllocation(frame: CallFrame, operands: PendingAllocationOperands): void {
		this.pendingAllocation = {
			recovery: this.gc.active() ? AllocationRecovery.Current : AllocationRecovery.Fresh,
			instructionPc: this.currentInstructionPc, lastPc: this.lastPc, nextPc: frame.pc,
			...operands,
		};
		frame.pc = this.currentInstructionPc;
		// The final root head visits parked operands after detaching the
		// changed queue and before clearing weak references.
	}

	public allocationReady(): boolean {
		const recovery = this.pendingAllocation?.recovery;
		return recovery === AllocationRecovery.RetryCurrent || recovery === AllocationRecovery.RetryFresh;
	}

	public advanceAllocationRecovery(): boolean {
		const write = this.pendingAllocation!;
		if (write.recovery === AllocationRecovery.RetryCurrent || write.recovery === AllocationRecovery.RetryFresh) return false;
		this.gc.step(valueNil(), valueNil(), valueNil());
		if (!this.gc.active()) write.recovery = write.recovery === AllocationRecovery.Current
			? AllocationRecovery.RetryCurrent : AllocationRecovery.RetryFresh;
		return true;
	}

	public resumeAllocation(): void {
		const pending = this.pendingAllocation!;
		const frame = this.activeThread.currentFrame!;
		this.currentInstructionPc = pending.instructionPc;
		this.lastPc = pending.lastPc;
		let retired: boolean;
		if (pending.kind === PendingAllocationKind.TableAssignment) {
			retired = this.gc.tables.resumeAssignment(pending.receiver, pending.key, pending.value);
		} else {
			const address = pending.kind === PendingAllocationKind.TableCreation
				? this.allocateTable(pending.arraySize, pending.hashSize, LuaAllocationMode.Retry)
				: this.allocateTemplateTable(frame.executionImage.tableTemplates[pending.ordinal], LuaAllocationMode.Retry);
			retired = address !== 0;
			if (retired) this.retireNewTable(frame, pending.destination, address);
		}
		if (retired) {
			frame.pc = pending.nextPc;
			this.pendingAllocation = null;
			return;
		}
		if (pending.recovery === AllocationRecovery.RetryCurrent) {
			pending.recovery = AllocationRecovery.Fresh;
			return;
		}
		this.pendingAllocation = null;
		this.handleRunLoopError(LUA_OUT_OF_MEMORY_SIGNAL);
	}

	private finishTableAssignment(frame: CallFrame, key: Value, value: Value, assignment: TableLookupResult): boolean {
		if (assignment.status === TableLookupStatus.Store) return false;
		if (assignment.status === TableLookupStatus.ChainExhausted) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
		if (assignment.status === TableLookupStatus.NonTable) throw new LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
		if (this.invokeImplicit(frame, assignment.value, 0, DISCARD_CALL_RESULT, valueTable(assignment.receiver), key, value)) this.finishConcatReturns();
		return true;
	}
	private storeTableFieldIndex(frame: CallFrame, base: Value, key: StringId, value: Value, ownSlot = TABLE_HASH_UNPROBED): boolean {
		if (valueTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
		const tables = this.gc.tables;
		const tag = valueTag(value), word = valuePayload(value);
		const assignment = this.gc.tables.lookup, field = valueString(key);
		tables.resolveAssignment(base, field, assignment, true, ownSlot);
		if (this.finishTableAssignment(frame, field, value, assignment)) return true;
		const slot = this.runKind === CpuRunKind.Scheduled
			? tables.assignScheduled(assignment.receiver, field, value, assignment.slot)
			: tables.storeStringKey(assignment.receiver, key, tag, word, assignment.slot);
		if (slot === HASH_STORE_DECLINED) return this.parkTableWrite(frame, assignment.receiver, field, value);
		return false;
	}
	private finishOperatorResult(frame: CallFrame, dest: number, word: number, first: Value): void {
		if (!(dest & PREDICATE_RESULT_BASE)) {
			const slot = (dest & RESULT_FIELD_MASK) + ((word >>> 16) & RESULT_FIELD_MASK);
			frame.registers.set(slot, first);
			this.returnedConcatBase = dest; this.returnedConcatWord = word;
			return;
		}
		if (isTruthy(first) !== ((dest & 1) !== 0)) {
			this.resumeFrameBank(frame);
			this.skipNextInstruction(frame);
		}
	}

	private executeDeferredComparison(frame: CallFrame, op: OpCode, expected: boolean, left: Value, right: Value): void {
		const key = op === OpCode.EQ ? this.equalKey : op === OpCode.LT ? this.lessKey : this.lessEqualKey;
		let method = valueTag(left) === ValueTag.Table ? this.gc.tables.metafield(valuePayload(left), key) : valueNil();
		if (isNil(method) && left !== right && valueTag(right) === ValueTag.Table)
			method = this.gc.tables.metafield(valuePayload(right), key);
		if (!isNil(method)) {
			if (this.invokeImplicit(frame, method, PREDICATE_RESULT_BASE | +expected, SINGLE_CALL_RESULT, left, right)) this.finishConcatReturns();
			return;
		}
		if (op !== OpCode.EQ) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		if (expected) this.skipNextInstruction(frame);
	}

	private executeLength(frame: CallFrame, destination: number, source: number): boolean {
		const registers = frame.registers;
		switch (registers.getTag(source)) {
			case ValueTag.String:
				registers.setInteger(destination, this.stringPool.byteLength(registers.getStringId(source)));
				return false;
			case ValueTag.Table: {
				const record = registers.getPayload(source);
				const method = this.gc.tables.metafield(record, this.gc.lengthKey);
				if (!isNil(method)) {
					const operand = valueTable(record);
					if (this.invokeImplicit(frame, method, destination, SINGLE_CALL_RESULT, operand, operand)) this.finishConcatReturns();
					return true;
				}
				const boundary = this.gc.tables.length(record);
				registers.setInteger(destination, boundary);
				return false;
			}
			default: throw new LuaExecutionError(LUA_FAULT_REASON_UNKNOWN);
		}
	}

	private clearCallStack(): void {
		this.abortStalledMemoryWrite();
		for (;;) {
			this.activeThread.protectedDepth = 0;
			this.activeThread.closeUpvalues(0);
			while (this.activeThread.currentFrame !== null) this.leaveFrame(this.activeThread);
			this.activeThread.stackRegisters.clear(this.activeThread.stackRegisters.capacity());
			this.activeThread.stackTop = 0;
			const thread = this.activeThread;
			thread.status = ThreadStatus.Dead;
			thread.entry = 0;
			thread.error = valueNil();
			if (thread === this.rootThread) break;
			const resumer = thread.resumer;
			thread.resumer = 0;
			this.activeThread = resumer === 0 ? this.rootThread : this.bindThread(resumer);
		}
		this.rootThread.status = ThreadStatus.Running;
		this.completionThread = this.rootThread.address;
		this.threadSwitchRequested = false;
	}

	public reset(): void {
		this.compiledCodeCache.retireAll();
		const systemBoot = this.executionAddressSpace.resolveSystemDomain();
		const systemResetFunctionAddress = systemBoot.startupFunctionAddress;
		this.clearCompletionValues();
		this.clearCallStack();
		for (let index = 1; index < this.threadBanks.length; ++index) this.threadBanks[index].bindAddress(0);
		this.gc.stringIndexTable = valueNil();
		this.waitingForInterrupt = false;
		this.interruptEventPending = false;
		this.memoryWriteBlocked = false;
		this.memoryWriteBlockedAddress = 0;
		this.pendingMemory.kind = PendingMemoryKind.None;
		this.pendingAllocation = null;
		this.hardHalted = false;
		this.programExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
		this.cop0Words[COP0_STATUS] = CPU_STATUS_SYSTEM_ENTRY;
		this.cop0Words[COP0_CAUSE] = 0;
		this.cop0Words[COP0_EPC] = 0;
		this.cop0Words[COP0_BAD_ADDRESS] = 0;
		this.cop0Words[COP0_LUA_FAULT_REASON] = 0;
		this.exceptionDomainWord = 0;
		this.nmiReturnCauseWord = 0;
		this.nmiReturnEpcWord = 0;
		this.nmiReturnBadAddressWord = 0;
		this.nmiReturnLuaFaultReasonWord = 0;
		this.nmiReturnExceptionDomainWord = 0;
		this.nonMaskableInterruptPending = false;
		this.yieldRequested = false;
		this.staticClosures.clear();
		this.memory.clearMappedPageWriteWatches();
		if (!this.setProgramHeapFloor(systemBoot.staticEnd)) { this.hardHalt(); return; }
		for (const image of this.executionImagesByDomain) if (image !== null) this.releaseImageData(image);
		this.executionImagesByDomain.fill(null);
		this.unpublishedRomMask = 0;
		this.stringPool.clearRomTables();
		this.systemImage = this.activateExecutionImage(systemBoot);
		this.executionImagesByDomain[SYSTEM_EXECUTION_DOMAIN_ID + 1] = this.systemImage;
		this.systemExceptionFunctionAddress = systemBoot.exceptionFunctionAddress;
		this.latchActiveExecutionImage(SYSTEM_EXECUTION_DOMAIN_ID, this.systemImage);
		if (!this.readFunctionRecordOnBus(this.systemImage, systemResetFunctionAddress, this.executionBusSignals)) {
			this.hardHalt();
			return;
		}
		this.pushFrame(
			this.staticClosureFromLatch(),
			EMPTY_CALL_ARGS,
			0,
		);
		this.collectTrackedHeapBytes();
	}

	public installBootPrimitives(): void {
		for (let index = 0; index < LUA_BOOT_PRIMITIVES.length; index += 1) {
			const primitive = LUA_BOOT_PRIMITIVES[index];
			this.setSystemGlobalByKey(
				this.stringPool.intern(primitive.name),
				valueBuiltinFunction(primitive.id),
			);
		}
	}

	public clearExecutionEnvironment(): void {
		this.clearCompletionValues();
		this.clearCallStack();
		this.systemGlobalBank.clear();
		this.globalBank.clear();
	}


	private decodeConstantPool(
		executionDomainId: ExecutionDomainId,
		tableAddress: number,
		constSlots: Uint32Array,
	): void {
		if ((constSlots.length >>> 1) === 0) {
			return;
		}
		this.executionAddressSpace.bindReadOnlyView(
			executionDomainId,
			tableAddress,
			(constSlots.length >>> 1) * BLUA32_CONSTANT_RECORD_SIZE,
			this.executionTableView,
		);
		const bytes = this.executionTableView.bytes;
		const byteOffset = this.executionTableView.byteOffset;
		for (let index = 0; index < (constSlots.length >>> 1); index += 1) {
			const recordOffset = index * BLUA32_CONSTANT_RECORD_SIZE;
			const recordByteOffset = byteOffset + recordOffset;
			switch (readLE32(bytes, recordByteOffset + BLUA32_CONSTANT_TAG_OFFSET)) {
				case Blua32ConstantTag.Nil:
					constSlots[2 * index] = 0;
					constSlots[2 * index + 1] = ValueTag.Nil;
					break;
				case Blua32ConstantTag.False:
					constSlots[2 * index] = 0;
					constSlots[2 * index + 1] = ValueTag.False;
					break;
				case Blua32ConstantTag.True:
					constSlots[2 * index] = 0;
					constSlots[2 * index + 1] = ValueTag.True;
					break;
				case Blua32ConstantTag.Integer:
					constSlots[2 * index + 1] = ValueTag.Integer;
					constSlots[2 * index] = readLE32(bytes, recordByteOffset + BLUA32_CONSTANT_PAYLOAD_OFFSET); break;
				case Blua32ConstantTag.Float:
					constSlots[2 * index + 1] = ValueTag.Float;
					constSlots[2 * index] = readLE32(bytes, recordByteOffset + BLUA32_CONSTANT_PAYLOAD_OFFSET); break;
				case Blua32ConstantTag.String:
					constSlots[2 * index + 1] = ValueTag.String;
					constSlots[2 * index] = this.stringPool.resolveImageRecord(
						executionDomainId,
						readLE32(bytes, recordByteOffset + BLUA32_CONSTANT_PAYLOAD_OFFSET),
					);
					break;
				default:
					throw new Error('BLua32 constant tag is invalid.');
			}
		}
	}

	// lj_bcread.c bcread_ktab: each template is built with the string identities
	// of this activation; its parts are presized for every keyed field. A restore
	// finds the identities its saved RAM holds instead of retaining them again.
	private installTableTemplates(domain: ExecutionDomainId, address: number, count: number, restoring: boolean,
		roots: StringId[]): TableTemplate[] {
		const templates: TableTemplate[] = [];
		for (let index = 0; index < count; ++index) {
			this.executionAddressSpace.bindReadOnlyView(domain, address, BLUA32_TABLE_TEMPLATE_HEADER_SIZE, this.executionTableView);
			let { bytes, byteOffset } = this.executionTableView;
			const arraySize = readLE32(bytes, byteOffset + BLUA32_TABLE_TEMPLATE_ARRAY_COUNT_OFFSET);
			const entryCount = readLE32(bytes, byteOffset + BLUA32_TABLE_TEMPLATE_ENTRY_COUNT_OFFSET);
			const keyedFields = readLE32(bytes, byteOffset + BLUA32_TABLE_TEMPLATE_KEYED_FIELD_COUNT_OFFSET);
			if (arraySize > MAIN_RAM_SIZE / VALUE_BYTES || keyedFields > MAIN_RAM_SIZE / HASH_NODE_BYTES || entryCount > keyedFields) {
				throw new Error('BLua32 table template exceeds main RAM.');
			}
			const recordBytes = blua32TableTemplateBytes(arraySize, entryCount);
			this.executionAddressSpace.bindReadOnlyView(domain, address, recordBytes, this.executionTableView);
			({ bytes, byteOffset } = this.executionTableView);
			const entryValue = (entry: number): Value => {
				const payload = readLE32(bytes, entry + BLUA32_TABLE_TEMPLATE_VALUE_PAYLOAD_OFFSET);
				switch (readLE32(bytes, entry + BLUA32_TABLE_TEMPLATE_VALUE_TAG_OFFSET)) {
					case Blua32ConstantTag.Nil: return valueNil();
					case Blua32ConstantTag.False: return valueBool(false);
					case Blua32ConstantTag.True: return valueBool(true);
					case Blua32ConstantTag.Integer: return valueInteger(payload);
					case Blua32ConstantTag.Float: return valueFloatBits(payload);
					case Blua32ConstantTag.String: {
						const id = restoring ? this.stringPool.findImageRecord(domain, payload) : this.stringPool.resolveImageRecord(domain, payload);
						if (isRamStringId(id)) roots.push(id);
						return valueString(id);
					}
					default: throw new Error('BLua32 table template value tag is invalid.');
				}
			};
			const template = TableRecords.createTemplate(arraySize, TableRecords.hashCapacity(keyedFields));
			let entry = byteOffset + BLUA32_TABLE_TEMPLATE_HEADER_SIZE;
			for (let slot = 1; slot <= arraySize; ++slot, entry += BLUA32_TABLE_TEMPLATE_VALUE_SIZE) {
				TableRecords.setTemplateEntry(template, valueInteger(slot), entryValue(entry));
			}
			for (let pair = 0; pair < entryCount; ++pair, entry += 2 * BLUA32_TABLE_TEMPLATE_VALUE_SIZE) {
				const key = canonicalTableKey(entryValue(entry));
				if (isNil(key) || valueIsNaN(key)) throw new Error('BLua32 table template key is invalid.');
				TableRecords.setTemplateEntry(template, key, entryValue(entry + BLUA32_TABLE_TEMPLATE_VALUE_SIZE));
			}
			TableRecords.finishTemplate(template, this.gc.tables.newIndexKey);
			templates.push(template);
			address += recordBytes;
		}
		return templates;
	}

	private releaseImageData(image: Blua32ExecutionImage): void {
		const names = image.globalMapBase, constants = image.constantBase;
		if (names !== 0) {
			image.globalMapBase = 0;
			this.luaHeap.releaseRecord(names, 4 * (image.globalNameCount + image.systemNameCount));
		}
		if (constants !== 0) {
			image.constantBase = 0;
			this.luaHeap.releaseRecord(constants, VALUE_SLOT_BYTES * (image.constSlots.length >>> 1));
		}
	}

	private registerGlobalNames(domain: ExecutionDomainId, tableAddress: number, nameCount: number, bank: GlobalBank, destination: number): void {
		if (nameCount === 0) return;
		this.executionAddressSpace.bindReadOnlyView(domain, tableAddress,
			nameCount * BLUA32_GLOBAL_NAME_RECORD_SIZE, this.executionTableView);
		const { bytes, byteOffset } = this.executionTableView;
		for (let index = 0; index < nameCount; ++index) {
			const record = byteOffset + index * BLUA32_GLOBAL_NAME_RECORD_SIZE;
			const key = this.stringPool.resolveImageRecord(domain, readLE32(bytes, record + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET));
			this.memory.writeRamRecordWord(destination + 4 * index, bank.registerName(key));
		}
	}

	private readExecutionImageHeader(executionBoot: Blua32ExecutionBoot) {
		this.executionAddressSpace.bindReadOnlyView(
			executionBoot.executionDomainId,
			executionBoot.imageAddress,
			BLUA32_IMAGE_HEADER_SIZE,
			this.executionReadView,
		);
		const { bytes, byteOffset } = this.executionReadView;
		if (readLE32(bytes, byteOffset + BLUA32_IMAGE_MAGIC_OFFSET) !== BLUA32_IMAGE_MAGIC) {
			throw new Error('BLua32 image magic is invalid.');
		}
		const constantCount = readLE32(bytes, byteOffset + BLUA32_IMAGE_CONSTANT_COUNT_OFFSET);
		const globalNameCount = readLE32(bytes, byteOffset + BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET);
		const systemGlobalNameCount = readLE32(bytes, byteOffset + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET);
		if (constantCount > MAIN_RAM_SIZE / 5 || globalNameCount + systemGlobalNameCount > MAIN_RAM_SIZE / 4) {
			throw new Error('BLua32 image bank extents exceed main RAM.');
		}
		return {
			constantTableAddress: readLE32(bytes, byteOffset + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET),
			constantCount,
			globalNameTableAddress: readLE32(bytes, byteOffset + BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET),
			globalNameCount,
			systemGlobalNameTableAddress: readLE32(bytes, byteOffset + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET),
			systemGlobalNameCount,
			stringBucketAddress: readLE32(bytes, byteOffset + BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET),
			stringBucketCount: readLE32(bytes, byteOffset + BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET),
			templateAddress: readLE32(bytes, byteOffset + BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET),
			templateCount: readLE32(bytes, byteOffset + BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET),
			romFunctions: readRomFunctionDirectory(this.memory, executionBoot.executionDomainId, this.executionReadView, constantCount),
		};
	}

	private activateExecutionImage(executionBoot: Blua32ExecutionBoot): Blua32ExecutionImage {
		const header = this.readExecutionImageHeader(executionBoot);
		this.stringPool.activateRomTable(executionBoot.executionDomainId, header.stringBucketAddress, header.stringBucketCount);
		return this.materializeExecutionImage(executionBoot, header);
	}

	private materializeExecutionImage(
		executionBoot: Blua32ExecutionBoot,
		header: ReturnType<CPU['readExecutionImageHeader']>,
		restoredConstantBase: number | null = null,
		restoredMapBase = 0,
	): Blua32ExecutionImage {
		const executionDomainId = executionBoot.executionDomainId;
		const { constantTableAddress, constantCount, globalNameTableAddress, globalNameCount,
			systemGlobalNameTableAddress, systemGlobalNameCount } = header;
		const restoring = restoredConstantBase !== null;
		const mapBytes = 4 * (globalNameCount + systemGlobalNameCount);
		const globalMapBase = restoring ? restoredMapBase : mapBytes === 0 ? 0
			: this.luaHeap.allocateRecord(mapBytes, false, 0, 0);
		if (mapBytes !== 0) {
			if (!restoring) {
				this.registerGlobalNames(executionDomainId, globalNameTableAddress, globalNameCount, this.globalBank, globalMapBase);
				this.registerGlobalNames(executionDomainId, systemGlobalNameTableAddress, systemGlobalNameCount,
					this.systemGlobalBank, globalMapBase + 4 * globalNameCount);
			}
		}
		const constantBase = restoring ? restoredConstantBase : constantCount === 0 ? 0
			: this.luaHeap.allocateRecord(constantCount * VALUE_SLOT_BYTES, false, 0, 0);
		const offset = constantBase & RAM_RECORD_WORD_MASK, mapOffset = globalMapBase & RAM_RECORD_WORD_MASK;
		const buffer = this.memory.ramData().buffer;
		const constSlots = new Uint32Array(buffer, offset, constantCount * VALUE_SLOT_WORDS);
		if (!restoring) {
			this.decodeConstantPool(executionDomainId, constantTableAddress, constSlots);
			this.memory.invalidateRamWrite(offset, constantCount * VALUE_SLOT_BYTES);
		}
		const constantStringRoots: StringId[] = [];
		for (let slot = 0; slot < constantCount; ++slot) {
			if (constSlots[2 * slot + 1] === ValueTag.String && isRamStringId(constSlots[2 * slot])) {
				constantStringRoots.push(constSlots[2 * slot]);
			}
		}
		const tableTemplates = this.installTableTemplates(executionDomainId, header.templateAddress, header.templateCount,
			restoring, constantStringRoots);
		const image: Blua32ExecutionImage = {
			executionDomainId,
			irqFunctionAddress: executionBoot.irqFunctionAddress,
			staticEnd: executionBoot.staticEnd,
			constantBase,
			constSlots,
			constantStringRoots,
			tableTemplates,
			globalMapBase, globalNameCount, systemNameCount: systemGlobalNameCount,
			globalSlots: new Uint32Array(buffer, mapOffset, globalNameCount),
			systemSlots: new Uint32Array(buffer, mapOffset + 4 * globalNameCount, systemGlobalNameCount),
			romFunctions: header.romFunctions,
			ramCode: new Map(),
		};
		return image;
	}

	private executionImageForDomain(executionDomainId: ExecutionDomainId): Blua32ExecutionImage | null {
		const imageIndex = executionDomainId + 1;
		const residentImage = this.executionImagesByDomain[imageIndex];
		if (residentImage) {
			return residentImage;
		}
		const executionBoot = this.executionAddressSpace.resolveDomain(executionDomainId);
		if (!executionBoot) {
			return null;
		}
		const image = this.activateExecutionImage(executionBoot);
		this.executionImagesByDomain[imageIndex] = image;
		return image;
	}

	private static executionBusSignalsForDomain(
		executionDomainId: ExecutionDomainId,
	): MappedBusSignals {
		return executionDomainId === SYSTEM_EXECUTION_DOMAIN_ID
			? MAPPED_BUS_MASTER_CPU
			: mappedBusSignalsForCartridgeSlot(executionDomainId);
	}

	private latchActiveExecutionImage(domain: ExecutionDomainId, image: Blua32ExecutionImage | null): void {
		this.activeExecutionDomainId = domain;
		this.activeExecutionImage = image!;
		this.executionBusSignals = CPU.executionBusSignalsForDomain(domain);
	}

	private resumeFrameBank(frame = this.activeThread.currentFrame): void {
		if (frame === null) return;
		// An image is latched together with its domain, so the pointer decides (C++ CPU::resumeFrameBank).
		if (frame.executionImage === this.activeExecutionImage) return;
		const domain = frame.executionDomain;
		const image = this.executionImageForDomain(domain);
		if (image !== frame.executionImage) {
			frame.executionImage = image!;
			frame.code = null;
		}
		this.latchActiveExecutionImage(domain, image);
	}

	private staticClosureFromLatch(): number {
		const record = this.functionRecordLatch;
		const closures = this.staticClosures.find(record.functionAddress);
		if (closures !== undefined) {
			let match = 0;
			for (const address of closures) {
				if ((match !== 0 && address >= match) || this.gc.sweepGarbage(address)) continue;
				this.readClosureBinding(address, this.memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS), this.canonicalBinding);
				if (sameFunctionPrototype(this.canonicalBinding, record)) match = address;
			}
			if (match !== 0) return match;
		}
		const latched = !record.romBacked;
		const address = this.luaHeap.allocateRecord(Closure.closureRecordBytes(0, latched), true, 0, 0);
		Closure.initializeRecord(this.memory, address, record, true, this.gc.white(), 0, latched);
		this.gc.publishObject(address);
		this.staticClosures.insert(record.functionAddress, address);
		return address;
	}

	/** Cold inspector/hot-resume snapshot. Execution uses the caller-owned latch. */
	public captureClosureBinding(address: number, record: FunctionPrototype = { functionAddress: 0, codeAddress: 0, codeByteCount: 0, numParams: 0, maxStack: 0, flags: 0, upvalueTableAddress: 0, recordUpvalueCount: 0, executionDomainId: SYSTEM_EXECUTION_DOMAIN_ID }): FunctionPrototype {
		this.readClosureBinding(address, this.memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS), record);
		return record;
	}
	private readClosureBinding(address: number, flags: number, target: FunctionPrototype): void {
		const image = this.executionImageForDomain(Closure.executionDomain(flags))!;
		Closure.readBinding(this.memory, address, flags, image.romFunctions, target);
	}
	private reindexExecutionRecords(restore: boolean): void {
		this.staticClosures.clear();
		// Inventory does not advance a saved in-flight sweep.
		this.gc.visitObjectRecords(this, (cpu, address) => {
			const header = cpu.memory.readRamRecordWord(address);
			if (restore && (header & 0xff) === THREAD_RECORD_KIND && !cpu.gc.sweepGarbage(address)) {
				const next = cpu.memory.readRamRecordWord(address + ThreadField.OpenHead);
				if (!next) return;
				const windows = new Upvalue.OpenCaptureWindows(next, cpu.memory.readRamRecordWord(address + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK);
				cpu.forEachThreadFrame(address, (_index, frame) => {
					const prefix = windows.prefix(cpu.memory, frame.base, frame.end);
					if (!prefix) return;
					const closure = frame.closure;
					const directory = cpu.executionImagesByDomain[Closure.domain(cpu.memory, closure) + 1]?.romFunctions;
					if (!directory) return;
					const lane = romFunctionVersionLane(directory, Closure.prototypeAddress(cpu.memory, closure));
					if (lane >= 0) directory.versions[lane + RomFunctionLane.RetainedOpenSlots] = Math.max(directory.versions[lane + RomFunctionLane.RetainedOpenSlots], prefix);
				});
			} else if ((header & 0xff) === ValueTag.Closure
				&& (header & (CLOSURE_CANONICAL << (8 * CLOSURE_BINDING_FLAGS))) !== 0
				&& !cpu.gc.sweepGarbage(address)) {
				const functionAddress = cpu.memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
				cpu.staticClosures.insert(functionAddress, address);
			}
		});
	}

	public replaceExecutionImages(executionBoots: readonly Blua32ExecutionBoot[], relocation?: ExecutionImageRelocation): void {
		if (executionBoots.length === 0) return;
		const headers = executionBoots.map(boot => this.readExecutionImageHeader(boot));
		const replacements = new Array<Blua32ExecutionImage['romFunctions'] | null>(EXECUTION_DOMAIN_COUNT).fill(null);
		for (let i = 0; i < executionBoots.length; ++i)
			replacements[executionBoots[i].executionDomainId + 1] = headers[i].romFunctions;
		const retainedCaptures: number[] = [];
		// The guest can retain a closure or activation without any host
		// frame view. Admit these against the new catalogs before bank writes.
		this.visitReachableExecutionRecords(address => {
			const flags = this.memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS);
			if ((flags & Closure.CLOSURE_LATCHED_PROTOTYPE) !== 0) return;
			const bank = Closure.executionDomain(flags) + 1;
			const next = replacements[bank];
			const previous = this.executionImagesByDomain[bank]?.romFunctions;
			if (next === null) return;
			const record = this.memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
			const lane = romFunctionVersionLane(next, relocation?.closures.get(address) ?? record);
			const old = previous === undefined ? -1 : romFunctionVersionLane(previous, record);
			if (lane < 0 || (previous !== undefined && old >= 0
				&& previous.versions[old + RomFunctionLane.UpvalueCount] !== next.versions[lane + RomFunctionLane.UpvalueCount]))
				throw new Error('Replacement image does not preserve a retained closure binding.');
			const count = Closure.captureCount(this.memory, address);
			for (let i = 0; i < count; ++i) {
				const cell = Closure.captureAddress(this.memory, address, i);
				if (this.memory.readRamRecordByte(cell + Upvalue.UPVALUE_FLAGS) & Upvalue.UPVALUE_IMMUTABLE) retainedCaptures.push(cell);
			}
		}, address => {
			let replaced = false;
			const head = this.memory.readRamRecordWord(address + ThreadField.OpenHead);
			const windows = head ? new Upvalue.OpenCaptureWindows(head, this.memory.readRamRecordWord(address + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK) : null;
			this.forEachThreadFrame(address, (i, frame, pc) => {
				const closure = frame.closure, domain = Closure.domain(this.memory, closure);
				const next = replacements[domain + 1];
				const previous = this.executionImagesByDomain[domain + 1]?.romFunctions;
				if (next === null) return;
				replaced = true;
				const target = address === this.activeThread.address ? relocation?.frames[i] : undefined;
				const record = Closure.prototypeAddress(this.memory, closure);
				const old = previous === undefined ? -1 : romFunctionVersionLane(previous, record);
				const nextRecord = target?.functionAddress ?? record, nextPc = target?.pc ?? pc;
				const lane = romFunctionVersionLane(next, nextRecord);
				if ((old >= 0 && lane < 0) || (lane >= 0 && !publishedFunctionAdmitsPc(next, lane, nextPc)))
					throw new Error('Replacement image does not admit a retained frame continuation.');
				if (windows && lane >= 0) {
					const prefix = windows.prefix(this.memory, frame.base, frame.end);
					next.versions[lane + RomFunctionLane.RetainedOpenSlots] = Math.max(next.versions[lane + RomFunctionLane.RetainedOpenSlots], prefix);
				}
				if (target == null && previous !== undefined && old >= 0) {
					for (const field of [RomFunctionLane.NumParams, RomFunctionLane.MaxStack, RomFunctionLane.Flags, RomFunctionLane.UpvalueCount]) {
						if (previous.versions[old + field] !== next.versions[lane + field])
							throw new Error('Replacement image does not preserve a retained frame layout.');
					}
				}
			});
			// A fixed frame can lend the new code an already-captured slot.
			if (replaced) for (let cell = head;
				cell; cell = this.memory.readRamRecordWord(cell + Upvalue.UPVALUE_NEXT)) {
				if (this.memory.readRamRecordByte(cell + Upvalue.UPVALUE_FLAGS) & Upvalue.UPVALUE_IMMUTABLE) retainedCaptures.push(cell);
			}
		});
		const roots = this.acquireLocalRoots();
		if (relocation !== undefined)
			for (const closure of relocation.closures.keys()) this.localRoots.push(valueClosure(closure));
		try {
			// All media is already mounted. Rebind every index before looking up
			// any constants: a lookup can touch the table of another changed image.
			for (let i = 0; i < executionBoots.length; ++i) {
				const { executionDomainId, staticEnd } = executionBoots[i];
				if (executionDomainId === this.programExecutionDomainId && !this.heapAllocator.setFloor(staticEnd)) {
					throw new Error('Replacement program static storage overlaps live language-heap pages.');
				}
				const { stringBucketAddress, stringBucketCount } = headers[i];
				this.stringPool.activateRomTable(executionDomainId, stringBucketAddress, stringBucketCount);
			}
			// A replacement can introduce a writer to a previously immutable binding.
			for (const cell of retainedCaptures) Upvalue.forgetImmutable(this.memory, cell);
			for (let i = 0; i < executionBoots.length; ++i) {
				const boot = executionBoots[i], domain = boot.executionDomainId, imageIndex = domain + 1;
				const previous = this.executionImagesByDomain[imageIndex];
				if (previous !== null) this.refreshAllCode(previous);
				const image = this.materializeExecutionImage(boot, headers[i]);
				this.executionImagesByDomain[imageIndex] = image;
				this.unpublishedRomMask &= ~executionDomainBit(domain);
				if (domain === SYSTEM_EXECUTION_DOMAIN_ID) {
					this.systemImage = image;
					this.systemExceptionFunctionAddress = boot.exceptionFunctionAddress;
				}
				if (previous !== null) {
					for (const thread of this.threadBanks) {
						if (thread.address === 0) continue;
						// Only the running frame has a view; a return re-derives a caller's.
						const frame = thread.currentFrame;
						if (frame === null || frame.executionImage !== previous) continue;
						frame.executionImage = image;
						frame.code = null;
					}
				}
				if (previous !== null) this.releaseImageData(previous);
				if (this.activeExecutionDomainId === domain) {
					this.latchActiveExecutionImage(domain, image);
					const frame = this.activeThread.currentFrame;
					if (frame !== null && frame.executionImage === null) frame.executionImage = image;
				}
			}
			if (relocation !== undefined) {
				for (const [closure, record] of relocation.closures)
					this.memory.writeRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS, record);
				if (relocation.closures.size !== 0) this.reindexExecutionRecords(false);
				for (let i = 0; i < relocation.frames.length; ++i) {
					const target = relocation.frames[i];
					if (target !== null) this.writeFrameExecution(i, target.domain, target.functionAddress, target.pc);
				}
			}
		} finally {
			this.releaseLocalRoots(roots);
		}
	}

	public isExecutionDomainResident(executionDomainId: ExecutionDomainId): boolean {
		return this.executionImagesByDomain[executionDomainId + 1] !== null;
	}

	/** Prepared code of a published ROM function; its words are prepared on first dispatch. */
	private romCode(image: Blua32ExecutionImage, lane: number): PreparedCode {
		const directory = image.romFunctions, index = lane / RomFunctionLane.Count;
		const existing = directory.prepared[index];
		if (existing !== null) return existing;
		const v = directory.versions, firstPc = v[lane + RomFunctionLane.FirstPc];
		const code = createPreparedCode(directory.tableAddress + index * BLUA32_FUNCTION_RECORD_SIZE,
			firstPc, v[lane + RomFunctionLane.EndPc], v[lane + RomFunctionLane.NumParams], v[lane + RomFunctionLane.MaxStack],
			v[lane + RomFunctionLane.Flags], v[lane + RomFunctionLane.ConstantBase], v[lane + RomFunctionLane.ConstantCount], lane,
			directory.textBytes, directory.textByteOffset + firstPc - directory.textAddress);
		directory.prepared[index] = code;
		return code;
	}

	/**
	 * Prepared code of a latched RAM function. Its words stay writable: the
	 * write watch sends a store to them to invalidateMappedWords.
	 */
	private ramCode(image: Blua32ExecutionImage, functionAddress: number, entry: Readonly<Closure.FunctionEntry>): PreparedCode {
		const { codeAddress, codeByteCount, numParams, maxStack, flags } = entry, endPc = codeAddress + codeByteCount;
		let list = image.ramCode.get(functionAddress);
		if (list !== undefined) {
			for (const code of list) if (code.firstPc === codeAddress && code.endPc === endPc
				&& code.numParams === numParams && code.maxStack === maxStack && code.flags === flags) return code;
		} else image.ramCode.set(functionAddress, list = []);
		const offset = codeAddress - RAM_BASE;
		// Latched RAM functions have no function-local constant table.
		const code = createPreparedCode(functionAddress, codeAddress, endPc, numParams, maxStack, flags, 0, 0, -1, this.memory.ramData(), offset);
		this.memory.ramWriteWatches().armCodeRange(offset, codeByteCount);
		list.push(code);
		return code;
	}

	/**
	 * The frame's prepared code, bound once per activation or image change.
	 * The frame's function is its closure's prototype; a RAM function uses
	 * the closure's latched record, else the published function record.
	 */
	private codeForFrame(frame: CallFrame): PreparedCode {
		return frame.code = this.codeForClosure(frame.executionImage, frame.closureAddress);
	}
	private codeForClosure(image: Blua32ExecutionImage, closure: number): PreparedCode {
		const functionAddress = Closure.prototypeAddress(this.memory, closure);
		const lane = romFunctionVersionLane(image.romFunctions, functionAddress);
		let code: PreparedCode;
		if (lane >= 0) code = this.romCode(image, lane);
		else if ((this.memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS) & Closure.CLOSURE_LATCHED_PROTOTYPE) !== 0) {
			Closure.readLatchedEntry(this.memory, closure, this.latchedCallEntry);
			code = this.ramCode(image, functionAddress, this.latchedCallEntry);
		} else {
			if (!this.readFunctionRecord(image, functionAddress, CPU.executionBusSignalsForDomain(image.executionDomainId)))
				throw new Error('A frame names a function record that is no longer published.');
			code = this.ramCode(image, functionAddress, this.functionRecordLatch);
		}
		return code;
	}

	/**
	 * Prepare one word for dispatch: verify the guest word against its
	 * function, then select its dispatch op. Fails when the word's source is
	 * no longer backed: unpublished ROM or RAM beyond the bus end.
	 */
	private refreshWord(image: Blua32ExecutionImage, code: PreparedCode, index: number, fuse: boolean): boolean {
		const pc = (code.firstPc + index * INSTRUCTION_BYTES) >>> 0;
		const offset = code.sourceByteOffset + index * INSTRUCTION_BYTES;
		if (code.lane >= 0) {
			if ((this.unpublishedRomMask & executionDomainBit(image.executionDomainId)) !== 0) return false;
		} else {
			if (!this.memory.isRamRange(pc, INSTRUCTION_BYTES)) return false;
			this.memory.ramWriteWatches().armWord(offset >>> MAPPED_PAGE_BYTE_SHIFT, (offset & MAPPED_PAGE_BYTE_MASK) >>> 2);
		}
		const word = verifyInstructionWord(image, code, readLE32(code.sourceBytes, offset), pc);
		code.base[index] = word;
		if (code.decoded !== null) decodePreparedWord(code.decoded, image, index, this.decodedOperation);
		code.words[index] = ((word & ~0xff) | this.selectDispatchOp(image, code, index, pc, word, fuse)) >>> 0;
		return true;
	}

	private selectDispatchOp(image: Blua32ExecutionImage, code: PreparedCode, index: number, pc: number, word: number, fuse: boolean): number {
		const op = instructionOp(word);
		const observed = this.instructionObserver?.points[image.executionDomainId + 1];
		if (observed?.has(pc)) return DispatchOp.Observe;
		if (op >= BC_COUNT) return op;
		if (this.executionBackend === CpuExecutionBackend.JavaScript) {
			const blocks = code.compiledBlocks;
			if (blocks !== null && blocks.entries[index] !== null) return DispatchOp.Compiled;
			const loop = (op === Bc.JMP || op === Bc.JMPIF || op === Bc.JMPIFNOT || op === Bc.FORLOOP) && instructionJ(word) < 0;
			if (loop || index === 0) {
				compiledBlocksOf(code).visits[index] = 0;
				return loop ? DispatchOp.HotLoop : DispatchOp.HotCall;
			}
		}
		const first = fusionFirst(op);
		if (!fuse || first === FusionFirst.None || index + 1 >= code.words.length || observed?.has((pc + INSTRUCTION_BYTES) >>> 0)) return op;
		if ((code.words[index + 1] & 0xff) === DispatchOp.Refresh && !this.refreshWord(image, code, index + 1, false)) return op;
		const second = arithmeticOperation(instructionOp(code.base[index + 1]));
		switch (first) {
			case FusionFirst.Shl: return second === OpCode.BXOR ? DispatchOp.FusedShlBxor : op;
			case FusionFirst.Add: return second === OpCode.SHL ? DispatchOp.FusedAddShl : op;
			default: return second === OpCode.BXOR ? DispatchOp.FusedShrBxor : op;
		}
	}

	/** Words [first, end) of a function changed or must select their dispatch again. */
	private refreshCodeWords(code: PreparedCode, first: number, end: number): void {
		this.compiledCodeCache.retireCode(code, first, end);
		for (let word = first; word < end; ++word) setDispatchOp(code, word, DispatchOp.Refresh);
	}

	private refreshAllCode(image: Blua32ExecutionImage): void {
		for (const code of image.romFunctions.prepared) if (code !== null) this.refreshCodeWords(code, 0, code.words.length);
		for (const list of image.ramCode.values()) for (const code of list) this.refreshCodeWords(code, 0, code.words.length);
	}

	/** RAM bytes [address, end) changed: prepare overlapping RAM code again, and a fused predecessor. */
	private invalidateRamCode(address: number, end: number): void {
		for (const image of this.executionImagesByDomain) {
			if (image === null) continue;
			for (const list of image.ramCode.values()) for (const code of list) {
				if (code.firstPc >= end || code.endPc <= address) continue;
				const first = Math.max(0, ((Math.max(address, code.firstPc) - code.firstPc) >>> 2) - 1);
				const last = (Math.min(end, code.endPc) - code.firstPc + INSTRUCTION_BYTES - 1) >>> 2;
				this.refreshCodeWords(code, first, last);
			}
		}
	}

	/** A borrowed execution/inspection bank; never retain it across a thread switch. */
	public bindThread(address: number): Thread {
		for (const bank of this.threadBanks) if (bank.address === address) return bank;
		const bank = this.threadBanks[1] !== this.activeThread ? this.threadBanks[1] : this.threadBanks[2];
		bank.bindAddress(address);
		this.bindPhysicalFrames(bank);
		return bank;
	}
	public rebindRelocatedThread(address: number): void {
		for (const bank of this.threadBanks) if (bank.address === address) bank.bindStack();
	}
	public retireThreadView(address: number): void {
		for (const bank of this.threadBanks) if (bank.address === address) bank.bindAddress(0);
	}
	public readThreadStatus(address: number): ThreadStatus { return this.memory.readRamRecordWord(address + ThreadField.Status); }
	public readThreadResumer(address: number): number {
		const resumer = this.memory.readRamRecordWord(address + ThreadField.Resumer);
		return resumer === 0 ? 0 : this.gc.threadRecordAddress(resumer);
	}
	public readThreadError(address: number): Value {
		return valueFromTag(this.memory.readRamRecordByte(address + ThreadField.ErrorKind), this.memory.readRamRecordWord(address + ThreadField.ErrorWord));
	}
	/** How many frames a thread has: a walk of its links (LuaJIT's lj_debug_frame), for the debugger
	 * readers. The run loop keeps no count. */
	public readThreadFrameDepth(address: number): number { return this.countedFrame.count(address); }
	/** The base of frame `index` of a thread: what names a frame on its stack. */
	public readThreadFrameBase(address: number, index: number): number { return this.threadFrame(address, index).base; }
	/** A thread's running frame base (ThreadField.Base); 0 without a frame. */
	public readThreadBase(address: number): number { return this.memory.readRamRecordWord(address + ThreadField.Base); }
	/** One frame of a thread that need not be bound to frame nodes. No frame stores its base: the
	 * read walks down from the running frame (FrameCursor; C++ ThreadRecord::frameAt). */
	private threadFrame(address: number, index: number): FrameCursor {
		return this.indexedFrame.toFrame(address, index, this.readThreadFrameDepth(address));
	}
	/** Every frame of a thread from the running one down, with its position: one walk, where a
	 * loop of indexed reads would walk once per frame (C++ ThreadRecord::forEachFrame). */
	public forEachThreadFrame(address: number, visit: (index: number, frame: FrameCursor, pc: number) => void): void {
		let index = this.readThreadFrameDepth(address);
		if (index === 0) return;
		const frame = this.walkedFrame.toRunning(address);
		let pc = this.memory.readRamRecordWord(address + ThreadField.Pc);
		for (;;) {
			visit(--index, frame, pc);
			if (index === 0) return;
			const resume = frame.callerResumeIndex;
			frame.toCaller();
			pc = (this.closureCodeAddress(frame.closure) + resume * INSTRUCTION_BYTES) >>> 0;
		}
	}
	/** The FRAME_* kind of a frame, from the link on its real slot. */
	public readThreadFrameFlags(address: number, index: number): number { return this.threadFrame(address, index).flags; }
	public readThreadRegister(address: number, frameIndex: number, registerIndex: number): Value {
		const slot = this.threadFrame(address, frameIndex).base + registerIndex;
		const block = this.memory.readRamRecordWord(address + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK;
		const at = block + slot * VALUE_SLOT_BYTES;
		// A live frame slot reads as its function, without the link.
		return valueFromTag(this.memory.readRamRecordWord(at + 4) & FRAME_SLOT_TAG_MASK, this.memory.readRamRecordWord(at));
	}
	/** A frame's function: the closure in the slot below its window. */
	public readThreadFrameClosure(address: number, index: number): number { return this.threadFrame(address, index).closure; }
	public readThreadFrameFunctionAddress(address: number, index: number): number {
		return Closure.prototypeAddress(this.memory, this.readThreadFrameClosure(address, index));
	}
	/** The first word of a closure's function: its latched entry, or the published ROM record of
	 * its domain. 0 when that record is no longer published (C++ CPU::closureCodeAddress). */
	private closureCodeAddress(closure: number): number {
		const flags = this.memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS);
		if ((flags & Closure.CLOSURE_LATCHED_PROTOTYPE) !== 0) {
			Closure.readLatchedEntry(this.memory, closure, this.positionEntry);
			return this.positionEntry.codeAddress;
		}
		const directory = this.executionImagesByDomain[Closure.executionDomain(flags) + 1]?.romFunctions;
		const lane = directory === undefined ? -1 : romFunctionVersionLane(directory, this.memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS));
		return lane < 0 ? 0 : directory!.versions[lane + RomFunctionLane.FirstPc];
	}
	/** The registers a closure's function runs in, without preparing its code; 0 for a function no
	 * image publishes any more (C++ CPU::closureRegisterCapacity). */
	public closureRegisterCapacity(closure: number): number {
		const flags = this.memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS);
		if ((flags & Closure.CLOSURE_LATCHED_PROTOTYPE) !== 0) {
			Closure.readLatchedEntry(this.memory, closure, this.positionEntry);
			return functionRegisterCapacity(this.positionEntry.numParams, this.positionEntry.maxStack);
		}
		const directory = this.executionImagesByDomain[Closure.executionDomain(flags) + 1]?.romFunctions;
		const lane = directory === undefined ? -1 : romFunctionVersionLane(directory, this.memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS));
		return lane < 0 ? 0 : functionRegisterCapacity(directory!.versions[lane + RomFunctionLane.NumParams], directory!.versions[lane + RomFunctionLane.MaxStack]);
	}
	/** A frame's position. The running frame publishes it in its thread; a suspended frame resumes
	 * at the link of the activation above it, a word index inside its own function (LuaJIT reads a
	 * caller's PC from the callee's frame slot, lj_frame.h frame_pc). */
	public readThreadFramePc(address: number, index: number): number {
		const depth = this.readThreadFrameDepth(address);
		if (index + 1 === depth) return this.memory.readRamRecordWord(address + ThreadField.Pc);
		const frame = this.indexedFrame.toFrame(address, index + 1, depth), resume = frame.callerResumeIndex;
		frame.toCaller();
		return (this.closureCodeAddress(frame.closure) + resume * INSTRUCTION_BYTES) >>> 0;
	}
	/** A leaving frame first hands the thread's position back to its caller, from its link, before
	 * any result is placed (LuaJIT's BC_RET loads PC from the frame slot before it copies
	 * results): an ordinary CALL's first result lands on the frame slot itself, and a predicate
	 * result skips an instruction of the caller.
	 * The caller's registers are set here as well, because no control word stores them. LuaJIT's
	 * caller resumes with base + framesize (curr_topL, lj_obj.h): open values above that were
	 * consumed by the CALL. A detached activation interrupted its caller at any instruction,
	 * possibly between an open producer and its consumer, so it was placed above the caller's
	 * whole extent and hands exactly that back; a function retargeted meanwhile
	 * (writeFrameExecution) still gets its registers (C++ CPU::publishCaller). */
	private publishCaller(frame: CallFrame): CallFrame | null {
		const thread = frame.thread;
		// The caller's base, as FrameCursor.toCaller reads it (LuaJIT frame_prevl and frame_prevd,
		// lj_frame.h).
		const slots = thread.stackRegisters, linkIndex = frame.stackBase - 1 - frame.varargDistance, link = slots.getTag(linkIndex);
		const detached = (link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED;
		const base = detached ? slots.getPayload(linkIndex - FRAME_SLOT_CALLER_BASE) : linkIndex - ((link >>> FRAME_LINK_SLOT_SHIFT) & 0xff);
		// A thread's first frame: nothing to hand over to.
		if (base === 0) { thread.releaseHandover(); return null; }
		const closure = slots.getPayload(base - 1);
		thread.pc = (this.closureCodeAddress(closure) + (link >>> FRAME_LINK_INDEX_SHIFT) * INSTRUCTION_BYTES) >>> 0;
		let extent = this.closureRegisterCapacity(closure);
		if (detached) extent = Math.max(extent, linkIndex - FRAME_DETACHED_SLOTS - base);
		return thread.bindHandover(base, extent, this.executionImagesByDomain[Closure.domain(this.memory, closure) + 1]!);
	}
	/** Leave the running frame without results. */
	private leaveFrame(thread: Thread): void {
		this.publishCaller(thread.currentFrame!);
		thread.leaveFrame();
	}
	/** The call site of a suspended thread's child frame (CPU.readFrameCallSitePc). */
	public readThreadFrameCallSitePc(address: number, childIndex: number): number {
		const callerPc = this.readThreadFramePc(address, childIndex - 1);
		return (this.readThreadFrameFlags(address, childIndex) & FRAME_EXCEPTION) !== 0 ? callerPc : callerPc - INSTRUCTION_BYTES;
	}
	public readThreadFrameExecutionDomain(address: number, index: number): ExecutionDomainId {
		return Closure.domain(this.memory, this.readThreadFrameClosure(address, index));
	}
	public bindPhysicalFrames(thread: Thread): void {
		thread.bindFrameViews();
		const frame = thread.currentFrame;
		if (frame !== null) frame.executionImage = this.executionImagesByDomain[frame.executionDomain + 1]!;
	}

	public invalidateMappedWords(key: number, firstWord: number, endWord: number): void {
		// Main RAM holds the only writable code.
		if (key < CART_ROM_BASE) this.invalidateRamCode(key + firstWord * INSTRUCTION_BYTES, key + endWord * INSTRUCTION_BYTES);
	}

	public invalidateMappedRange(firstKey: number, endKey: number): void {
		const address = firstKey >>> 0, end = endKey >>> 0;
		if ((address === SYSTEM_ROM_BASE && end === SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE)
			|| (address === CART_ROM_BASE && end === CART_ROM_END)) {
			// Replaced media unpublishes the image until its directory is installed again.
			const resident = this.executionImagesByDomain[mappedPageDomainIndex(firstKey)];
			if (resident !== null) {
				this.unpublishedRomMask |= executionDomainBit(resident.executionDomainId);
				this.refreshAllCode(resident);
			}
			return;
		}
		if (address >= RAM_BASE && address < CART_ROM_BASE) this.invalidateRamCode(address, end);
	}

	private readFunctionRecord(
		image: Blua32ExecutionImage,
		address: number,
		busSignals: MappedBusSignals,
	): boolean {
		const latch = this.functionRecordLatch;
		latch.image = image;
		latch.busSignals = busSignals;
		latch.functionAddress = address;
		latch.executionDomainId = image.executionDomainId;
		latch.romBacked = false;
		if ((this.unpublishedRomMask & executionDomainBit(image.executionDomainId)) !== 0) return false;
		const directory = image.romFunctions, lane = romFunctionVersionLane(directory, address);
		if (lane >= 0) {
			latch.romBacked = true;
			readPublishedPrototype(directory.versions, lane, latch);
			return true;
		}
		// A record outside the published directory latches code in main RAM
		// (the BIOS load() compiler). Its words are verified as they are prepared.
		if ((address & (BLUA32_FUNCTION_ALIGNMENT - 1)) !== 0 || !this.memory.isMappedRamRange(address, BLUA32_FUNCTION_RECORD_SIZE)) return false;
		const bytes = this.memory.ramData(), offset = address - RAM_BASE;
		if (readLE32(bytes, offset + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET) !== 0) return false;
		readFunctionRecord(bytes, offset, latch);
		const { codeAddress, codeByteCount } = latch;
		return codeByteCount !== 0 && ((codeAddress | codeByteCount) & (INSTRUCTION_BYTES - 1)) === 0
			&& this.memory.isMappedRamRange(codeAddress, codeByteCount);
	}

	private readFunctionRecordOnBus(
		ambientExecutionImage: Blua32ExecutionImage,
		address: number,
		busSignals: MappedBusSignals,
	): boolean {
		const executionDomainId = this.executionAddressSpace.domainIdOnBus(address, busSignals);
		const image = executionDomainId === null
			? ambientExecutionImage
			: this.executionImageForDomain(executionDomainId);
		return image !== null && this.readFunctionRecord(image, address, busSignals);
	}

	public isCartridgeExecutionActive(): boolean {
		return this.activeExecutionDomainId >= 0;
	}

	public activeCartridgeSlot(): ExecutionDomainId {
		return this.activeExecutionDomainId;
	}

	public readExecutionBusSignals(): MappedBusSignals {
		return this.executionBusSignals;
	}

	private executeFunctionAddress(functionAddress: number): void {
		// The target image's static storage must be free of live heap pages before
		// its activation or startup can write there.
		const targetDomainId = this.executionAddressSpace.domainIdOnBus(functionAddress, MAPPED_BUS_MASTER_CPU);
		const targetBoot = targetDomainId === null ? null : this.executionAddressSpace.resolveDomain(targetDomainId);
		const staticEnd = targetDomainId === null ? this.activeExecutionImage.staticEnd : targetBoot?.staticEnd;
		if (staticEnd !== undefined && !this.setProgramHeapFloor(staticEnd)) {
			this.hardHalt();
			return;
		}
		if (!this.readFunctionRecordOnBus(
			this.activeExecutionImage,
			functionAddress,
			MAPPED_BUS_MASTER_CPU,
		)
			|| (this.functionRecordLatch.flags & BLUA32_FUNCTION_STATIC) === 0) {
			this.hardHalt();
			return;
		}
		const image = this.functionRecordLatch.image;
		this.clearCallStack();
		this.latchActiveExecutionImage(image.executionDomainId, image);
		this.programExecutionDomainId = image.executionDomainId;
		const cartridgeEntry = image.executionDomainId >= 0;
		this.cop0Words[COP0_STATUS] = cartridgeEntry ? CPU_STATUS_CART_ENTRY : CPU_STATUS_SYSTEM_ENTRY;
		this.waitingForInterrupt = false;
		this.interruptEventPending = false;
		this.memoryWriteBlocked = false;
		this.memoryWriteBlockedAddress = 0;
		this.pendingMemory.kind = PendingMemoryKind.None;
		this.pendingAllocation = null;
		this.hardHalted = false;
		this.yieldRequested = false;
		const closure = this.staticClosureFromLatch();
		this.pushFrame(closure, EMPTY_CALL_ARGS, 0);
	}

	private setProgramHeapFloor(staticEnd: number): boolean {
		if (this.heapAllocator.setFloor(staticEnd)) {
			return true;
		}
		this.gc.collect();
		return this.heapAllocator.setFloor(staticEnd);
	}

	public beginCompletionCall(closure: number, args: ReadonlyArray<Value> = EMPTY_CALL_ARGS): void {
		if (this.pendingAllocation !== null) throw new Error('Pending CPU work must retire before replacing code execution.');
		if (this.unpublishedRomMask !== 0) throw new Error('Installed ROM must be published before CPU execution.');
		const roots = this.acquireLocalRoots();
		this.localRoots.push(valueClosure(closure));
		for (const arg of args) this.localRoots.push(arg);
		try {
			this.gc.finishFinalMark();
			// Call injection takes over the physical instruction stream. The suspended
			// frame retains its PC; an unaccepted endpoint access must not follow it.
			this.abortStalledMemoryWrite();
			this.clearCompletionValues();
			this.completionThread = this.activeThread.address;
			// A host call runs the CPU: it ends a wait, as an exception entry does.
			this.waitingForInterrupt = false;
			this.yieldRequested = false;
			this.pushFrame(closure, args, FRAME_COMPLETION);
		} finally {
			this.releaseLocalRoots(roots);
		}
	}

	public beginCompletionCallInExecutionDomain(
		executionDomainId: ExecutionDomainId,
		functionAddress: number,
	): void {
		if (this.pendingAllocation !== null) throw new Error('Pending CPU work must retire before replacing code execution.');
		this.gc.finishFinalMark();
		if (!this.readFunctionRecord(this.executionImageForDomain(executionDomainId)!, functionAddress, CPU.executionBusSignalsForDomain(executionDomainId))) {
			this.hardHalt();
			return;
		}
		this.beginCompletionCall(this.staticClosureFromLatch());
	}

	public requestYield(): void {
		this.yieldRequested = true;
	}

	public setInstructionObserver(binding: InstructionObserverBinding | null): void {
		this.instructionObserver = binding;
		// Every word selects its dispatch again: an old fused dispatch may cross a newly observed PC.
		for (const image of this.executionImagesByDomain) if (image !== null) this.refreshAllCode(image);
	}

	public setExecutionHook(
		hook: ExecutionHook | null,
		domainMask: ExecutionDomainMask,
		preMaskableInterruptDomainMask: ExecutionDomainMask,
	): void {
		this.executionHook = hook;
		this.executionHookDomainMask = domainMask;
		this.preMaskableInterruptExecutionHookDomainMask = preMaskableInterruptDomainMask;
		this.runEntry = hook === null
			? this.runNormal
			: this.runInstrumented;
	}

	public haltUntilIrq(): void {
		if (this.interruptEventPending) {
			this.interruptEventPending = false;
			return;
		}
		this.waitingForInterrupt = true;
		this.yieldRequested = false;
	}

	private hardHalt(): void {
		this.hardHalted = true;
		this.waitingForInterrupt = false;
		this.yieldRequested = false;
	}


	public clearHaltUntilIrq(): void {
		this.waitingForInterrupt = false;
		this.yieldRequested = false;
	}

	public isHaltedUntilIrq(): boolean {
		return this.waitingForInterrupt;
	}

	public isMemoryWriteBlocked(): boolean {
		return this.memoryWriteBlocked;
	}

	public stalledMemoryWriteAddress(): number {
		return this.memoryWriteBlockedAddress;
	}

	public resumeMemoryWrite(address: number): void {
		// A device-ready edge releases only the instruction stalled on that raw MMIO target.
		if (this.memoryWriteBlocked && this.memoryWriteBlockedAddress === address) {
			this.memoryWriteBlocked = false;
		}
	}

	public abortStalledMemoryWrite(): void {
		this.memoryWriteBlocked = false;
		this.pendingMemory.kind = PendingMemoryKind.None;
	}

	private blockMappedWrite(frame: CallFrame, address: number): void {
		frame.pc = this.currentInstructionPc;
		this.memoryWriteBlocked = true;
		this.memoryWriteBlockedAddress = address;
		this.yieldRequested = false;
	}


	public isUserMode(): boolean {
		return (this.cop0Words[COP0_STATUS] & CPU_STATUS_USER_MODE_CURRENT) !== 0;
	}

	public requestNonMaskableInterrupt(): void {
		// NMI is an edge latch and can preempt the supervisor IRQ root reached
		// immediately before a system-request fence.
		this.nonMaskableInterruptPending = true;
	}

	public cancelNonMaskableInterrupt(): void {
		this.nonMaskableInterruptPending = false;
	}

	/** A completed builtin exposes a real frame before these events. A fused
	 * call must not cross that boundary with a virtual result. */
	public compiledCallNeedsDispatch(): boolean {
		return this.hardHalted || this.yieldRequested || this.threadSwitchRequested || this.memoryWriteBlocked
			|| this.nonMaskableInterruptPending || this.canAcceptMaskableInterruptLine() || this.isHaltedUntilIrq();
	}

	public canAcceptMaskableInterruptLine(): boolean {
		return (this.cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) !== 0
			&& this.irqController.hasAssertedMaskableInterruptLine();
	}

	public peekPendingInterrupt(): AcceptedInterruptKind {
		if (this.nonMaskableInterruptPending) {
			return AcceptedInterruptKind.NonMaskable;
		}
		if (this.canAcceptMaskableInterruptLine()) {
			return AcceptedInterruptKind.Maskable;
		}
		return AcceptedInterruptKind.None;
	}

	public enterPendingInterrupt(): boolean {
		if (this.pendingMemory.kind !== PendingMemoryKind.None || this.pendingAllocation !== null) return false;
		if (this.nonMaskableInterruptPending) {
			this.nonMaskableInterruptPending = false;
			const hadHaltLatch = this.waitingForInterrupt;
			const returnCauseWord = this.cop0Words[COP0_CAUSE];
			const returnEpcWord = this.cop0Words[COP0_EPC];
			const returnBadAddressWord = this.cop0Words[COP0_BAD_ADDRESS];
			const returnLuaFaultReasonWord = this.cop0Words[COP0_LUA_FAULT_REASON];
			const returnExceptionDomainWord = this.exceptionDomainWord;
			this.enterException(
				this.systemImage,
				this.systemExceptionFunctionAddress,
				CPU_CAUSE_NMI,
				this.activeThread.currentFrame!.pc,
			);
			this.nmiReturnCauseWord = returnCauseWord;
			this.nmiReturnEpcWord = returnEpcWord;
			this.nmiReturnBadAddressWord = returnBadAddressWord;
			this.nmiReturnLuaFaultReasonWord = returnLuaFaultReasonWord;
			this.nmiReturnExceptionDomainWord = returnExceptionDomainWord;
			if (!hadHaltLatch) this.interruptEventPending = true;
			return true;
		}
		if (this.canAcceptMaskableInterruptLine()) {
			const image = this.isUserMode() ? this.executionImageForDomain(this.programExecutionDomainId)! : this.systemImage;
			const hadHaltLatch = this.waitingForInterrupt;
			this.enterException(
				image,
				image.irqFunctionAddress,
				CPU_CAUSE_IRQ,
				this.activeThread.currentFrame!.pc,
			);
			if (!hadHaltLatch) this.interruptEventPending = true;
			return true;
		}
		return false;
	}

	private enterSynchronousException(interruptedFrame: CallFrame, causeWord: number): CallFrame | null {
		interruptedFrame.pc = this.currentInstructionPc;
		return this.enterException(this.systemImage, this.systemExceptionFunctionAddress, causeWord, this.currentInstructionPc);
	}

	private enterSynchronousAddressException(interruptedFrame: CallFrame, causeWord: number, address: number): void {
		this.cop0Words[COP0_BAD_ADDRESS] = address >>> 0;
		this.enterSynchronousException(interruptedFrame, causeWord);
	}

	private enterInstructionFetchException(interruptedFrame: CallFrame, causeWord: number, pc: number): void {
		this.instructionBudgetRemaining -= 1;
		interruptedFrame.pc = pc;
		this.enterException(this.systemImage, this.systemExceptionFunctionAddress, causeWord, pc);
	}

	private enterLuaFaultException(reason: number, error: Value): void {
		this.cop0Words[COP0_LUA_FAULT_REASON] = reason;
		const frame = this.enterSynchronousException(this.activeThread.currentFrame!, CPU_CAUSE_CODE_TRAP);
		if (frame !== null) frame.registers.set(0, error);
	}

	private returnFromException(frame: CallFrame): void {
		if (this.isUserMode()) {
			this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			return;
		}
		if (!frame.isExceptionFrame) {
			this.hardHalt();
			return;
		}
		const returnFromNmi = frame.isNonMaskableExceptionFrame;
		const returnPc = this.cop0Words[COP0_EPC];
		const thread = frame.thread;
		thread.multres = frame.entryMultres;
		thread.closeUpvalues(frame.stackBase);
		this.leaveFrame(thread);
		this.resumeFrameBank();
		this.cop0Words[COP0_STATUS] = ((this.cop0Words[COP0_STATUS] & ~CPU_STATUS_RFE_RESTORE_MASK)
			| ((this.cop0Words[COP0_STATUS] >> 2) & CPU_STATUS_RFE_RESTORE_MASK)) >>> 0;
		const caller = thread.currentFrame;
		if (caller !== null) thread.pc = returnPc;
		if (returnFromNmi) {
			this.cop0Words[COP0_CAUSE] = this.nmiReturnCauseWord;
			this.cop0Words[COP0_EPC] = this.nmiReturnEpcWord;
			this.cop0Words[COP0_BAD_ADDRESS] = this.nmiReturnBadAddressWord;
			this.cop0Words[COP0_LUA_FAULT_REASON] = this.nmiReturnLuaFaultReasonWord;
			this.exceptionDomainWord = this.nmiReturnExceptionDomainWord;
		}
		if (caller && caller.executionImage && !this.frameAdmitsPc(caller, returnPc)) {
			this.cop0Words[COP0_BAD_ADDRESS] = returnPc;
			const cause = (returnPc & (INSTRUCTION_BYTES - 1)) !== 0
				? CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD : CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR;
			this.enterInstructionFetchException(caller, cause, returnPc);
		}
	}

	/** A control transfer into a frame lands on an instruction of the frame's function. */
	private frameAdmitsPc(frame: CallFrame, pc: number): boolean {
		const code = frame.code ?? this.codeForFrame(frame);
		return (pc & (INSTRUCTION_BYTES - 1)) === 0 && ((pc - code.firstPc) >>> 0) < code.endPc - code.firstPc;
	}

	private enterException(
		vectorImage: Blua32ExecutionImage,
		functionAddress: number,
		causeWord: number,
		epcWord: number,
	): CallFrame | null {
		this.exceptionDomainWord = this.activeExecutionDomainId >>> 0;
		this.cop0Words[COP0_EPC] = epcWord >>> 0;
		this.cop0Words[COP0_CAUSE] = causeWord >>> 0;
		this.cop0Words[COP0_STATUS] = ((this.cop0Words[COP0_STATUS] & ~CPU_STATUS_MODE_STACK_MASK)
			| ((this.cop0Words[COP0_STATUS] << 2) & CPU_STATUS_MODE_STACK_MASK)) >>> 0;
		this.clearHaltAfterAcceptedInterrupt();
		if (!this.readFunctionRecordOnBus(vectorImage, functionAddress, CPU.executionBusSignalsForDomain(vectorImage.executionDomainId))) {
			this.hardHalt();
			return null;
		}
		try {
			const closure = this.staticClosureFromLatch();
			return this.pushFrame(closure, EMPTY_CALL_ARGS, causeWord === CPU_CAUSE_NMI ? FRAME_EXCEPTION | FRAME_NMI : FRAME_EXCEPTION);
		} catch (error) {
			if (error !== LUA_OUT_OF_MEMORY_SIGNAL) throw error;
			this.hardHalt();
			return null;
		}
	}

	private clearHaltAfterAcceptedInterrupt(): void {
		this.waitingForInterrupt = false;
		this.yieldRequested = false;
	}

	/** Whether the active thread has a frame to run (ThreadField.Base is not 0). */
	public hasFrame(): boolean { return this.activeThread.currentFrame !== null; }

	/** How many frames the active thread has: a walk of its links, for debugger readers. */
	public getFrameDepth(): number {
		return this.activeThread.frameDepth;
	}

	/** Run the active thread until its grant is spent or it stops. There is no target depth: a run
	 * ends where a boundary frame returns, as LuaJIT leaves the VM at a FRAME_C link (vm_arm.dasc
	 * ->vm_return). Halted: the thread has no frame, or the CPU halted. Returned: a completion
	 * frame returned to a live caller (C++ CPU::run). */
	public run(instructionBudget: number, kind = CpuRunKind.Direct): RunResult {
		if (this.pendingAllocation !== null) {
			this.instructionBudgetRemaining = instructionBudget;
			return RunResult.ParkedAllocation;
		}
		if (this.unpublishedRomMask !== 0) throw new Error('Installed ROM must be published before CPU execution.');
		this.runKind = kind;
		try {
			for (;;) {
				const result = this.runEntry(instructionBudget);
				if (!this.threadSwitchRequested) return result;
				this.threadSwitchRequested = false;
				this.yieldRequested = false;
				instructionBudget = this.instructionBudgetRemaining;
				if (instructionBudget <= 0) return RunResult.Yielded;
			}
		} finally {
			this.runKind = CpuRunKind.Idle;
		}
	}

	private admitMutatorGrant(): boolean {
		if (this.instructionBudgetRemaining <= 0) return false;
		// lj_trace_exit drives the atomic phase with a published stack, completes
		// it in one lj_gc_step and resumes the mutator. Finish the remark here, at
		// zero guest cost, and continue the same grant.
		this.gc.finishFinalMark();
		return true;
	}

	private runNormal(instructionBudget: number): RunResult {
		this.instructionBudgetRemaining = instructionBudget;
		const thread = this.activeThread;
		// A thread without a frame has nothing to run: its first frame returned.
		while (thread.currentFrame !== null) {
			try {
				if (this.hardHalted || this.isHaltedUntilIrq() || this.memoryWriteBlocked) { this.boundaryReturned = false; return RunResult.Halted; }
				if (this.boundaryReturned) { this.boundaryReturned = false; return RunResult.Returned; }
				if (this.yieldRequested) { this.yieldRequested = false; return RunResult.Yielded; }
				if (!this.admitMutatorGrant()) return RunResult.Yielded;
				if (this.pendingMemory.kind !== PendingMemoryKind.None) {
					this.resumePendingMemoryOperation();
					continue;
				}
				const frame = thread.currentFrame!, image = frame.executionImage;
				if (image !== null && this.activeExecutionImage !== image) this.latchActiveExecutionImage(image.executionDomainId, image);
				if (this.nonMaskableInterruptPending || ((this.cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) !== 0
					&& this.irqController.hasAssertedMaskableInterruptLine())) {
					this.enterPendingInterrupt();
					continue;
				}
				const pc = frame.pc;
				if ((pc & (INSTRUCTION_BYTES - 1)) !== 0 || image === null) {
					this.cop0Words[COP0_BAD_ADDRESS] = pc;
					this.enterInstructionFetchException(frame, (pc & (INSTRUCTION_BYTES - 1)) !== 0
						? CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD : CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
					continue;
				}
				if (this.executeCode(frame, frame.code ?? this.codeForFrame(frame), pc, false) === ALLOCATION_PARKED)
					return RunResult.ParkedAllocation;
			} catch (error) {
				this.handleRunLoopError(error);
			}
		}
		return RunResult.Halted;
	}

	// Publishes the PC frontier only. There is no register extent to publish:
	// ThreadField.Multres is MULTRES (call_state.ts), written by open producers in
	// their helpers, never by the loop per store (C++ CPU::runLoop rule 7).
	private publishScalarFrontier(frame: CallFrame, pc: number, issuedEnd: number, nextPc: number): void {
		this.currentInstructionPc = pc;
		this.lastPc = (issuedEnd - INSTRUCTION_BYTES) >>> 0;
		frame.pc = nextPc;
	}

	private runInstrumented(instructionBudget: number): RunResult {
		this.instructionBudgetRemaining = instructionBudget;
		const thread = this.activeThread;
		const executionHook = this.executionHook!;
		const executionDomainMask = this.executionHookDomainMask;
		const preMaskableInterruptExecutionDomainMask =
			this.preMaskableInterruptExecutionHookDomainMask;
		while (thread.currentFrame !== null) {
			try {
				while (thread.currentFrame !== null) {
					if (this.hardHalted || this.isHaltedUntilIrq() || this.memoryWriteBlocked) {
						this.boundaryReturned = false;
						return RunResult.Halted;
					}
					if (this.boundaryReturned) { this.boundaryReturned = false; return RunResult.Returned; }
					if (this.yieldRequested) {
						this.yieldRequested = false;
						return RunResult.Yielded;
					}
					if (!this.admitMutatorGrant()) {
						return RunResult.Yielded;
					}
					if (this.pendingMemory.kind !== PendingMemoryKind.None) {
						this.resumePendingMemoryOperation();
						continue;
					}
					const frame = thread.currentFrame!;
					const image = frame.executionImage;
					if (image !== null && this.activeExecutionImage !== image) this.latchActiveExecutionImage(image.executionDomainId, image);
					if (this.nonMaskableInterruptPending) {
						this.enterPendingInterrupt();
						continue;
					}
					if ((this.cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) !== 0
						&& this.irqController.hasAssertedMaskableInterruptLine()) {
						const interruptedFrame = thread.currentFrame!;
						if ((preMaskableInterruptExecutionDomainMask
							& executionDomainBit(this.activeExecutionDomainId)) !== 0
							&& executionHook(this.activeExecutionDomainId, interruptedFrame.pc)) {
							return RunResult.ExecutionStopped;
						}
						this.enterPendingInterrupt();
						continue;
					}
					const pc = frame.pc;
					if ((executionDomainMask & executionDomainBit(this.activeExecutionDomainId)) !== 0
						&& executionHook(this.activeExecutionDomainId, pc)) {
						return RunResult.ExecutionStopped;
					}
					if ((pc & (INSTRUCTION_BYTES - 1)) !== 0) {
						this.cop0Words[COP0_BAD_ADDRESS] = pc;
						this.enterInstructionFetchException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, pc);
						continue;
					}
					if (image === null) {
						this.cop0Words[COP0_BAD_ADDRESS] = pc;
						this.enterInstructionFetchException(frame, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
						continue;
					}
					if (this.executeCode(frame, frame.code ?? this.codeForFrame(frame), pc, true) === ALLOCATION_PARKED)
						return RunResult.ParkedAllocation;
				}
			} catch (error) {
				this.handleRunLoopError(error);
			}
		}
		return RunResult.Halted;
	}

	private handleRunLoopError(error: unknown): void {
		for (;;) {
			let reason: number, value: Value;
			if (error === LUA_OUT_OF_MEMORY_SIGNAL) {
				reason = LUA_FAULT_REASON_OUT_OF_MEMORY; value = valueString(this.luaFaultErrorStringIds[reason]);
			} else if (error instanceof LuaThrownValueError) {
				reason = LUA_FAULT_REASON_EXPLICIT_ERROR; value = error.value;
			} else if (error instanceof LuaExecutionError) {
				reason = error.reason; value = valueString(this.luaFaultErrorStringIds[reason]);
			} else throw error;
			try {
				if (!this.handleProtectedCallError(reason, value)) {
					value = this.propagatedError(value);
					if (!this.returnThreadError(value)) { this.enterLuaFaultException(reason, value); return; }
				}
				if (this.returnedConcatBase) this.finishConcatReturns();
				return;
			} catch (next) { error = next; }
		}
	}

	/** A depth names its frames by index: the frame below the first discarded one survives. */
	private unwindToDepth(targetDepth: number): void {
		this.unwindToBase(targetDepth > 0 ? this.threadFrame(this.activeThread.address, targetDepth - 1).base : 0);
	}

	/** Discard every frame above the one with this base (0: every frame), and the protected
	 * records they issued. */
	private unwindToBase(base: number): void {
		const thread = this.activeThread;
		// The lowest frame to discard, found from the running frame down.
		const survivor = this.indexedFrame;
		let firstBase = 0, firstLink = 0, count = 0;
		if (thread.currentFrame !== null) {
			// Past the loop the cursor is the surviving frame, or base 0 when none is left.
			for (survivor.toRunning(thread.address); survivor.base > base; survivor.toCaller()) {
				firstBase = survivor.base; firstLink = survivor.linkIndex;
				++count;
			}
		}
		if (count !== 0) {
			this.abortStalledMemoryWrite();
			// Leaving a detached activation puts back the MULTRES it interrupted.
			const slots = thread.stackRegisters, link = slots.getTag(firstLink);
			if ((link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED && (frameLinkFlags(link) & FRAME_SPECIAL_RETURN) !== 0)
				thread.multres = slots.getInteger(firstLink - FRAME_SLOT_ENTRY_MULTRES);
			thread.closeUpvalues(firstBase);
			// Only the surviving frame resumes: the discarded ones need no position or registers.
			// Its view comes from the link of the lowest discarded frame.
			if (survivor.base === 0) thread.releaseHandover();
			else {
				const closure = survivor.closure;
				thread.pc = (this.closureCodeAddress(closure) + (link >>> FRAME_LINK_INDEX_SHIFT) * INSTRUCTION_BYTES) >>> 0;
				let extent = this.closureRegisterCapacity(closure);
				if ((link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED) extent = Math.max(extent, survivor.end - survivor.base);
				thread.bindHandover(survivor.base, extent, this.executionImagesByDomain[Closure.domain(this.memory, closure) + 1]!);
			}
			thread.discardFrames(count);
			this.resumeFrameBank();
		}
		let records = thread.protectedDepth;
		while (records > 0 && thread.protectedWord(records - 1, ProtectedField.Caller) > thread.base) --records;
		thread.protectedDepth = records;
	}

	private charge(cycles: number): void {
		this.instructionBudgetRemaining -= cycles;
	}

	// Verification keeps a skipped successor inside the function.
	private skipNextInstruction(frame: CallFrame): void {
		frame.pc = (frame.pc + INSTRUCTION_BYTES) >>> 0;
	}

	public readFrameExecutionDomain(frameIndex: number): ExecutionDomainId {
		return this.readThreadFrameExecutionDomain(this.activeThread.address, frameIndex);
	}

	public readLastExecutionDomain(): ExecutionDomainId {
		return this.lastExecutionDomainId;
	}

	/** Instruction start (including WIDE), inspected only during CPU execution. */
	public readCurrentInstructionPc(): number {
		return this.currentInstructionPc;
	}

	public readFrameFunctionAddress(frameIndex: number): number {
		return this.readThreadFrameFunctionAddress(this.activeThread.address, frameIndex);
	}

	public readFramePc(frameIndex: number): number {
		return this.readThreadFramePc(this.activeThread.address, frameIndex);
	}

	public readFrameCallSitePc(childFrameIndex: number): number {
		return this.readThreadFrameCallSitePc(this.activeThread.address, childFrameIndex);
	}

	/** The FRAME_* kinds of all frames of a thread together. */
	private threadFrameKinds(address: number): number {
		let kinds = 0;
		if (this.memory.readRamRecordWord(address + ThreadField.Base) !== 0)
			for (const frame = this.indexedFrame.toRunning(address); frame.base !== 0; frame.toCaller()) kinds |= frame.flags;
		return kinds;
	}
	public completionCallPending(): boolean {
		return (this.threadFrameKinds(this.completionThread) & FRAME_COMPLETION) !== 0;
	}

	public readFrameReturnsToCompletionLatch(frameIndex: number): boolean {
		return (this.readThreadFrameFlags(this.activeThread.address, frameIndex) & FRAME_COMPLETION) !== 0;
	}

	public abortCompletionCall(frameIndex: number): void {
		this.unwindToDepth(frameIndex);
		this.clearCompletionValues();
	}

	public readCompletionValues(target: Value[]): void {
		this.completionValueSlots.copyTo(target, this.completionValueCount);
	}

	public isExceptionFrame(frameIndex: number): boolean {
		return (this.readThreadFrameFlags(this.activeThread.address, frameIndex) & FRAME_EXCEPTION) !== 0;
	}

	/** Frame depth reached after all currently active exception roots return. */
	public readExceptionReturnFrameDepth(): number {
		// The walk runs from the running frame down: the last hit is the lowest root.
		const address = this.activeThread.address;
		let index = this.readThreadFrameDepth(address), root = -1;
		if (index === 0) return -1;
		for (const frame = this.indexedFrame.toRunning(address); ; frame.toCaller()) {
			if ((frame.flags & FRAME_EXCEPTION) !== 0) root = index - 1;
			if (--index === 0) return root;
		}
	}

	public isNonMaskableExceptionFrame(frameIndex: number): boolean {
		return (this.readThreadFrameFlags(this.activeThread.address, frameIndex) & FRAME_NMI) !== 0;
	}

	public getFrameRegisterCount(frameIndex: number): number {
		// The frame's register window. MULTRES is not a live extent.
		const frame = this.threadFrame(this.activeThread.address, frameIndex);
		return frame.end - frame.base;
	}

	public readFrameRegister(frameIndex: number, registerIndex: number): Value {
		return this.readThreadRegister(this.activeThread.address, frameIndex, registerIndex);
	}

	public getFrameUpvalueCount(frameIndex: number): number {
		return Closure.captureCount(this.memory, this.readThreadFrameClosure(this.activeThread.address, frameIndex));
	}

	public readFrameUpvalue(frameIndex: number, upvalueIndex: number): Value {
		return Upvalue.load(this.memory, Closure.captureAddress(this.memory, this.readThreadFrameClosure(this.activeThread.address, frameIndex), upvalueIndex));
	}

	/** Read a retained closure without calling it or requiring an active frame. */
	public readClosureUpvalue(closure: number, index: number): Value {
		return Upvalue.load(this.memory, Closure.captureAddress(this.memory, closure, index));
	}

	public readEpcWord(): number {
		return this.cop0Words[COP0_EPC];
	}

	public readCauseWord(): number {
		return this.cop0Words[COP0_CAUSE];
	}

	public readBadAddressWord(): number {
		return this.cop0Words[COP0_BAD_ADDRESS];
	}

	public readLuaFaultReasonWord(): number {
		return this.cop0Words[COP0_LUA_FAULT_REASON];
	}

	public readExceptionDomainWord(): number {
		return this.exceptionDomainWord;
	}

	public writeEpcWord(value: number): void {
		this.cop0Words[COP0_EPC] = value;
	}

	public readNmiReturnEpcWord(): number {
		return this.nmiReturnEpcWord;
	}

	public writeNmiReturnEpcWord(value: number): void {
		this.nmiReturnEpcWord = value;
	}

	public writeFrameExecution(
		frameIndex: number,
		executionDomainId: ExecutionDomainId,
		functionAddress: number,
		pc: number,
	): void {
		if (this.pendingAllocation !== null) throw new Error('Pending CPU work must retire before replacing code execution.');
		const image = this.executionImageForDomain(executionDomainId)!;
		if (!this.readFunctionRecord(image, functionAddress, CPU.executionBusSignalsForDomain(executionDomainId))
			|| (pc & (INSTRUCTION_BYTES - 1)) !== 0 || ((pc - this.functionRecordLatch.codeAddress) >>> 0) >= this.functionRecordLatch.codeByteCount)
			throw new Error('Frame execution must enter an instruction of its published function.');
		const thread = this.activeThread, address = thread.address;
		const running = frameIndex + 1 === thread.frameDepth;
		const base = this.threadFrame(address, frameIndex).base;
		const registerCount = functionRegisterCapacity(this.functionRecordLatch.numParams, this.functionRecordLatch.maxStack);
		if (registerCount > MAX_THREAD_VALUE_SLOTS) throw LUA_OUT_OF_MEMORY_SIGNAL;
		const slots = thread.stackRegisters;
		// A suspended frame gets its function's registers when a return resumes it
		// (publishCaller); only their backing is reserved here.
		if (running) {
			this.abortStalledMemoryWrite();
			this.ensureRegisterCapacity(thread.currentFrame!, registerCount - 1);
		} else this.ensureStackCapacity(base + registerCount, valueClosure(slots.getPayload(base - 1)));
		const record = this.functionRecordLatch, closure = slots.getPayload(base - 1);
		// A frame's function and domain are its closure's. A closure of this function stays (C++
		// CPU::writeFrameExecution): image replacement rewrites closure records in place and keeps
		// their identity. Cartridge slots share one address window, so the domain is compared too.
		if (Closure.prototypeAddress(this.memory, closure) === functionAddress && Closure.domain(this.memory, closure) === executionDomainId) {
		} else if ((record.flags & BLUA32_FUNCTION_STATIC) !== 0 && record.recordUpvalueCount === 0) thread.setFrameClosure(base, this.staticClosureFromLatch());
		else {
			// The old closure stays rooted by its frame slot while the new one is allocated.
			const count = Closure.captureCount(this.memory, closure), latched = !record.romBacked;
			const replacement = this.luaHeap.allocateRecord(Closure.closureRecordBytes(count, latched), true, 0, 0);
			Closure.initializeRecord(this.memory, replacement, record, false, this.gc.white(), count, latched);
			this.gc.publishObject(replacement);
			for (let index = 0; index < count; ++index)
				Closure.setCaptureAddress(this.memory, replacement, index, Closure.captureAddress(this.memory, closure, index));
			thread.setFrameClosure(base, replacement);
		}
		if (running) {
			const frame = thread.currentFrame!;
			frame.executionImage = image;
			this.latchActiveExecutionImage(executionDomainId, image);
			frame.code = null;
			frame.hotCallEntry = pc === record.codeAddress;
			thread.pc = pc;
			return;
		}
		// A suspended frame keeps no translation state: its position is the link of the frame
		// above it, and a return re-creates the rest from its closure.
		const slot = this.threadFrame(address, frameIndex + 1).linkIndex;
		const index = ((pc - record.codeAddress) >>> 0) / INSTRUCTION_BYTES;
		// The same frame resuming its caller elsewhere: type, register and kind stay.
		slots.setEncoded(slot, ((slots.getTag(slot) & ((1 << FRAME_LINK_INDEX_SHIFT) - 1)) | (index << FRAME_LINK_INDEX_SHIFT)) >>> 0, slots.getPayload(slot));
	}


	public setGlobalByKey(
		key: StringId, value: Value,
	): void {
		const slot = this.globalBank.registerName(key, value);
		this.globalBank.writeSlot(slot, value);
	}

	public setSystemGlobalByKey(
		key: StringId, value: Value,
	): void {
		const slot = this.systemGlobalBank.find(key);
		if (slot === undefined) {
			throw new Error(`System global '${this.stringPool.toString(key)}' has no register slot.`);
		}
		this.systemGlobalBank.writeSlot(slot, value);
	}

	public getSystemGlobalByKey(key: StringId): Value {
		return this.systemGlobalBank.slots.get(this.systemGlobalBank.find(key)!);
	}

	public get globalSlotCount(): number {
		return this.globalBank.count;
	}

	public getGlobalByKey(key: StringId): Value {
		const slot = this.globalBank.find(key);
		return slot === undefined ? valueNil() : this.globalBank.slots.get(slot);
	}

	// [base,end) is the unread prefix to the left of the current pair.
	private concatOperands(frame: CallFrame, dest: number, base: number, end: number, left: Value, right: Value): boolean {
		const slots = frame.registers;
		if (isConcatOperand(left) && isConcatOperand(right)) {
			const ls = valueTag(left) === ValueTag.String, rs = valueTag(right) === ValueTag.String;
			const nl = ls ? this.stringPool.byteLength(valuePayload(left)) : 0;
			const nr = rs ? this.stringPool.byteLength(valuePayload(right)) : 0;
			if (base === end && ls && rs && (!nl || !nr)) {
				right = nl ? left : right;
			} else {
				let first = end, size = nl + nr, numbers = (ls ? 0 : 1) + (rs ? 0 : 1);
				while (first > base && size < MAIN_RAM_SIZE) {
					const v = slots.get(first - 1);
					if (valueTag(v) === ValueTag.String) size += this.stringPool.byteLength(valuePayload(v));
					else if (valueIsNumber(v)) ++numbers;
					else break;
					--first;
				}
				if (size >= MAIN_RAM_SIZE) throw LUA_OUT_OF_MEMORY_SIGNAL;
				this.concatBuffer.fill(this.stringPool, slots, first, end, left, right, size, numbers);
				right = valueString(this.stringPool.internBytes(this.concatBuffer)); end = first;
			}
			if (end === base) {
				slots.set(dest, right);
				return false;
			}
			left = slots.get(--end);
		}
		let method = valueTag(left) === ValueTag.Table ? this.gc.tables.metafield(valuePayload(left), this.concatKey) : valueNil();
		if (isNil(method) && right !== left && valueTag(right) === ValueTag.Table)
			method = this.gc.tables.metafield(valuePayload(right), this.concatKey);
		if (isNil(method)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		if (end === base) this.invokeImplicit(frame, method, dest, SINGLE_CALL_RESULT, left, right);
		// The implicit callee is placed at the thread stack top with detached
		// arguments, and the GC scans this frame to its capacity, so the unread
		// operands [base, end) need no Top raise (C++ cpu_concat.cpp).
		else this.invokeImplicit(frame, method, concatResultBase(dest, base), concatResultWord(end - base), left, right);
		return true;
	}

	// Only the actual call/return owner enters this trampoline. Its result has
	// already been placed and the callee removed before we invoke another method.
	private finishConcatReturns(): void {
		while (this.returnedConcatBase) {
			const dest = this.returnedConcatBase, word = this.returnedConcatWord;
			this.returnedConcatBase = 0;
			const frame = this.activeThread.currentFrame!;
			this.currentInstructionPc = frame.pc - INSTRUCTION_BYTES;
			const first = dest & RESULT_FIELD_MASK, right = first + ((word >>> 16) & RESULT_FIELD_MASK);
			this.concatOperands(frame, (dest >>> 15) & CONCAT_DEST_MASK, first, right - 1, frame.registers.get(right - 1), frame.registers.get(right));
		}
	}

	private executeConcat(frame: CallFrame, dest: number, b: number, c: number): boolean {
		if (!this.concatOperands(frame, dest, 0, 0, this.readRKValue(frame, b), this.readRKValue(frame, c))) return false;
		this.finishConcatReturns(); return true;
	}

	private executeConcatRange(frame: CallFrame, dest: number, base: number, count: number): boolean {
		const slots = frame.registers;
		if (count < 2) {
			slots.set(dest, count ? slots.get(base) : valueString(this.stringPool.intern('')));
			return false;
		}
		const end = base + count - 2;
		if (!this.concatOperands(frame, dest, base, end, slots.get(end), slots.get(end + 1))) return false;
		this.finishConcatReturns(); return true;
	}

	private executeClosure(frame: CallFrame, a: number, functionAddress: number): void {
		if (!this.readFunctionRecordOnBus(
			this.activeExecutionImage,
			functionAddress,
			this.executionBusSignals,
		)) {
			this.hardHalt();
			return;
		}
		const closure = this.createClosure(frame);
		if (closure === 0) {
			return;
		}
		frame.registers.setClosure(a, closure);
	}

	private executeCall(frame: CallFrame, a: number, b: number, c: number): boolean {
		const registers = frame.registers;
		const argCount = decodeValueCount(b, Math.max(frame.top - a - 1, 0));
		const capacity = registers.capacity();
		if (a >= capacity) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		switch (registers.getTag(a)) {
			case ValueTag.BuiltinFunction: {
				// Unlike closure placement, a primitive does not reserve a new
				// argument window. Its shared source must already be backed.
				const last = a + argCount;
				if (last >= capacity && frame.stackBase + last >= frame.thread.stackRegisters.capacity()) {
					throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				}
				if (this.runBuiltinFunction(registers.getBuiltinFunctionId(a), frame, a, c, argCount)) this.finishConcatReturns();
				return false;
			}
			case ValueTag.Closure: {
				const closure = registers.getPayload(a);
				this.pushFrame(closure, frame, 0, a + 1, argCount);
				return true;
			}
			case ValueTag.Table: return this.invokeCallableTable(frame, a, c, registers.get(a), a + 1, argCount, -1, true);
			default:
				throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
		}
	}

	/** LuaJIT's BC_RET (vm_arm.dasc) reads the frame link once, takes the ordinary Lua-to-Lua
	 * return inline and leaves for other frame types on the type bits. Same shape here (C++
	 * CPU::executeReturn): a thread's first frame, protected and detached activations leave this
	 * path on the link's type. */
	private executeReturn(frame: CallFrame, a: number, b: number): boolean {
		const registers = frame.registers, thread = frame.thread, slots = thread.stackRegisters;
		const total = decodeValueCount(b, Math.max(frame.top - a, 0));
		// The link is on the frame's real slot: below a variadic window's arguments.
		const linkIndex = frame.stackBase - 1 - frame.varargDistance, link = slots.getTag(linkIndex);
		if ((link & FRAME_TYPE_MASK) !== 0) return this.executeSpecialReturn(frame, a, total);
		// The caller is re-created from its frame slot, as ->BC_RET_Z does: its base lies
		// `register` slots below this frame's slot, its code is its closure's, and it resumes
		// with its function's registers (LuaJIT: base + framesize).
		const callerBase = linkIndex - ((link >>> FRAME_LINK_SLOT_SHIFT) & 0xff), closure = slots.getPayload(callerBase - 1);
		const caller = thread.bindHandover(callerBase, 0, this.executionImagesByDomain[Closure.domain(this.memory, closure) + 1]!);
		const code = this.codeForFrame(caller), resume = link >>> FRAME_LINK_INDEX_SHIFT;
		caller.registers.setSize(code.capacity);
		// LuaJIT's BC_RET reads the caller's CALL at PC-4 for the result base and the wanted count.
		const word = this.callWord(caller, resume), dest = instructionA(word), wanted = instructionC(word);
		if (total !== 0 && a + total > registers.capacity()) {
			const copied = Math.min(total, selectedCallResultCount(wanted, total));
			if (copied !== 0 && a + copied > registers.capacity()) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		}
		// The return is admitted: from here the thread's position is the caller's.
		thread.pc = (code.firstPc + resume * INSTRUCTION_BYTES) >>> 0;
		this.writeReturnValues(caller, dest, wanted, registers, a, total);
		thread.leaveFrame();
		this.resumeFrameBank();
		return true;
	}

	private executeSpecialReturn(frame: CallFrame, a: number, total: number): boolean {
		const registers = frame.registers;
		if (total !== 0 && a + total > registers.capacity()) {
			const copied = this.returnSourceCount(frame, total);
			if (copied !== 0 && a + copied > registers.capacity()) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		}
		// The return is admitted: from here the thread's position is the caller's.
		const caller = this.publishCaller(frame);
		if (frame.restoresEntryMultres) frame.thread.multres = frame.entryMultres;
		const index = frame.protectedContinuationIndex;
		if (index >= 0) {
			const flags = this.activeThread.protectedWord(index, ProtectedField.Flags);
			const kind = flags & PROTECTED_CALL_KIND_MASK;
			if (kind >= ProtectedCallKind.XPCallHandler) {
				const result = kind === ProtectedCallKind.XPCallHandler && total ? registers.get(a) : valueNil();
				frame.thread.leaveFrame();
				this.resumeFrameBank();
				this.finishUnwindMethod(index, kind, result);
				this.finishConcatReturns();
				return false;
			}
			if ((flags & PROTECTED_CALL_PARENT) !== 0 && (this.activeThread.protectedWord(index, ProtectedField.Wanted) & CALL_RESULT_IMPLICIT) !== 0) {
				frame.thread.leaveFrame();
				this.resumeFrameBank();
				this.finishImplicitProtectedHandler(index, true);
				this.finishConcatReturns();
				return false;
			}
			this.finishProtectedCall(index, registers, a, total);
			frame.thread.leaveFrame();
			this.resumeFrameBank(); this.finishConcatReturns();
			return false;
		}
		if (frame.returnToCompletionLatch) {
			this.latchCompletionValues(registers, a, total);
			frame.thread.leaveFrame();
			this.resumeFrameBank();
			// The boundary frame of a host call (LuaJIT's FRAME_C, ->vm_return): the run ends
			// here. Without a caller the empty thread ends it.
			if (caller !== null) this.boundaryReturned = true;
			return false;
		}
		if (caller === null && this.activeThread.resumer !== 0) {
			const finished = this.activeThread;
			finished.status = ThreadStatus.Dead;
			this.returnToResumer(registers, a, total);
			finished.stackTop = 0;
			frame.thread.leaveFrame(); this.finishConcatReturns();
			return false;
		}
		if (caller === null) {
			// A thread's first frame: nothing to rebind, the run ends.
			this.latchCompletionValues(registers, a, total);
			frame.thread.leaveFrame();
			this.resumeFrameBank();
			return false;
		}
		// A detached activation keeps its receiver below its frame slot.
		const dest = frame.returnBase;
		this.writeReturnValues(caller, dest, frame.returnCount, registers, a, total);
		frame.thread.leaveFrame();
		this.resumeFrameBank();
		if (dest & CONCAT_RESULT_BASE) { this.finishConcatReturns(); return false; }
		return true;
	}

	/**
	 * The CALL word a frame entered by a CALL returns through: A is the result base, C the wanted
	 * count (C++ CPU::callReceiver). The dispatch copy keeps a word's operands. A word that is not
	 * prepared (its code was prepared again, or its RAM word was written) is verified as a fetch
	 * would; one that is no longer backed selects no results and the caller's next fetch faults.
	 */
	private callWord(caller: CallFrame, resume: number): number {
		const code = caller.code ?? this.codeForFrame(caller);
		const index = resume - 1;
		const word = code.words[index];
		if ((word & 0xff) !== DispatchOp.Refresh) return word;
		return this.refreshWord(caller.executionImage, code, index, false) ? code.base[index] : encodeFixedValueCount(0) << 16;
	}

	/** A receiver may discard part or all of the produced range without reading it. */
	private returnSourceCount(frame: CallFrame, produced: number): number {
		const thread = frame.thread;
		const continuation = frame.protectedContinuationIndex;
		if (continuation >= 0) {
			const flags = thread.protectedWord(continuation, ProtectedField.Flags);
			if ((flags & PROTECTED_CALL_KIND_MASK) === ProtectedCallKind.XPCallHandler) return Math.min(1, produced);
			const wanted = thread.protectedWord(continuation, ProtectedField.Wanted);
			if ((flags & PROTECTED_CALL_PARENT) !== 0 && (wanted & CALL_RESULT_IMPLICIT) !== 0) return 0;
			return Math.max(0, Math.min(produced, selectedCallResultCount(wanted, produced + 1) - 1));
		}
		if (frame.returnToCompletionLatch) return produced;
		// A detached activation with a caller: its receiver lies below its frame slot.
		if (!frame.isFirstFrame) return Math.min(produced, selectedCallResultCount(frame.returnCount, produced));
		const resumer = thread.resumer;
		if (resumer === 0) return produced;
		const wanted = this.memory.readRamRecordWord(resumer + ThreadField.ReturnCount);
		return Math.max(0, Math.min(produced, selectedCallResultCount(wanted, produced + 1) - 1));
	}

	private executeVararg(frame: CallFrame, a: number, b: number): void {
		if (frame.code === null) this.codeForFrame(frame);
		const count = decodeValueCount(b, frame.varargCount);
		if (count !== 0) {
			this.ensureRegisterCapacity(frame, a + count - 1);
			const copied = Math.min(count, frame.varargCount);
			frame.thread.stackRegisters.copyRangeTo(frame.registers, a, frame.varargBase, copied, count - copied);
		}
		// An open VARARG is a MULTRES producer (call_state.ts placeResultTop).
		if (b === 0) frame.top = a + count;
	}

	private executeMemoryLoad(frame: CallFrame, destination: number, kind: MemoryAccessKind, address: number): void {
		if ((address & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[kind]) !== 0) {
			this.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, address);
			return;
		}
		const faultSequence = this.memory.readBusFaultSequence();
		let payload: number;
		let tag: ValueTag = ValueTag.Integer;
		switch (kind) {
			case MemoryAccessKind.Word: payload = this.memory.readMappedWord(address); break;
			case MemoryAccessKind.U8: payload = this.memory.readMappedU8(address); break;
			case MemoryAccessKind.U16LE: payload = this.memory.readMappedU16LE(address); break;
			case MemoryAccessKind.U32LE: payload = this.memory.readMappedU32LE(address); break;
			case MemoryAccessKind.F32LE: tag = ValueTag.Float; payload = this.memory.readMappedU32LE(address); break;
			case MemoryAccessKind.F64LE: tag = ValueTag.Float; payload = luaFloatResultBits(this.memory.readMappedF64LE(address)); break;
		}
		if (this.memory.readBusFaultSequence() !== faultSequence) {
			this.enterSynchronousException(frame, CPU_CAUSE_CODE_DATA_BUS_ERROR);
			return;
		}
		frame.registers.setEncoded(destination, tag, payload);
	}

	private executeMemoryStore(frame: CallFrame, source: number, kind: MemoryAccessKind, address: number): void {
		if ((address & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[kind]) !== 0) {
			this.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, address);
			return;
		}
		this.continueMemoryStore(frame, source, kind, address);
	}

	private continueMemoryStore(frame: CallFrame, source: number, kind: MemoryAccessKind, address: number): void {
		if (!this.memory.mappedWriteReady(address)) {
			const operation = this.pendingMemory;
			operation.kind = PendingMemoryKind.Store;
			operation.instructionPc = this.currentInstructionPc;
			operation.nextPc = frame.pc;
			operation.address = address;
			operation.accessKind = kind;
			operation.registerIndex = source;
			operation.wordCount = 0;
			this.blockMappedWrite(frame, address);
			return;
		}
		if (source >= frame.registers.capacity()) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const value = frame.registers.get(source);
		const faultSequence = this.memory.readBusFaultSequence();
		switch (kind) {
			case MemoryAccessKind.Word: this.memory.writeMappedWord(address, wordOperand(value)); break;
			case MemoryAccessKind.U8: this.memory.writeMappedU8(address, wordOperand(value)); break;
			case MemoryAccessKind.U16LE: this.memory.writeMappedU16LE(address, wordOperand(value)); break;
			case MemoryAccessKind.U32LE: this.memory.writeMappedU32LE(address, wordOperand(value)); break;
			case MemoryAccessKind.F32LE:
				if (!valueIsNumber(value)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				this.memory.writeMappedU32LE(address, valueIsFloat(value) ? valuePayload(value) : numberToF32Bits(asInteger(value))); break;
			case MemoryAccessKind.F64LE:
				if (!valueIsNumber(value)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				this.memory.writeMappedF64LE(address, valueIsInteger(value) ? asInteger(value) : asFloat(value)); break;
		}
		if (this.memory.readBusFaultSequence() !== faultSequence) {
			this.enterSynchronousException(frame, CPU_CAUSE_CODE_DATA_BUS_ERROR);
		}
	}

	private executeWordStores(frame: CallFrame, addr: number, valueBase: number, valueCount: number): void {
		if ((addr & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[MemoryAccessKind.Word]) !== 0) {
			this.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, addr);
			return;
		}
		this.continueWordStores(frame, addr, valueBase, valueCount);
	}

	private continueWordStores(frame: CallFrame, addr: number, valueBase: number, valueCount: number): void {
		const blockedAddress = this.memory.firstBlockedMappedWordWrite(addr, valueCount);
		if (blockedAddress !== NO_BLOCKED_MAPPED_WRITE) {
			const operation = this.pendingMemory;
			operation.kind = PendingMemoryKind.WordStores;
			operation.instructionPc = this.currentInstructionPc;
			operation.nextPc = frame.pc;
			operation.address = addr;
			operation.accessKind = MemoryAccessKind.Word;
			operation.registerIndex = valueBase;
			operation.wordCount = valueCount;
			this.blockMappedWrite(frame, blockedAddress);
			return;
		}
		this.charge(valueCount);
		const faultSequence = this.memory.readBusFaultSequence();
		const available = Math.max(0, Math.min(valueCount, frame.registers.capacity() - valueBase));
		let writeAddr = addr;
		for (let offset = 0; offset < available; offset += 1) {
			this.memory.writeMappedWord(writeAddr, wordOperand(frame.registers.get(valueBase + offset)));
			if (this.memory.readBusFaultSequence() !== faultSequence) {
				this.enterSynchronousException(frame, CPU_CAUSE_CODE_DATA_BUS_ERROR);
				return;
			}
			writeAddr = (writeAddr + 4) >>> 0;
		}
		if (available !== valueCount) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	}

	private resumePendingMemoryOperation(): void {
		const operation = this.pendingMemory;
		if (operation.kind === PendingMemoryKind.None) return;
		const kind = operation.kind, accessKind = operation.accessKind;
		const address = operation.address, registerIndex = operation.registerIndex, wordCount = operation.wordCount;
		const frame = this.activeThread.currentFrame!;
		this.currentInstructionPc = operation.instructionPc;
		frame.pc = operation.nextPc;
		operation.kind = PendingMemoryKind.None;
		if (kind === PendingMemoryKind.Store) this.continueMemoryStore(frame, registerIndex, accessKind, address);
		else this.continueWordStores(frame, address, registerIndex, wordCount);
	}

	private prepareCompiledRegion(frame: CallFrame, code: PreparedCode, word: number, pc: number, continuation = false): void {
		const image = frame.executionImage, blocks = compiledBlocksOf(code);
		if (blocks.oversized?.has(word)) return;
		if (continuation) ++code.continuationVisits![word];
		const decoded = code.decoded ??= decodePreparedCode(code, image);
		const words = code.words, length = words.length;
		const graph = this.compiledSourceGraph ??= new CompiledSourceGraph();
		graph.begin(code.firstPc, length);
		graph.enqueue(pc, true, true);
		// Every word the graph consumes is prepared first: unprepared words have no operands yet.
		const prepared = (index: number) => (words[index] & 0xff) !== DispatchOp.Refresh || this.refreshWord(image, code, index, true);
		for (let next = 0; next < graph.pendingCount; ++next) {
			const cursor = graph.pending[next], successor = cursor + 1;
			const successorPc = (code.firstPc + successor * INSTRUCTION_BYTES) >>> 0;
			// Link to another published entry without replacing its region.
			if (blocks.entries[cursor] !== null) continue;
			if (!prepared(cursor) || (words[cursor] & 0xff) === DispatchOp.Observe) continue;
			const op = decoded.ops[cursor];
			graph.flags[cursor] |= SourceWord.Available;
			if (op === OpCode.ITERN || compiledBlockComparison(op)) {
				if (prepared(successor)) {
					graph.skipWidths[cursor] = 1;
					graph.enqueue((successorPc + INSTRUCTION_BYTES) >>> 0, true);
					if (op !== OpCode.ITERN && decoded.ops[successor] === OpCode.JMP && decoded.a[successor] === 0
						&& (words[successor] & 0xff) !== DispatchOp.Observe) {
						// The fused edge does not need an independent JMP entry.
						graph.enqueue(decoded.bx[successor], true);
						continue;
					}
				}
				graph.enqueue(successorPc, true);
			} else if (opcodeHasBranchTarget(op)) {
				graph.enqueue(decoded.bx[cursor], true);
				if (op !== OpCode.JMP) graph.enqueue(successorPc, true);
			} else if (!compiledBlockEndsBlock(op, decoded.b[cursor])) {
				graph.enqueue(successorPc, false);
			} else if (compiledBlockHasContinuation(op, decoded.b[cursor])) graph.enqueue(successorPc, true);
		}
		const entryIndex = (pc - code.firstPc) / INSTRUCTION_BYTES;
		if (!(graph.flags[entryIndex] & SourceWord.Available)) { setDispatchOp(code, word, instructionOp(code.base[word])); return; }
		const plans = graph.plan(decoded, image, valuePayload(this.gc.tables.newIndexKey));
		const region = compileJavaScriptRegion(plans, image, this,
			this.globalBank.slots, this.systemGlobalBank.slots, this.cop0Words, code.lane);
		if (!this.compiledCodeCache.install(region, NO_COMPILED_REGIONS)) {
			(blocks.oversized ??= new Set()).add(word);
			setDispatchOp(code, word, instructionOp(code.base[word]));
		}
	}

	private executeCompiledBlock(frame: CallFrame, code: PreparedCode, word: number): typeof SCALAR_DISPATCH | typeof ALLOCATION_PARKED | undefined {
		const thread = this.activeThread;
		let block = code.compiledBlocks!.entries[word];
		if (block === null || !this.gc.nativeGrantAllowed()) return SCALAR_DISPATCH;
		// The first instruction is admitted with positive budget and not yet
		// charged. Execute its bounded segment and return the complete charge.
		let remaining = this.instructionBudgetRemaining;
		if (!compiledBlockAdmits(block, frame, remaining)) return SCALAR_DISPATCH;
		for (;;) {
			const registers = frame.registers;
			const image = frame.executionImage;
			let current = block;
			let exit: CompiledBlockExitSite;
			const run = this.compiledRunState;
			for (;;) {
				run.remainingCycles = remaining;
				exit = current.region.exits[current.region.execute(registers, image.constSlots, current.code, frame, current.entry, run)];
				remaining = run.remainingCycles;
				if (exit.exit !== CompiledBlockExit.Continue) break;
				const target = exit.linkedBlock;
				if (target === null) break;
				if (!compiledBlockAdmits(target, frame, remaining)) break;
				current = target;
			}
			this.instructionBudgetRemaining = remaining;
			frame.pc = exit.nextPc;
			this.currentInstructionPc = exit.currentPc;
			this.lastExecutionDomainId = image.executionDomainId;
			this.lastPc = exit.lastPc;
			let redispatch = false;
			switch (exit.exit) {
				case CompiledBlockExit.Continue: break;
				case CompiledBlockExit.RegisterClosingSlot: this.registerClosingSlot(frame, exit.exitA); break;
				case CompiledBlockExit.CloseJump: {
					const level = exit.exitA - 1;
					frame.thread.closeUpvalues(frame.stackBase + level);
					const closing = frame.thread.closingIndex(level);
					if (closing >= 0) { this.closeJump(frame, closing, level); redispatch = true; }
					break;
				}
				case CompiledBlockExit.PrepareFor:
					if (!prepareNumericFor(frame.registers, exit.exitA, this.stringPool)) frame.pc = exit.exitBx;
					break;
				case CompiledBlockExit.HardHalt: this.hardHalt(); redispatch = true; break;
				case CompiledBlockExit.ReservedInstruction: this.enterSynchronousException(frame, CPU_CAUSE_CODE_RESERVED_INSTRUCTION); redispatch = true; break;
				case CompiledBlockExit.Halt: this.haltUntilIrq(); redispatch = true; break;
				case CompiledBlockExit.ControlFault:
					if (this.isUserMode()) this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
					else this.hardHalt();
					redispatch = true; break;
				case CompiledBlockExit.ControlBoundary: redispatch = true; break;
				case CompiledBlockExit.ExecuteFunction:
					this.executeFunctionAddress(wordOperand(registers.get(exit.exitA))); redispatch = true; break;
				case CompiledBlockExit.ExceptionReturn: this.returnFromException(frame); redispatch = true; break;
				case CompiledBlockExit.CreateClosure:
					this.executeClosure(frame, exit.exitA, exit.exitC !== 0 ? wordOperand(registers.get(exit.exitBx)) : image.constSlots[2 * exit.exitBx]);
					redispatch = true; break;
				case CompiledBlockExit.Concat:
					redispatch = this.executeConcat(frame, exit.exitA, exit.exitB, exit.exitC); break;
				case CompiledBlockExit.SetList:
					this.executeSetList(frame, exit.exitA, exit.exitBx); break;
				case CompiledBlockExit.ConcatRange:
					redispatch = this.executeConcatRange(frame, exit.exitA, exit.exitB, exit.exitC); break;
				case CompiledBlockExit.Call:
					redispatch = !this.executeCall(frame, exit.exitA, exit.exitB, exit.exitC);
					break;
				case CompiledBlockExit.Return:
					redispatch = !this.executeReturn(frame, exit.exitA, exit.exitB);
					break;
				case CompiledBlockExit.DeferredComparison:
					this.executeDeferredComparison(frame, exit.decoded.ops[exit.exitWord], exit.exitA !== 0,
						this.readRKValue(frame, exit.exitB), this.readRKValue(frame, exit.exitC));
					return;
				case CompiledBlockExit.SkipInstruction: this.skipNextInstruction(frame); redispatch = true; break;
				case CompiledBlockExit.IterateTable:
					if (this.stepTableIterator(registers, exit.exitA, exit.exitB, exit.exitC)) {
						if (exit.skippedInstructionWidth === 0) { this.skipNextInstruction(frame); redispatch = true; }
						else frame.pc = (exit.nextPc + exit.skippedInstructionWidth * INSTRUCTION_BYTES) >>> 0;
					}
					break;
				case CompiledBlockExit.Vararg: this.executeVararg(frame, exit.exitA, exit.exitB); break;
				case CompiledBlockExit.WriteUpvalue:
					Upvalue.store(this.gc, frame.captureAddress(exit.exitB), registers.getTag(exit.exitA), registers.getPayload(exit.exitA)); break;
				case CompiledBlockExit.InvalidOperand:
				case CompiledBlockExit.InvalidConstant: throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				case CompiledBlockExit.Length:
					redispatch = this.executeLength(frame, exit.exitA, exit.exitB);
					break;
				case CompiledBlockExit.AllocateTable:
					if (!this.executeNewTable(frame, exit.exitA, exit.exitB, exit.exitC)) return ALLOCATION_PARKED;
					break;
				case CompiledBlockExit.CopyTemplate:
					if (!this.executeTemplateCopy(frame, exit.exitA, image.constSlots[2 * exit.exitBx])) return ALLOCATION_PARKED;
					break;
				case CompiledBlockExit.ReadMemory:
				case CompiledBlockExit.WriteMemory:
				case CompiledBlockExit.WriteWords: {
					const address = this.compiledRunState.memoryAddress;
					if (exit.exit === CompiledBlockExit.ReadMemory) this.executeMemoryLoad(frame, exit.exitA, exit.exitC, address);
					else if (exit.exit === CompiledBlockExit.WriteWords) this.executeWordStores(frame, address, exit.exitA, exit.exitC);
					else this.executeMemoryStore(frame, exit.exitA, exit.exitC, address);
					redispatch = true; break;
				}
				case CompiledBlockExit.ReadField:
					redispatch = this.finishTableRead(frame, exit.exitA, valueString(image.constSlots[2 * exit.exitC]), this.gc.tables.lookup);
					break;
				case CompiledBlockExit.ReadInteger:
				case CompiledBlockExit.ReadIndex: {
					const base = registers.get(exit.exitB);
					const key = exit.exit === CompiledBlockExit.ReadInteger ? valueInteger(exit.exitC) : this.readRKValue(frame, exit.exitC);
					redispatch = this.loadTableIndex(base, key, frame, exit.exitA);
					break;
				}
				case CompiledBlockExit.WriteField:
				case CompiledBlockExit.WriteInteger:
				case CompiledBlockExit.WriteIndex: {
					const base = registers.get(exit.exitA), value = this.readRKValue(frame, exit.exitC);
					const key = exit.exit === CompiledBlockExit.WriteField ? valueString(image.constSlots[2 * exit.exitB])
						: exit.exit === CompiledBlockExit.WriteInteger ? valueInteger(exit.exitB) : this.readRKValue(frame, exit.exitB);
					const invoked = valueTag(key) === ValueTag.String
						? this.storeTableFieldIndex(frame, base, valuePayload(key), value)
						: this.storeTableIndex(frame, base, key, value);
					if (this.pendingAllocation !== null) return ALLOCATION_PARKED;
					redispatch = invoked;
					break;
				}
			}
			// Device/builtin operations may change execution control. Consume those
			// boundaries in the ordinary CPU loop, without re-running the opcode.
			if (redispatch && this.compiledCallNeedsDispatch()) return;
			// Warm continuations, including cross-page calls and builtins, keep the
			// same generated execution loop. No recursive block or opcode dispatch.
			remaining = this.instructionBudgetRemaining;
			// A boundary frame returned (executeSpecialReturn).
			if (thread.currentFrame === null || this.boundaryReturned || remaining <= 0 || !this.gc.nativeGrantAllowed()) return;
			frame = thread.currentFrame!;
			const pc = frame.pc;
			if (!redispatch && exit.resumesFrame && pc === exit.nextPc && exit.linkedBlock !== null) {
				// Pure same-frame helpers retain the image and socket selection.
				// Target retirement already withdraws this intrusive cache link.
				block = exit.linkedBlock;
				if (!compiledBlockAdmits(block, frame, remaining)) return;
				continue;
			}
			const receiving = frame.executionImage;
			if (receiving === null || (pc & (INSTRUCTION_BYTES - 1)) !== 0) return;
			if (receiving !== this.activeExecutionImage) this.latchActiveExecutionImage(receiving.executionDomainId, receiving);
			const target = frame.code ?? this.codeForFrame(frame);
			const index = (pc - target.firstPc) / INSTRUCTION_BYTES;
			let next = target.compiledBlocks?.entries[index];
			if (!next) {
				// This is an executed operation's receiving window, not a guard
				// replay. The JS backend emits its static graph from the same
				// demanded head where the C++ backend starts a recording.
				if (this.instructionObserver?.points[receiving.executionDomainId + 1].has(pc)) return;
				// Do not compile every one-off transition through cold code.
				const heat = target.continuationVisits ??= new Uint8Array(target.words.length);
				if (heat[index] < COMPILED_SIDE_EXIT_THRESHOLD - 1) { ++heat[index]; return; }
				if (heat[index] >= COMPILED_SIDE_EXIT_THRESHOLD - 1 + COMPILED_SIDE_EXIT_TRIES) return;
				this.prepareCompiledRegion(frame, target, index, pc, true);
				next = target.compiledBlocks?.entries[index];
				if (!next) return;
			}
			if (!compiledBlockAdmits(next, frame, remaining)) return;
			if (!redispatch && receiving === image && pc === exit.nextPc && (exit.resumesFrame || exit.exit === CompiledBlockExit.Continue) && exit.linkedBlock === null
				&& current.code.compiledBlocks!.entries[current.firstWord] === current) linkCompiledBlock(exit, next);
			block = next;
		}
	}

	// Normal and instrumented execution share the operation, not a second set of opcode bodies.
	// Selecting the authored row for a debug step also disables fusion and region entry.
	private constantValue(image: Blua32ExecutionImage, index: number): Value {
		return valueFromTag(image.constSlots[2 * index + 1], image.constSlots[2 * index]);
	}

	// Operand kinds are part of the opcode (lj_bc.h ADDVN/ADDNV/ADDVV): VK, KV, VV.
	private arithmeticLeft(registers: ValueSlots, image: Blua32ExecutionImage, code: PreparedCode, op: number, word: number): Value {
		return op >= BC_ARITH_FIRST_KV && op < BC_ARITH_FIRST_VV ? this.constantValue(image, code.constantBase + instructionB(word)) : registers.get(instructionB(word));
	}

	private arithmeticRight(registers: ValueSlots, image: Blua32ExecutionImage, code: PreparedCode, op: number, word: number): Value {
		return op < BC_ARITH_FIRST_KV ? this.constantValue(image, code.constantBase + instructionC(word)) : registers.get(instructionC(word));
	}

	private arithmeticValue(operation: number, left: Value, right: Value): Value {
		switch (operation) {
			case OpCode.ADD: return valueAdd(left, right);
			case OpCode.SUB: return valueSubtract(left, right);
			case OpCode.MUL: return valueMultiply(left, right);
			case OpCode.DIV: return valueDivide(left, right);
			case OpCode.MOD: return valueModulo(left, right);
			case OpCode.FLOORDIV: return valueFloorDivide(left, right);
			case OpCode.POW: return valuePower(left, right);
			case OpCode.BAND: return valueInteger(integerOperand(left) & integerOperand(right));
			case OpCode.BOR: return valueInteger(integerOperand(left) | integerOperand(right));
			case OpCode.BXOR: return valueInteger(integerOperand(left) ^ integerOperand(right));
			case OpCode.SHL: return valueInteger(luaShiftLeft(integerOperand(left), integerOperand(right)));
			default: return valueInteger(luaShiftRight(integerOperand(left), integerOperand(right)));
		}
	}

	// A debug step executes the guest opcode; only observation and preparation stay dispatch state.
	private static singleStepOp(code: PreparedCode, index: number, op: number): number {
		return op === DispatchOp.Observe || op === DispatchOp.Refresh ? op : code.base[index] & 0xff;
	}

	private executeCode(frame: CallFrame, code: PreparedCode, firstPc: number, singleStep: boolean): typeof ALLOCATION_PARKED | undefined {
		const registers = frame.registers, image = frame.executionImage, words = code.words, base = code.firstPc, k = code.constantBase;
		const previousDomain = this.lastExecutionDomainId;
		let nextPc = firstPc, pc = firstPc, previousPc = firstPc, issuedEnd = firstPc;
		// No register extent is tracked per store (C++ CPU::runLoop rule 7):
		// ThreadField.Multres is MULTRES, and the GC scans this frame to its capacity.
		let pending = false, keep = !singleStep;
		this.lastExecutionDomainId = image.executionDomainId;
		try {
			for (;;) {
				previousPc = pc;
				pc = nextPc; issuedEnd = nextPc = (pc + INSTRUCTION_BYTES) >>> 0;
				const index = (pc - base) >>> 2;
				let word = words[index], op = word & 0xff;
				if (singleStep) op = CPU.singleStepOp(code, index, op);
				let a = (word >>> 8) & 0xff;
				this.instructionBudgetRemaining -= DISPATCH_CYCLES[op];
				for (;;) {
					pending = true;
					switch (op) {
					case Bc.MOV: registers.copySlot(a, word >>> 16); break;
					case Bc.MOVFI: case Bc.MOVIF: {
						const b = word >>> 16, source = op === Bc.MOVFI ? ValueTag.Float : ValueTag.Integer;
						if (registers.getTag(b) !== source) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
						registers.setEncoded(a, source === ValueTag.Float ? ValueTag.Integer : ValueTag.Float, registers.getPayload(b));
						break;
					}
					case Bc.LOADK: {
						const index = k + (word >>> 16);
						registers.setEncoded(a, image.constSlots[2 * index + 1], image.constSlots[2 * index]);
						break;
					}
					case Bc.LOADKR: {
						const index = wordOperand(registers.get(word >>> 16));
						if (index >= (image.constSlots.length >>> 1)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
						registers.setEncoded(a, image.constSlots[2 * index + 1], image.constSlots[2 * index]);
						break;
					}
					case Bc.KSMI: registers.setInteger(a, word >> 16); break;
					case Bc.KBOOL: registers.setBoolean(a, (word >>> 16) !== 0); break;
					case Bc.LOADNIL: {
						const count = word >>> 16;
						registers.clear(count, a);
						break;
					}
					case Bc.GETGL: registers.set(a, this.globalBank.readSlot(image.globalSlots[word >>> 16])); break;
					case Bc.GETSGL: registers.set(a, this.systemGlobalBank.readSlot(image.systemSlots[word >>> 16])); break;
					case Bc.SETGL: this.globalBank.writeSlot(image.globalSlots[word >>> 16], registers.get(a)); break;
					case Bc.SETSGL: this.systemGlobalBank.writeSlot(image.systemSlots[word >>> 16], registers.get(a)); break;
					case Bc.ISNEXT:
						if (registers.get(a) === valueBuiltinFunction(BuiltinFunctionId.Next)
							&& registers.getTag(a + 1) === ValueTag.Table && registers.getTag(a + 2) === ValueTag.Nil) {
							registers.setEncoded(a + 2, ValueTag.KeyIndex, 0);
							nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
						}
						break;
					case Bc.JMP:
						nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
						if (a !== 0 && frame.thread.hasScopeExitWork(frame.stackBase + a - 1)) {
							this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
							frame.thread.closeUpvalues(frame.stackBase + a - 1);
							const closing = frame.thread.closingIndex(a - 1);
							if (closing >= 0) this.closeJump(frame, closing, a - 1);
							return;
						}
						break;
					case Bc.JMPIF: case Bc.JMPIFNOT:
						if (registers.isTruthy(a) === (op === Bc.JMPIF)) nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
						break;
					case Bc.FORPREP:
						if (!prepareNumericFor(registers, a, this.stringPool)) nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
						break;
					case Bc.FORLOOP:
						if (advanceNumericFor(registers, a)) nextPc = (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0;
						break;
					case Bc.GETUP: case Bc.SETUP: {
						const index = word >>> 16, closure = frame.closureAddress;
						if (index >= Closure.captureCount(this.memory, closure)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
						const cell = Closure.captureAddress(this.memory, closure, index);
						if (op === Bc.GETUP) {
							Upvalue.loadInto(this.memory, cell, registers, a);
						} else Upvalue.store(this.gc, cell, registers.getTag(a), registers.getPayload(a));
						break;
					}
					case Bc.ADDVK: case Bc.SUBVK: case Bc.MULVK: case Bc.DIVVK: case Bc.MODVK: case Bc.IDIVVK: case Bc.POWVK:
					case Bc.BANDVK: case Bc.BORVK: case Bc.BXORVK: case Bc.SHLVK: case Bc.SHRVK:
					case Bc.ADDKV: case Bc.SUBKV: case Bc.MULKV: case Bc.DIVKV: case Bc.MODKV: case Bc.IDIVKV: case Bc.POWKV:
					case Bc.BANDKV: case Bc.BORKV: case Bc.BXORKV: case Bc.SHLKV: case Bc.SHRKV:
					case Bc.ADDVV: case Bc.SUBVV: case Bc.MULVV: case Bc.DIVVV: case Bc.MODVV: case Bc.IDIVVV: case Bc.POWVV:
					case Bc.BANDVV: case Bc.BORVV: case Bc.BXORVV: case Bc.SHLVV: case Bc.SHRVV:
						registers.set(a, this.arithmeticValue(arithmeticOperation(op),
							this.arithmeticLeft(registers, image, code, op, word), this.arithmeticRight(registers, image, code, op, word)));
						break;
					case Bc.UNM: registers.set(a, valueNegate(registers.get(word >>> 16))); break;
					case Bc.NOT: registers.setBoolean(a, !registers.isTruthy(word >>> 16)); break;
					case Bc.BNOT: registers.setInteger(a, ~integerOperand(registers.get(word >>> 16))); break;
					case Bc.GETI: case Bc.GETT: {
						const base = registers.get(word >>> 24), c = (word >>> 16) & 0xff;
						const key = op === Bc.GETI ? valueInteger(c) : registers.get(c);
						const integer = op === Bc.GETI ? c : valueToInteger(key);
						if (integer !== null && valueTag(base) === ValueTag.Table && this.gc.tables.loadIntegerArrayKey(valuePayload(base), integer, registers, a)) {
							break;
						}
						if (op === Bc.GETT && (valueTag(key) === ValueTag.String || tableKeyIsGcIdentity(valueTag(key)))) {
							const tables = this.gc.tables;
							if (valueTag(base) === ValueTag.Table) {
								const record = valuePayload(base);
								const own = valueTag(key) === ValueTag.String ? tables.getStringKey(record, valuePayload(key)) : tables.getHash(record, key);
								if (!isNil(own) || !tables.metatableAddress(record)) {
									registers.set(a, own); break;
								}
							}
							const result = tables.lookup;
							tables.finishIndex(base, key, result);
							if (result.status === TableLookupStatus.Resolved) {
								registers.set(a, result.value); break;
							}
							this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
							this.finishTableRead(frame, a, key, result);
						} else {
							this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
							this.loadTableIndex(base, key, frame, a);
						}
						return;
					}
					case Bc.SETI: case Bc.SETIK: case Bc.SETT: case Bc.SETTK: {
						const b = word >>> 24, c = (word >>> 16) & 0xff, base = registers.get(a);
						const value = op === Bc.SETIK || op === Bc.SETTK ? this.constantValue(image, k + c) : registers.get(c);
						const indexed = op === Bc.SETI || op === Bc.SETIK;
						const key = indexed ? valueInteger(b) : registers.get(b);
						const integer = indexed ? b : valueToInteger(key);
						if (integer !== null && valueTag(base) === ValueTag.Table
							&& this.gc.tables.storeIntegerArrayKey(valuePayload(base), integer, valueTag(value), valuePayload(value))) break;
						if (!indexed && tableKeyIsGcIdentity(valueTag(key)) && valueTag(base) === ValueTag.Table
							&& this.gc.tables.tryAssignIdentity(valuePayload(base), key, value)) break;
						const tables = this.gc.tables;
						if (valueTag(key) === ValueTag.String && valueTag(base) === ValueTag.Table && tables.tryOverwriteString(valuePayload(base), valuePayload(key), value, tables.lookup)) break;
						this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
						const changed = valueTag(key) === ValueTag.String
							? this.storeTableFieldIndex(frame, base, valuePayload(key), value, tables.lookup.slot)
							: this.storeTableIndex(frame, base, key, value);
						if (changed && this.pendingAllocation !== null) return ALLOCATION_PARKED;
						return;
					}
					case Bc.ITERN: {
						const dest = word >>> 24, count = (word >>> 16) & 0xff;
						if (!this.stepTableIterator(registers, a, dest, count)) break;
						nextPc = (nextPc + INSTRUCTION_BYTES) >>> 0;
						break;
					}
					case Bc.EQVK: case Bc.NEVK: case Bc.LTVK: case Bc.NLTVK: case Bc.LEVK: case Bc.NLEVK:
					case Bc.EQKV: case Bc.NEKV: case Bc.LTKV: case Bc.NLTKV: case Bc.LEKV: case Bc.NLEKV:
					case Bc.EQVV: case Bc.NEVV: case Bc.LTVV: case Bc.NLTVV: case Bc.LEVV: case Bc.NLEVV: {
						const variant = (op - BC_COMPARE_FIRST_VK) % BC_COMPARE_COUNT, operation = BC_COMPARE_OPERATIONS[variant];
						const expected = BC_COMPARE_EXPECTED[variant] !== 0, b = word >>> 24, c = (word >>> 16) & 0xff;
						const left = op >= BC_COMPARE_FIRST_KV && op < BC_COMPARE_FIRST_VV ? this.constantValue(image, k + b) : registers.get(b);
						const right = op < BC_COMPARE_FIRST_KV ? this.constantValue(image, k + c) : registers.get(c);
						let ok: boolean;
						if (operation === OpCode.EQ) {
							ok = valuesEqual(left, right);
							if (!ok && valueTag(left) === ValueTag.Table && valueTag(right) === ValueTag.Table
								&& (this.gc.tables.metatableAddress(valuePayload(left)) || this.gc.tables.metatableAddress(valuePayload(right)))) {
								this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
								this.executeDeferredComparison(frame, operation, expected, left, right); return;
							}
						} else if (valueIsNumber(left) && valueIsNumber(right)) {
							const order = compareNumbers(left, right);
							ok = operation === OpCode.LE ? order <= NumericOrder.Equal : order === NumericOrder.Less;
						} else if (valueTag(left) === ValueTag.String && valueTag(right) === ValueTag.String) {
							const order = this.stringPool.compare(valuePayload(left), valuePayload(right));
							ok = operation === OpCode.LE ? order <= 0 : order < 0;
						} else {
							this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
							this.executeDeferredComparison(frame, operation, expected, left, right); return;
						}
						// Skip the successor unless the result is the expected one.
						if (ok !== expected) nextPc = (nextPc + INSTRUCTION_BYTES) >>> 0;
						break;
					}
					case Bc.GETFIELD:
					case Bc.SELF: {
						const b = word >>> 24, base = registers.get(b), key = image.constSlots[2 * (k + ((word >>> 16) & 0xff))];
						if (op === Bc.SELF) {
							registers.copySlot(a + 1, b);
						}
						const tables = this.gc.tables, result = tables.lookup;
						if (valueTag(base) === ValueTag.Table) {
							const record = valuePayload(base), own = tables.getStringKey(record, key);
							if (!isNil(own) || !tables.metatableAddress(record)) {
								registers.set(a, own); break;
							}
						}
						tables.finishIndex(base, valueString(key), result);
						if (result.status === TableLookupStatus.Resolved) {
							registers.set(a, result.value); break;
						}
						this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
						this.finishTableRead(frame, a, valueString(key), result);
						return;
					}
					case Bc.SETFIELD: case Bc.SETFIELDK: {
						const c = (word >>> 16) & 0xff, base = registers.get(a), key = image.constSlots[2 * (k + (word >>> 24))];
						const value = op === Bc.SETFIELDK ? this.constantValue(image, k + c) : registers.get(c);
						const tables = this.gc.tables;
						if (valueTag(base) === ValueTag.Table && tables.tryOverwriteString(valuePayload(base), key, value, tables.lookup)) break;
						this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
						if (this.storeTableFieldIndex(frame, base, key, value, tables.lookup.slot) && this.pendingAllocation !== null) return ALLOCATION_PARKED;
						return;
					}

					case DispatchOp.Refresh:
						// The word was never prepared or its guest word changed.
						if (!this.refreshWord(image, code, index, !singleStep)) {
							if (pending && previousPc !== pc) this.publishScalarFrontier(frame, previousPc, pc, pc);
							else if (pc === firstPc) this.lastExecutionDomainId = previousDomain;
							pending = false;
							this.cop0Words[COP0_BAD_ADDRESS] = pc;
							this.enterInstructionFetchException(frame, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
							return;
						}
						// A Refresh word carries no operands: reload them with the prepared word.
						word = words[index]; op = word & 0xff; a = (word >>> 8) & 0xff;
						if (singleStep) op = CPU.singleStepOp(code, index, op);
						this.instructionBudgetRemaining -= DISPATCH_CYCLES[op];
						continue;
					case DispatchOp.Observe:
						this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
						this.instructionObserver!.observe(image.executionDomainId, pc, registers);
						op = code.base[index] & 0xff;
						this.instructionBudgetRemaining -= DISPATCH_CYCLES[op];
						keep = false; continue;
					case DispatchOp.InvalidImageOperand:
						this.instructionBudgetRemaining -= preparedWordCycles(code, index);
						throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
					case DispatchOp.HotCall: case DispatchOp.HotLoop: {
						const call = op === DispatchOp.HotCall;
						op = code.base[index] & 0xff;
						this.instructionBudgetRemaining -= BC_CYCLES[op];
						if (call && !frame.hotCallEntry) continue;
						if (call) frame.hotCallEntry = false;
						const visits = code.compiledBlocks!.visits;
						if (++visits[index] < COMPILED_BLOCK_THRESHOLD) continue;
						visits[index] = 0;
						const head = call ? pc : (nextPc + instructionJ(word) * INSTRUCTION_BYTES) >>> 0, headIndex = (head - base) >>> 2;
						if ((words[headIndex] & 0xff) !== DispatchOp.Compiled) this.prepareCompiledRegion(frame, code, headIndex, head);
						if ((words[index] & 0xff) === DispatchOp.Compiled) {
							this.instructionBudgetRemaining += BC_CYCLES[op];
							op = DispatchOp.Compiled;
						}
						continue;
					}
					case DispatchOp.Compiled: {
						frame.hotCallEntry = false;
						this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
						const result = this.executeCompiledBlock(frame, code, index);
						if (result !== SCALAR_DISPATCH) return result;
						op = code.base[index] & 0xff;
						this.instructionBudgetRemaining -= BC_CYCLES[op];
						continue;
					}
					case DispatchOp.FusedShlBxor: case DispatchOp.FusedShrBxor: case DispatchOp.FusedAddShl: {
						const add = op === DispatchOp.FusedAddShl, first = code.base[index] & 0xff;
						this.instructionBudgetRemaining -= BC_CYCLES[first];
						const left = this.arithmeticLeft(registers, image, code, first, word), right = this.arithmeticRight(registers, image, code, first, word);
						registers.set(a, add ? valueAdd(left, right) : valueInteger(op === DispatchOp.FusedShlBxor
							? luaShiftLeft(integerOperand(left), integerOperand(right)) : luaShiftRight(integerOperand(left), integerOperand(right))));
						// The successor is prepared and executes as part of this dispatch.
						const second = code.base[index + 1], secondOp = second & 0xff;
						pc = nextPc; issuedEnd = nextPc = (pc + INSTRUCTION_BYTES) >>> 0; pending = true;
						this.instructionBudgetRemaining -= BC_CYCLES[secondOp];
						const x = integerOperand(this.arithmeticLeft(registers, image, code, secondOp, second));
						const y = integerOperand(this.arithmeticRight(registers, image, code, secondOp, second));
						const destination = (second >>> 8) & 0xff;
						registers.setInteger(destination, add ? luaShiftLeft(x, y) : x ^ y);
						break;
					}
					default:
						this.publishScalarFrontier(frame, pc, issuedEnd, nextPc); pending = false;
						return this.executeBoundary(frame, code, word, op);
					}
					break;
				}
				if (!keep || this.instructionBudgetRemaining <= 0) break;
			}
		} catch (error) {
			if (pending) this.publishScalarFrontier(frame, pc, issuedEnd, nextPc);
			throw error;
		}
		this.publishScalarFrontier(frame, pc, issuedEnd, nextPc);
	}

	private executeBoundary(frame: CallFrame, code: PreparedCode, word: number, op: number): typeof ALLOCATION_PARKED | undefined {
		const registers = frame.registers, a = instructionA(word);
		switch (op) {
			case DispatchOp.ReservedInstruction:
				this.enterSynchronousException(frame, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
				return;
			case Bc.TBC:
				this.registerClosingSlot(frame, a);
				return;
			case Bc.HALT: this.haltUntilIrq(); return;
			case Bc.SETLIST:
				this.executeSetList(frame, a, instructionD(word)); return;
			case Bc.NEWT:
				if (!this.executeNewTable(frame, a, instructionB(word), instructionC(word))) return ALLOCATION_PARKED;
				return;
			// vm_arm.dasc BC_TDUP: copy the template that the constant names.
			case Bc.TDUP: {
				const ordinal = frame.executionImage.constSlots[2 * (code.constantBase + instructionD(word))];
				if (!this.executeTemplateCopy(frame, a, ordinal)) return ALLOCATION_PARKED;
				return;
			}
			case Bc.CONCAT:
				this.executeConcat(frame, a, instructionB(word), instructionC(word)); return;
			case Bc.CONCATN:
				this.executeConcatRange(frame, a, instructionB(word), instructionC(word)); return;
			case Bc.LEN:
				this.executeLength(frame, a, instructionD(word)); return;
			case Bc.MFC0: {
				if (this.isUserMode()) {
					this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
					return;
				}
				const field = instructionD(word);
				if (!cop0FieldImplemented(field)) { this.hardHalt(); return; }
				const value = field === COP0_EXEC ? 0 : this.cop0Words[field];
				registers.setInteger(a, value);
				return;
			}
			case Bc.MTC0: {
				if (this.isUserMode()) {
					this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
					return;
				}
				const value = wordOperand(registers.get(a));
				switch (instructionD(word)) {
					case COP0_STATUS: this.cop0Words[COP0_STATUS] = value; return;
					case COP0_EPC: this.cop0Words[COP0_EPC] = value; return;
					case COP0_EXEC: this.executeFunctionAddress(value); return;
					case COP0_BAD_ADDRESS:
					case COP0_LUA_FAULT_REASON:
					case COP0_CAUSE:
						return;
					default: this.hardHalt(); return;
				}
			}
			case Bc.RFE:
				this.returnFromException(frame);
				return;
			case Bc.CLOSURE:
				this.executeClosure(frame, a, frame.executionImage.constSlots[2 * (code.constantBase + instructionD(word))]); return;
			case Bc.CLOSUREREG:
				this.executeClosure(frame, a, wordOperand(registers.get(instructionD(word)))); return;
			case Bc.VARARG:
				this.executeVararg(frame, a, instructionD(word));
				return;
			case Bc.CALL:
				this.executeCall(frame, a, instructionB(word), instructionC(word));
				return;
			case Bc.RET:
				this.executeReturn(frame, a, instructionD(word));
				return;
			case Bc.LDW: case Bc.LDU8: case Bc.LDU16: case Bc.LDU32: case Bc.LDF32: case Bc.LDF64:
			case Bc.STW: case Bc.STU8: case Bc.STU16: case Bc.STU32: case Bc.STF32: case Bc.STF64: {
				const kind = BC_MEMORY_KINDS[(op - BC_LOAD_FIRST) % BC_MEMORY_KINDS.length];
				const address = (wordOperand(registers.get(instructionB(word))) + (instructionC(word) << 2)) >>> 0;
				if (op < BC_STORE_FIRST) this.executeMemoryLoad(frame, a, kind, address);
				else this.executeMemoryStore(frame, a, kind, address);
				return;
			}
			case Bc.STWORDS:
				this.executeWordStores(frame, wordOperand(registers.get(instructionB(word))), a, instructionC(word));
				return;
		}
	}

	private pushFrame(
		closure: number, args: CallFrame | ValueSlots | ReadonlyArray<Value>,
		kind: number, argBase = 0, supplied = 0, receiverBase = 0, receiverWord = 0,
	): CallFrame {
		// LuaJIT's ins_callt reaches the callee's code in one load (LFUNC->pc).
		// A call inside the latched domain reuses its image, and a ROM
		// prototype is a direct index into that image's prepared code.
		const flags = this.memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS);
		const domain = Closure.executionDomain(flags);
		const image = domain === this.activeExecutionDomainId ? this.activeExecutionImage : this.executionImageForDomain(domain)!;
		const prototype = this.memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS);
		let code: PreparedCode;
		if ((flags & Closure.CLOSURE_LATCHED_PROTOTYPE) !== 0) {
			Closure.readLatchedEntry(this.memory, closure, this.latchedCallEntry);
			code = this.ramCode(image, prototype, this.latchedCallEntry);
		} else code = this.romCode(image, closureVersionLane(image.romFunctions, prototype));
		const { firstPc: codeAddress, numParams, capacity, flags: functionFlags } = code;
		const thread = this.activeThread;
		const fromFrame = args instanceof CallFrame;
		const fromSlots = fromFrame || args instanceof ValueSlots;
		const shared = fromFrame && args.thread === thread;
		const first = fromFrame ? args.stackBase + argBase : argBase;
		const count = fromSlots ? supplied : args.length;
		// The link is the running frame's published resume position inside its function. Read the
		// caller now: the new activation rebinds the running view in place.
		const caller = thread.currentFrame, callerBase = caller === null ? 0 : caller.stackBase;
		const resume = caller === null ? 0 : ((caller.pc - (caller.code ?? this.codeForFrame(caller)).firstPc) >>> 0) / INSTRUCTION_BYTES;
		// Every activation has a frame slot directly below its window: the callee
		// register of a CALL, or one reserved at the old top when the arguments
		// are detached or come from another thread. A variadic activation puts a
		// second slot after the supplied arguments and its window above that
		// (LuaJIT BC_IFUNCV, vm_arm.dasc).
		const argumentBase = shared ? first : thread.stackTop + 1 + FRAME_DETACHED_SLOTS;
		const vararg = (functionFlags & BLUA32_FUNCTION_VARARG) !== 0;
		const extras = vararg ? Math.max(count - numParams, 0) : 0;
		const stackBase = vararg ? argumentBase + count + 1 : argumentBase;
		// A capture still open on a frame slot could store to it, so such a CALL
		// is refused (C++ Thread::capturesFrameSlot).
		if (shared && this.gc.threads.capturesFrameSlot(thread.address, argumentBase, stackBase - 1))
			throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const frame = thread.acquireFrame();
		if (stackBase + capacity > MAX_THREAD_VALUE_SLOTS) throw LUA_OUT_OF_MEMORY_SIGNAL;
		this.ensureStackCapacity(stackBase + capacity, valueClosure(closure));
		frame.executionImage = image;
		frame.code = code;
		const varargBase = argumentBase + numParams;
		frame.bindWindow(stackBase, capacity);
		const copied = Math.min(numParams, count);
		if (fromSlots) {
			const slots = fromFrame ? args.thread.stackRegisters : args;
			if (!shared || vararg) slots.copyRangeTo(frame.registers, 0, first, copied, numParams - copied);
			else frame.registers.clear(numParams - copied, copied);
			if (shared && vararg) thread.stackRegisters.clear(copied, argumentBase);
			else if (extras !== 0) slots.copyRangeTo(thread.stackRegisters, varargBase, first + numParams, extras);
		} else {
			for (let i = 0; i < copied; ++i) frame.registers.set(i, args[i]);
			frame.registers.clear(numParams - copied, copied);
			for (let i = 0; i < extras; ++i) thread.stackRegisters.set(varargBase + i, args[numParams + i]);
		}
		// The link belongs to the slot below the arguments; a variadic window has a second
		// slot directly below it with the distance down to that one (LuaJIT BC_IFUNCV).
		if (shared) thread.stackRegisters.setEncoded(argumentBase - 1, frameLinkWord(argBase - 1, resume), closure);
		else {
			// A detached activation: its receiver and the MULTRES it interrupts lie below its
			// frame slot, its kind in the link (C++ CPU::writeDetachedFrameSlots).
			const slots = thread.stackRegisters, slot = argumentBase - 1;
			slots.setInteger(slot - FRAME_SLOT_CALLER_BASE, callerBase);
			slots.setInteger(slot - FRAME_SLOT_RECEIVER_BASE, receiverBase);
			slots.setInteger(slot - FRAME_SLOT_RECEIVER_WORD, receiverWord & ~CALL_RESULT_IMPLICIT);
			slots.setInteger(slot - FRAME_SLOT_ENTRY_MULTRES, thread.multres);
			slots.setEncoded(slot, frameDetachedWord((receiverWord & CALL_RESULT_IMPLICIT) !== 0 ? kind | FRAME_IMPLICIT_RESULT : kind, resume), closure);
		}
		if (vararg) thread.stackRegisters.setEncoded(stackBase - 1, (((stackBase - argumentBase) << FRAME_LINK_SLOT_SHIFT) | FRAME_TYPE_VARG | ValueTag.Closure) >>> 0, closure);
		thread.pc = codeAddress;
		thread.stackTop = stackBase + capacity;
		thread.enterFrame(frame);
		if (image !== this.activeExecutionImage) this.latchActiveExecutionImage(domain, image);
		return frame;
	}

	private createClosure(frame: CallFrame): number {
		const record = this.functionRecordLatch, count = record.recordUpvalueCount;
		if (count === 0 && (record.flags & BLUA32_FUNCTION_STATIC) !== 0) return this.staticClosureFromLatch();
		const latched = !record.romBacked, bytes = Closure.closureRecordBytes(count, latched);
		if (bytes > MAIN_RAM_SIZE) throw LUA_OUT_OF_MEMORY_SIGNAL;
		const view = this.executionReadView;
		if (count && !this.memory.bindMappedReadView(record.upvalueTableAddress, count * BLUA32_UPVALUE_RECORD_SIZE, record.busSignals, view)) {
			this.hardHalt(); return 0;
		}
		const { bytes: descriptors, byteOffset } = view;
		const closure = this.luaHeap.allocateRecord(bytes, true, 0, 0);
		Closure.initializeRecord(this.memory, closure, record, false, this.gc.white(), count, latched);
		this.gc.publishObject(closure);
		if (count !== 0) {
			const parent = frame.closureAddress, inherited = Closure.captureCount(this.memory, parent);
			const capacity = frame.registers.capacity(), base = frame.stackBase, thread = frame.thread.address;
			for (let i = 0; i < count; ++i) {
				const word = readLE32(descriptors, byteOffset + i * BLUA32_UPVALUE_RECORD_SIZE);
				const index = word & BLUA32_UPVALUE_INDEX_MASK, local = (word & BLUA32_UPVALUE_IN_STACK_MASK) !== 0;
				if (index >= (local ? capacity : inherited)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				const cell = local
					? Upvalue.capture(this.gc, thread, base + index, (word & BLUA32_UPVALUE_IMMUTABLE_MASK) !== 0, closure)
					: Closure.captureAddress(this.memory, parent, index);
				Closure.setCaptureAddress(this.memory, closure, i, cell);
			}
		}
		return closure;
	}

	private writeReturnValues(frame: CallFrame, base: number, count: number, source: ValueSlots | StringRange, sourceBase: number, sourceCount: number, root?: Value): void {
		if (base >= CONCAT_RESULT_BASE) {
			this.finishOperatorResult(frame, base, count, sourceCount ? source.get(sourceBase) : valueNil());
			return;
		}
		const targetCount = selectedCallResultCount(count, sourceCount);
		if (targetCount > 0) {
			const registers = this.ensureRegisterCapacity(frame, base + targetCount - 1, root);
			const copiedCount = Math.min(sourceCount, targetCount);
			source.copyRangeTo(registers, base, sourceBase, copiedCount, targetCount - copiedCount);
		}
		frame.placeResultTop(base + targetCount, count);
	}

	private ensureRegisterCapacity(frame: CallFrame, index: number, root?: Value): ValueSlots {
		const registers = frame.registers;
		if (index >= registers.capacity()) {
			const needed = index + 1;
			let capacity = 1 << (32 - Math.clz32(needed - 1));
			if (capacity < 8) capacity = 8;
			this.ensureStackCapacity(frame.stackBase + capacity, root === undefined ? valueClosure(frame.closureAddress) : root);
			frame.growRegisterWindow(capacity);
		}
		return registers;
	}










	private readRKValue(frame: CallFrame, rk: number): Value {
		return rk < 0 ? valueFromTag(frame.executionImage.constSlots[2 * (-1 - rk) + 1], frame.executionImage.constSlots[2 * (-1 - rk)]) : frame.registers.get(rk);
	}

	private callBuiltinFunction(id: BuiltinFunctionId, args: BuiltinArgsView, out: BuiltinResults, resultLimit: number): void {
		switch (id) {
			case BuiltinFunctionId.Next:
				this.runBuiltinNextValue(args, out);
				break;
			case BuiltinFunctionId.Type:
				this.runBuiltinType(
					args.length > 0 ? args.registers.getTag(args.base) : ValueTag.Nil,
					out,
				);
				break;
			case BuiltinFunctionId.NumberType: {
				const tag = args.length > 0 ? args.registers.getTag(args.base) : ValueTag.Nil;
				out.push(tag === ValueTag.Integer || tag === ValueTag.Float
					? valueString(this.stringPool.intern(tag === ValueTag.Integer ? 'integer' : 'float')) : valueNil());
				break;
			}
			case BuiltinFunctionId.ToInteger: {
				if (!args.length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				const v = args.registers.get(args.base);
				const integer = libraryToInteger(v, this.stringPool);
				out.push(integer === null ? valueNil() : valueInteger(integer));
				break;
			}
			case BuiltinFunctionId.SetMetatable: {
				const { registers, base, length } = args;
				if (length < 2 || registers.getTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				const tag = registers.getTag(base + 1);
				if (tag !== ValueTag.Table && tag !== ValueTag.Nil) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				const address = registers.getPayload(base), tables = this.gc.tables;
				if (!isNil(tables.metafield(address, this.metatableKey))) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				tables.setMetatableAddress(address, tag === ValueTag.Table ? registers.getPayload(base + 1) : 0);
				out.push(valueTable(address));
				break;
			}
			case BuiltinFunctionId.GetMetatable: {
				const { registers, base, length } = args;
				if (!length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				const tables = this.gc.tables;
				const mt = registers.getTag(base) === ValueTag.Table ? tables.metatableAddress(registers.getPayload(base)) : 0;
				if (!mt) { out.push(valueNil()); break; }
				const protectedValue = tables.getStringKey(mt, this.metatableKey);
				out.push(isNil(protectedValue) ? valueTable(mt) : protectedValue);
				break;
			}
			case BuiltinFunctionId.Metafield: {
				const { registers, base, length } = args;
				if (length < 2 || registers.getTag(base) !== ValueTag.String) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				out.push(registers.getTag(base + 1) === ValueTag.Table
					? this.gc.tables.metafield(registers.getPayload(base + 1), registers.getStringId(base)) : valueNil());
				break;
			}
			case BuiltinFunctionId.RawGet:
				this.runBuiltinRawGet(args, out);
				break;
			case BuiltinFunctionId.RawSet:
				this.runBuiltinRawSet(args, out);
				break;
			case BuiltinFunctionId.TableJoin:
				putTable(this.gc, this.stringPool, this.concatBuffer, args, out); break;
			case BuiltinFunctionId.StringFind:
				this.patternMatcher.findOrMatch(args, out, true); break;
			case BuiltinFunctionId.StringMatch:
				this.patternMatcher.findOrMatch(args, out, false); break;
			case BuiltinFunctionId.StringSearch:
				this.patternMatcher.searchStep(args, out); break;
			case BuiltinFunctionId.StringFormat:
				this.stringFormatter.run(args, out); break;
			case BuiltinFunctionId.TablePack: {
				const n = args.length, tables = this.gc.tables, record = this.createTable(n, 1);
				// Fresh, current-white and sized for the complete argument list.
				if (n) tables.writeArrayRange(record, 0, args.registers, args.base, n);
				tables.setStringKey(record, this.packCountKey, valueInteger(n));
				out.push(valueTable(record));
				break;
			}
			case BuiltinFunctionId.TableCreate: {
				// Lua 5.5 table.create(nseq [, nrec]); LuaJIT table.new (lib_table.c
				// lj_tab_new). Presizes both parts so filling the table never rehashes.
				// A size no RAM could hold is refused before the byte count can wrap.
				const { registers, base } = args;
				const nseq = args.length > 0 ? valueToInteger(registers.get(base)) : null;
				const nrecValue = args.length > 1 ? registers.get(base + 1) : valueNil();
				const nrec = isNil(nrecValue) ? 0 : valueToInteger(nrecValue);
				if (nseq === null || nseq < 0 || nrec === null || nrec < 0) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				if (nseq > MAIN_RAM_SIZE / VALUE_BYTES || nrec > MAIN_RAM_SIZE / HASH_NODE_BYTES) throw LUA_OUT_OF_MEMORY_SIGNAL;
				out.push(valueTable(this.createTable(nseq, nrec)));
				break;
			}
			case BuiltinFunctionId.TableCopy: {
				const { registers, base } = args;
				if (args.length === 0 || registers.getTag(base) !== ValueTag.Table) {
					throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				}
				out.push(valueTable(this.gc.tables.copyOwn(registers.getPayload(base))));
				break;
			}
			case BuiltinFunctionId.GetGlobal: {
				if (args.length === 0 || args.registers.getTag(args.base) !== ValueTag.String) {
					throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				}
				const slot = this.globalBank.find(args.registers.getPayload(args.base));
				if (slot === undefined) out.push(valueNil());
				else out.push(this.globalBank.slots.get(slot));
				break;
			}
			case BuiltinFunctionId.SetGlobal: {
				if (args.length === 0 || args.registers.getTag(args.base) !== ValueTag.String) {
					throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				}
				const key = args.registers.getPayload(args.base);
				if (args.length < 2) this.setGlobalByKey(key, valueNil());
				else this.setGlobalByKey(key, args.registers.get(args.base + 1));
				break;
			}
			case BuiltinFunctionId.Select:
				this.runBuiltinSelect(args, out, resultLimit);
				break;
			case BuiltinFunctionId.FrameCount:
			case BuiltinFunctionId.FrameHeader:
			case BuiltinFunctionId.GetFrameRegister:
			case BuiltinFunctionId.SetFrameRegister:
			case BuiltinFunctionId.GetFrameUpvalue:
			case BuiltinFunctionId.SetFrameUpvalue:
				this.gc.threads.invokeDiagnostic(this.gc, this.framePositions, id, args, out);
				break;
			case BuiltinFunctionId.StringChar:
				this.runBuiltinStringChar(args, out);
				break;
			case BuiltinFunctionId.ScalarLiteral: {
				const v = args.length ? args.registers.get(args.base) : valueNil(), tag = valueTag(v);
				if (tag >= ValueTag.String) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				const text = tag === ValueTag.Float ? formatFloatLiteral(valuePayload(v))
					: tag === ValueTag.Integer && valuePayload(v) === 0x80000000 ? '0x80000000' : valueToByteString(v, this.stringPool);
				out.push(valueString(this.stringPool.intern(text)));
				break;
			}
			case BuiltinFunctionId.Presentation: {
				if (!args.length) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				const v = args.registers.get(args.base), tag = valueTag(v);
				if (tag === ValueTag.String) { out.push(v); break; }
				if (tag < ValueTag.String) {
					const text = valueToByteString(v, this.stringPool);
					out.push(valueString(this.stringPool.intern(text)));
					break;
				}
				let name = valueNil();
				if (tag === ValueTag.Table) {
					const tables = this.gc.tables, meta = tables.metatableAddress(valuePayload(v));
					if (meta) {
						const method = tables.getStringKey(meta, this.toStringKey);
						if (!isNil(method)) { out.push(valueNil()); out.push(method); break; }
						name = tables.getStringKey(meta, this.nameKey);
					}
				}
				const named = valueTag(name) === ValueTag.String;
				const text = (named ? '0x' : valueTypeNameForLuaTag(tag) + ': 0x') + valuePayload(v).toString(16);
				out.push(valueString(this.stringPool.intern(text)));
				if (named) out.push(name);
				break;
			}
			case BuiltinFunctionId.ParseNumber: {
				const v = args.length ? args.registers.get(args.base) : valueNil();
				out.push(valueTag(v) === ValueTag.String ? this.stringPool.number(valuePayload(v)) : valueNil());
				break;
			}
			case BuiltinFunctionId.RawEqual:
				if (args.length < 2) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				out.push(valueBool(valuesEqual(args.registers.get(args.base), args.registers.get(args.base + 1))));
				break;
			case BuiltinFunctionId.AsString:
				out.push(args.length && args.registers.getTag(args.base) === ValueTag.String ? args.registers.get(args.base) : valueNil());
				break;
			case BuiltinFunctionId.RandomSeed:
			case BuiltinFunctionId.RandomDraw: {
				const { registers, base, length } = args;
				const address = integerOperand(length ? registers.get(base) : valueNil()) >>> 0;
				if ((address & 3) || !this.memory.isMappedRamRange(address, LUA_RANDOM_STATE_BYTES))
					throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				const offset = address - RAM_BASE, word = offset >>> 2;
				if (id === BuiltinFunctionId.RandomSeed) {
					if (length < 3) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
					seedRandom(this.memory.ramWords, word, integerOperand(registers.get(base + 1)), integerOperand(registers.get(base + 2)));
				} else out.push(drawRandom(this.memory.ramWords, word, length > 1 && registers.isTruthy(base + 1)));
				this.memory.invalidateRamWrite(offset, LUA_RANDOM_STATE_BYTES);
				break;
			}
			case BuiltinFunctionId.StringReplacement: {
				const repl = args.length ? args.registers.get(args.base) : valueNil();
				const tag = valueTag(repl);
				if (tag === ValueTag.Table) {
					out.push(valueNil());
					out.push(repl);
				} else if (tag !== ValueTag.Closure && tag !== ValueTag.BuiltinFunction) {
					out.push(valueString(libraryString(repl, this.stringPool)));
				}
				break;
			}
			case BuiltinFunctionId.CheckString:
				out.push(valueString(libraryString(args.length ? args.registers.get(args.base) : valueNil(), this.stringPool)));
				break;
			case BuiltinFunctionId.StringFromBytes: {
				if (args.length < 2) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				const { registers, base } = args;
				const address = valueToInteger(registers.get(base)), count = valueToInteger(registers.get(base + 1));
				if (address === null || count === null || count < 0) {
					throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				}
				if (count === 0) {
					out.push(valueString(this.stringPool.intern('')));
					break;
				}
				const span = this.executionReadView;
				if (!this.memory.bindMappedReadView(address >>> 0, count, MAPPED_BUS_MASTER_CPU, span)) {
					throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				}
				out.push(valueString(this.stringPool.internBytes(span)));
				break;
			}
			case BuiltinFunctionId.StringSub: {
				const range = this.stringRange;
				range.select(args.registers, args.base, args.length, false);
				out.push(valueString(range.count === range.length ? range.id : this.stringPool.internSlice(range.id, range.first, range.count)));
				break;
			}
			case BuiltinFunctionId.SetStringIndex:
				if (args.length === 0 || args.registers.getTag(args.base) !== ValueTag.Table) {
					throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				}
				this.gc.stringIndexTable = args.registers.get(args.base);
				this.gc.writeRoot(ValueTag.Table, valuePayload(this.gc.stringIndexTable));
				break;
			case BuiltinFunctionId.CoroutineCreate: {
				if (args.length === 0 || args.registers.getTag(args.base) !== ValueTag.Closure) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				out.push(valueThread(this.createThread(args.registers.getPayload(args.base))));
				break;
			}
			case BuiltinFunctionId.CoroutineRunning:
				out.push(valueThread(this.activeThread.address));
				out.push(valueBool(this.activeThread === this.rootThread));
				break;
			case BuiltinFunctionId.CoroutineStatus:
			case BuiltinFunctionId.CoroutineIsYieldable: {
				const address = args.length === 0 && id === BuiltinFunctionId.CoroutineIsYieldable ? this.activeThread.address
					: args.length > 0 && args.registers.getTag(args.base) === ValueTag.Thread ? args.registers.getThread(args.base, this.gc) : 0;
				if (address === 0) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				if (id === BuiltinFunctionId.CoroutineIsYieldable) out.push(valueBool(this.coroutineYieldable(address)));
				else out.push(valueInteger(this.readThreadStatus(address)));
				break;
			}
			case BuiltinFunctionId.CoroutineClose:
			case BuiltinFunctionId.CoroutineResume:
			case BuiltinFunctionId.CoroutineYield:
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			case BuiltinFunctionId.Error:
				throw new LuaThrownValueError(args.length ? args.registers.get(args.base) : valueNil());
			case BuiltinFunctionId.PCall:
			case BuiltinFunctionId.XPCall:
				throw new Error('Protected calls execute as Lua CPU microcode.');
		}
	}

	public createThread(entry: number): number {
		const address = this.luaHeap.allocateThreadRecord(entry);
		if (this.localRootScopeDepth > 0) this.localRoots.push(valueThread(address));
		return address;
	}

	private coroutineYieldable(address: number): boolean {
		if (address === this.rootThread.address) return false;
		if ((this.threadFrameKinds(address) & (FRAME_COMPLETION | FRAME_EXCEPTION)) !== 0) return false;
		const depth = this.memory.readRamRecordWord(address + ThreadField.ProtectedDepth) & THREAD_CONTROL_COUNT_MASK;
		const protectedBase = this.memory.readRamRecordWord(address + ThreadField.ProtectedBlock) & RAM_RECORD_WORD_MASK;
		for (let index = 0; index < depth; ++index) {
			const kind = this.memory.readRamRecordWord(protectedBase + index * PROTECTED_CALL_BYTES + ProtectedField.Flags) & PROTECTED_CALL_KIND_MASK;
			if (kind === ProtectedCallKind.XPCallHandler || kind === ProtectedCallKind.CloseThread) return false;
		}
		return true;
	}

	private returnToResumer(source: ValueSlots | null, sourceBase: number, sourceCount: number): void {
		const thread = this.activeThread;
		const rootBase = this.localRoots.length;
		this.localRoots.push(valueThread(thread.address));
		try {
			const resumer = this.bindThread(thread.resumer);
			this.activeThread = resumer;
			this.resumeFrameBank();
			resumer.status = ThreadStatus.Running;
			const caller = resumer.currentFrame!;
			const callBase = resumer.callBase;
			const returnCount = resumer.returnCount;
			const count = selectedCallResultCount(returnCount, sourceCount + 1);
			if (callBase >= CONCAT_RESULT_BASE) this.finishOperatorResult(caller, callBase, returnCount, valueBool(source !== null));
			else if (count > 0) {
				const registers = this.ensureRegisterCapacity(caller, callBase + count - 1);
				registers.setBoolean(callBase, source !== null);
				const copied = Math.min(sourceCount, count - 1);
				if (source !== null) source.copyRangeTo(registers, callBase + 1, sourceBase, copied, count - copied - 1);
				else {
					if (copied !== 0) registers.set(callBase + 1, thread.error);
					registers.clear(count - copied - 1, callBase + copied + 1);
				}
			}
			if (callBase < CONCAT_RESULT_BASE) caller.placeResultTop(callBase + count, returnCount);
			thread.resumer = 0;
			this.threadSwitchRequested = true;
			this.yieldRequested = true;
		} finally { this.localRoots.length = rootBase; }
	}

	private runCoroutineTransfer(id: BuiltinFunctionId, caller: CallFrame, callBase: number, returnCount: number,
		argumentBase: number, argCount: number, detached?: ValueSlots): void {
		const thread = this.activeThread;
		const source = detached ?? caller.registers;
		if (id === BuiltinFunctionId.CoroutineYield) {
			if (!this.coroutineYieldable(thread.address)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			thread.setReturnWindow(callBase, returnCount);
			thread.status = ThreadStatus.Suspended;
			this.returnToResumer(source, argumentBase, argCount);
			return;
		}
		const selfClose = id === BuiltinFunctionId.CoroutineClose && argCount === 0;
		const targetAddress = selfClose ? thread.address : argCount && source.getTag(argumentBase) === ValueTag.Thread
			? source.getThread(argumentBase, this.gc) : 0;
		if (!targetAddress) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const status = this.readThreadStatus(targetAddress);
		if (id === BuiltinFunctionId.CoroutineClose) {
			if (targetAddress === thread.address) {
				if (thread === this.rootThread || this.readExceptionReturnFrameDepth() !== -1)
					throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
				this.unwindLuaScopes(-1, valueNil());
				return;
			}
			if (status === ThreadStatus.Normal) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const target = this.bindThread(targetAddress);
			thread.setReturnWindow(callBase, returnCount);
			thread.status = ThreadStatus.Normal;
			target.resumer = thread.address;
			target.status = ThreadStatus.Running;
			this.activeThread = target;
			this.resumeFrameBank();
			this.unwindLuaScopes(-1, target.error);
			this.threadSwitchRequested = this.yieldRequested = true;
			return;
		}
		const exceptionActive = this.readExceptionReturnFrameDepth() !== -1;
		if (exceptionActive || (status !== ThreadStatus.New && status !== ThreadStatus.Suspended)) {
			const results = this.acquireBuiltinResults();
			try {
				results.push(valueBool(false));
				results.push(valueString(this.stringPool.intern(exceptionActive ? 'cannot resume coroutine across a hardware exception' : 'cannot resume non-suspended coroutine')));
				this.writeReturnValues(caller, callBase, returnCount, results.slots, 0, results.length);
			} finally { this.releaseBuiltinResults(results); }
			return;
		}
		const target = this.bindThread(targetAddress);
		const fresh = status === ThreadStatus.New;
		thread.setReturnWindow(callBase, returnCount);
		thread.status = ThreadStatus.Normal;
		target.resumer = thread.address;
		target.status = ThreadStatus.Running;
		this.activeThread = target;
		if (fresh) {
			const closure = target.entry;
			this.pushFrame(closure, detached ?? caller, 0, argumentBase + 1, argCount - 1);
			target.entry = 0;
		} else {
			this.resumeFrameBank();
			const frame = target.currentFrame!;
			this.writeReturnValues(frame, target.callBase, target.returnCount, source, argumentBase + 1, argCount - 1);
		}
		this.threadSwitchRequested = true;
		this.yieldRequested = true;
	}

	private returnThreadError(error: Value): boolean {
		const thread = this.activeThread;
		if (thread.resumer === 0) return false;
		const kinds = this.threadFrameKinds(thread.address);
		if ((kinds & (FRAME_EXCEPTION | FRAME_COMPLETION)) !== 0) return false;
		thread.status = ThreadStatus.Failed;
		thread.error = error;
		this.returnToResumer(null, 0, 1);
		return true;
	}

	private runBuiltinFunction(id: BuiltinFunctionId, frame: CallFrame, callBase: number, returnCount: number, argCount: number,
		detached?: ValueSlots, argumentBase = callBase + 1): boolean {
		this.charge(BUILTIN_CYCLES[id]);
		if (id === BuiltinFunctionId.PCall || id === BuiltinFunctionId.XPCall) {
			this.startProtectedCall(id, frame, callBase, returnCount, argumentBase, argCount, false, detached);
			return this.returnedConcatBase !== 0;
		}
		if (id === BuiltinFunctionId.CoroutineResume || id === BuiltinFunctionId.CoroutineYield || id === BuiltinFunctionId.CoroutineClose) {
			this.runCoroutineTransfer(id, frame, callBase, returnCount, argumentBase, argCount, detached);
			return this.returnedConcatBase !== 0;
		}
		if (id === BuiltinFunctionId.StringByte) {
			const range = this.stringRange;
			range.select(detached ?? frame.thread.stackRegisters, detached ? argumentBase : frame.stackBase + argumentBase,
				argCount, true, selectedCallResultCount(returnCount, -1) === 0);
			this.writeReturnValues(frame, callBase, returnCount, range, 0, range.count, valueString(range.id));
			return (callBase & CONCAT_RESULT_BASE) !== 0;
		}
		const builtinArgs = this.acquireRegisterBuiltinArgs();
		const results = this.acquireBuiltinResults();
		try {
			builtinArgs.bind(detached ?? frame.registers, argumentBase, argCount);
			// A builtin can replace the running activation (reset, thread switch). A frame is
			// identified by its thread and base: the view is rebound.
			const thread = this.activeThread, base = thread.base;
			this.callBuiltinFunction(id, builtinArgs, results, selectedCallResultCount(returnCount, -1));
			if (this.activeThread === thread && base !== 0 && thread.base === base) {
				this.writeReturnValues(frame, callBase, returnCount, results.slots, 0, results.length);
				return (callBase & CONCAT_RESULT_BASE) !== 0;
			}
			return false;
		} finally {
			this.releaseRegisterBuiltinArgs(builtinArgs);
			this.releaseBuiltinResults(results);
		}
	}

	private startProtectedCall(
		id: BuiltinFunctionId.PCall | BuiltinFunctionId.XPCall,
		caller: CallFrame,
		callBase: number,
		returnCount: number,
		argumentBase: number,
		argumentCount: number,
		returnsToProtectedParent: boolean,
		detached?: ValueSlots,
	): void {
		let handler = valueNil();
		if (id === BuiltinFunctionId.XPCall) {
			if (argumentCount > 1) handler = (detached ?? caller.registers).get(argumentBase + 1);
			const handlerTag = valueTag(handler);
			if (handlerTag !== ValueTag.Closure
				&& handlerTag !== ValueTag.BuiltinFunction) {
				throw new LuaExecutionError(LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION);
			}
		}
		const kind = id === BuiltinFunctionId.PCall ? ProtectedCallKind.PCall : ProtectedCallKind.XPCallBody;
		const continuationIndex = this.activeThread.pushProtectedCall(kind, returnsToProtectedParent, callBase,
			returnCount, handler);

		const targetArgumentOffset = id === BuiltinFunctionId.PCall ? 1 : 2;
		this.invokeProtectedTarget(
			continuationIndex,
			argumentCount > 0 ? (detached ?? caller.registers).get(argumentBase) : valueNil(),
			argumentBase + targetArgumentOffset,
			Math.max(argumentCount - targetArgumentOffset, 0),
			detached,
		);
	}

	private invokeProtectedTarget(
		continuationIndex: number,
		target: Value,
		argumentBase: number,
		argumentCount: number,
		detached?: ValueSlots,
	): void {
		// The invocation happens in the running frame. Register arguments are the issuer's, and the
		// issuer then runs (startProtectedCall); a handler takes detached arguments above frames an
		// error has not discarded yet, so its issuer may lie below them and has no view.
		const caller = this.activeThread.currentFrame;
		if (caller === null) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		switch (valueTag(target)) {
			case ValueTag.Closure: {
				const closure = valuePayload(target);
				const frame = this.pushFrame(closure, detached ?? caller, 0, argumentBase, argumentCount);
				frame.enterProtected(continuationIndex);
				return;
			}
			case ValueTag.BuiltinFunction: {
				const builtinId = valuePayload(target);
				this.charge(BUILTIN_CYCLES[builtinId]);
				if (builtinId === BuiltinFunctionId.PCall || builtinId === BuiltinFunctionId.XPCall) {
					const word = this.activeThread.protectedWord(continuationIndex, ProtectedField.Wanted);
					const implicit = (word & CALL_RESULT_IMPLICIT) !== 0 || (this.activeThread.protectedWord(continuationIndex, ProtectedField.Flags) & PROTECTED_CALL_KIND_MASK) === ProtectedCallKind.XPCallHandler;
					const base = implicit ? continuationIndex : this.activeThread.protectedWord(continuationIndex, ProtectedField.Base) | 0;
					this.startProtectedCall(builtinId, caller, base, implicit ? DISCARD_CALL_RESULT : 0,
						argumentBase, argumentCount, true, detached);
					return;
				}
				if (builtinId === BuiltinFunctionId.StringByte) {
					const range = this.stringRange;
					range.select(detached ?? caller.thread.stackRegisters, detached ? argumentBase : caller.stackBase + argumentBase, argumentCount, true);
					this.finishProtectedCall(continuationIndex, range, 0, range.count, true, valueString(range.id));
					return;
				}
				const builtinArgs = this.acquireRegisterBuiltinArgs();
				const results = this.acquireBuiltinResults();
				try {
					builtinArgs.bind(detached ?? caller.registers, argumentBase, argumentCount);
					this.callBuiltinFunction(builtinId, builtinArgs, results, -1);
					this.finishProtectedCall(continuationIndex, results.slots, 0, results.length, true);
				} finally {
					this.releaseRegisterBuiltinArgs(builtinArgs);
					this.releaseBuiltinResults(results);
				}
				return;
			}
			case ValueTag.Table:
				this.invokeCallableTable(caller, 0, 0, target, argumentBase, argumentCount, continuationIndex, false, detached);
				return;
			default:
				throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
		}
	}

	private finishProtectedCall(continuationIndex: number, source: ValueSlots | StringRange, sourceBase: number, sourceCount: number, inIssuer = false, root?: Value): void {
		const kind = this.activeThread.protectedWord(continuationIndex, ProtectedField.Flags) & PROTECTED_CALL_KIND_MASK;
		if (kind >= ProtectedCallKind.XPCallHandler) {
			if (inIssuer && kind !== ProtectedCallKind.XPCallHandler) { this.activeThread.protectedDepth = continuationIndex; return; }
			this.finishUnwindMethod(continuationIndex, kind, kind === ProtectedCallKind.XPCallHandler && sourceCount ? source.get(sourceBase) : valueNil());
			return;
		}
		if (this.finishImplicitProtectedHandler(continuationIndex, true, inIssuer)) return;
		const caller = this.protectedCaller(continuationIndex);
		const callBase = this.activeThread.protectedWord(continuationIndex, ProtectedField.Base) | 0;
		const returnCount = this.activeThread.protectedWord(continuationIndex, ProtectedField.Wanted) | 0;
		const resultCount = selectedCallResultCount(returnCount, sourceCount + 1);
		if (callBase >= CONCAT_RESULT_BASE) {
			this.finishOperatorResult(caller, callBase, returnCount, valueBool(true));
			this.finishProtectedContinuation(continuationIndex, resultCount, inIssuer); return;
		}
		if (resultCount > 0) {
			const registers = this.ensureRegisterCapacity(caller, callBase + resultCount - 1, root);
			const copiedCount = Math.min(sourceCount, resultCount - 1);
			source.copyRangeTo(registers, callBase + 1, sourceBase, copiedCount);
			registers.setBoolean(callBase, true);
			registers.clear(resultCount - copiedCount - 1, callBase + copiedCount + 1);
		}
		caller.placeResultTop(callBase + resultCount, returnCount);
		this.finishProtectedContinuation(continuationIndex, resultCount, inIssuer);
	}

	private finishProtectedCallWithError(
		continuationIndex: number,
		error: Value,
	): void {
		if (this.finishImplicitProtectedHandler(continuationIndex, false)) return;
		const caller = this.protectedCaller(continuationIndex);
		const callBase = this.activeThread.protectedWord(continuationIndex, ProtectedField.Base) | 0;
		const returnCount = this.activeThread.protectedWord(continuationIndex, ProtectedField.Wanted) | 0;
		const resultCount = selectedCallResultCount(returnCount, 2);
		this.activeThread.protectedDepth = continuationIndex;
		if (callBase >= CONCAT_RESULT_BASE) {
			this.finishOperatorResult(caller, callBase, returnCount, valueBool(false));
			this.finishProtectedContinuation(continuationIndex, resultCount); return;
		}
		if (resultCount > 0) {
			const roots = this.localRoots.length;
			this.localRoots.push(error);
			let registers: ValueSlots;
			try { registers = this.ensureRegisterCapacity(caller, callBase + resultCount - 1); }
			finally { this.localRoots.length = roots; }
			registers.setBoolean(callBase, false);
			if (resultCount > 1) {
				registers.set(callBase + 1, error);
				registers.clear(resultCount - 2, callBase + 2);
			}
		}
		caller.placeResultTop(callBase + resultCount, returnCount);
		this.finishProtectedContinuation(continuationIndex, resultCount);
	}

	private finishImplicitProtectedHandler(continuationIndex: number, succeeded: boolean, inIssuer = false): boolean {
		const thread = this.activeThread;
		if ((thread.protectedWord(continuationIndex, ProtectedField.Flags) & PROTECTED_CALL_PARENT) === 0
			|| (thread.protectedWord(continuationIndex, ProtectedField.Wanted) & CALL_RESULT_IMPLICIT) === 0) return false;
		// Deliver the protected handler's first return directly. No temporary
		// guest slot is written, regardless of the enclosing operation's result count.
		thread.protectedDepth = continuationIndex;
		const results = this.acquireBuiltinResults();
		try {
			results.push(valueBool(succeeded));
			this.finishProtectedCall(thread.protectedWord(continuationIndex, ProtectedField.Base), results.slots, 0, results.length, inIssuer);
		} finally { this.releaseBuiltinResults(results); }
		return true;
	}

	private protectedCaller(continuationIndex: number): CallFrame {
		const caller = this.activeThread.protectedCaller(continuationIndex);
		if (caller === null) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		return caller;
	}

	private finishProtectedContinuation(continuationIndex: number, resultCount: number, inIssuer = false): void {
		const flags = this.activeThread.protectedWord(continuationIndex, ProtectedField.Flags);
		this.activeThread.protectedDepth = continuationIndex;
		if ((flags & PROTECTED_CALL_PARENT) !== 0) {
			const callBase = this.activeThread.protectedWord(continuationIndex, ProtectedField.Base) | 0;
			const caller = this.protectedCaller(continuationIndex);
			this.finishProtectedCall(continuationIndex - 1, caller.registers, callBase, resultCount, inIssuer);
		}
	}

	// Normal scope exit needs no continuation for its last call: the caller's
	// PC is already at the jump target. Extra records exist only while Lua
	// actually runs a handler with further close/unwind work left to do.
	private closeJump(frame: CallFrame, index: number, level: number): void {
		const thread = frame.thread;
		for (;; --index) {
			const value = thread.protectedValue(index);
			thread.protectedDepth = index;
			const method = this.gc.tables.metafield(valuePayload(value), this.closeKey);
			if (!index || thread.closingIndex(level) < 0) {
				this.invokeImplicit(frame, method, 0, DISCARD_CALL_RESULT, value);
				return;
			}
			if (!this.invokeUnwindMethod(ProtectedCallKind.CloseJump, level, valueNil(), method, value)) return;
		}
	}

	private invokeUnwindMethod(kind: ProtectedCallKind, target: number, error: Value, method: Value, self: Value): boolean {
		const roots = this.localRoots.length, args = this.acquireRegisterBuiltinArgs();
		this.localRoots.push(method, self, error);
		try {
			const thread = this.activeThread;
			const index = thread.pushProtectedCall(kind, false, target, DISCARD_CALL_RESULT, error);
			args.bindDetached(self, isNil(error) ? undefined : error);
			this.invokeProtectedTarget(index, method, 0, args.length, args.registers);
			return thread.protectedDepth === index; // A builtin already finished in its issuer.
		} finally { this.releaseRegisterBuiltinArgs(args); this.localRoots.length = roots; }
	}

	// Only the propagated object is non-nil. The message handler takes the original argument.
	private propagatedError(error: Value): Value {
		return isNil(error) ? valueString(this.luaFaultErrorStringIds[LUA_FAULT_REASON_EXPLICIT_ERROR]) : error;
	}

	private finishUnwindMethod(index: number, kind: ProtectedCallKind, result: Value): void {
		const thread = this.activeThread;
		if (kind === ProtectedCallKind.XPCallHandler) {
			thread.setMessageHandlerDepth(index, 0);
			this.unwindLuaScopes(index, this.propagatedError(result));
			return;
		}
		const target = thread.protectedWord(index, ProtectedField.Base) | 0;
		const saved = thread.protectedValue(index);
		thread.protectedDepth = index;
		if (kind === ProtectedCallKind.CloseJump) this.closeJump(thread.currentFrame!, index - 1, target);
		else this.unwindLuaScopes(target, saved);
	}

	// target is the pcall that catches the error, or -1 for coroutine.close.
	// Nil means a normal thread reset (one actual argument).
	private unwindLuaScopes(target: number, error: Value): void {
		const thread = this.activeThread;
		// Frames above this base go: all of them for a thread that ends.
		const keep = target < 0 ? 0 : thread.protectedWord(target, ProtectedField.Caller);
		const top = thread.protectedDepth - 1;
		if (top > target && thread.base > keep) thread.closeUpvaluesAbove(keep);
		for (let index = top; index > target; --index) {
			if ((thread.protectedWord(index, ProtectedField.Flags) & PROTECTED_CALL_KIND_MASK) !== ProtectedCallKind.ClosingSlot) continue;
			const owner = thread.protectedWord(index, ProtectedField.Caller);
			const value = thread.protectedValue(index);
			thread.protectedDepth = index;
			if (thread.base > owner) this.unwindToBase(owner);
			const kind = target >= 0 ? ProtectedCallKind.CloseUnwind : ProtectedCallKind.CloseThread;
			if (!this.invokeUnwindMethod(kind, target, error, this.gc.tables.metafield(valuePayload(value), this.closeKey), value)) return;
		}
		thread.protectedDepth = target + 1;
		this.unwindToBase(keep);
		if (target >= 0) { this.finishProtectedCallWithError(target, error); return; }
		thread.status = ThreadStatus.Dead;
		thread.entry = 0;
		thread.stackTop = 0;
		thread.error = error;
		const success = isNil(error);
		this.returnToResumer(success ? thread.stackRegisters : null, 0, success ? 0 : 1);
		thread.error = valueNil();
	}

	private handleProtectedCallError(reason: number, error: Value): boolean {
		const thread = this.activeThread;
		for (let index = thread.protectedDepth - 1; index >= 0; --index) {
			const flags = thread.protectedWord(index, ProtectedField.Flags);
			const kind = flags & PROTECTED_CALL_KIND_MASK;
			if (kind === ProtectedCallKind.ClosingSlot || kind === ProtectedCallKind.CloseJump || kind === ProtectedCallKind.CloseUnwind) continue;
			const caller = thread.protectedWord(index, ProtectedField.Caller);
			if (caller > thread.base) return false;
			// The issuer is live: the walk ends at its base.
			for (const frame = this.indexedFrame.toRunning(thread.address); frame.base > caller; frame.toCaller()) {
				if ((frame.flags & (FRAME_EXCEPTION | FRAME_COMPLETION)) !== 0) return false;
			}
			if (kind === ProtectedCallKind.XPCallBody || kind === ProtectedCallKind.XPCallHandler) {
				const nesting = (flags >>> PROTECTED_HANDLER_SHIFT) & MAX_MESSAGE_HANDLER_DEPTH;
				if (reason !== LUA_FAULT_REASON_OUT_OF_MEMORY && nesting < MAX_MESSAGE_HANDLER_DEPTH) {
					thread.setMessageHandlerDepth(index, nesting + 1);
					const args = this.acquireRegisterBuiltinArgs(), roots = this.localRoots.length;
					this.localRoots.push(error);
					try {
						args.bindDetached(error);
						this.invokeProtectedTarget(index, thread.protectedValue(index), 0, 1, args.registers);
					} finally { this.releaseRegisterBuiltinArgs(args); this.localRoots.length = roots; }
					return true;
				}
				if (reason !== LUA_FAULT_REASON_OUT_OF_MEMORY) error = valueString(this.errorInErrorHandlingStringId);
				if (kind === ProtectedCallKind.XPCallHandler) thread.setMessageHandlerDepth(index, 0);
			}
			this.unwindLuaScopes(kind === ProtectedCallKind.CloseThread ? -1 : index, this.propagatedError(error));
			return true;
		}
		return false;
	}

	private runBuiltinNextValue(args: BuiltinArgsView, out: BuiltinResults): void {
		const registers = args.registers, base = args.base;
		if (args.length === 0 || registers.getTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_ITERATE_NON_TABLE);
		const address = registers.getPayload(base);
		this.gc.tables.next(address, args.length > 1 ? registers.get(base + 1) : valueNil(), out, 0);
	}

	private stepTableIterator(registers: ValueSlots, base: number, destination: number, count: number): boolean {
		const table = base + 1, cursor = base + 2;
		if (registers.getTag(cursor) !== ValueTag.KeyIndex || registers.getTag(table) !== ValueTag.Table) return false;
		const position = this.gc.tables.nextStoredEntry(registers.getPayload(table),
			registers.getPayload(cursor), registers, destination, count > 1);
		const placed = count > 1 && position !== 0 ? 2 : 1;
		if (count > placed) registers.clear(count - placed, destination + placed);
		registers.setEncoded(cursor, ValueTag.KeyIndex, position);
		return true;
	}

	private runBuiltinType(tag: ValueTag, out: BuiltinResults): void {
		out.push(valueString(this.stringPool.intern(valueTypeNameForLuaTag(tag))));
	}

	private runBuiltinRawGet(args: BuiltinArgsView, out: BuiltinResults): void {
		const registers = args.registers, base = args.base;
		if (args.length < 2 || registers.getTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const address = registers.getPayload(base);
		this.gc.tables.load(address, registers.getTag(base + 1), registers.getPayload(base + 1), out, 0);
	}
	private runBuiltinRawSet(args: BuiltinArgsView, out: BuiltinResults): void {
		const registers = args.registers, base = args.base;
		if (args.length < 3 || registers.getTag(base) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const receiver = registers.getPayload(base);
		this.gc.tables.set(receiver, registers.get(base + 1), registers.get(base + 2));
		out.push(valueTable(receiver));
	}

	private runBuiltinSelect(args: BuiltinArgsView, out: BuiltinResults, resultLimit: number): void {
		const registers = args.registers;
		const base = args.base;
		const count = args.length - 1;
		let selector = args.length > 0 ? registers.get(base) : valueNil();
		if (valueTag(selector) === ValueTag.String) {
			const id = valuePayload(selector), length = this.stringPool.byteLength(id);
			if (length === 1 && this.stringPool.byteAt(id, 0) === 35) {
				out.push(valueInteger(count)); return;
			}
			selector = this.stringPool.number(id, length);
		}
		const startSelector = integerOperand(selector);
		const start = startSelector < 0 ? count + startSelector + 1 : startSelector;
		if (start < 1) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const available = Math.max(count - start + 1, 0);
		const produced = resultLimit < 0 ? available : Math.min(available, resultLimit);
		for (let index = 0; index < produced; index += 1) {
			const valueIndex = base + start + index;
			out.push(registers.get(valueIndex));
		}
	}

	private runBuiltinStringChar(args: BuiltinArgsView, out: BuiltinResults): void {
		const { registers, base, length } = args;
		const buffer = this.concatBuffer;
		buffer.reserve(length);
		for (let i = 0; i < length; ++i) {
			const byte = libraryInteger(registers.get(base + i), this.stringPool);
			if ((byte >>> 0) > 0xff) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			buffer.bytes[i] = byte;
		}
		buffer.byteLength = length;
		out.push(valueString(this.stringPool.internBytes(buffer)));
	}

	/** Reusing storage relinquishes the previous state backed by that snapshot. */
	public requirePublishedState(): void {
		if (this.runKind !== CpuRunKind.Idle)
			throw new Error('CPU state is not published during an active execution grant.');
	}

	public captureRuntimeState(completionValues: Value[] = []): CpuRuntimeState {
		this.requirePublishedState();
		completionValues.length = this.completionValueCount;
		for (let i = 0; i < this.completionValueCount; ++i)
			completionValues[i] = this.completionValueSlots.get(i);
		let executionResidencyMask = 0;
		const constantPoolBases = new Array<number>(EXECUTION_DOMAIN_COUNT).fill(0);
		const globalMapBases = new Array<number>(EXECUTION_DOMAIN_COUNT).fill(0);
		for (let index = 0; index < this.executionImagesByDomain.length; index += 1) {
			const image = this.executionImagesByDomain[index];
			if (image !== null) {
				executionResidencyMask |= 1 << index;
				constantPoolBases[index] = image.constantBase;
				globalMapBases[index] = image.globalMapBase;
			}
		}
		return {
			executionCartridgeSlot: this.activeExecutionDomainId,
			programExecutionDomainId: this.programExecutionDomainId,
			systemGlobals: this.systemGlobalBank.captureState(),
			globals: this.globalBank.captureState(),
			executionResidencyMask,
			constantPoolBases, globalMapBases,
			hardHalted: this.hardHalted,
			stringIndexTable: this.gc.stringIndexTable,
			rootThreadAddress: this.rootThread.address,
			activeThreadAddress: this.activeThread.address,
			completionThreadAddress: this.completionThread,
			completionValues,
			lastExecutionDomainId: this.lastExecutionDomainId,
			lastPc: this.lastPc,
			waitingForInterrupt: this.waitingForInterrupt,
			interruptEventPending: this.interruptEventPending,
			memoryWriteBlocked: this.memoryWriteBlocked,
			memoryWriteBlockedAddress: this.memoryWriteBlockedAddress,
			pendingMemory: { ...this.pendingMemory },
			pendingAllocation: this.pendingAllocation === null ? null : { ...this.pendingAllocation },
			statusWord: this.cop0Words[COP0_STATUS],
			causeWord: this.cop0Words[COP0_CAUSE],
			epcWord: this.cop0Words[COP0_EPC],
			badAddressWord: this.cop0Words[COP0_BAD_ADDRESS],
			luaFaultReasonWord: this.cop0Words[COP0_LUA_FAULT_REASON],
			exceptionDomainWord: this.exceptionDomainWord,
			nmiReturnCauseWord: this.nmiReturnCauseWord,
			nmiReturnEpcWord: this.nmiReturnEpcWord,
			nmiReturnBadAddressWord: this.nmiReturnBadAddressWord,
			nmiReturnLuaFaultReasonWord: this.nmiReturnLuaFaultReasonWord,
			nmiReturnExceptionDomainWord: this.nmiReturnExceptionDomainWord,
			nonMaskableInterruptPending: this.nonMaskableInterruptPending,
			yieldRequested: this.yieldRequested,
		};
	}

	public restoreRuntimeState(state: CpuRuntimeState): void {
		this.requirePublishedState();
		this.compiledCodeCache.retireAll();
		this.clearCompletionValues();
		this.gc.onRecordRetirement?.(null);
		for (const bank of this.threadBanks) {
			bank.bindAddress(0);
		}
		this.memory.clearMappedPageWriteWatches();
		this.executionImagesByDomain.fill(null);
		this.systemGlobalBank.bind(state.systemGlobals);
		this.globalBank.bind(state.globals);
		for (let index = 0; index < this.executionImagesByDomain.length; index += 1) {
			if ((state.executionResidencyMask & (1 << index)) !== 0) {
				const boot = this.executionAddressSpace.resolveDomain((index - 1) as ExecutionDomainId)!;
				this.executionImagesByDomain[index] = this.materializeExecutionImage(boot, this.readExecutionImageHeader(boot), state.constantPoolBases[index], state.globalMapBases[index]);
			}
		}
		this.reindexExecutionRecords(true);
		this.systemImage = this.executionImagesByDomain[SYSTEM_EXECUTION_DOMAIN_ID + 1]!;
		const executionImage = this.executionImagesByDomain[state.executionCartridgeSlot + 1];
		this.latchActiveExecutionImage(state.executionCartridgeSlot, executionImage);

		this.rootThread.bindAddress(state.rootThreadAddress);
		this.bindPhysicalFrames(this.rootThread);
		this.activeThread = this.rootThread;
		this.activeThread = this.bindThread(state.activeThreadAddress);
		if (this.activeThread.currentFrame !== null) this.activeThread.currentFrame.executionImage = this.activeExecutionImage;
		this.completionThread = state.completionThreadAddress;
		this.threadSwitchRequested = false;
		this.gc.stringIndexTable = state.stringIndexTable;
		if (state.completionValues.length > this.completionValueSlots.capacity()) {
			this.completionValueSlots.resizeCapacity(state.completionValues.length);
		}
		for (let index = 0; index < state.completionValues.length; ++index)
			this.completionValueSlots.set(index, state.completionValues[index]);
		this.completionValueCount = state.completionValues.length;
		this.programExecutionDomainId = state.programExecutionDomainId;
		this.lastExecutionDomainId = state.lastExecutionDomainId;
		this.lastPc = state.lastPc;
		this.waitingForInterrupt = state.waitingForInterrupt;
		this.interruptEventPending = state.interruptEventPending;
		this.memoryWriteBlocked = state.memoryWriteBlocked;
		this.memoryWriteBlockedAddress = state.memoryWriteBlockedAddress;
		Object.assign(this.pendingMemory, state.pendingMemory);
		this.pendingAllocation = state.pendingAllocation === null ? null : { ...state.pendingAllocation };
		this.cop0Words[COP0_STATUS] = state.statusWord;
		this.cop0Words[COP0_CAUSE] = state.causeWord;
		this.cop0Words[COP0_EPC] = state.epcWord;
		this.cop0Words[COP0_BAD_ADDRESS] = state.badAddressWord;
		this.cop0Words[COP0_LUA_FAULT_REASON] = state.luaFaultReasonWord;
		this.exceptionDomainWord = state.exceptionDomainWord;
		this.nmiReturnCauseWord = state.nmiReturnCauseWord;
		this.nmiReturnEpcWord = state.nmiReturnEpcWord;
		this.nmiReturnBadAddressWord = state.nmiReturnBadAddressWord;
		this.nmiReturnLuaFaultReasonWord = state.nmiReturnLuaFaultReasonWord;
		this.nmiReturnExceptionDomainWord = state.nmiReturnExceptionDomainWord;
		this.nonMaskableInterruptPending = state.nonMaskableInterruptPending;
		this.yieldRequested = state.yieldRequested;
		this.hardHalted = state.hardHalted;
	}

	public visitReachableExecutionRecords(visitor: (closure: number) => void, visitThread?: (thread: number) => void): void {
		const objects: number[] = [];
		const upvalues: number[] = [];
		const seen = new Set<number>();
		const add = (value: Value): void => {
			const tag = valueTag(value);
			if (tag === ValueTag.Table) {
				const address = this.gc.tableRecordAddress(valuePayload(value));
				if (address !== 0) objects.push(address);
			} else if (tag === ValueTag.Closure) {
				objects.push(valuePayload(value));
			} else if (tag === ValueTag.Thread) objects.push(asThread(value, this.gc));
		};
		const addSlots = (slots: ValueSlots, count: number): void => {
			for (let index = 0; index < count; index += 1) add(slots.get(index));
		};
		addSlots(this.systemGlobalBank.slots, this.systemGlobalBank.count);
		addSlots(this.globalBank.slots, this.globalBank.count);
		addSlots(this.completionValueSlots, this.completionValueCount);
		add(this.gc.stringIndexTable);
		objects.push(this.rootThread.address, this.activeThread.address);
		if (this.completionThread !== 0) objects.push(this.completionThread);
		for (const versions of this.staticClosures.addressGroups())
			for (const closure of versions) if (!this.gc.sweepGarbage(closure)) objects.push(closure);
		for (const value of this.localRoots) add(value);
		for (let index = 0; index < this.builtinResultsScratchIndex; index += 1) {
			const slots = this.builtinResultsScratch.peek(index);
			for (let valueIndex = 0; valueIndex < slots.length; valueIndex += 1) add(slots.get(valueIndex));
		}
		while (objects.length > 0 || upvalues.length > 0) {
			if (upvalues.length > 0) {
				const cell = upvalues.pop()!;
				if (seen.has(cell)) continue;
				seen.add(cell);
				add(Upvalue.load(this.memory, cell));
				continue;
			}
			const address = objects.pop()!;
			if (seen.has(address)) continue;
			seen.add(address);
			switch (this.memory.readRamRecordByte(address)) {
				case ValueTag.Closure: {
					const closure = this.gc.closureRecordAddress(address)!;
					visitor(closure);
					for (let index = 0, count = Closure.captureCount(this.memory, closure); index < count; ++index) {
						const cell = this.gc.cellRecordAddress(Closure.captureAddress(this.memory, closure, index));
						if (cell !== 0) upvalues.push(cell);
					}
					break;
				}
				case ValueTag.Table: {
					const meta = this.gc.tables.metatableAddress(address);
					if (meta !== 0) add(valueTable(meta));
					this.gc.tables.forEachStoredEntry(address, (key, value) => { add(key); add(value); });
					break;
				}
				case THREAD_RECORD_KIND: {
					const entry = this.memory.readRamRecordWord(address + ThreadField.Entry);
					if (entry !== 0) objects.push(entry);
					const resumer = this.readThreadResumer(address);
					if (resumer !== 0) objects.push(resumer);
					add(this.readThreadError(address));
					const layout = this.inspectionThreadLayout;
					this.gc.threads.readLayout(address, layout);
					visitThread?.(address);
					for (let index = 0; index < layout.protectedDepth; ++index) {
						const continuation = layout.protectedOffset + index * PROTECTED_CALL_BYTES;
						const flags = this.memory.readRamRecordWord(continuation + ProtectedField.Flags);
						add(valueFromTag(flags >>> PROTECTED_VALUE_TAG_SHIFT, this.memory.readRamRecordWord(continuation + ProtectedField.ValueWord)));
					}
					this.inspectionThreadValues.bindRam(this.memory, layout.offset, layout.capacity);
					addSlots(this.inspectionThreadValues, layout.top);
					this.forEachThreadFrame(address, (_index, frame) => add(valueClosure(frame.closure)));
					break;
				}
			}
		}
	}

	public collectTrackedHeapBytes(root0: Value = valueNil(), root1: Value = valueNil(), root2: Value = valueNil()): number {
		this.gc.collect(root0, root1, root2);
		return this.luaHeap.usedBytes();
	}

	public markRootHead(heap: GcHeap): void {
		heap.markString(this.modeKey);
		heap.markString(heap.indexKey);
		heap.markValue(this.gc.tables.newIndexKey);
		heap.markString(this.gc.lengthKey);
		heap.markString(this.callKey); heap.markString(this.closeKey); heap.markString(this.concatKey); heap.markString(this.equalKey); heap.markString(this.lessKey); heap.markString(this.lessEqualKey);
		heap.markString(this.metatableKey); heap.markString(this.toStringKey); heap.markString(this.nameKey); heap.markString(this.packCountKey);
		heap.markString(this.errorInErrorHandlingStringId);
		for (let i = 0; i < this.luaFaultErrorStringIds.length; ++i) heap.markString(this.luaFaultErrorStringIds[i]);
		heap.markValue(this.gc.stringIndexTable);
		if (this.pendingAllocation !== null) this.markPendingAllocationRoots(heap, this.pendingAllocation);
	}

	public markScopedRoots(heap: GcHeap): void {
		for (let i = 0; i < this.builtinResultsScratchIndex; ++i) {
			const slots = this.builtinResultsScratch.peek(i);
			for (let j = 0; j < slots.length; ++j) heap.markValue(slots.get(j));
		}
		for (const value of this.localRoots) heap.markValue(value);
	}

	public rootBankSlots(bank: GcRootBank): number {
		if (bank === GcRootBank.SystemGlobals) return this.systemGlobalBank.count;
		if (bank === GcRootBank.Globals) return this.globalBank.count;
		if (bank === GcRootBank.TraceConstants) return 0; // No native trace constants on this backend.
		if (bank === GcRootBank.Completion) return this.completionValueCount;
		const image = this.executionImagesByDomain[bank - GcRootBank.SystemConstants];
		return image === null ? 0 : image.constantStringRoots.length;
	}

	public markRootBank(heap: GcHeap, bank: GcRootBank, first: number, end: number): void {
		if (bank <= GcRootBank.Globals) {
			const names = bank === GcRootBank.SystemGlobals ? this.systemGlobalBank : this.globalBank;
			const slots = names.slots;
			for (let slot = first; slot < end; ++slot) {
				heap.markString(names.name(slot)); heap.markSlot(slots, slot);
			}
			return;
		}
		if (bank === GcRootBank.Completion) {
			for (let slot = first; slot < end; ++slot) heap.markSlot(this.completionValueSlots, slot);
			return;
		}

		const image = this.executionImagesByDomain[bank - GcRootBank.SystemConstants]!;
		for (let slot = first; slot < end; ++slot) heap.markString(image.constantStringRoots[slot]);
	}

	public markRootThreads(heap: GcHeap): void {
		heap.markThread(this.rootThread.address); heap.markThread(this.activeThread.address); heap.markThread(this.completionThread);
	}

	public retireStaticClosure(address: number): void {
		const prototype = this.memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
		this.staticClosures.retire(prototype, address);
	}

}

// end normalized-body-acceptable
// end repeated-sequence-acceptable
