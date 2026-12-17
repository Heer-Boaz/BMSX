import { ScratchBuffer } from '../../common/scratchbuffer';
import { BuiltinFunctionId, BUILTIN_CYCLES, FF_COROUTINE_ENTRY, FF_COROUTINE_WRAP_ERR, LUA_BOOT_PRIMITIVES } from '../../spec/blua32/builtin';
import {
	COP0_BAD_ADDRESS, COP0_CAUSE, COP0_EPC, COP0_EXEC, COP0_LUA_FAULT_REASON, COP0_STATUS,
	CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE,
	CPU_CAUSE_CODE_TRAP, CPU_CAUSE_IRQ, CPU_CAUSE_NMI, CPU_STATUS_CART_ENTRY,
	CPU_STATUS_INTERRUPT_ENABLE_CURRENT, CPU_STATUS_MODE_STACK_MASK, CPU_STATUS_RFE_RESTORE_MASK,
	CPU_STATUS_SYSTEM_ENTRY, CPU_STATUS_USER_MODE_CURRENT, LUA_FAULT_REASON_CALL_NON_FUNCTION,
	LUA_FAULT_REASON_ASSIGN_CONST, LUA_FAULT_REASON_INVALID_ARGUMENT,
	LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION,
} from '../../spec/blua32/cop0';
import {
	CART_EXECUTION_DOMAIN_ID, EXECUTION_DOMAIN_COUNT, SYSTEM_EXECUTION_DOMAIN_ID,
	type ExecutionDomainId, type ExecutionDomainMask,
} from '../../spec/blua32/execution_domain';
import {
	BLUA32_PROTO_SIZE, BLUA32_PROTO_PROGRAM_ENTRY, BLUA32_UV_INDEX_MASK, BLUA32_UV_LOCAL, BLUA32_UV_IMMUTABLE, BLUA32_UV_SIZE,
	BLUA32_GLOBAL_CONST, BLUA32_GLOBAL_NAME_FLAGS_OFFSET, BLUA32_GLOBAL_NAME_RECORD_SIZE,
} from '../../spec/blua32/image_format';
import { INSTRUCTION_BYTES } from '../../spec/blua32/instruction_format';
import { MachineString, machineString } from '../../spec/blua32/machine_strings';
import { MemoryAccessKind } from '../../spec/blua32/memory_access_kind';
import { ValueTag, valuePayload, valueFromTag, valueTag, valueTagIsFunction, valueTagIsLuaFunction, type Value } from '../../spec/blua32/value';
import { CARTRIDGE_FAULT_NONE } from '../../spec/bmsx/cartridge';
import {
	MAIN_RAM_SIZE, RAM_BASE, RAM_RECORD_WORD_MASK,
} from '../../spec/bmsx/memory_map';
import type { IrqController } from '../devices/irq/controller';
import { ExecutionAddressSpace, type Blua32ExecutionBoot } from '../execution_address_space';
import type { Memory, MemoryByteView } from '../memory/memory';
import { BuiltinArgsView, BuiltinResults, FFH_TAILCALL } from './builtins/builtin_values';
import { callBuiltinFunction } from './builtins/primitives';
import { StringRange } from './builtins/string_library';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError, LuaThrownValueError } from './errors';
import {
	FRAME_DETACHED_SLOTS, FRAME_SPECIAL_RETURN, FRAME_TYPE_DETACHED, FRAME_TYPE_MASK, frameLinkFlags,
	FRAME_IMPLICIT_RESULT, FRAME_NMI, FRAME_SLOT_CONT, FRAME_CONT_CAT, FRAME_SLOT_ENTRY_MULTRES, frameLinkDelta, placementContinuation,
	frameDetachedWord, frameLinkIndex, frameLinkRegister, frameCallLink, FRAME_MARK, FRAME_DELTA,
	frameFunctionTag, stackSlotTag, FRAME_SLOT_PROTECTED, FRAME_TYPE_PROTECTED, FRAME_PROTECTED, frameVarargWord, PROTECTED_CALL_BYTES, FRAME_COMPLETION, FRAME_EXCEPTION,
	ProtectedCallKind, ProtectedField, PROTECTED_CALL_KIND_MASK, PROTECTED_CALL_PARENT, CONCAT_RESULT_BASE, RESULT_FIELD_MASK,
	CALL_RESULT_IMPLICIT, COROUTINE_WRAP, DISCARD_CALL_RESULT, selectedCallResultCount, CallFrame, callReceiverBase, callReceiverWord,
} from './frames/call_state';
import * as Closure from './frames/closure';
import { Thread, ThreadStatus } from './frames/thread';
import { FrameCursor, ThreadField, THREAD_CONTROL_COUNT_MASK, MAX_THREAD_VALUE_SLOTS } from './frames/thread_record';
import * as Upvalue from './frames/upvalue';
import { GlobalBank, type GlobalBankState } from './global_bank';
import { GcHeap, GcRootBank } from './heap/gc_heap';
import { HeapAllocator } from './heap/heap_allocator';
import { LuaHeap } from './heap/lua_heap';
import type { Blua32ExecutionImage } from './image/execution_image';
import { ExecutionImageValidator } from './image/image_validation';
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

export class CPU {
	/** Current run grant; consumed by the caller, not checkpoint state. */
	public instructionBudgetRemaining: number = 0;
	public lastPc: number = 0;
	public readonly rootThread: Thread;
	public activeThread: Thread;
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
	/** @internal */ public observing = false;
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

	private readonly executionImagesByDomain: Array<Blua32ExecutionImage | null> =
		new Array<Blua32ExecutionImage | null>(EXECUTION_DOMAIN_COUNT).fill(null);
	private systemImage!: Blua32ExecutionImage;
	private programExecutionDomainId: ExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	/** @internal */ public readonly executionReadView: MemoryByteView = {
		bytes: new Uint8Array(0),
		byteOffset: 0,
		byteLength: 0,
	};
	private readonly imageValidator: ExecutionImageValidator;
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
			this.activeThread.dropFrames();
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
		if (!this.setProgramHeapFloor(systemBoot.staticEnd)) { this.hardHalt(); return; }
		this.executionImagesByDomain.fill(null);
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
		this.pushFrame(ValueTag.RomFunction, systemBoot.startupFunctionAddress, EMPTY_CALL_ARGS, 0);
	}

	/**
	 * Publish the image the validator accepted, then register its String
	 * directory and append its names to the banks.
	 */
	private installImage(boot: Blua32ExecutionBoot): Blua32ExecutionImage {
		const validator = this.imageValidator;
		const image = this.publishImage(boot, this.globalBank.count);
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

	// Publishing copies and resolves nothing: code and constants are read in place.
	private publishImage(boot: Blua32ExecutionBoot, globalNameBase: number): Blua32ExecutionImage {
		const validator = this.imageValidator;
		const image: Blua32ExecutionImage = {
			executionDomainId: boot.executionDomainId,
			irqFunctionAddress: boot.irqFunctionAddress,
			staticEnd: boot.staticEnd,
			globalNames: validator.romWords(validator.globalNameTableAddress, GLOBAL_NAME_RECORD_WORDS * validator.globalNameCount),
			globalNameBase,
		};
		this.executionImagesByDomain[boot.executionDomainId + 1] = image;
		if (boot.executionDomainId === SYSTEM_EXECUTION_DOMAIN_ID) {
			this.gc.tables.rom.stringIndex = validator.stringIndexAddress;
			validator.systemTextAddress = validator.textAddress;
			validator.systemTextByteCount = validator.textByteCount;
			validator.systemTableAddresses = validator.tableAddresses;
		}
		return image;
	}

	/** @internal */ public executionImageForDomain(executionDomainId: ExecutionDomainId): Blua32ExecutionImage | null {
		return this.executionImagesByDomain[executionDomainId + 1];
	}

	public isExecutionDomainResident(executionDomainId: ExecutionDomainId): boolean {
		return this.executionImagesByDomain[executionDomainId + 1] !== null;
	}

	/** A borrowed execution/inspection bank; never retain it across a thread switch. */
	public bindThread(address: number): Thread {
		for (const bank of this.threadBanks) if (bank.address === address) return bank;
		const bank = this.threadBanks[1] !== this.activeThread ? this.threadBanks[1] : this.threadBanks[2];
		bank.bindAddress(address);
		bank.bindFrameViews();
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
			const link = frame.linkWord, cont = frame.contWord;
			frame.toCaller();
			pc = this.frameResumePc(link, cont, frame.functionTag, frame.functionWord);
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
		return Closure.functionPc(this.memory, frame.functionTag, frame.functionWord);
	}
	/** The position the frame below resumes at, from the link of the frame above it and the header
	 * of the slot below that link (LuaJIT frame_pc, frame_contpc). */
	private frameResumePc(link: number, cont: number, tag: number, word: number): number {
		if (!(link & FRAME_DELTA)) return link & ~FRAME_MARK;
		if ((link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED) return (cont & ~FRAME_MARK) >>> 0;
		const first = Closure.functionPc(this.memory, tag, word);
		return (first + frameLinkIndex(link, first) * INSTRUCTION_BYTES) >>> 0;
	}
	/** The registers a function runs in: its prototype's framesize. */
	public functionValueRegisterCapacity(tag: number, word: number): number {
		return Closure.protoFrameSize(this.memory.guestBytes, Closure.functionPc(this.memory, tag, word));
	}
	/** A frame's position. The running frame publishes it in its thread; a suspended frame resumes
	 * at the link of the activation above it (LuaJIT reads a
	 * caller's PC from the callee's frame slot, lj_frame.h frame_pc). */
	public readThreadFramePc(address: number, index: number): number {
		const depth = this.readThreadFrameDepth(address);
		if (index + 1 === depth) return this.memory.readRamRecordWord(address + ThreadField.Pc);
		const frame = this.indexedFrame.toFrame(address, index + 1, depth), link = frame.linkWord, cont = frame.contWord;
		frame.toCaller();
		return this.frameResumePc(link, cont, frame.functionTag, frame.functionWord);
	}
	/** A leaving frame first hands the thread's position back to its caller, from its link, before
	 * any result is placed (LuaJIT's BC_RET loads PC from the frame slot before it copies
	 * results): an ordinary CALL's first result lands on the frame slot itself, and a predicate
	 * result skips an instruction of the caller.
	 * The caller's registers are set here as well, because no control word stores them. LuaJIT's
	 * caller resumes with base + framesize (curr_topL, lj_obj.h): open values above that were
	 * consumed by the CALL. A detached activation interrupted its caller at any instruction,
	 * possibly between an open producer and its consumer, so it was placed above the caller's
	 * whole extent and hands exactly that back. Before FUNCF/FUNCV this is just NARGS,
	 * which can be smaller than framesize (C++ CPU::publishCaller). */
	/** @internal */ public publishCaller(frame: CallFrame): CallFrame | null {
		const thread = frame.thread;
		// The caller's base, as FrameCursor.toCaller reads it (LuaJIT frame_prevl and frame_prevd,
		// lj_frame.h).
		const slots = thread.stackRegisters, linkIndex = frame.stackBase - 1 - frame.varargDistance, link = slots.getTag(linkIndex);
		const detached = (link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED;
		const delta = detached ? frameLinkDelta(link) : frameLinkRegister(this.memory, link);
		const base = detached && delta === 0 ? 0 : linkIndex - delta;
		// A thread's first frame: nothing to hand over to.
		if (base === 0) { thread.releaseHandover(); return null; }
		const word = slots.getPayload(base - 1), tag = frameFunctionTag(word);
		thread.pc = this.frameResumePc(link, slots.getTag(linkIndex - FRAME_SLOT_CONT), tag, word);
		// A detached frame starts at the caller's top, a __concat frame on its operands.
		const extent = detached && !this.frameIsConcat(slots, linkIndex, link)
			? linkIndex - FRAME_DETACHED_SLOTS - base : this.functionValueRegisterCapacity(tag, word);
		return thread.bindHandover(base, extent);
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
		return Closure.pcDomain(Closure.functionPc(this.memory, frame.functionTag, frame.functionWord));
	}

	public isCartridgeExecutionActive(): boolean {
		return this.activeExecutionDomain() >= 0;
	}

	/** The domain of the running frame's published position. */
	public activeExecutionDomain(): ExecutionDomainId {
		return this.activeThread.currentFrame === null ? SYSTEM_EXECUTION_DOMAIN_ID : Closure.pcDomain(this.activeThread.pc);
	}

	/** cop0.exec: start the program entry at `pc`, a prototype of a published ROM image. */
	/** @internal */ public executeFunctionAddress(pc: number): void {
		// The target image's static storage must be free of live heap pages before
		// its activation or startup can write there.
		const domain = this.executionAddressSpace.domainIdOf(pc);
		const image = domain === null ? null : this.executionImageForDomain(domain);
		if (image === null || !this.setProgramHeapFloor(image.staticEnd)
			|| (Closure.protoFlags(this.memory.guestBytes, pc) & BLUA32_PROTO_PROGRAM_ENTRY) === 0) {
			this.hardHalt();
			return;
		}
		this.clearCallStack();
		this.programExecutionDomainId = image.executionDomainId;
		this.cop0Words[COP0_STATUS] = image.executionDomainId >= 0 ? CPU_STATUS_CART_ENTRY : CPU_STATUS_SYSTEM_ENTRY;
		this.runSignals &= ~(RunSignal.MemoryBlocked | RunSignal.HardHalted | RunSignal.Yield | RunSignal.WaitingInterrupt);
		this.interruptEventPending = false;
		this.memoryWriteBlockedAddress = 0;
		this.pendingMemory.kind = PendingMemoryKind.None;
		this.pushFrame(ValueTag.RomFunction, pc, EMPTY_CALL_ARGS, 0);
	}

	private setProgramHeapFloor(staticEnd: number): boolean {
		if (this.heapAllocator.setFloor(staticEnd)) {
			return true;
		}
		this.gc.collect();
		return this.heapAllocator.setFloor(staticEnd);
	}

	public beginCompletionCall(callee: Value, args: ReadonlyArray<Value> = EMPTY_CALL_ARGS): void {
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
		this.observing = binding !== null && binding.points[0].size + binding.points[1].size !== 0;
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
		return this.enterException(this.systemExceptionFunctionAddress, causeWord, this.currentInstructionPc);
	}

	/** @internal */ public enterSynchronousAddressException(interruptedFrame: CallFrame, causeWord: number, address: number): void {
		this.cop0Words[COP0_BAD_ADDRESS] = address >>> 0;
		this.enterSynchronousException(interruptedFrame, causeWord);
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
	}

	// `pc` is a vector of a published ROM image: a prototype without upvalues.
	private enterException(pc: number, causeWord: number, epcWord: number): CallFrame | null {
		this.exceptionDomainWord = this.activeExecutionDomain() >>> 0;
		this.cop0Words[COP0_EPC] = epcWord >>> 0;
		this.cop0Words[COP0_CAUSE] = causeWord >>> 0;
		this.cop0Words[COP0_STATUS] = ((this.cop0Words[COP0_STATUS] & ~CPU_STATUS_MODE_STACK_MASK)
			| ((this.cop0Words[COP0_STATUS] << 2) & CPU_STATUS_MODE_STACK_MASK)) >>> 0;
		this.clearHaltAfterAcceptedInterrupt();
		try {
			return this.pushFrame(ValueTag.RomFunction, pc, EMPTY_CALL_ARGS, causeWord === CPU_CAUSE_NMI ? FRAME_EXCEPTION | FRAME_NMI : FRAME_EXCEPTION);
		} catch (error) {
			// Failure to admit an exception vector cannot recursively trap.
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
		this.grantActive = true;
		try {
			// lj_dispatch_update: stepping, hooks and observers select the instrumented loop.
			return runLoop(this, instructionBudget, singleStep || this.executionHook !== null || this.observing);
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
				thread.pc = this.frameResumePc(link, slots.getTag(firstLink - FRAME_SLOT_CONT), tag, word);
				const extent = (link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED && !this.frameIsConcat(slots, firstLink, link)
					? survivor.end - survivor.base : this.functionValueRegisterCapacity(tag, word);
				thread.bindHandover(survivor.base, extent);
			}
			thread.discardFrames(count);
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
		return Closure.pcDomain(this.lastPc);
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

	/** A __concat frame: the only detached frame that does not start at its caller's top. */
	private frameIsConcat(slots: ValueSlots, slot: number, link: number): boolean {
		return (frameLinkFlags(link) & FRAME_IMPLICIT_RESULT) !== 0 && slots.getPayload(slot - FRAME_SLOT_CONT) === FRAME_CONT_CAT;
	}

	/** `tag` is ValueTag.Closure or ValueTag.RomFunction, `word` its payload. */
	/** @internal */ public pushFrame(
		tag: number, word: number, args: CallFrame | ValueSlots | ReadonlyArray<Value>,
		kind: number, argBase = 0, supplied = 0, receiverBase = 0, receiverWord = 0, protection?: Value, tail = false,
	): CallFrame {
		const guest = this.memory.guestBytes, codeAddress = Closure.functionPc(this.memory, tag, word);
		const numParams = Closure.protoNumParams(guest, codeAddress), capacity = Closure.protoFrameSize(guest, codeAddress);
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
		const firstPc = tail || caller === null ? 0 : caller.functionPc;
		// Every activation has a frame slot directly below its window: the callee
		// register of a CALL, or one reserved at the old top when the arguments
		// are detached or come from another thread. A variadic activation puts a
		// second slot after the supplied arguments and its window above that
		// (LuaJIT BC_IFUNCV, vm_arm.dasc).
		// A __concat frame lies on its operand pair (lj_meta.c lj_meta_cat).
		const top = (receiverBase & CONCAT_RESULT_BASE) !== 0
			? callerBase + (receiverBase & RESULT_FIELD_MASK) + ((receiverWord >>> 16) & RESULT_FIELD_MASK) : thread.stackTop;
		const argumentBase = tail ? caller!.stackBase - caller!.varargDistance : shared ? first : top + 1 + FRAME_DETACHED_SLOTS;
		const vararg = Closure.protoVararg(guest, codeAddress);
		const extras = vararg ? Math.max(count - numParams, 0) : 0;
		const stackBase = vararg ? argumentBase + count + 1 : argumentBase;
		const frame = thread.acquireFrame();
		if (stackBase + capacity > MAX_THREAD_VALUE_SLOTS) throw LUA_OUT_OF_MEMORY_SIGNAL;
		thread.reserveFrame(stackBase + capacity, valueFromTag(tag, word));
		if (tail) {
			frame.replaceTailFrame(argumentBase, first, count, word);
			first = argumentBase;
		}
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
			// A detached activation: [cont|PC] and the MULTRES it interrupts lie below its frame
			// slot, the distance to the caller and its kind in the link (C++ writeFrameControl).
			const slots = thread.stackRegisters, slot = argumentBase - 1;
			slots.setEncoded(slot - FRAME_SLOT_CONT, (FRAME_MARK | pc) >>> 0,
				(kind & FRAME_PROTECTED) !== 0 ? receiverBase : placementContinuation(receiverBase, receiverWord));
			slots.setInteger(slot - FRAME_SLOT_ENTRY_MULTRES, thread.multres);
			slots.setEncoded(slot, frameDetachedWord((receiverWord & CALL_RESULT_IMPLICIT) !== 0 ? kind | FRAME_IMPLICIT_RESULT : kind,
				callerBase === 0 ? 0 : slot - callerBase), word);
		}
		if (vararg) thread.stackRegisters.setEncoded(stackBase - 1, frameVarargWord(stackBase - argumentBase), word);
		// The entry is complete here, as after BC_FUNCF/BC_FUNCV: run from bc[1].
		thread.pc = codeAddress + INSTRUCTION_BYTES;
		thread.enterFrame(frame);
		return frame;
	}

	/** A closure record of `count` captures, still unbound (lj_func.c func_newL). */
	/** @internal */ public allocateClosure(pc: number, count: number, root?: Value): number {
		const closure = this.luaHeap.allocateRecord(Closure.closureRecordBytes(count), true, 0, 0, root);
		Closure.initializeRecord(this.memory, closure, pc, this.gc.white(), count);
		this.gc.publishObject(closure);
		return closure;
	}

	/** BC_FNEW (lj_func_newL_gc): a ROM prototype without upvalues is its own value; any other
	 * gets a closure whose upvalues are captured from the running frame or inherited from its
	 * function. `proto` is the prototype's address: a constant of the running function, which
	 * keeps it alive. */
	/** @internal */ public newLuaFunction(proto: number, frame: CallFrame, a: number): void {
		const guest = this.memory.guestBytes, pc = proto + BLUA32_PROTO_SIZE;
		const count = Closure.protoSizeUv(guest, pc);
		if (count === 0 && (proto - RAM_BASE >>> 0) >= MAIN_RAM_SIZE) { frame.registers.setRomFunction(a, pc); return; }
		const parent = frame.functionWord, base = frame.stackBase, thread = frame.thread.address;
		const closure = this.allocateClosure(pc, count);
		const uv = Closure.protoUv(this.memory.guestWords, pc);
		for (let i = 0; i < count; ++i) {
			const at = uv + i * BLUA32_UV_SIZE, word = guest[at] | (guest[at + 1] << 8);
			const index = word & BLUA32_UV_INDEX_MASK;
			const cell = (word & BLUA32_UV_LOCAL) !== 0
				? Upvalue.capture(this.gc, thread, base + index, (word & BLUA32_UV_IMMUTABLE) !== 0, closure)
				: Closure.captureAddress(this.memory, parent, index);
			Closure.setCaptureAddress(this.memory, closure, i, cell);
		}
		frame.registers.setClosure(a, closure);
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
			const caller = this.activeThread.currentFrame!;
			const site = this.memory.guestWords[(caller.pc - INSTRUCTION_BYTES) >>> 2];
			const args = this.acquireRegisterBuiltinArgs();
			try {
				args.bindDetached(valueBool(false), error);
				this.writeReturnValues(caller, callReceiverBase(site), callReceiverWord(site), args.registers, 0, 2, error);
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
			activeExecutionDomainId: this.activeExecutionDomain(),
			programExecutionDomainId: this.programExecutionDomainId,
			systemGlobals: this.systemGlobalBank.captureState(),
			globals: this.globalBank.captureState(),
			executionResidencyMask,
			hardHalted: (this.runSignals & RunSignal.HardHalted) !== 0,
			rootThreadAddress: this.rootThread.address,
			activeThreadAddress: this.activeThread.address,
			completionThreadAddress: this.completionThread,
			completionValues,
			lastExecutionDomainId: Closure.pcDomain(this.lastPc),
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
				this.publishImage(boot, globalNameBase);
				globalNameBase += this.imageValidator.globalNameCount;
			}
		}
		this.systemImage = this.executionImagesByDomain[SYSTEM_EXECUTION_DOMAIN_ID + 1]!;

		this.rootThread.bindAddress(state.rootThreadAddress);
		this.rootThread.bindFrameViews();
		this.activeThread = this.rootThread;
		this.activeThread = this.bindThread(state.activeThreadAddress);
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
