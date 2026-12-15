import { readLE32 } from '../../common/endian';
import { ScratchBuffer } from '../../common/scratchbuffer';
import { BuiltinFunctionId, BUILTIN_CYCLES, FF_COROUTINE_ENTRY, FF_COROUTINE_WRAP_ERR, LUA_BOOT_PRIMITIVES } from '../../spec/blua32/builtin';
import {
	COP0_BAD_ADDRESS, COP0_CAUSE, COP0_EPC, COP0_EXEC, COP0_LUA_FAULT_REASON, COP0_STATUS,
	CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE,
	CPU_CAUSE_CODE_TRAP, CPU_CAUSE_IRQ, CPU_CAUSE_NMI, CPU_STATUS_CART_ENTRY,
	CPU_STATUS_INTERRUPT_ENABLE_CURRENT, CPU_STATUS_MODE_STACK_MASK, CPU_STATUS_RFE_RESTORE_MASK,
	CPU_STATUS_SYSTEM_ENTRY, CPU_STATUS_USER_MODE_CURRENT, LUA_FAULT_REASON_CALL_NON_FUNCTION,
	LUA_FAULT_REASON_ASSIGN_CONST, LUA_FAULT_REASON_INVALID_ARGUMENT,
	LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION,
} from '../../spec/blua32/cop0';
import {
	CART_EXECUTION_DOMAIN_ID, EXECUTION_DOMAIN_COUNT, executionDomainBit, SYSTEM_EXECUTION_DOMAIN_ID,
	type ExecutionDomainId, type ExecutionDomainMask,
} from '../../spec/blua32/execution_domain';
import {
	BLUA32_FUNCTION_ALIGNMENT, BLUA32_FUNCTION_RECORD_SIZE,
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_NUM_PARAMS_OFFSET, BLUA32_FUNCTION_MAX_STACK_OFFSET,
	BLUA32_FUNCTION_PROGRAM_ENTRY, BLUA32_UPVALUE_INDEX_MASK,
	BLUA32_UPVALUE_IN_STACK_MASK, BLUA32_UPVALUE_IMMUTABLE_MASK, BLUA32_UPVALUE_RECORD_SIZE, BLUA32_GLOBAL_CONST,
	BLUA32_GLOBAL_NAME_FLAGS_OFFSET, BLUA32_GLOBAL_NAME_RECORD_SIZE,
} from '../../spec/blua32/image_format';
import { INSTRUCTION_BYTES, instructionA, instructionC, instructionOp } from '../../spec/blua32/instruction_format';
import { callReceiver } from './interpreter/calls';
import { MachineString, machineString } from '../../spec/blua32/machine_strings';
import { MemoryAccessKind } from '../../spec/blua32/memory_access_kind';
import { ValueTag, valuePayload, valueFromTag, valueTag, valueTagIsFunction, valueTagIsLuaFunction, type Value } from '../../spec/blua32/value';
import { CARTRIDGE_FAULT_NONE } from '../../spec/bmsx/cartridge';
import {
	CART_ROM_BASE, CART_ROM_END, MAIN_RAM_SIZE, RAM_BASE, RAM_RECORD_WORD_MASK, SYSTEM_ROM_BASE, SYSTEM_ROM_SIZE,
} from '../../spec/bmsx/memory_map';
import type { IrqController } from '../devices/irq/controller';
import { ExecutionAddressSpace, type Blua32ExecutionBoot } from '../execution_address_space';
import { GC_RECORD_SHIFT } from './heap/gc_object';
import { MAPPED_PAGE_BYTE_SHIFT, MAPPED_PAGE_BYTE_MASK, MAPPED_PAGE_BYTE_SIZE, mappedPageDomainIndex } from '../memory/mapped_page';
import type { MappedPageInvalidator, Memory, MemoryByteView } from '../memory/memory';
import { BuiltinArgsView, BuiltinResults, FFH_TAILCALL } from './builtins/builtin_values';
import { callBuiltinFunction } from './builtins/primitives';
import { StringRange } from './builtins/string_library';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError, LuaThrownValueError } from './errors';
import {
	FRAME_DETACHED_SLOTS, FRAME_SPECIAL_RETURN, FRAME_TYPE_DETACHED, FRAME_TYPE_MASK, frameLinkFlags,
	FRAME_IMPLICIT_RESULT, FRAME_NMI, FRAME_SLOT_CALLER_BASE, FRAME_SLOT_ENTRY_MULTRES, FRAME_SLOT_RECEIVER_BASE,
	FRAME_SLOT_RECEIVER_WORD, frameDetachedWord, frameLinkIndex, frameLinkRegister, frameCallLink, FRAME_MARK, FRAME_DELTA,
	frameFunctionTag, stackSlotTag, FRAME_SLOT_PROTECTED, FRAME_TYPE_PROTECTED, FRAME_PROTECTED, frameVarargWord, PROTECTED_CALL_BYTES, FRAME_COMPLETION, FRAME_EXCEPTION,
	ProtectedCallKind, ProtectedField, PROTECTED_CALL_KIND_MASK, PROTECTED_CALL_PARENT, CONCAT_RESULT_BASE,
	CALL_RESULT_IMPLICIT, COROUTINE_WRAP, DISCARD_CALL_RESULT, selectedCallResultCount, CallFrame,
} from './frames/call_state';
import { CLOSURE_BINDING_FLAGS } from './frames/closure';
import * as Closure from './frames/closure';
import { Thread, ThreadStatus } from './frames/thread';
import { FrameCursor, ThreadField, THREAD_CONTROL_COUNT_MASK, MAX_THREAD_VALUE_SLOTS } from './frames/thread_record';
import * as Upvalue from './frames/upvalue';
import { GlobalBank, type GlobalBankState } from './global_bank';
import { GcHeap, GcRootBank } from './heap/gc_heap';
import { HeapAllocator } from './heap/heap_allocator';
import { LuaHeap } from './heap/lua_heap';
import {
	DispatchOp, readFunctionRecord, romFunctionOffset,
	functionRegisterCapacity, type Blua32ExecutionImage, type Blua32FunctionRecordLatch, type PreparedCode,
} from './image/execution_image';
import { ExecutionImageValidator } from './image/image_validation';
import { invalidateRamCode, ramCode, refreshAllCode, romCode } from './image/prepared_code';
import { finishUnwindMethod, unwindLuaScopes } from './interpreter/close';
import { finishOperatorResult } from './interpreter/comparison';
import { ConcatBuffer } from './interpreter/concat_buffer';
import { runLoop } from './interpreter/dispatch';
import { PendingMemoryKind, type PendingMemoryOperation } from './interpreter/memory_operation';
import { invokeCallableTable, prepareTableCall } from './interpreter/table_ops';
import { RunResult } from './run_result';
import { StringPool, type StringId } from './values/string_pool';
import { EMPTY_CALL_ARGS, valueInteger, valueTable, valueNil, valueBuiltinFunction, valueString, valueBool, valueThread } from './values/value';
import { ValueSlots } from './values/value_slots';
import { VALUE_SLOT_BYTES } from './values/value_storage';

const GLOBAL_NAME_RECORD_WORDS = BLUA32_GLOBAL_NAME_RECORD_SIZE / 4;
const GLOBAL_NAME_FLAGS_WORD = BLUA32_GLOBAL_NAME_FLAGS_OFFSET / 4;

// start repeated-sequence-acceptable -- Lua VM/table/register hot paths deliberately keep short copy/update sequences inline.
// start normalized-body-acceptable -- Specialized Lua VM accessors stay split so the fast paths avoid dispatch helpers.

// Main RAM owns language heap and stack records; this state is CPU latches only.
export type CpuRuntimeState = {
	activeExecutionDomainId: ExecutionDomainId;
	programExecutionDomainId: ExecutionDomainId;
	systemGlobals: GlobalBankState;
	globals: GlobalBankState;
	executionResidencyMask: ExecutionDomainMask;
	hardHalted: boolean;
	rootThreadAddress: number;
	activeThreadAddress: number;
	completionThreadAddress: number;
	completionValues: Value[];
	lastExecutionDomainId: ExecutionDomainId;
	lastPc: number;
	/** HALT executed and no interrupt has been accepted since. */
	waitingForInterrupt: boolean;
	interruptEventPending: boolean;
	memoryWriteBlocked: boolean;
	memoryWriteBlockedAddress: number;
	pendingMemory: PendingMemoryOperation;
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

/** @internal Run signals are the live latches, not the serialized state format. */
export const enum RunSignal {
	MemoryBlocked = 1 << 0, HardHalted = 1 << 1, NonMaskableInterrupt = 1 << 2,
	Yield = 1 << 3,
	// A completion frame returned to a live caller.
	Returned = 1 << 4,
	// HALT executed: nothing runs until an interrupt is accepted.
	WaitingInterrupt = 1 << 5,
}

/** Host-only configuration. Borrowed registers are read-only; never retain them or execute guest code. */
export type InstructionObserverBinding = {
	readonly points: readonly [ReadonlySet<number>, ReadonlySet<number>];
	readonly observe: (domain: ExecutionDomainId, pc: number, registers: ValueSlots) => void;
};

export type ExecutionHook = (
	executionDomainId: ExecutionDomainId,
	pc: number,
) => boolean;

// Only these builtins can leave the issuing activation before returning.
function protectedBuiltin(id: BuiltinFunctionId): id is BuiltinFunctionId.PCall | BuiltinFunctionId.XPCall {
	return id === BuiltinFunctionId.PCall || id === BuiltinFunctionId.XPCall;
}

function coroutineTransfer(id: BuiltinFunctionId): boolean {
	return id === BuiltinFunctionId.CoroutineResume || id === BuiltinFunctionId.CoroutineWrapAux
		|| id === BuiltinFunctionId.CoroutineYield || id === BuiltinFunctionId.CoroutineClose;
}

export class CPU implements MappedPageInvalidator {
	/** Current run grant; consumed by the caller, not checkpoint state. */
	public instructionBudgetRemaining: number = 0;
	public lastPc: number = 0;
	public readonly rootThread: Thread;
	public activeThread: Thread;
	/** @internal */ public unpublishedRomMask: ExecutionDomainMask = 0;
	private readonly threadBanks: readonly Thread[];
	private completionThread = 0;
	// One cursor for a read of one frame, one for a walk over all of them: a visitor may read a frame.
	/** @internal */ public readonly indexedFrame: FrameCursor;
	private readonly walkedFrame: FrameCursor;
	private readonly countedFrame: FrameCursor;
	public readonly memory: Memory;

	public readonly luaHeap: LuaHeap;
	public readonly heapAllocator: HeapAllocator;
	public readonly gc: GcHeap;
	public readonly stringPool: StringPool;
	/** @internal */ public readonly stringRange: StringRange;
	/** @internal */ public runSignals = 0;
	private interruptEventPending = false;
	private memoryWriteBlockedAddress = 0;
	private grantActive = false;
	/** @internal */ public readonly concatBuffer = new ConcatBuffer();
	// Transient handoff while unwinding a method; never guest execution state.
	/** @internal */ public returnedConcatBase = 0;
	/** @internal */ public returnedConcatWord = 0;
	/** @internal */ public readonly pendingMemory: PendingMemoryOperation = { kind: PendingMemoryKind.None, instructionPc: 0, nextPc: 0, address: 0, accessKind: MemoryAccessKind.Word, registerIndex: 0, wordCount: 0 };
	/** @internal */ public currentInstructionPc = 0;
	/** @internal */ public lastExecutionDomainId: ExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	/** @internal */ public readonly cop0Words = new Uint32Array(COP0_EXEC + 1);
	private exceptionDomainWord = 0;
	private nmiReturnCauseWord = 0;
	private nmiReturnEpcWord = 0;
	private nmiReturnBadAddressWord = 0;
	private nmiReturnLuaFaultReasonWord = 0;
	private nmiReturnExceptionDomainWord = 0;
	private systemExceptionFunctionAddress = 0;
	/** @internal */ public executionHook: ExecutionHook | null = null;
	/** @internal */ public instructionObserver: InstructionObserverBinding | null = null;
	/** @internal */ public executionHookDomainMask: ExecutionDomainMask = 0;
	/** @internal */ public preMaskableInterruptExecutionHookDomainMask: ExecutionDomainMask = 0;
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
	/** @internal */ public readonly localRoots: Value[] = [];
	/** @internal */ public localRootScopeDepth = 0;

	private readonly closurePages: Array<{ pcs: Array<PreparedCode | null>; live: number } | null> =
		new Array(MAIN_RAM_SIZE / MAPPED_PAGE_BYTE_SIZE).fill(null);
	private readonly executionImagesByDomain: Array<Blua32ExecutionImage | null> =
		new Array<Blua32ExecutionImage | null>(EXECUTION_DOMAIN_COUNT).fill(null);
	private systemImage!: Blua32ExecutionImage;
	/** @internal */ public activeExecutionImage!: Blua32ExecutionImage;
	/** @internal */ public activeExecutionDomainId: ExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	private programExecutionDomainId: ExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	/** @internal */ public readonly functionRecordLatch: Blua32FunctionRecordLatch = {
		image: null!,
		romBacked: false,
		functionAddress: 0,
		codeAddress: 0,
		codeByteCount: 0,
		constantBase: 0,
		constantCount: 0,
		numParams: 0,
		maxStack: 0,
		flags: 0,
		upvalueTableAddress: 0,
		recordUpvalueCount: 0,
		executionDomainId: SYSTEM_EXECUTION_DOMAIN_ID,
	};
	/** @internal */ public readonly executionReadView: MemoryByteView = {
		bytes: new Uint8Array(0),
		byteOffset: 0,
		byteLength: 0,
	};
	private readonly imageValidator: ExecutionImageValidator;
	private readonly latchedCallEntry: Closure.LatchedEntry = {
		codeAddress: 0, codeByteCount: 0, numParams: 0, maxStack: 0, flags: 0, constantBase: 0, constantCount: 0, poolCell: 0,
	};
	private readonly positionEntry: Closure.LatchedEntry = {
		codeAddress: 0, codeByteCount: 0, numParams: 0, maxStack: 0, flags: 0, constantBase: 0, constantCount: 0, poolCell: 0,
	};
	/** @internal */ public readonly framePositions = (thread: number, index: number): number => this.readThreadFramePc(thread, index);
	/** @internal */ public readonly systemGlobalBank: GlobalBank;
	/** @internal */ public readonly globalBank: GlobalBank;
	private completionValueSlots = new ValueSlots(8);
	private completionValueCount = 0;

	constructor(
		memory: Memory,
		private readonly irqController: IrqController,
		private readonly executionAddressSpace: ExecutionAddressSpace,
	) {
		this.memory = memory;
		this.indexedFrame = new FrameCursor(memory);
		this.walkedFrame = new FrameCursor(memory);
		this.countedFrame = new FrameCursor(memory);
		this.cop0Words[COP0_STATUS] = CPU_STATUS_CART_ENTRY;
		this.heapAllocator = new HeapAllocator(memory);
		this.luaHeap = new LuaHeap(this);
		this.stringPool = new StringPool(this.luaHeap, this.memory, this.heapAllocator);
		this.imageValidator = new ExecutionImageValidator(memory, this.stringPool);
		this.stringRange = new StringRange(this.stringPool);
		this.gc = new GcHeap(this, this.luaHeap, memory, this.heapAllocator);
		this.systemGlobalBank = new GlobalBank(memory, this.gc);
		this.globalBank = new GlobalBank(memory, this.gc);
		this.rootThread = new Thread(this.gc);
		this.threadBanks = [this.rootThread, new Thread(this.gc), new Thread(this.gc)];
		this.rootThread.bindAddress(this.createThread(valueNil()));
		this.rootThread.bindStack();
		this.rootThread.status = ThreadStatus.Running;
		this.activeThread = this.rootThread;
		this.completionThread = this.rootThread.address;
		this.memory.attachMappedPageInvalidator(this);
	}

	public createTable(arraySize: number = 0, hashSize: number = 0): number {
		const address = this.gc.tables.create(arraySize, hashSize);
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

	private clearCompletionValues(): void {
		this.completionValueSlots.clear(this.completionValueCount);
		this.completionValueCount = 0;
	}

	/** @internal */ public latchCompletionValues(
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

	/** @internal */ public acquireRegisterBuiltinArgs(): BuiltinArgsView {
		const args = this.registerBuiltinArgsScratch.get(this.registerBuiltinArgsScratchIndex);
		this.registerBuiltinArgsScratchIndex += 1;
		return args;
	}

	/** @internal */ public releaseRegisterBuiltinArgs(args: BuiltinArgsView): void {
		args.clear();
		this.registerBuiltinArgsScratchIndex -= 1;
	}

	/** @internal */ public acquireBuiltinResults(): BuiltinResults {
		const results = this.builtinResultsScratch.get(this.builtinResultsScratchIndex);
		this.builtinResultsScratchIndex += 1;
		return results;
	}

	/** @internal */ public releaseBuiltinResults(results: BuiltinResults): void {
		results.clear();
		this.builtinResultsScratchIndex -= 1;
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
			thread.entry = valueNil();
			thread.error = valueNil();
			if (thread === this.rootThread) break;
			const resumer = thread.resumer;
			thread.resumer = 0;
			this.activeThread = resumer === 0 ? this.rootThread : this.bindThread(resumer);
		}
		this.rootThread.status = ThreadStatus.Running;
		this.completionThread = this.rootThread.address;
	}

	public reset(): void {
		const systemBoot = this.executionAddressSpace.resolveSystemDomain();
		const systemResetFunctionAddress = systemBoot.startupFunctionAddress;
		this.clearCompletionValues();
		this.clearCallStack();
		this.systemGlobalBank.clear();
		this.globalBank.clear();
		for (let index = 1; index < this.threadBanks.length; ++index) this.threadBanks[index].bindAddress(0);
		this.runSignals = 0;
		this.interruptEventPending = false;
		this.memoryWriteBlockedAddress = 0;
		this.pendingMemory.kind = PendingMemoryKind.None;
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
		this.memory.clearMappedPageWriteWatches();
		if (!this.setProgramHeapFloor(systemBoot.staticEnd)) { this.hardHalt(); return; }
		this.closurePages.fill(null);
		this.executionImagesByDomain.fill(null);
		this.unpublishedRomMask = 0;
		this.stringPool.clearRomTables();
		// The previous session's Strings are garbage now: none can repeat a
		// String of the directories registered below.
		this.gc.collect();
		const validator = this.imageValidator;
		if (validator.validate(systemBoot, this.globalBank, this.systemGlobalBank, false) !== CARTRIDGE_FAULT_NONE) {
			throw new Error(validator.fault.reason);
		}
		this.systemImage = this.installImage(systemBoot);
		this.systemExceptionFunctionAddress = systemBoot.exceptionFunctionAddress;
		// A cart that fails validation stays unpublished; the BIOS reads why.
		const cartBoot = this.executionAddressSpace.resolveDomain(CART_EXECUTION_DOMAIN_ID);
		let cartFault = CARTRIDGE_FAULT_NONE, cartFaultAddress = 0;
		if (cartBoot !== null) {
			cartFault = validator.validate(cartBoot, this.globalBank, this.systemGlobalBank, false);
			if (cartFault === CARTRIDGE_FAULT_NONE) this.installImage(cartBoot);
			else cartFaultAddress = validator.fault.address;
		}
		this.memory.cartridgeController.latchImageFault(cartFault, cartFaultAddress);
		for (let index = 0; index < LUA_BOOT_PRIMITIVES.length; index += 1) {
			const primitive = LUA_BOOT_PRIMITIVES[index];
			this.setSystemGlobalByKey(this.stringPool.intern(primitive.name), valueBuiltinFunction(primitive.id));
		}
		this.latchActiveExecutionImage(SYSTEM_EXECUTION_DOMAIN_ID, this.systemImage);
		if (!this.readFunctionRecordOnBus(this.systemImage, systemResetFunctionAddress)) {
			this.hardHalt();
			return;
		}
		this.pushLatchedEntry(0);
	}

	/**
	 * Publish the image the validator accepted, then register its String
	 * directory and append its names to the banks.
	 */
	private installImage(boot: Blua32ExecutionBoot): Blua32ExecutionImage {
		const validator = this.imageValidator;
		const image = this.publishImage(boot, this.globalBank.count, this.globalBank.count + validator.globalNameCount,
			this.systemGlobalBank.count + validator.systemGlobalNameCount);
		this.stringPool.registerRomDirectory(boot.executionDomainId, validator.stringBucketAddress, validator.stringBucketCount);
		this.registerNames(image.globalNames, this.globalBank);
		this.registerNames(this.imageValidator.romWords(validator.systemGlobalNameTableAddress, GLOBAL_NAME_RECORD_WORDS * validator.systemGlobalNameCount), this.systemGlobalBank);
		return image;
	}

	// Validation proved the names new and distinct: each appends one slot.
	private registerNames(records: Uint32Array, bank: GlobalBank): void {
		for (let index = 0; index < records.length; index += GLOBAL_NAME_RECORD_WORDS) bank.registerName(records[index]);
	}

	// A const name is assigned only by its declaration in its own image.
	private isConstGlobalSlot(slot: number): boolean {
		for (let index = 0; index < this.executionImagesByDomain.length; ++index) {
			const image = this.executionImagesByDomain[index];
			if (image === null) continue;
			const record = GLOBAL_NAME_RECORD_WORDS * (slot - image.globalNameBase);
			if (record >= 0 && record < image.globalNames.length) {
				return (image.globalNames[record + GLOBAL_NAME_FLAGS_WORD] & BLUA32_GLOBAL_CONST) !== 0;
			}
		}
		return false;
	}

	// Views of the validated ROM tables: publishing copies and resolves nothing.
	private publishImage(boot: Blua32ExecutionBoot, globalNameBase: number, globalSlotCount: number, systemGlobalSlotCount: number): Blua32ExecutionImage {
		const validator = this.imageValidator;
		const image: Blua32ExecutionImage = {
			executionDomainId: boot.executionDomainId,
			irqFunctionAddress: boot.irqFunctionAddress,
			staticEnd: boot.staticEnd,
			constSlots: validator.romWords(validator.constantTableAddress, 2 * validator.constantCount),
			tableTemplates: validator.templates,
			globalSlotCount,
			systemGlobalSlotCount,
			globalNames: validator.romWords(validator.globalNameTableAddress, GLOBAL_NAME_RECORD_WORDS * validator.globalNameCount),
			globalNameBase,
			romFunctions: validator.romFunctions!,
			ramCode: new Map(),
		};
		this.executionImagesByDomain[boot.executionDomainId + 1] = image;
		this.gc.tables.rom.bind(boot.executionDomainId !== SYSTEM_EXECUTION_DOMAIN_ID, validator.rom);
		if (boot.executionDomainId === SYSTEM_EXECUTION_DOMAIN_ID) {
			this.gc.tables.rom.stringIndex = validator.stringIndexAddress;
			validator.systemRomFunctions = image.romFunctions;
			validator.systemTableAddresses = validator.tableAddresses;
		}
		return image;
	}

	/** @internal */ public executionImageForDomain(executionDomainId: ExecutionDomainId): Blua32ExecutionImage | null {
		return this.executionImagesByDomain[executionDomainId + 1];
	}

	/** @internal */ public latchActiveExecutionImage(domain: ExecutionDomainId, image: Blua32ExecutionImage | null): void {
		this.activeExecutionDomainId = domain;
		this.activeExecutionImage = image!;
	}

	/** @internal */ public resumeFrameBank(frame = this.activeThread.currentFrame): void {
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

	/** Enter the latched record as a program or exception entry: it captures nothing. A published
	 * ROM record is its own function value; a RAM record gets a closure that latches its entry. */
	private pushLatchedEntry(kind: number): CallFrame {
		const record = this.functionRecordLatch;
		if (record.romBacked) return this.pushFrame(ValueTag.RomFunction, record.functionAddress, EMPTY_CALL_ARGS, kind);
		return this.pushFrame(ValueTag.Closure, this.allocateClosure(record, 0), EMPTY_CALL_ARGS, kind);
	}

	public isExecutionDomainResident(executionDomainId: ExecutionDomainId): boolean {
		return this.executionImagesByDomain[executionDomainId + 1] !== null;
	}

	/**
	 * The frame's prepared code, bound once per activation or image change.
	 * A ROM function is its published record; a closure runs its prototype: a RAM function uses
	 * the closure's latched record, else the published function record.
	 */
	/** @internal */ public codeForFrame(frame: CallFrame): PreparedCode {
		return frame.code = this.codeForFunction(frame.functionTag, frame.functionWord);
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
	/** How many frames a thread has: a walk of its links (LuaJIT's lj_debug_frame), for the debugger
	 * readers. The run loop keeps no count. */
	public readThreadFrameDepth(address: number): number { return this.countedFrame.count(address); }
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
			const link = frame.linkWord;
			frame.toCaller();
			pc = this.frameResumePc(link, frame.functionTag, frame.functionWord);
		}
	}
	/** The FRAME_* kind of a frame, from the link on its real slot. */
	public readThreadFrameFlags(address: number, index: number): number { return this.threadFrame(address, index).flags; }
	public readThreadRegister(address: number, frameIndex: number, registerIndex: number): Value {
		const slot = this.threadFrame(address, frameIndex).base + registerIndex;
		const block = this.memory.readRamRecordWord(address + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK;
		const at = block + slot * VALUE_SLOT_BYTES;
		// A live frame slot reads as its function, without the link.
		const word = this.memory.readRamRecordWord(at);
		return valueFromTag(stackSlotTag(this.memory.readRamRecordWord(at + 4), word), word);
	}
	/** A frame's function: the value in the slot below its window. */
	public readThreadFrameFunction(address: number, index: number): Value {
		const frame = this.threadFrame(address, index);
		return valueFromTag(frame.functionTag, frame.functionWord);
	}
	public readThreadFrameFunctionAddress(address: number, index: number): number {
		const frame = this.threadFrame(address, index);
		return Closure.functionPrototype(this.memory, frame.functionTag, frame.functionWord);
	}
	/** True when a function runs from a closure's latched entry rather than a published record. */
	private latchesEntry(tag: number, word: number): boolean {
		return tag === ValueTag.Closure && (this.memory.readRamRecordByte(word + CLOSURE_BINDING_FLAGS) & Closure.CLOSURE_LATCHED_PROTOTYPE) !== 0;
	}
	private frameResumePc(link: number, tag: number, word: number): number {
		if (!(link & FRAME_DELTA)) return link & ~FRAME_MARK;
		const first = this.functionCodeAddress(tag, word);
		return (first + frameLinkIndex(link, first) * INSTRUCTION_BYTES) >>> 0;
	}
	/** A latched RAM entry or the published ROM record of the function's domain. */
	private functionCodeAddress(tag: number, word: number): number {
		if (this.latchesEntry(tag, word)) {
			Closure.readLatchedEntry(this.memory, word, this.positionEntry);
			return this.positionEntry.codeAddress;
		}
		const directory = this.executionImagesByDomain[Closure.functionDomain(this.memory, tag, word) + 1]?.romFunctions;
		if (!directory) return 0;
		const address = Closure.functionPrototype(this.memory, tag, word);
		return romFunctionOffset(directory, address) < 0 ? 0 : readLE32(directory.pcs, address - directory.tableAddress);
	}
	/** The registers a function runs in, without preparing its code; 0 for a function no image
	 * publishes any more (C++ CPU::functionValueRegisterCapacity). */
	public functionValueRegisterCapacity(tag: number, word: number): number {
		if (this.latchesEntry(tag, word)) {
			Closure.readLatchedEntry(this.memory, word, this.positionEntry);
			return functionRegisterCapacity(this.positionEntry.numParams, this.positionEntry.maxStack);
		}
		const directory = this.executionImagesByDomain[Closure.functionDomain(this.memory, tag, word) + 1]?.romFunctions;
		if (!directory) return 0;
		const offset = romFunctionOffset(directory, Closure.functionPrototype(this.memory, tag, word));
		return offset < 0 ? 0 : functionRegisterCapacity(directory.records[offset + BLUA32_FUNCTION_NUM_PARAMS_OFFSET],
			directory.records[offset + BLUA32_FUNCTION_MAX_STACK_OFFSET]);
	}
	/** A frame's position. The running frame publishes it in its thread; a suspended frame resumes
	 * at the link of the activation above it (LuaJIT reads a
	 * caller's PC from the callee's frame slot, lj_frame.h frame_pc). */
	public readThreadFramePc(address: number, index: number): number {
		const depth = this.readThreadFrameDepth(address);
		if (index + 1 === depth) return this.memory.readRamRecordWord(address + ThreadField.Pc);
		const frame = this.indexedFrame.toFrame(address, index + 1, depth), link = frame.linkWord;
		frame.toCaller();
		return this.frameResumePc(link, frame.functionTag, frame.functionWord);
	}
	/** A leaving frame first hands the thread's position back to its caller, from its link, before
	 * any result is placed (LuaJIT's BC_RET loads PC from the frame slot before it copies
	 * results): an ordinary CALL's first result lands on the frame slot itself, and a predicate
	 * result skips an instruction of the caller.
	 * The caller's registers are set here as well, because no control word stores them. LuaJIT's
	 * caller resumes with base + framesize (curr_topL, lj_obj.h): open values above that were
	 * consumed by the CALL. A detached activation interrupted its caller at any instruction,
	 * possibly between an open producer and its consumer, so it was placed above the caller's
	 * whole extent and hands exactly that back (C++ CPU::publishCaller). */
	/** @internal */ public publishCaller(frame: CallFrame): CallFrame | null {
		const thread = frame.thread;
		// The caller's base, as FrameCursor.toCaller reads it (LuaJIT frame_prevl and frame_prevd,
		// lj_frame.h).
		const slots = thread.stackRegisters, linkIndex = frame.stackBase - 1 - frame.varargDistance, link = slots.getTag(linkIndex);
		const detached = (link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED;
		const base = detached ? slots.getPayload(linkIndex - FRAME_SLOT_CALLER_BASE) : linkIndex - frameLinkRegister(this.memory, link);
		// A thread's first frame: nothing to hand over to.
		if (base === 0) { thread.releaseHandover(); return null; }
		const word = slots.getPayload(base - 1), tag = frameFunctionTag(word);
		thread.pc = this.frameResumePc(link, tag, word);
		let extent = this.functionValueRegisterCapacity(tag, word);
		if (detached) extent = Math.max(extent, linkIndex - FRAME_DETACHED_SLOTS - base);
		return thread.bindHandover(base, extent, this.executionImagesByDomain[Closure.functionDomain(this.memory, tag, word) + 1]!);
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
		const frame = this.threadFrame(address, index);
		return Closure.functionDomain(this.memory, frame.functionTag, frame.functionWord);
	}
	public bindPhysicalFrames(thread: Thread): void {
		thread.bindFrameViews();
		const frame = thread.currentFrame;
		if (frame !== null) frame.executionImage = this.executionImagesByDomain[frame.executionDomain + 1]!;
	}

	public invalidateMappedWords(key: number, firstWord: number, endWord: number): void {
		// Main RAM holds the only writable code.
		if (key < CART_ROM_BASE) invalidateRamCode(this.executionImagesByDomain, key + firstWord * INSTRUCTION_BYTES, key + endWord * INSTRUCTION_BYTES);
	}

	public invalidateMappedRange(firstKey: number, endKey: number): void {
		const address = firstKey >>> 0, end = endKey >>> 0;
		if ((address === SYSTEM_ROM_BASE && end === SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE)
			|| (address === CART_ROM_BASE && end === CART_ROM_END)) {
			// Replaced media unpublishes the image until its directory is installed again.
			const resident = this.executionImagesByDomain[mappedPageDomainIndex(firstKey)];
			if (resident !== null) {
				this.unpublishedRomMask |= executionDomainBit(resident.executionDomainId);
				refreshAllCode(resident);
			}
			return;
		}
		if (address >= RAM_BASE && address < CART_ROM_BASE) invalidateRamCode(this.executionImagesByDomain, address, end);
	}

	public retireClosure(address: number): void {
		const index = (address - RAM_BASE) >>> MAPPED_PAGE_BYTE_SHIFT, page = this.closurePages[index];
		if (!page) return;
		const slot = (address & MAPPED_PAGE_BYTE_MASK) >>> GC_RECORD_SHIFT, code = page.pcs[slot];
		if (!code) return;
		page.pcs[slot] = null;
		if (!--page.live) this.closurePages[index] = null;
		if ((code.functionAddress - RAM_BASE >>> 0) >= MAIN_RAM_SIZE || --code.closureCount) return;
		const cache = this.executionImageForDomain(code.executionDomainId)!.ramCode;
		const list = cache.get(code.functionAddress)!;
		list[list.indexOf(code)] = list[list.length - 1];
		list.pop();
		if (!list.length) cache.delete(code.functionAddress);
	}

	private readFunctionRecord(image: Blua32ExecutionImage, address: number): boolean {
		const latch = this.functionRecordLatch;
		latch.image = image;
		latch.functionAddress = address;
		latch.executionDomainId = image.executionDomainId;
		latch.romBacked = false;
		if ((this.unpublishedRomMask & executionDomainBit(image.executionDomainId)) !== 0) return false;
		const directory = image.romFunctions, record = romFunctionOffset(directory, address);
		if (record >= 0) {
			latch.romBacked = true;
			readFunctionRecord(directory.records, record, readLE32(directory.pcs, address - directory.tableAddress), latch);
			return true;
		}
		// A record outside the published directory latches code in main RAM
		// (the BIOS load() compiler). Its words are verified as they are prepared.
		if ((address & (BLUA32_FUNCTION_ALIGNMENT - 1)) !== 0 || !this.memory.isRamRange(address, BLUA32_FUNCTION_RECORD_SIZE)) return false;
		const bytes = this.memory.ramData(), offset = address - RAM_BASE;
		readFunctionRecord(bytes, offset, readLE32(bytes, offset + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET), latch);
		const { codeAddress, codeByteCount } = latch;
		return codeByteCount !== 0 && ((codeAddress | codeByteCount) & (INSTRUCTION_BYTES - 1)) === 0
			&& this.memory.isRamRange(codeAddress, codeByteCount);
	}

	/** @internal */ public readFunctionRecordOnBus(ambientExecutionImage: Blua32ExecutionImage, address: number): boolean {
		const executionDomainId = this.executionAddressSpace.domainIdOf(address);
		const image = executionDomainId === null
			? ambientExecutionImage
			: this.executionImageForDomain(executionDomainId);
		return image !== null && this.readFunctionRecord(image, address);
	}

	public isCartridgeExecutionActive(): boolean {
		return this.activeExecutionDomainId >= 0;
	}

	public activeExecutionDomain(): ExecutionDomainId {
		return this.activeExecutionDomainId;
	}

	/** @internal */ public executeFunctionAddress(functionAddress: number): void {
		// The target image's static storage must be free of live heap pages before
		// its activation or startup can write there.
		const targetDomainId = this.executionAddressSpace.domainIdOf(functionAddress);
		const targetBoot = targetDomainId === null ? null : this.executionAddressSpace.resolveDomain(targetDomainId);
		const staticEnd = targetDomainId === null ? this.activeExecutionImage.staticEnd : targetBoot?.staticEnd;
		if (staticEnd !== undefined && !this.setProgramHeapFloor(staticEnd)) {
			this.hardHalt();
			return;
		}
		if (!this.readFunctionRecordOnBus(this.activeExecutionImage, functionAddress)
			|| (this.functionRecordLatch.flags & BLUA32_FUNCTION_PROGRAM_ENTRY) === 0) {
			this.hardHalt();
			return;
		}
		const image = this.functionRecordLatch.image;
		this.clearCallStack();
		this.latchActiveExecutionImage(image.executionDomainId, image);
		this.programExecutionDomainId = image.executionDomainId;
		const cartridgeEntry = image.executionDomainId >= 0;
		this.cop0Words[COP0_STATUS] = cartridgeEntry ? CPU_STATUS_CART_ENTRY : CPU_STATUS_SYSTEM_ENTRY;
		this.runSignals &= ~(RunSignal.MemoryBlocked | RunSignal.HardHalted | RunSignal.Yield | RunSignal.WaitingInterrupt);
		this.interruptEventPending = false;
		this.memoryWriteBlockedAddress = 0;
		this.pendingMemory.kind = PendingMemoryKind.None;
		this.pushLatchedEntry(0);
	}

	private setProgramHeapFloor(staticEnd: number): boolean {
		if (this.heapAllocator.setFloor(staticEnd)) {
			return true;
		}
		this.gc.collect();
		return this.heapAllocator.setFloor(staticEnd);
	}

	public beginCompletionCall(callee: Value, args: ReadonlyArray<Value> = EMPTY_CALL_ARGS): void {
		if (this.unpublishedRomMask !== 0) throw new Error('Installed ROM must be published before CPU execution.');
		const roots = this.acquireLocalRoots();
		this.localRoots.push(callee);
		for (const arg of args) this.localRoots.push(arg);
		try {
			this.gc.finishFinalMark();
			// Call injection takes over the physical instruction stream. The suspended
			// frame retains its PC; an unaccepted endpoint access must not follow it.
			this.abortStalledMemoryWrite();
			this.clearCompletionValues();
			this.completionThread = this.activeThread.address;
			// A host call runs the CPU: it ends a wait, as an exception entry does.
			this.runSignals &= ~(RunSignal.WaitingInterrupt | RunSignal.Yield);
			this.pushFrame(valueTag(callee), valuePayload(callee), args, FRAME_COMPLETION);
		} finally {
			this.releaseLocalRoots(roots);
		}
	}

	public requestYield(): void {
		this.runSignals |= RunSignal.Yield;
	}

	public setInstructionObserver(binding: InstructionObserverBinding | null): void {
		this.instructionObserver = binding;
		for (const image of this.executionImagesByDomain) if (image !== null) refreshAllCode(image);
	}

	public setExecutionHook(
		hook: ExecutionHook | null,
		domainMask: ExecutionDomainMask,
		preMaskableInterruptDomainMask: ExecutionDomainMask,
	): void {
		this.executionHook = hook;
		this.executionHookDomainMask = domainMask;
		this.preMaskableInterruptExecutionHookDomainMask = preMaskableInterruptDomainMask;
	}

	public haltUntilIrq(): void {
		if (this.interruptEventPending) {
			this.interruptEventPending = false;
			return;
		}
		this.runSignals = (this.runSignals & ~RunSignal.Yield) | RunSignal.WaitingInterrupt;
	}

	/** @internal */ public hardHalt(): void {
		this.runSignals = (this.runSignals & ~(RunSignal.Yield | RunSignal.WaitingInterrupt)) | RunSignal.HardHalted;
	}

	public clearHaltUntilIrq(): void {
		this.runSignals &= ~(RunSignal.WaitingInterrupt | RunSignal.Yield);
	}

	public isHaltedUntilIrq(): boolean {
		return (this.runSignals & RunSignal.WaitingInterrupt) !== 0;
	}

	public isMemoryWriteBlocked(): boolean {
		return (this.runSignals & RunSignal.MemoryBlocked) !== 0;
	}

	public stalledMemoryWriteAddress(): number {
		return this.memoryWriteBlockedAddress;
	}

	public resumeMemoryWrite(address: number): void {
		// A device-ready edge releases only the instruction stalled on that raw MMIO target.
		if ((this.runSignals & RunSignal.MemoryBlocked) !== 0 && this.memoryWriteBlockedAddress === address) {
			this.runSignals &= ~RunSignal.MemoryBlocked;
		}
	}

	public abortStalledMemoryWrite(): void {
		this.runSignals &= ~RunSignal.MemoryBlocked;
		this.pendingMemory.kind = PendingMemoryKind.None;
	}

	/** @internal */ public blockMappedWrite(frame: CallFrame, blockedAddress: number, kind: PendingMemoryKind,
		address: number, accessKind: MemoryAccessKind, registerIndex: number, wordCount: number): void {
		const operation = this.pendingMemory;
		operation.kind = kind;
		operation.instructionPc = this.currentInstructionPc;
		operation.nextPc = frame.pc;
		operation.address = address;
		operation.accessKind = accessKind;
		operation.registerIndex = registerIndex;
		operation.wordCount = wordCount;
		frame.pc = this.currentInstructionPc;
		this.runSignals = (this.runSignals & ~RunSignal.Yield) | RunSignal.MemoryBlocked;
		this.memoryWriteBlockedAddress = blockedAddress;
	}

	public isUserMode(): boolean {
		return (this.cop0Words[COP0_STATUS] & CPU_STATUS_USER_MODE_CURRENT) !== 0;
	}

	public requestNonMaskableInterrupt(): void {
		// NMI is an edge latch and can preempt the supervisor IRQ root reached
		// immediately before a system-request fence.
		this.runSignals |= RunSignal.NonMaskableInterrupt;
	}

	public cancelNonMaskableInterrupt(): void {
		this.runSignals &= ~RunSignal.NonMaskableInterrupt;
	}

	public canAcceptMaskableInterruptLine(): boolean {
		return (this.cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) !== 0
			&& this.irqController.hasAssertedMaskableInterruptLine();
	}

	public peekPendingInterrupt(): AcceptedInterruptKind {
		if ((this.runSignals & RunSignal.NonMaskableInterrupt) !== 0) {
			return AcceptedInterruptKind.NonMaskable;
		}
		if (this.canAcceptMaskableInterruptLine()) {
			return AcceptedInterruptKind.Maskable;
		}
		return AcceptedInterruptKind.None;
	}

	public enterPendingInterrupt(): boolean {
		if (this.pendingMemory.kind !== PendingMemoryKind.None) return false;
		if ((this.runSignals & RunSignal.NonMaskableInterrupt) !== 0) {
			this.runSignals &= ~RunSignal.NonMaskableInterrupt;
			const hadHaltLatch = (this.runSignals & RunSignal.WaitingInterrupt) !== 0;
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
			const hadHaltLatch = (this.runSignals & RunSignal.WaitingInterrupt) !== 0;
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

	/** @internal */ public enterSynchronousException(interruptedFrame: CallFrame, causeWord: number): CallFrame | null {
		interruptedFrame.pc = this.currentInstructionPc;
		return this.enterException(this.systemImage, this.systemExceptionFunctionAddress, causeWord, this.currentInstructionPc);
	}

	/** @internal */ public enterSynchronousAddressException(interruptedFrame: CallFrame, causeWord: number, address: number): void {
		this.cop0Words[COP0_BAD_ADDRESS] = address >>> 0;
		this.enterSynchronousException(interruptedFrame, causeWord);
	}

	/** @internal */ public enterInstructionFetchException(interruptedFrame: CallFrame, causeWord: number, pc: number): void {
		this.cop0Words[COP0_BAD_ADDRESS] = pc;
		this.instructionBudgetRemaining -= 1;
		interruptedFrame.pc = pc;
		this.enterException(this.systemImage, this.systemExceptionFunctionAddress, causeWord, pc);
	}

	/** @internal */ public enterLuaFaultException(reason: number, error: Value): void {
		this.cop0Words[COP0_LUA_FAULT_REASON] = reason;
		const frame = this.enterSynchronousException(this.activeThread.currentFrame!, CPU_CAUSE_CODE_TRAP);
		if (frame !== null) frame.registers.set(0, error);
	}

	/** @internal */ public returnFromException(frame: CallFrame): void {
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
		if (!this.readFunctionRecordOnBus(vectorImage, functionAddress)) {
			this.hardHalt();
			return null;
		}
		try {
			return this.pushLatchedEntry(causeWord === CPU_CAUSE_NMI ? FRAME_EXCEPTION | FRAME_NMI : FRAME_EXCEPTION);
		} catch (error) {
			if (error !== LUA_OUT_OF_MEMORY_SIGNAL) throw error;
			this.hardHalt();
			return null;
		}
	}

	private clearHaltAfterAcceptedInterrupt(): void {
		this.runSignals &= ~(RunSignal.WaitingInterrupt | RunSignal.Yield);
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
	public run(instructionBudget: number, singleStep = false): RunResult {
		if (this.unpublishedRomMask !== 0) throw new Error('Installed ROM must be published before CPU execution.');
		this.grantActive = true;
		try {
			return runLoop(this, instructionBudget, singleStep);
		} finally {
			this.grantActive = false;
		}
	}

	/** Discard every frame above the one with this base (0: every frame), and the protected
	 * records they issued. */
	/** @internal */ public unwindToBase(base: number): void {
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
				const tag = survivor.functionTag, word = survivor.functionWord;
				thread.pc = this.frameResumePc(link, tag, word);
				let extent = this.functionValueRegisterCapacity(tag, word);
				if ((link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED) extent = Math.max(extent, survivor.end - survivor.base);
				thread.bindHandover(survivor.base, extent, this.executionImagesByDomain[Closure.functionDomain(this.memory, tag, word) + 1]!);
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

	public completionCallPending(): boolean {
		return this.indexedFrame.hasFrameKind(this.completionThread, FRAME_COMPLETION);
	}

	public readFrameReturnsToCompletionLatch(frameIndex: number): boolean {
		return (this.readThreadFrameFlags(this.activeThread.address, frameIndex) & FRAME_COMPLETION) !== 0;
	}

	public readCompletionValues(target: Value[]): void {
		this.completionValueSlots.copyTo(target, this.completionValueCount);
	}

	public isExceptionFrame(frameIndex: number): boolean {
		return (this.readThreadFrameFlags(this.activeThread.address, frameIndex) & FRAME_EXCEPTION) !== 0;
	}

	/** Frame depth reached after all currently active exception roots return. */
	public readExceptionReturnFrameDepth(): number {
		// Count only the frames below the lowest exception root.
		let root = -1;
		for (const frame = this.indexedFrame.toRunning(this.activeThread.address); frame.base !== 0; frame.toCaller()) {
			if (frame.flags & FRAME_EXCEPTION) root = 0;
			else if (root >= 0) ++root;
		}
		return root;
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
		const frame = this.threadFrame(this.activeThread.address, frameIndex);
		return Closure.functionCaptureCount(this.memory, frame.functionTag, frame.functionWord);
	}

	public readFrameUpvalue(frameIndex: number, upvalueIndex: number): Value {
		return Upvalue.load(this.memory, Closure.captureAddress(this.memory, this.threadFrame(this.activeThread.address, frameIndex).functionWord, upvalueIndex));
	}

	/** Read a retained closure without calling it or requiring an active frame. */
	public readClosureUpvalue(closure: Value, index: number): Value {
		return Upvalue.load(this.memory, Closure.captureAddress(this.memory, valuePayload(closure), index));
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

	public setGlobalByKey(
		key: StringId, value: Value,
	): void {
		const slot = this.globalBank.registerName(key, value);
		this.globalBank.writeSlot(slot, value);
	}

	/** Unlike a host binding, a guest assignment must respect the declaring image. */
	public setGuestGlobal(key: StringId, value: Value): void {
		const slot = this.globalBank.find(key);
		if (slot === undefined) this.setGlobalByKey(key, value);
		else {
			if (this.isConstGlobalSlot(slot)) throw new LuaExecutionError(LUA_FAULT_REASON_ASSIGN_CONST);
			this.globalBank.writeSlot(slot, value);
		}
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

	/** @internal */ public codeForFunction(tag: number, word: number): PreparedCode {
		if (tag === ValueTag.RomFunction) return romCode(this.executionImageForDomain(Closure.romFunctionDomain(word))!, word);
		const page = this.closurePages[(word - RAM_BASE) >>> MAPPED_PAGE_BYTE_SHIFT];
		const code = page && page.pcs[(word & MAPPED_PAGE_BYTE_MASK) >>> GC_RECORD_SHIFT];
		return code || this.bindClosure(word);
	}

	// lj_func.c func_newL: LFUNC->pc points at bc[0]. Materialize on first
	// entry so a load() pool fault belongs to the invoking CALL.
	// Copyright (C) 2005-2026 Mike Pall. See third_party/luajit/COPYRIGHT.
	private bindClosure(word: number): PreparedCode {
		const image = this.executionImageForDomain(Closure.domain(this.memory, word))!;
		const record = Closure.prototypeAddress(this.memory, word);
		let code: PreparedCode;
		if ((record - RAM_BASE >>> 0) < MAIN_RAM_SIZE) {
			Closure.readLatchedEntry(this.memory, word, this.latchedCallEntry);
			code = ramCode(this.gc, image, record, this.latchedCallEntry, this.latchedCallEntry.poolCell);
			++code.closureCount;
		} else {
			code = romCode(image, record);
		}
		const index = (word - RAM_BASE) >>> MAPPED_PAGE_BYTE_SHIFT;
		const page = this.closurePages[index] ??= { pcs: new Array(MAPPED_PAGE_BYTE_SIZE >>> GC_RECORD_SHIFT).fill(null), live: 0 };
		page.pcs[(word & MAPPED_PAGE_BYTE_MASK) >>> GC_RECORD_SHIFT] = code;
		++page.live;
		return code;
	}

	/** `tag` is ValueTag.Closure or ValueTag.RomFunction, `word` its payload. */
	/** @internal */ public pushFrame(
		tag: number, word: number, args: CallFrame | ValueSlots | ReadonlyArray<Value>,
		kind: number, argBase = 0, supplied = 0, receiverBase = 0, receiverWord = 0, protection?: Value, tail = false,
	): CallFrame {
		const code = this.codeForFunction(tag, word);
		const image = this.executionImageForDomain(code.executionDomainId)!;
		const { firstPc: codeAddress, numParams, words } = code;
		const capacity = instructionA(words[0]);
		const thread = this.activeThread;
		const fromFrame = args instanceof CallFrame;
		const fromSlots = fromFrame || args instanceof ValueSlots;
		const shared = fromFrame && args.thread === thread;
		let first = fromFrame ? args.stackBase + argBase : argBase;
		const count = fromSlots ? supplied : args.length;
		// The link is the running frame's published resume position inside its function. Read the
		// caller now: the new activation rebinds the running view in place.
		const caller = thread.currentFrame, callerBase = caller === null ? 0 : caller.stackBase;
		const pc = tail || caller === null ? 0 : caller.pc;
		const firstPc = tail || caller === null ? 0 : (caller.code ?? this.codeForFrame(caller)).firstPc;
		// Every activation has a frame slot directly below its window: the callee
		// register of a CALL, or one reserved at the old top when the arguments
		// are detached or come from another thread. A variadic activation puts a
		// second slot after the supplied arguments and its window above that
		// (LuaJIT BC_IFUNCV, vm_arm.dasc).
		const argumentBase = tail ? caller!.stackBase - caller!.varargDistance : shared ? first : thread.stackTop + 1 + FRAME_DETACHED_SLOTS;
		const vararg = instructionOp(words[0]) === DispatchOp.IFUNCV;
		const extras = vararg ? Math.max(count - numParams, 0) : 0;
		const stackBase = vararg ? argumentBase + count + 1 : argumentBase;
		// A capture still open on a frame slot could store to it, so such a CALL
		// is refused (C++ Thread::capturesFrameSlot).
		if (shared && (this.gc.threads.capturesFrameSlot(thread.address, argumentBase, stackBase - 1)
			|| (protection !== undefined && this.gc.threads.hasOpenCapture(thread.address, argumentBase - 1 - FRAME_SLOT_PROTECTED))))
			throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const frame = thread.acquireFrame();
		if (stackBase + capacity > MAX_THREAD_VALUE_SLOTS) throw LUA_OUT_OF_MEMORY_SIGNAL;
		thread.reserveFrame(stackBase + capacity, valueFromTag(tag, word));
		if (tail) {
			frame.replaceTailFrame(argumentBase, first, count, word);
			first = argumentBase;
		}
		frame.executionImage = image;
		frame.code = code;
		const varargBase = argumentBase + numParams;
		frame.bindWindow(stackBase, capacity);
		const copied = Math.min(numParams, count);
		if (fromSlots) {
			const slots = fromFrame ? args.thread.stackRegisters : args;
			if (!shared || vararg) slots.copyRangeTo(frame.registers, 0, first, copied, numParams - copied);
			else frame.registers.clear(numParams - copied, copied);
			if (!shared && extras !== 0) slots.copyRangeTo(thread.stackRegisters, varargBase, first + numParams, extras);
		} else {
			for (let i = 0; i < copied; ++i) frame.registers.set(i, args[i]);
			frame.registers.clear(numParams - copied, copied);
			for (let i = 0; i < extras; ++i) thread.stackRegisters.set(varargBase + i, args[numParams + i]);
		}
		if (vararg) thread.stackRegisters.clear(copied, argumentBase);
		// The link belongs to the slot below the arguments; a variadic window has a second
		// slot directly below it with the distance down to that one (LuaJIT BC_IFUNCV).
		if (shared && !tail) {
			if (protection !== undefined) thread.stackRegisters.set(argumentBase - 1 - FRAME_SLOT_PROTECTED, protection);
			const link = frameCallLink(pc, firstPc, argBase - 1, protection === undefined ? 0 : FRAME_TYPE_PROTECTED);
			thread.stackRegisters.setEncoded(argumentBase - 1, link, word);
		} else if (!shared) {
			// A detached activation: its receiver and the MULTRES it interrupts lie below its
			// frame slot, its kind in the link (C++ writeFrameControl).
			const slots = thread.stackRegisters, slot = argumentBase - 1;
			slots.setInteger(slot - FRAME_SLOT_CALLER_BASE, callerBase);
			slots.setInteger(slot - FRAME_SLOT_RECEIVER_BASE, receiverBase);
			slots.setInteger(slot - FRAME_SLOT_RECEIVER_WORD, receiverWord & ~CALL_RESULT_IMPLICIT);
			slots.setInteger(slot - FRAME_SLOT_ENTRY_MULTRES, thread.multres);
			slots.setEncoded(slot, frameDetachedWord((receiverWord & CALL_RESULT_IMPLICIT) !== 0 ? kind | FRAME_IMPLICIT_RESULT : kind, (pc - firstPc) / INSTRUCTION_BYTES), word);
		}
		if (vararg) thread.stackRegisters.setEncoded(stackBase - 1, frameVarargWord(stackBase - argumentBase), word);
		thread.pc = codeAddress;
		thread.enterFrame(frame);
		if (image !== this.activeExecutionImage) this.latchActiveExecutionImage(image.executionDomainId, image);
		return frame;
	}

	/** A closure record of `count` captures, still unbound; a RAM record's entry is latched in it. */
	private allocateClosure(record: Readonly<Blua32FunctionRecordLatch>, count: number): number {
		const latched = !record.romBacked, bytes = Closure.closureRecordBytes(count, latched);
		if (bytes > MAIN_RAM_SIZE) throw LUA_OUT_OF_MEMORY_SIGNAL;
		const closure = this.luaHeap.allocateRecord(bytes, true, 0, 0);
		Closure.initializeRecord(this.memory, closure, record, this.gc.white(), count, latched);
		this.gc.publishObject(closure);
		return closure;
	}

	/** @internal */ public createClosure(frame: CallFrame): number {
		const record = this.functionRecordLatch, count = record.recordUpvalueCount;
		const view = this.executionReadView;
		if (count && !this.memory.bindMappedReadView(record.upvalueTableAddress, count * BLUA32_UPVALUE_RECORD_SIZE, view)) {
			this.hardHalt(); return 0;
		}
		const { bytes: descriptors, byteOffset } = view;
		const closure = this.allocateClosure(record, count);
		if (count !== 0) {
			const parent = frame.functionWord, inherited = frame.captureCount;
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

	/** @internal */ public writeReturnValues(frame: CallFrame, base: number, count: number, source: ValueSlots | StringRange, sourceBase: number, sourceCount: number, root?: Value): void {
		if (base >= CONCAT_RESULT_BASE) {
			finishOperatorResult(this, frame, base, count, sourceCount ? source.get(sourceBase) : valueNil());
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

	/** @internal */ public ensureRegisterCapacity(frame: CallFrame, index: number, root?: Value): ValueSlots {
		const registers = frame.registers;
		if (index >= registers.capacity()) {
			const capacity = frame.thread.reserveRegisterWindow(frame.stackBase, index + 1,
				root === undefined ? valueFromTag(frame.functionTag, frame.functionWord) : root);
			frame.growRegisterWindow(capacity);
		}
		return registers;
	}

	public createThread(entry: Value): number {
		const address = this.luaHeap.allocateThreadRecord(entry);
		if (this.localRootScopeDepth > 0) this.localRoots.push(valueThread(address));
		return address;
	}

	/** @internal */ public coroutineYieldable(address: number): boolean {
		if (address === this.rootThread.address) return false;
		if (this.indexedFrame.hasFrameKind(address, FRAME_COMPLETION | FRAME_EXCEPTION)) return false;
		const depth = this.memory.readRamRecordWord(address + ThreadField.ProtectedDepth) & THREAD_CONTROL_COUNT_MASK;
		const protectedBase = this.memory.readRamRecordWord(address + ThreadField.ProtectedBlock) & RAM_RECORD_WORD_MASK;
		for (let index = 0; index < depth; ++index) {
			const kind = this.memory.readRamRecordWord(protectedBase + index * PROTECTED_CALL_BYTES + ProtectedField.Flags) & PROTECTED_CALL_KIND_MASK;
			if (kind === ProtectedCallKind.XPCallHandler || kind === ProtectedCallKind.CloseThread) return false;
		}
		return true;
	}

	/** @internal */ public returnToResumer(source: ValueSlots | null, sourceBase: number, sourceCount: number): void {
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
			if (returnCount & COROUTINE_WRAP) {
				thread.resumer = 0;
				if (source === null) {
					if (thread.status !== ThreadStatus.Failed) throw new LuaThrownValueError(thread.error);
					const fn = this.systemGlobalBank.slots.get(FF_COROUTINE_WRAP_ERR);
					const args = this.acquireRegisterBuiltinArgs();
					try {
						args.bindDetached(valueThread(thread.address));
						this.pushFrame(valueTag(fn), valuePayload(fn), args.registers, 0, 0, 1, 0, DISCARD_CALL_RESULT);
					} finally { this.releaseRegisterBuiltinArgs(args); }
				} else {
					this.writeReturnValues(caller, callBase, returnCount & ~COROUTINE_WRAP, source, sourceBase, sourceCount);
				}
				return;
			}
			if (returnCount === CALL_RESULT_IMPLICIT) {
				// vm_returnp follows coroutine_resume_wrap. The result of resume
				// starts with its own status, even on a failed coroutine.
				thread.resumer = 0;
				if (source !== null) this.finishProtectedCall(callBase, source, sourceBase, sourceCount, false, undefined, true);
				else {
					const args = this.acquireRegisterBuiltinArgs();
					try {
						args.bindDetached(thread.error);
						this.finishProtectedCall(callBase, args.registers, 0, 1, false, undefined, false);
					} finally { this.releaseRegisterBuiltinArgs(args); }
				}
				return;
			}
			const count = selectedCallResultCount(returnCount, sourceCount + 1);
			if (callBase >= CONCAT_RESULT_BASE) finishOperatorResult(this, caller, callBase, returnCount, valueBool(source !== null));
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
		const closing = id === BuiltinFunctionId.CoroutineClose;
		const selfClose = closing && argCount === 0;
		const targetAddress = selfClose ? thread.address : argCount && source.getTag(argumentBase) === ValueTag.Thread
			? source.getThread(argumentBase, this.gc) : 0;
		if (!targetAddress) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		if (closing && targetAddress === thread.address) {
			if (thread === this.rootThread || this.indexedFrame.hasFrameKind(thread.address, FRAME_EXCEPTION))
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			unwindLuaScopes(this, -1, valueNil());
			return;
		}
		const status = this.readThreadStatus(targetAddress);
		if (closing && status === ThreadStatus.Normal) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const exceptionActive = !closing && this.indexedFrame.hasFrameKind(thread.address, FRAME_EXCEPTION);
		if (!closing && (exceptionActive || (status !== ThreadStatus.New && status !== ThreadStatus.Suspended))) {
			const message = valueString(machineString(exceptionActive ? MachineString.ResumeAcrossException : MachineString.ResumeNonSuspended));
			if (id === BuiltinFunctionId.CoroutineWrapAux) throw new LuaThrownValueError(message);
			const results = this.acquireBuiltinResults();
			try {
				results.push(valueBool(false));
				results.push(message);
				if (returnCount === CALL_RESULT_IMPLICIT) this.finishProtectedCall(callBase, results.slots, 0, results.length, true);
				else this.writeReturnValues(caller, callBase, returnCount, results.slots, 0, results.length);
			} finally { this.releaseBuiltinResults(results); }
			return;
		}
		const target = this.bindThread(targetAddress);
		if (id === BuiltinFunctionId.CoroutineWrapAux) returnCount |= COROUTINE_WRAP;
		thread.setReturnWindow(callBase, returnCount);
		thread.status = ThreadStatus.Normal;
		target.resumer = thread.address;
		target.status = ThreadStatus.Running;
		this.activeThread = target;
		if (closing) {
			this.resumeFrameBank();
			unwindLuaScopes(this, -1, target.error);
			return;
		}
		if (status === ThreadStatus.New) {
			const entry = target.entry;
			// vm_resume -> vm_call_dispatch. A builtin has no guest PC.
			// Its shared ROM entry takes the callable in place of the thread.
			if (valueTag(entry) === ValueTag.BuiltinFunction) {
				const fn = this.systemGlobalBank.slots.get(FF_COROUTINE_ENTRY);
				const frame = this.pushFrame(valueTag(fn), valuePayload(fn), detached ?? caller, 0, argumentBase, argCount);
				frame.registers.set(0, entry);
			} else {
				this.pushFrame(valueTag(entry), valuePayload(entry), detached ?? caller, 0, argumentBase + 1, argCount - 1);
			}
			target.entry = valueNil();
		} else {
			this.resumeFrameBank();
			const frame = target.currentFrame!;
			const wanted = target.returnCount;
			if (wanted === CALL_RESULT_IMPLICIT) this.finishProtectedCall(target.callBase, source, argumentBase + 1, argCount - 1);
			else this.writeReturnValues(frame, target.callBase, wanted, source, argumentBase + 1, argCount - 1);
		}
	}

	/** @internal */ public returnThreadError(error: Value): boolean {
		const thread = this.activeThread;
		if (thread.resumer === 0) return false;
		if (this.indexedFrame.hasFrameKind(thread.address, FRAME_EXCEPTION | FRAME_COMPLETION)) return false;
		thread.status = ThreadStatus.Failed;
		thread.error = error;
		this.returnToResumer(null, 0, 1);
		return true;
	}

	/** @internal */ public runBuiltinFunction(id: BuiltinFunctionId, frame: CallFrame, callBase: number, returnCount: number, argCount: number,
		detached?: ValueSlots, argumentBase = callBase + 1): boolean {
		this.charge(BUILTIN_CYCLES[id]);
		if (protectedBuiltin(id)) {
			this.startProtectedCall(id, frame, callBase, returnCount, argumentBase, argCount, detached);
			return this.returnedConcatBase !== 0;
		}
		if (coroutineTransfer(id)) {
			this.runCoroutineTransfer(id, frame, callBase, returnCount, argumentBase, argCount, detached);
			return this.returnedConcatBase !== 0;
		}
		if (id === BuiltinFunctionId.StringByte) {
			const range = this.stringRange;
			range.select(detached ?? frame.thread.stackRegisters, detached ? argumentBase : frame.stackBase + argumentBase,
				argCount, true, selectedCallResultCount(returnCount, -1) === 0);
			if (returnCount === CALL_RESULT_IMPLICIT) {
				this.finishProtectedCall(callBase, range, 0, range.count, true, valueString(range.id));
				return this.returnedConcatBase !== 0;
			}
			this.writeReturnValues(frame, callBase, returnCount, range, 0, range.count, valueString(range.id));
			return (callBase & CONCAT_RESULT_BASE) !== 0;
		}
		const builtinArgs = this.acquireRegisterBuiltinArgs();
		const results = this.acquireBuiltinResults();
		try {
			const registers = frame.registers;
			builtinArgs.bind(detached ?? registers, argumentBase, argCount);
			// Fixed tuples may exceed the incoming callable + arguments.
			const extent = selectedCallResultCount(returnCount, id === BuiltinFunctionId.FrameHeader ? BuiltinResults.frameHeaderCount
				: id === BuiltinFunctionId.CoroutineRunning ? 2 : id === BuiltinFunctionId.Pairs ? 4
				: id === BuiltinFunctionId.IPairs ? 3 : argCount + 1);
			const direct = !detached && returnCount !== CALL_RESULT_IMPLICIT && callBase + extent <= registers.capacity();
			if (direct) results.bind(registers, callBase, extent);
			const forwarded = callBuiltinFunction(this, id, builtinArgs, results);
			if (forwarded === FFH_TAILCALL) {
				const fn = this.systemGlobalBank.slots.get(id - BuiltinFunctionId.Min);
				if (returnCount === CALL_RESULT_IMPLICIT) this.invokeProtectedTarget(callBase, fn, argumentBase, argCount, detached);
				else this.pushFrame(valueTag(fn), valuePayload(fn), detached ?? frame, 0, argumentBase, argCount, callBase, returnCount);
				return false;
			}
			if (direct && !forwarded) {
				if (!returnCount) frame.top = callBase + results.length;
				else if (extent > results.length) registers.clear(extent - results.length, callBase + results.length);
			} else {
				const source = forwarded ? detached ?? frame.thread.stackRegisters : results.slots;
				const base = forwarded ? (detached ? argumentBase : frame.stackBase + argumentBase) + argCount - forwarded : 0;
				const count = forwarded || results.length;
				if (returnCount === CALL_RESULT_IMPLICIT) {
					this.finishProtectedCall(callBase, source, base, count, true);
					return this.returnedConcatBase !== 0;
				}
				this.writeReturnValues(frame, callBase, returnCount, source, base, count);
			}
			return (callBase & CONCAT_RESULT_BASE) !== 0;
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
		detached?: ValueSlots,
	): void {
		let handler = valueNil();
		if (id === BuiltinFunctionId.XPCall) {
			if (argumentCount > 1) handler = (detached ?? caller.registers).get(argumentBase + 1);
			const handlerTag = valueTag(handler);
			if (!valueTagIsFunction(handlerTag)) {
				throw new LuaExecutionError(LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION);
			}
		}
		const kind = id === BuiltinFunctionId.PCall ? ProtectedCallKind.PCall : ProtectedCallKind.XPCallBody;
		let target = argumentCount > 0 ? (detached ?? caller.registers).get(argumentBase) : valueNil();
		const skip = id === BuiltinFunctionId.PCall ? 1 : 2;
		const base = argumentBase + skip;
		let count = Math.max(argumentCount - skip, 0);
		// ff_pcall / ff_xpcall. Only a fault without a link needs a catch record here.
		if (!detached && !(returnCount & CALL_RESULT_IMPLICIT)) {
			try {
				if (valueTag(target) === ValueTag.Table) {
					// ff_xpcall: root the handler below the __call window.
					const registers = caller.registers;
					if (id === BuiltinFunctionId.XPCall) {
						registers.set(base - 2, handler);
						registers.set(base - 1, target);
					}
					count = prepareTableCall(this, caller, base - 1, count + 1) - 1;
					target = registers.get(base - 1);
				}
				if (valueTagIsLuaFunction(valueTag(target))) {
					this.pushFrame(valueTag(target), valuePayload(target), caller, 0, base, count, 0, 0, handler);
					return;
				}
				if (valueTag(target) === ValueTag.BuiltinFunction) {
					const fn = valuePayload(target);
					if (!protectedBuiltin(fn) && !coroutineTransfer(fn)
						&& !(fn >= BuiltinFunctionId.Min && fn <= BuiltinFunctionId.ToString)) {
						// vm_returnp: adjust the tail, then prepend true.
						const tail = returnCount > 1 ? returnCount - 1 : returnCount;
						this.runBuiltinFunction(fn, caller, callBase + 1, tail, count, undefined, base);
						if (returnCount !== 1) caller.registers.setBoolean(callBase, true);
						return;
					}
				}
			} catch (error) {
				if (error === LUA_OUT_OF_MEMORY_SIGNAL || error instanceof LuaExecutionError || error instanceof LuaThrownValueError)
					this.activeThread.pushProtectedCall(kind, false, callBase, returnCount, handler);
				throw error;
			}
		}
		const nested = returnCount === CALL_RESULT_IMPLICIT;
		if (nested) {
			const word = this.activeThread.protectedWord(callBase, ProtectedField.Wanted);
			const flags = this.activeThread.protectedWord(callBase, ProtectedField.Flags);
			const implicit = (word & CALL_RESULT_IMPLICIT) !== 0 || (flags & PROTECTED_CALL_KIND_MASK) === ProtectedCallKind.XPCallHandler;
			if (!implicit) callBase = this.activeThread.protectedWord(callBase, ProtectedField.Base) | 0;
			returnCount = implicit ? DISCARD_CALL_RESULT : 0;
		}
		const continuation = this.activeThread.pushProtectedCall(kind, nested, callBase, returnCount, handler);
		this.invokeProtectedTarget(continuation, target, base, count, detached);
	}

	/** @internal */ public invokeProtectedTarget(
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
			case ValueTag.Closure: case ValueTag.RomFunction: {
				if (detached) this.pushFrame(valueTag(target), valuePayload(target), detached, FRAME_PROTECTED, argumentBase, argumentCount, continuationIndex);
				else this.pushFrame(valueTag(target), valuePayload(target), caller, 0, argumentBase, argumentCount, 0, 0, valueInteger(continuationIndex));
				return;
			}
			case ValueTag.BuiltinFunction:
				this.runBuiltinFunction(valuePayload(target), caller, continuationIndex, CALL_RESULT_IMPLICIT, argumentCount, detached, argumentBase);
				return;
			case ValueTag.Table:
				invokeCallableTable(this, caller, 0, 0, target, argumentBase, argumentCount, continuationIndex, detached);
				return;
			default:
				throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
		}
	}

	/** @internal */ public finishProtectedCall(continuationIndex: number, source: ValueSlots | StringRange, sourceBase: number, sourceCount: number,
		inIssuer = false, root?: Value, resumeStatus?: boolean): void {
		const kind = this.activeThread.protectedWord(continuationIndex, ProtectedField.Flags) & PROTECTED_CALL_KIND_MASK;
		if (kind >= ProtectedCallKind.XPCallHandler) {
			if (inIssuer && kind !== ProtectedCallKind.XPCallHandler) { this.activeThread.protectedDepth = continuationIndex; return; }
			const first = resumeStatus !== undefined ? valueBool(resumeStatus)
				: kind === ProtectedCallKind.XPCallHandler && sourceCount ? source.get(sourceBase) : valueNil();
			finishUnwindMethod(this, continuationIndex, kind, first);
			return;
		}
		if (this.finishImplicitProtectedHandler(continuationIndex, true, inIssuer)) return;
		const caller = this.protectedCaller(continuationIndex);
		const callBase = this.activeThread.protectedWord(continuationIndex, ProtectedField.Base) | 0;
		const returnCount = this.activeThread.protectedWord(continuationIndex, ProtectedField.Wanted) | 0;
		const resultCount = selectedCallResultCount(returnCount, sourceCount + (resumeStatus === undefined ? 1 : 2));
		if (callBase >= CONCAT_RESULT_BASE) {
			finishOperatorResult(this, caller, callBase, returnCount, valueBool(true));
			this.finishProtectedContinuation(continuationIndex, resultCount, inIssuer); return;
		}
		if (resultCount > 0) {
			const registers = this.ensureRegisterCapacity(caller, callBase + resultCount - 1, root);
			const placeStatus = resultCount > 1 && resumeStatus !== undefined;
			const prefix = placeStatus ? 2 : 1;
			const copiedCount = Math.min(sourceCount, resultCount - prefix);
			source.copyRangeTo(registers, callBase + prefix, sourceBase, copiedCount, resultCount - copiedCount - prefix);
			if (placeStatus) registers.setBoolean(callBase + 1, resumeStatus);
			registers.setBoolean(callBase, true);
		}
		caller.placeResultTop(callBase + resultCount, returnCount);
		this.finishProtectedContinuation(continuationIndex, resultCount, inIssuer);
	}

	/** @internal */ public finishProtectedCallWithError(
		continuationIndex: number,
		error: Value,
	): void {
		if (continuationIndex < 0) {
			const caller = this.activeThread.currentFrame!, code = this.codeForFrame(caller);
			const word = callReceiver(this, caller.executionImage, code, (caller.pc - code.firstPc) >>> 2);
			const args = this.acquireRegisterBuiltinArgs();
			try {
				args.bindDetached(valueBool(false), error);
				this.writeReturnValues(caller, instructionA(word), instructionC(word), args.registers, 0, 2, error);
			} finally { this.releaseRegisterBuiltinArgs(args); }
			return;
		}
		if (this.finishImplicitProtectedHandler(continuationIndex, false)) return;
		const caller = this.protectedCaller(continuationIndex);
		const callBase = this.activeThread.protectedWord(continuationIndex, ProtectedField.Base) | 0;
		const returnCount = this.activeThread.protectedWord(continuationIndex, ProtectedField.Wanted) | 0;
		const resultCount = selectedCallResultCount(returnCount, 2);
		this.activeThread.protectedDepth = continuationIndex;
		if (callBase >= CONCAT_RESULT_BASE) {
			finishOperatorResult(this, caller, callBase, returnCount, valueBool(false));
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

	/** @internal */ public finishImplicitProtectedHandler(continuationIndex: number, succeeded: boolean, inIssuer = false): boolean {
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

	/** Reusing storage relinquishes the previous state backed by that snapshot. */
	public requirePublishedState(): void {
		if (this.grantActive)
			throw new Error('CPU state is not published during an active execution grant.');
	}

	public captureRuntimeState(completionValues: Value[] = []): CpuRuntimeState {
		this.requirePublishedState();
		completionValues.length = this.completionValueCount;
		for (let i = 0; i < this.completionValueCount; ++i)
			completionValues[i] = this.completionValueSlots.get(i);
		let executionResidencyMask = 0;
		for (let index = 0; index < this.executionImagesByDomain.length; index += 1) {
			if (this.executionImagesByDomain[index] !== null) executionResidencyMask |= 1 << index;
		}
		return {
			activeExecutionDomainId: this.activeExecutionDomainId,
			programExecutionDomainId: this.programExecutionDomainId,
			systemGlobals: this.systemGlobalBank.captureState(),
			globals: this.globalBank.captureState(),
			executionResidencyMask,
			hardHalted: (this.runSignals & RunSignal.HardHalted) !== 0,
			rootThreadAddress: this.rootThread.address,
			activeThreadAddress: this.activeThread.address,
			completionThreadAddress: this.completionThread,
			completionValues,
			lastExecutionDomainId: this.lastExecutionDomainId,
			lastPc: this.lastPc,
			waitingForInterrupt: (this.runSignals & RunSignal.WaitingInterrupt) !== 0,
			interruptEventPending: this.interruptEventPending,
			memoryWriteBlocked: (this.runSignals & RunSignal.MemoryBlocked) !== 0,
			memoryWriteBlockedAddress: this.memoryWriteBlockedAddress,
			pendingMemory: { ...this.pendingMemory },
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
			nonMaskableInterruptPending: (this.runSignals & RunSignal.NonMaskableInterrupt) !== 0,
			yieldRequested: (this.runSignals & RunSignal.Yield) !== 0,
		};
	}

	public restoreRuntimeState(state: CpuRuntimeState): void {
		this.requirePublishedState();
		this.clearCompletionValues();
		this.gc.onRecordRetirement?.(null);
		for (const bank of this.threadBanks) {
			bank.bindAddress(0);
		}
		this.memory.clearMappedPageWriteWatches();
		this.closurePages.fill(null);
		this.executionImagesByDomain.fill(null);
		this.systemGlobalBank.bind(state.systemGlobals);
		this.globalBank.bind(state.globals);
		// The saved RAM holds the registered directories and bank names, in
		// image order.
		let globalNameBase = 0;
		for (let index = 0; index < this.executionImagesByDomain.length; index += 1) {
			if ((state.executionResidencyMask & (1 << index)) !== 0) {
				const boot = this.executionAddressSpace.resolveDomain((index - 1) as ExecutionDomainId)!;
				if (this.imageValidator.validate(boot, this.globalBank, this.systemGlobalBank, true) !== CARTRIDGE_FAULT_NONE) {
					throw new Error(this.imageValidator.fault.reason);
				}
				this.publishImage(boot, globalNameBase, this.globalBank.count, this.systemGlobalBank.count);
				globalNameBase += this.imageValidator.globalNameCount;
			}
		}
		this.systemImage = this.executionImagesByDomain[SYSTEM_EXECUTION_DOMAIN_ID + 1]!;
		const executionImage = this.executionImagesByDomain[state.activeExecutionDomainId + 1];
		this.latchActiveExecutionImage(state.activeExecutionDomainId, executionImage);

		this.rootThread.bindAddress(state.rootThreadAddress);
		this.bindPhysicalFrames(this.rootThread);
		this.activeThread = this.rootThread;
		this.activeThread = this.bindThread(state.activeThreadAddress);
		if (this.activeThread.currentFrame !== null) this.activeThread.currentFrame.executionImage = this.activeExecutionImage;
		this.completionThread = state.completionThreadAddress;
		this.runSignals = (state.hardHalted ? RunSignal.HardHalted : 0)
			| (state.waitingForInterrupt ? RunSignal.WaitingInterrupt : 0)
			| (state.memoryWriteBlocked ? RunSignal.MemoryBlocked : 0)
			| (state.nonMaskableInterruptPending ? RunSignal.NonMaskableInterrupt : 0)
			| (state.yieldRequested ? RunSignal.Yield : 0);
		if (state.completionValues.length > this.completionValueSlots.capacity()) {
			this.completionValueSlots.resizeCapacity(state.completionValues.length);
		}
		for (let index = 0; index < state.completionValues.length; ++index)
			this.completionValueSlots.set(index, state.completionValues[index]);
		this.completionValueCount = state.completionValues.length;
		this.programExecutionDomainId = state.programExecutionDomainId;
		this.lastExecutionDomainId = state.lastExecutionDomainId;
		this.lastPc = state.lastPc;
		this.interruptEventPending = state.interruptEventPending;
		this.memoryWriteBlockedAddress = state.memoryWriteBlockedAddress;
		Object.assign(this.pendingMemory, state.pendingMemory);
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
	}

	public collectTrackedHeapBytes(root0: Value = valueNil(), root1: Value = valueNil(), root2: Value = valueNil()): number {
		this.gc.collect(root0, root1, root2);
		return this.luaHeap.usedBytes();
	}

	public markScopedRoots(heap: GcHeap): void {
		for (let i = 0; i < this.builtinResultsScratchIndex; ++i) {
			this.builtinResultsScratch.peek(i).markDetached(heap);
		}
		for (const value of this.localRoots) heap.markValue(value);
	}

	public rootBankSlots(bank: GcRootBank): number {
		if (bank === GcRootBank.SystemGlobals) return this.systemGlobalBank.count;
		if (bank === GcRootBank.Globals) return this.globalBank.count;
		return this.completionValueCount;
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
		for (let slot = first; slot < end; ++slot) heap.markSlot(this.completionValueSlots, slot);
	}

	public markRootThreads(heap: GcHeap): void {
		heap.markThread(this.rootThread.address); heap.markThread(this.activeThread.address); heap.markThread(this.completionThread);
	}

}

// end normalized-body-acceptable
// end repeated-sequence-acceptable
