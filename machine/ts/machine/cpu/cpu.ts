import { ScratchBuffer } from 'bmsx-common/scratchbuffer';
import { BuiltinFunctionId, BUILTIN_CYCLES, FF_COROUTINE_WRAP_ERR, LUA_BOOT_PRIMITIVES } from 'bmsx-spec/blua32/builtin';
import {
	COP0_BAD_ADDRESS, COP0_CAUSE, COP0_EPC, COP0_EXEC, COP0_LUA_FAULT_REASON, COP0_STATUS,
	CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE,
	CPU_CAUSE_CODE_TRAP, CPU_CAUSE_IRQ, CPU_CAUSE_NMI, CPU_STATUS_CART_ENTRY,
	CPU_STATUS_INTERRUPT_ENABLE_CURRENT, CPU_STATUS_MODE_STACK_MASK, CPU_STATUS_RFE_RESTORE_MASK,
	CPU_STATUS_SYSTEM_ENTRY, CPU_STATUS_USER_MODE_CURRENT, LUA_FAULT_REASON_CALL_NON_FUNCTION,
	LUA_FAULT_REASON_ASSIGN_CONST, LUA_FAULT_REASON_EXPLICIT_ERROR, LUA_FAULT_REASON_INVALID_ARGUMENT,
	LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION,
} from 'bmsx-spec/blua32/cop0';
import {
	CART_EXECUTION_DOMAIN_ID, EXECUTION_DOMAIN_COUNT, SYSTEM_EXECUTION_DOMAIN_ID, executionDomainBit,
	type ExecutionDomainId, type ExecutionDomainMask,
} from 'bmsx-spec/blua32/execution_domain';
import {
	BLUA32_PROTO_SIZE, BLUA32_PROTO_PROGRAM_ENTRY, BLUA32_UV_INDEX_MASK, BLUA32_UV_LOCAL, BLUA32_UV_IMMUTABLE, BLUA32_UV_SIZE,
	BLUA32_GLOBAL_CONST, BLUA32_GLOBAL_NAME_FLAGS_OFFSET, BLUA32_GLOBAL_NAME_RECORD_SIZE,
} from 'bmsx-spec/blua32/image_format';
import { INSTRUCTION_BYTES, instructionA, instructionB } from 'bmsx-spec/blua32/instruction_format';
import { MachineString, machineString } from 'bmsx-spec/blua32/machine_strings';
import { MemoryAccessKind } from 'bmsx-spec/blua32/memory_access_kind';
import { ValueTag, valuePayload, valueFromTag, valueTag, valueTagIsFunction, type Value } from 'bmsx-spec/blua32/value';
import { CARTRIDGE_FAULT_NONE } from 'bmsx-spec/bmsx/cartridge';
import {
	MAIN_RAM_SIZE, RAM_BASE,
} from 'bmsx-spec/bmsx/memory_map';
import type { IrqController } from '../devices/irq/controller';
import { ExecutionAddressSpace, type Blua32ExecutionBoot } from '../execution_address_space';
import type { Memory, MemoryByteView } from '../memory/memory';
import { BuiltinArgsView, BuiltinResults, FFH_TAILCALL } from './builtins/builtin_values';
import { callBuiltinFunction } from './builtins/primitives';
import { StringRange } from './builtins/string_library';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError, LuaThrownValueError } from './errors';
import {
	FRAME_DETACHED_SLOTS, FRAME_TYPE_DETACHED, FRAME_TYPE_MASK, FRAME_TYPE_PROTECTED, frameLinkFlags, frameLinkDelta, frameDeltaSlot,
	FRAME_IMPLICIT_RESULT, FRAME_NMI, FRAME_COMPLETION, FRAME_EXCEPTION, FRAME_SLOT_CONT, FRAME_SLOT_ENTRY_MULTRES,
	FRAME_CONT_NOP, FRAME_CONT_RA, FRAME_CONT_CONDT, FRAME_CONT_CONDF, FRAME_CONT_CAT, FRAME_CONT_ERRHANDLER, FRAME_CONT_CLOSEUNWIND,
	FRAME_CONT_CLOSETHREAD, frameDetachedWord, framePcallWord, frameInstruction, frameIsBuiltin, FRAME_MARK, FRAME_DELTA,
	frameFunctionTag, ProtectedField, CallFrame,
} from './frames/call_state';
import * as Closure from './frames/closure';
import { Thread, ThreadStatus } from './frames/thread';
import { FrameCursor, ThreadField, THREAD_INITIAL_VALUES, SUPERVISOR_STACK_SLOTS } from './frames/thread_record';
import * as Upvalue from './frames/upvalue';
import { GlobalBank, type GlobalBankState } from './global_bank';
import { GcHeap, GcRootBank } from './heap/gc_heap';
import { HeapAllocator } from './heap/heap_allocator';
import { LuaHeap } from './heap/lua_heap';
import type { Blua32ExecutionImage } from './image/execution_image';
import { ExecutionImageValidator } from './image/image_validation';
import { closeThread, unwindError } from './interpreter/close';
import { concatOperands } from './interpreter/concat';
import { ConcatBuffer } from './interpreter/concat_buffer';
import { completeEntry, runLoop, skipNextInstruction } from './interpreter/dispatch';
import { PendingMemoryKind, type PendingMemoryOperation } from './interpreter/memory_operation';
import { callMetamethod, prepareTableCall } from './interpreter/table_ops';
import { RunResult } from './run_result';
import { StringPool, type StringId } from './values/string_pool';
import { EMPTY_CALL_ARGS, valueInteger, valueTable, valueNil, valueBuiltinFunction, valueString, valueRomFunction, isTruthy, valueThread } from './values/value';
import { ValueSlots } from './values/value_slots';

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
	/** HALT executed and no interrupt has been accepted since. */
	waitingForInterrupt: boolean;
	interruptEventPending: boolean;
	memoryWriteBlocked: boolean;
	memoryWriteBlockedAddress: number;
	pendingMemory: PendingMemoryOperation;
	statusWord: number;
	causeWord: number;
	epcWord: number;
	supervisorThreadAddress: number;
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
	public readonly rootThread: Thread;
	public activeThread: Thread;
	private readonly threadBanks: readonly Thread[];
	private completionThread = 0;
	public supervisorThreadAddress = 0;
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
	/** @internal */ public readonly pendingMemory: PendingMemoryOperation = { kind: PendingMemoryKind.None, address: 0, accessKind: MemoryAccessKind.Word, registerIndex: 0, wordCount: 0 };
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
	/** A hook is bound or the observer has points: every word dispatches through
	 * lj_dispatch_ins first. @internal */
	public hooked = false;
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
		this.supervisorThreadAddress = this.luaHeap.allocateThreadRecord(valueNil(), SUPERVISOR_STACK_SLOTS);
		this.bindThread(this.supervisorThreadAddress).status = ThreadStatus.Normal;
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
			const supervisor = this.activeThread.address === this.supervisorThreadAddress;
			const next = supervisor ? this.interruptedThreadAddress : this.activeThread.resumer;
			this.activeThread.protectedDepth = 0;
			this.activeThread.closeUpvalues(0);
			this.activeThread.dropFrames();
			this.activeThread.stackRegisters.clear(this.activeThread.stackRegisters.capacity());
			this.activeThread.stackTop = 0;
			const thread = this.activeThread;
			thread.status = supervisor ? ThreadStatus.Normal : ThreadStatus.Dead;
			thread.entry = valueNil();
			thread.error = valueNil();
			if (thread === this.rootThread) break;
			thread.resumer = 0;
			this.activeThread = next === 0 ? this.rootThread : this.bindThread(next);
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
		this.pushHostFrame(valueRomFunction(systemBoot.startupFunctionAddress), EMPTY_CALL_ARGS, 0);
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
			this.systemExceptionFunctionAddress = boot.exceptionFunctionAddress;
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
	public readThreadResumer(address: number): number { return this.memory.readRamRecordWord(address + ThreadField.Resumer); }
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
			pc = this.frameResumePc(link, cont);
		}
	}
	/** The FRAME_* kind of a frame, from the link on its real slot. */
	public readThreadFrameFlags(address: number, index: number): number { return this.threadFrame(address, index).flags; }
	public readThreadRegister(address: number, frameIndex: number, registerIndex: number): Value {
		return this.threadFrame(address, frameIndex).readRegister(registerIndex);
	}
	/** A frame's function: the value in the slot below its window. */
	public readThreadFrameFunction(address: number, index: number): Value {
		const frame = this.threadFrame(address, index);
		return valueFromTag(frame.functionTag, frame.functionWord);
	}
	public readThreadFrameFunctionAddress(address: number, index: number): number {
		return this.threadFrame(address, index).code;
	}
	/** The position the frame below resumes at, from the link of the frame above it and the header
	 * of the slot below that link (LuaJIT frame_pc, frame_contpc). */
	private frameResumePc(link: number, cont: number): number {
		if (!(link & FRAME_DELTA)) return link & ~FRAME_MARK;
		return (link & FRAME_TYPE_MASK) === FRAME_TYPE_DETACHED ? (cont & ~FRAME_MARK) >>> 0 : 0;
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
		return this.frameResumePc(link, cont);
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
	/** @internal */ public publishCaller(thread: Thread, slot: number): CallFrame | null {
		const slots = thread.stackRegisters, link = slots.getTag(slot), type = link & FRAME_TYPE_MASK;
		const detached = type === FRAME_TYPE_DETACHED;
		// frame_prevd and frame_prevl (lj_frame.h).
		const delta = detached ? frameLinkDelta(link) : type === FRAME_TYPE_PROTECTED ? frameLinkDelta(link) - 1
			: instructionA(frameInstruction(this.memory, link));
		const base = detached && delta === 0 ? 0 : slot - delta;
		if (base === 0) { thread.releaseHandover(); return null; }
		const word = slots.getPayload(base - 1);
		thread.pc = this.frameResumePc(link, slots.getTag(slot - FRAME_SLOT_CONT));
		// A detached frame starts at the caller's top, a __concat frame on its operands. A builtin
		// caller (a pcall's frame under its target) is never resumed.
		const extent = detached && !this.frameIsConcat(slots, slot, link) ? slot - FRAME_DETACHED_SLOTS - base
			: frameIsBuiltin(word) ? slot - base : this.functionValueRegisterCapacity(frameFunctionTag(word), word);
		return thread.bindHandover(base, extent);
	}
	/** Leave the running frame without results. */
	/** @internal */ public leaveFrame(thread: Thread): void {
		const frame = thread.currentFrame!;
		this.publishCaller(thread, frame.stackBase - 1 - frame.varargDistance);
		thread.leaveFrame();
	}
	/** The call site of a suspended thread's child frame (CPU.readFrameCallSitePc): the word before
	 * the caller's saved Pc; an exception frame interrupted that Pc itself. A builtin caller has no
	 * position: 0. */
	public readThreadFrameCallSitePc(address: number, childIndex: number): number {
		const callerPc = this.readThreadFramePc(address, childIndex - 1);
		return callerPc === 0 || (this.readThreadFrameFlags(address, childIndex) & FRAME_EXCEPTION) !== 0 ? callerPc : callerPc - INSTRUCTION_BYTES;
	}
	public readThreadFrameExecutionDomain(address: number, index: number): ExecutionDomainId {
		return Closure.pcDomain(this.threadFrame(address, index).code);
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
		this.pushHostFrame(valueRomFunction(pc), EMPTY_CALL_ARGS, 0);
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
			this.pushHostFrame(callee, args, FRAME_COMPLETION);
		} finally {
			this.releaseLocalRoots(roots);
		}
	}

	public requestYield(): void {
		this.runSignals |= RunSignal.Yield;
	}

	public setInstructionObserver(binding: InstructionObserverBinding | null): void {
		this.instructionObserver = binding;
		this.updateDispatch();
	}

	/** lj_dispatch.c lj_dispatch_update (C++ CPU::updateDispatch). */
	private updateDispatch(): void {
		const observer = this.instructionObserver;
		this.hooked = this.executionHook !== null || (observer !== null && observer.points[0].size + observer.points[1].size !== 0);
	}

	/** lj_dispatch.c lj_dispatch_ins: the published frame stands before its next word. True: the
	 * hook stops the run there (C++ CPU::dispatchIns). @internal */
	public dispatchIns(frame: CallFrame): boolean {
		const pc = frame.pc, domain = Closure.pcDomain(pc);
		if ((this.executionHookDomainMask & executionDomainBit(domain)) !== 0 && this.executionHook!(domain, pc)) return true;
		const observer = this.instructionObserver;
		if (observer !== null && observer.points[domain + 1].has(pc)) observer.observe(domain, pc, frame.registers);
		return false;
	}

	public setExecutionHook(
		hook: ExecutionHook | null,
		domainMask: ExecutionDomainMask,
		preMaskableInterruptDomainMask: ExecutionDomainMask,
	): void {
		this.executionHook = hook;
		this.executionHookDomainMask = domainMask;
		this.preMaskableInterruptExecutionHookDomainMask = preMaskableInterruptDomainMask;
		this.updateDispatch();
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
		operation.address = address;
		operation.accessKind = accessKind;
		operation.registerIndex = registerIndex;
		operation.wordCount = wordCount;
		// The frame waits at the store.
		frame.pc -= INSTRUCTION_BYTES;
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

	/** @internal */ public enterSynchronousException(interruptedFrame: CallFrame, causeWord: number, error: Value = valueNil()): void {
		// The frame goes back to the instruction; EPC names it.
		const pc = interruptedFrame.pc - INSTRUCTION_BYTES;
		interruptedFrame.pc = pc;
		this.enterException(this.systemExceptionFunctionAddress, causeWord, pc, error);
	}

	/** @internal */ public enterSynchronousAddressException(interruptedFrame: CallFrame, causeWord: number, address: number): void {
		this.cop0Words[COP0_BAD_ADDRESS] = address >>> 0;
		this.enterSynchronousException(interruptedFrame, causeWord);
	}

	/** @internal */ public enterLuaFaultException(reason: number, error: Value): void {
		this.cop0Words[COP0_LUA_FAULT_REASON] = reason;
		// The error value is the vector's argument.
		this.enterSynchronousException(this.activeThread.currentFrame!, CPU_CAUSE_CODE_TRAP, error);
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
		const saved = frame.registers.get(-1 - frame.varargDistance - FRAME_SLOT_ENTRY_MULTRES);
		thread.closeUpvalues(frame.stackBase);
		this.leaveFrame(thread);
		if (valueTag(saved) === ValueTag.Thread) {
			thread.status = ThreadStatus.Normal;
			this.activeThread = this.bindThread(valuePayload(saved));
			this.activeThread.status = ThreadStatus.Running;
		} else thread.multres = valuePayload(saved);
		this.cop0Words[COP0_STATUS] = ((this.cop0Words[COP0_STATUS] & ~CPU_STATUS_RFE_RESTORE_MASK)
			| ((this.cop0Words[COP0_STATUS] >> 2) & CPU_STATUS_RFE_RESTORE_MASK)) >>> 0;
		if (this.activeThread.currentFrame !== null) this.activeThread.pc = returnPc;
		if (returnFromNmi) {
			this.cop0Words[COP0_CAUSE] = this.nmiReturnCauseWord;
			this.cop0Words[COP0_EPC] = this.nmiReturnEpcWord;
			this.cop0Words[COP0_BAD_ADDRESS] = this.nmiReturnBadAddressWord;
			this.cop0Words[COP0_LUA_FAULT_REASON] = this.nmiReturnLuaFaultReasonWord;
			this.exceptionDomainWord = this.nmiReturnExceptionDomainWord;
		}
	}

	// `pc` is a vector of a published ROM image: a prototype without upvalues.
	private enterException(pc: number, causeWord: number, epcWord: number, error: Value = valueNil()): void {
		const interrupted = this.activeThread;
		const supervisor = this.supervisorThreadAddress;
		this.exceptionDomainWord = this.activeExecutionDomain() >>> 0;
		this.cop0Words[COP0_EPC] = epcWord >>> 0;
		this.cop0Words[COP0_CAUSE] = causeWord >>> 0;
		this.cop0Words[COP0_STATUS] = ((this.cop0Words[COP0_STATUS] & ~CPU_STATUS_MODE_STACK_MASK)
			| ((this.cop0Words[COP0_STATUS] << 2) & CPU_STATUS_MODE_STACK_MASK)) >>> 0;
		this.clearHaltAfterAcceptedInterrupt();
		try {
			// MULTRES stays on the interrupted stack. Root the RFE target in its
			// unused control slot: the debugger can overwrite both argument registers.
			const banked = causeWord !== CPU_CAUSE_IRQ && interrupted.address !== supervisor;
			if (banked) {
				interrupted.status = ThreadStatus.Normal;
				this.activeThread = this.bindThread(supervisor);
				this.activeThread.status = ThreadStatus.Running;
			}
			const thread = this.activeThread, count = causeWord === CPU_CAUSE_IRQ ? 0 : 2;
			const flags = FRAME_EXCEPTION | (causeWord === CPU_CAUSE_NMI ? FRAME_NMI : 0);
			const slot = this.linkDetached(valueRomFunction(pc), count, FRAME_CONT_NOP, flags,
				banked ? valueThread(interrupted.address) : valueInteger(thread.multres), thread.stackTop, banked ? 0 : epcWord);
			if (count) {
				thread.stackRegisters.set(slot + 1, error);
				thread.stackRegisters.set(slot + 2, valueThread(interrupted.address));
			}
			const frame = this.enterLuaFrame(slot, count);
			completeEntry(this, frame);
			frame.pc = pc + INSTRUCTION_BYTES;
		} catch (error) {
			if (error !== LUA_OUT_OF_MEMORY_SIGNAL) throw error;
			this.hardHalt();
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
	public run(instructionBudget: number): RunResult {
		this.grantActive = true;
		try {
			return runLoop(this, instructionBudget);
		} finally {
			this.grantActive = false;
		}
	}

	/** Discard every frame above the one with this base (0: every frame), and the protected
	 * records they issued. */
	/** @internal */ public unwindToBase(base: number): void {
		const thread = this.activeThread;
		// The lowest frame to discard, found from the running frame down.
		const walk = this.indexedFrame;
		let firstBase = 0, firstLink = 0, any = false;
		if (thread.currentFrame !== null) {
			for (walk.toRunning(thread.address); walk.base > base; walk.toCaller()) {
				firstBase = walk.base; firstLink = walk.linkIndex;
				any = true;
			}
		}
		if (any) {
			this.abortStalledMemoryWrite();
			thread.closeUpvalues(firstBase);
			// Only the surviving frame goes on: its view comes from the link of the lowest
			// discarded frame.
			this.publishCaller(thread, firstLink);
			thread.discardFrames();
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

	/** The first saved slot of a banked exception is its interrupted thread. */
	public get interruptedThreadAddress(): number {
		const active = this.activeThread;
		return active.address === this.supervisorThreadAddress
			? active.stackRegisters.getPayload(FRAME_DETACHED_SLOTS - FRAME_SLOT_ENTRY_MULTRES) : active.address;
	}

	/** Depth left on the active stack after its outermost exception returns. */
	public readExceptionReturnFrameDepth(): number {
		// Count only the frames below the lowest exception root on this stack.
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
		return this.threadFrame(this.activeThread.address, frameIndex).captureCount;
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

	/** vm_arm.dasc ins_call / BC_CALLT into a Lua function: link the frame, then its entry. A tail
	 * call moves the function and its arguments down over the caller's frame, which keeps its link
	 * (C++ CPU::pushFrame). `word` is the function's payload. */
	/** @internal */ public pushFrame(caller: CallFrame, word: number, argBase: number, argCount: number, tail: boolean): CallFrame {
		const thread = this.activeThread, source = caller.stackBase + argBase;
		let slot = source - 1;
		if (tail) {
			slot = caller.stackBase - caller.varargDistance - 1;
			caller.replaceTailFrame(slot + 1, source, argCount, word);
		} else thread.stackRegisters.setEncoded(slot, (FRAME_MARK | caller.pc) >>> 0, word);
		return this.enterLuaFrame(slot, argCount);
	}

	/** The frame slot at `slot` is linked and `nargs` arguments lie above it (C++ CPU::enterFrame). */
	/** @internal */ public enterFrame(slot: number, nargs: number): void {
		const thread = this.activeThread;
		thread.stackTop = slot + 1 + nargs;
		if (frameIsBuiltin(thread.stackRegisters.getPayload(slot))) thread.enterBuiltin(slot, nargs);
		else this.enterLuaFrame(slot, nargs);
	}

	/** lj_vm_call: the frame slot is linked and the arguments lie above it. The window is the
	 * arguments (its size is NARGS) and the function's bc[0] completes the entry, as after ins_call
	 * (C++ CPU::enterLuaFrame). */
	private enterLuaFrame(slot: number, argCount: number): CallFrame {
		const thread = this.activeThread, word = thread.stackRegisters.getPayload(slot);
		const frame = thread.acquireFrame();
		frame.bindWindow(slot + 1, argCount);
		thread.pc = Closure.functionPc(this.memory, frameFunctionTag(word), word);
		thread.enterFrame(frame);
		return frame;
	}

	/** lj_meta.c mmcall: [saved][cont|PC][function|delta] from `top` of the active thread up, with
	 * room for `argCount` arguments above. A callable table gives way to its __call and becomes
	 * the first argument (lj_meta_call). The caller roots the function and stores the arguments
	 * from detachedArguments on. Returns the frame slot (C++ CPU::linkDetached). */
	/** @internal */ public detachedArguments = 0;
	/** @internal */ public linkDetached(fn: Value, argCount: number, continuation: number, flags: number, saved: Value, top: number, pc: number): number {
		const thread = this.activeThread, first = this.localRoots.length;
		const slot = top + FRAME_DETACHED_SLOTS;
		try {
			let depth = 0;
			for (; valueTag(fn) === ValueTag.Table; ++depth) {
				this.localRoots.push(fn);
				fn = callMetamethod(this, fn, depth);
			}
			if (!valueTagIsFunction(valueTag(fn))) throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
			thread.reserveFrame(slot + 1 + depth + argCount, fn);
			const slots = thread.stackRegisters, callerBase = thread.currentFrame !== null ? thread.base : 0;
			slots.setEncoded(slot - FRAME_SLOT_CONT, (FRAME_MARK | pc) >>> 0, continuation);
			slots.set(slot - FRAME_SLOT_ENTRY_MULTRES, saved);
			slots.setEncoded(slot, frameDetachedWord(flags, callerBase === 0 ? 0 : slot - callerBase), valuePayload(fn));
			for (let index = 0; index < depth; ++index) slots.set(slot + 1 + index, this.localRoots[first + depth - 1 - index]);
			this.detachedArguments = slot + 1 + depth;
		} finally { this.localRoots.length = first; }
		return slot;
	}

	/** A host entry: a program or a completion call (C++ CPU::pushFrame). */
	private pushHostFrame(fn: Value, args: ReadonlyArray<Value>, flags: number): CallFrame {
		const thread = this.activeThread, count = args.length;
		const slot = this.linkDetached(fn, count, FRAME_CONT_NOP, flags, valueInteger(thread.multres), thread.stackTop,
			thread.currentFrame !== null ? thread.pc : 0);
		const slots = thread.stackRegisters, first = this.detachedArguments;
		for (let index = 0; index < count; ++index) slots.set(first + index, args[index]);
		this.enterFrame(slot, first - slot - 1 + count);
		return thread.currentFrame!;
	}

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
		const address = this.luaHeap.allocateThreadRecord(entry, THREAD_INITIAL_VALUES);
		if (this.localRootScopeDepth > 0) this.localRoots.push(valueThread(address));
		return address;
	}

	/** @internal */ public coroutineYieldable(address: number): boolean {
		if (address === this.rootThread.address || address === this.supervisorThreadAddress) return false;
		const frame = this.indexedFrame;
		for (frame.toRunning(address); frame.base !== 0; frame.toCaller()) {
			const link = frame.linkWord;
			if ((link & FRAME_TYPE_MASK) !== FRAME_TYPE_DETACHED) continue;
			const flags = frameDeltaSlot(link);
			if ((flags & (FRAME_COMPLETION | FRAME_EXCEPTION)) !== 0) return false;
			if ((flags & FRAME_IMPLICIT_RESULT) === 0) continue;
			// A message handler and a thread close run to their end.
			const kind = frame.contKind;
			if (kind === FRAME_CONT_ERRHANDLER || kind === FRAME_CONT_CLOSETHREAD) return false;
		}
		return true;
	}

	/** The link of the frame handToResumer handed values to. */
	/** @internal */ public handedLink = 0;
	/** The thread `from` stops running and hands `count` values at `src` of its stack, or its
	 * error, to its resumer. The resumer's running frame is the resume, wrap or close builtin that
	 * waits for them: they become that builtin's results, from its frame slot up, behind true or
	 * false (lib_base.c ffh_resume, vm_arm.dasc coroutine_resume_wrap). Returns their count; below
	 * zero: nothing to return (C++ CPU::handToResumer). */
	/** @internal */ public handToResumer(from: Thread, src: number, count: number, succeeded: boolean, error: Value): number {
		const rootBase = this.localRoots.length;
		this.localRoots.push(valueThread(from.address), error);
		try {
			// The values stay rooted while the resumer's stack grows.
			if (succeeded && from.stackTop < src + count) from.stackTop = src + count;
			const resumer = this.bindThread(from.resumer);
			from.resumer = 0;
			this.activeThread = resumer;
			resumer.status = ThreadStatus.Running;
			const base = resumer.base, slots = resumer.stackRegisters;
			const link = slots.getTag(base - 1);
			this.handedLink = link;
			if (slots.getPayload(base - 1) === BuiltinFunctionId.CoroutineWrapAux) {
				if (!succeeded) {
					if (from.status !== ThreadStatus.Failed) throw new LuaThrownValueError(from.error);
					// lj_ffh_coroutine_wrap_err: the BIOS function closes the coroutine and raises its
					// error, in the wrap's frame.
					slots.setEncoded(base - 1, link, valuePayload(this.systemGlobalBank.slots.get(FF_COROUTINE_WRAP_ERR)));
					slots.set(base, valueThread(from.address));
					this.enterFrame(base - 1, 1);
					return -1;
				}
				resumer.reserveFrame(base - 1 + count, valueNil());
				from.stackRegisters.copyRangeTo(slots, base - 1, src, count);
				return count;
			}
			const values = succeeded ? count : 1;
			resumer.reserveFrame(base + values, valueNil());
			slots.setBoolean(base - 1, succeeded);
			if (succeeded) from.stackRegisters.copyRangeTo(slots, base, src, count);
			else slots.set(base, error);
			return values + 1;
		} finally { this.localRoots.length = rootBase; }
	}

	/** The values handToResumer placed leave through the waiting frame's link. */
	private returnHanded(count: number): void {
		const slot = this.activeThread.base - 1;
		this.returnValues(this.handedLink, slot, slot, count);
	}

	/** resume, wrap, yield and close. Their frame stays where it is while another thread runs: the
	 * values that come back are its results (C++ CPU::runCoroutineTransfer). */
	private runCoroutineTransfer(id: BuiltinFunctionId, base: number, nargs: number): void {
		const thread = this.activeThread, source = thread.stackRegisters;
		if (id === BuiltinFunctionId.CoroutineYield) {
			if (!this.coroutineYieldable(thread.address)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			thread.status = ThreadStatus.Suspended;
			this.returnHanded(this.handToResumer(thread, base, nargs, true, valueNil()));
			return;
		}
		const closing = id === BuiltinFunctionId.CoroutineClose;
		const selfClose = closing && nargs === 0;
		const targetAddress = selfClose ? thread.address : nargs && source.getTag(base) === ValueTag.Thread
			? source.getPayload(base) : 0;
		if (!targetAddress) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		if (closing && targetAddress === thread.address) {
			if (thread === this.rootThread || this.indexedFrame.hasFrameKind(thread.address, FRAME_EXCEPTION))
				throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			closeThread(this, valueNil());
			return;
		}
		const status = this.readThreadStatus(targetAddress);
		const exceptionActive = this.indexedFrame.hasFrameKind(thread.address, FRAME_EXCEPTION);
		if (closing && (exceptionActive || status === ThreadStatus.Normal)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		if (!closing && (exceptionActive || (status !== ThreadStatus.New && status !== ThreadStatus.Suspended))) {
			const message = valueString(machineString(exceptionActive ? MachineString.ResumeAcrossException : MachineString.ResumeNonSuspended));
			if (id === BuiltinFunctionId.CoroutineWrapAux) throw new LuaThrownValueError(message);
			const link = source.getTag(base - 1);
			thread.reserveFrame(base + 1, valueNil());
			source.setBoolean(base - 1, false);
			source.set(base, message);
			this.returnValues(link, base - 1, base - 1, 2);
			return;
		}
		const target = this.bindThread(targetAddress);
		// Publish the resumer link before the new stack can grow and collect.
		thread.status = ThreadStatus.Normal;
		target.resumer = thread.address;
		target.status = ThreadStatus.Running;
		this.activeThread = target;
		if (closing) {
			closeThread(this, target.error);
			return;
		}
		const count = nargs - 1;
		if (status === ThreadStatus.New) {
			// vm_resume -> vm_call_dispatch: the function's frame is the thread's first.
			const entry = target.entry;
			const rootBase = this.localRoots.length;
			this.localRoots.push(entry);
			try {
				const slot = this.linkDetached(entry, count, FRAME_CONT_NOP, 0, valueNil(), target.stackTop, 0);
				// A collection during reservation may have moved either stack.
				source.copyRangeTo(target.stackRegisters, this.detachedArguments, base + 1, count);
				target.entry = valueNil();
				this.enterFrame(slot, this.detachedArguments - slot - 1 + count);
			} finally { this.localRoots.length = rootBase; }
			return;
		}
		// The suspended thread's running frame is its yield: the arguments are its results.
		const yielded = target.base, slots = target.stackRegisters;
		const link = slots.getTag(yielded - 1);
		target.reserveFrame(yielded - 1 + count, valueNil());
		source.copyRangeTo(slots, yielded - 1, base + 1, count);
		this.returnValues(link, yielded - 1, yielded - 1, count);
	}

	/** @internal */ public returnThreadError(error: Value): boolean {
		const thread = this.activeThread;
		if (thread.resumer === 0) return false;
		if (this.indexedFrame.hasFrameKind(thread.address, FRAME_EXCEPTION | FRAME_COMPLETION)) return false;
		thread.status = ThreadStatus.Failed;
		thread.error = error;
		this.returnHanded(this.handToResumer(thread, 0, 0, false, error));
		return true;
	}

	/** The running frame of the active thread is a builtin's until a Lua function runs (or nothing
	 * does). Returns, unwinds and implicit calls only enter frames; a builtin frame they leave on
	 * top runs here, one after another and never on the host stack (C++ CPU::settle). */
	/** @internal */ public settle(): void {
		for (;;) {
			const thread = this.activeThread;
			if (thread.currentFrame === null) return;
			const base = thread.base, word = thread.stackRegisters.getPayload(base - 1);
			if (!frameIsBuiltin(word)) return;
			this.runBuiltin(word, base, thread.stackTop - base);
		}
	}

	/** A fast function (vm_arm.dasc ff_*, fff_fallback): BASE is its arguments. Its results lie
	 * leave through its frame's link (C++ CPU::runBuiltin). */
	private runBuiltin(id: BuiltinFunctionId, base: number, nargs: number): void {
		this.charge(BUILTIN_CYCLES[id]);
		if (protectedBuiltin(id)) { this.startProtectedCall(id === BuiltinFunctionId.XPCall, base, nargs); return; }
		if (coroutineTransfer(id)) { this.runCoroutineTransfer(id, base, nargs); return; }
		const thread = this.activeThread, slots = thread.stackRegisters;
		const link = slots.getTag(base - 1);
		if (id === BuiltinFunctionId.StringByte) {
			// lib_string.c string_byte: the slice is the result list.
			const range = this.stringRange;
			range.select(slots, base, nargs, true, false);
			thread.reserveFrame(base - 1 + range.count, valueString(range.id));
			range.copyRangeTo(slots, base - 1, 0, range.count, 0);
			this.returnValues(link, base - 1, base - 1, range.count);
			return;
		}
		// The most results: a fixed tuple may exceed the callable and its arguments.
		const extent = id === BuiltinFunctionId.FrameHeader ? BuiltinResults.frameHeaderCount
			: id === BuiltinFunctionId.CoroutineRunning ? 2 : id === BuiltinFunctionId.Pairs ? 4
			: id === BuiltinFunctionId.IPairs ? 3 : nargs + 1;
		const top = base + nargs;
		thread.reserveFrame(top + extent, valueNil());
		thread.stackTop = top + extent;
		const builtinArgs = this.acquireRegisterBuiltinArgs();
		const results = this.acquireBuiltinResults();
		try {
			builtinArgs.bind(slots, base, nargs);
			results.bind(slots, top);
			const forwarded = callBuiltinFunction(this, id, builtinArgs, results);
			if (forwarded === FFH_TAILCALL) {
				// lj_lib.h FFH_TAILCALL: the BIOS function takes over the frame.
				slots.setEncoded(base - 1, link, valuePayload(this.systemGlobalBank.slots.get(id - BuiltinFunctionId.Min)));
				this.enterFrame(base - 1, nargs);
				return;
			}
			// lib_base.c assert/select: the trailing arguments are the results.
			if (forwarded) this.returnValues(link, base - 1, base + nargs - forwarded, forwarded);
			else this.returnValues(link, base - 1, top, results.count);
		} finally {
			this.releaseRegisterBuiltinArgs(builtinArgs);
			this.releaseBuiltinResults(results);
		}
	}

	/** vm_arm.dasc ff_pcall / ff_xpcall: the target becomes a frame on the pcall frame's own slots,
	 * linked by the distance down to it (C++ CPU::startProtectedCall). */
	private startProtectedCall(handled: boolean, base: number, nargs: number): void {
		const thread = this.activeThread, frame = thread.currentFrame!, registers = frame.registers;
		let first = 0;
		if (handled) {
			if (nargs < 2 || !valueTagIsFunction(registers.getTag(1))) throw new LuaExecutionError(LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION);
			// ff_xpcall: the handler goes below the function.
			const fn = registers.get(0);
			registers.set(0, registers.get(1));
			registers.set(1, fn);
			first = 1;
		} else if (nargs < 1) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		let count = nargs - first - 1, reason = LUA_FAULT_REASON_CALL_NON_FUNCTION, callable = true;
		if (registers.getTag(first) === ValueTag.Table) {
			try {
				count = prepareTableCall(this, frame, first, count + 1) - 1;
			} catch (error) {
				if (!(error instanceof LuaExecutionError)) throw error;
				reason = error.reason; callable = false;
			}
		}
		const slots = thread.stackRegisters, slot = base + first, link = framePcallWord(first + 1);
		if (!callable || !valueTagIsFunction(slots.getTag(slot))) {
			// lj_err_optype_call: what cannot be called still gets the frame, so that this pcall
			// catches the error.
			slots.setEncoded(slot, link, BuiltinFunctionId.PCall);
			thread.enterBuiltin(slot, 0);
			throw new LuaExecutionError(reason);
		}
		slots.setEncoded(slot, link, slots.getPayload(slot));
		this.enterFrame(slot, count);
	}

	/** vm_arm.dasc ->vm_return, ->vm_returnp, ->cont_dispatch and ->fff_res in one loop over the
	 * link of the frame being left, the running frame at first. `count` values at `src` are its
	 * results. They only ever move down, so no return grows the stack. Nothing here runs a
	 * function: a frame it enters is the interpreter's, or settle's (C++ CPU::returnValues). */
	/** @internal */ public returnValues(link: number, slot: number, src: number, count: number): void {
		while (count >= 0) {
			const thread = this.activeThread, slots = thread.stackRegisters;
			const type = link & FRAME_TYPE_MASK;
			if (type === 0) {
				// BC_RET / fff_res: the CALL word below the return address selects the results.
				const memory = this.memory, resume = link & ~FRAME_MARK;
				const site = memory.guestWords[(resume - INSTRUCTION_BYTES) >>> 2];
				const receiver = instructionA(site), callerBase = slot - receiver;
				const payload = slots.getPayload(callerBase - 1);
				const frameSize = Closure.protoFrameSize(memory.guestBytes, Closure.functionPc(memory, frameFunctionTag(payload), payload));
				const wanted = instructionB(site);
				const placed = wanted ? wanted - 1 : count, copied = Math.min(count, placed);
				slots.copyRangeTo(slots, slot, src, copied, placed - copied);
				if (wanted === 0) thread.multres = placed;
				thread.pc = resume;
				thread.bindHandover(callerBase, Math.max(frameSize, receiver + placed));
				thread.leaveFrame();
				return;
			}
			if (type === FRAME_TYPE_PROTECTED) {
				// vm_returnp: go on with the pcall frame's own link. true may land on that frame's
				// slot, so its link is read first.
				slot -= frameLinkDelta(link);
				link = slots.getTag(slot);
				slots.setBoolean(--src, true);
				++count;
				continue;
			}
			const flags = frameDeltaSlot(link);
			if ((flags & FRAME_IMPLICIT_RESULT) === 0) {
				if (frameLinkDelta(link) === 0 && (flags & FRAME_COMPLETION) === 0 && thread.resumer !== 0) {
					// vm_resume returns: the coroutine's function is done.
					thread.status = ThreadStatus.Dead;
					count = this.handToResumer(thread, src, count, true, valueNil());
					thread.releaseHandover();
					thread.leaveFrame();
					link = this.handedLink;
					slot = src = this.activeThread.base - 1;
					continue;
				}
				// FRAME_C: the host takes the values.
				if ((flags & FRAME_EXCEPTION) === 0) this.latchCompletionValues(slots, src, count);
				if (flags !== 0) thread.multres = slots.getInteger(slot - FRAME_SLOT_ENTRY_MULTRES);
				// A builtin's results lie over its frame slot: the walk down needs the link.
				slots.setEncoded(slot, link, 0);
				const resumes = this.publishCaller(thread, slot) !== null;
				thread.leaveFrame();
				if (resumes && (flags & FRAME_COMPLETION) !== 0) this.runSignals |= RunSignal.Returned;
				return;
			}
			// cont_dispatch.
			const kind = slots.getPayload(slot - FRAME_SLOT_CONT);
			const value = count ? slots.get(src) : valueNil();
			const saved = slots.get(slot - FRAME_SLOT_ENTRY_MULTRES);
			const pc = (slots.getTag(slot - FRAME_SLOT_CONT) & ~FRAME_MARK) >>> 0;
			const top = slot - FRAME_DETACHED_SLOTS;
			slots.setEncoded(slot, link, 0);
			this.publishCaller(thread, slot);
			thread.leaveFrame();
			const caller = thread.currentFrame!;
			switch (kind) {
				case FRAME_CONT_ERRHANDLER: unwindError(this, LUA_FAULT_REASON_EXPLICIT_ERROR, value, true); return;
				case FRAME_CONT_CLOSEUNWIND: unwindError(this, LUA_FAULT_REASON_EXPLICIT_ERROR, saved, true); return;
				case FRAME_CONT_CLOSETHREAD: closeThread(this, saved); return;
			}
			thread.multres = valuePayload(saved) | 0;
			const ins = this.memory.guestWords[(pc - INSTRUCTION_BYTES) >>> 2];
			switch (kind) {
				case FRAME_CONT_RA: caller.registers.set(instructionA(ins), value); break;
				case FRAME_CONT_CONDT:
				case FRAME_CONT_CONDF:
					// The comparison's JMP is the caller's next word: step over it when the method's
					// answer does not take it.
					if (isTruthy(value) !== (kind === FRAME_CONT_CONDT)) skipNextInstruction(caller);
					break;
				case FRAME_CONT_CAT: {
					// cont_cat: the result replaces the operand pair; CAT goes on with the prefix.
					const right = top - caller.stackBase, left = instructionB(ins);
					caller.registers.set(right, value);
					if (right === left) caller.registers.set(instructionA(ins), value);
					else concatOperands(this, caller, instructionA(ins), left, right - 1, caller.registers.get(right - 1), value);
					break;
				}
			}
			return;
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
			waitingForInterrupt: (this.runSignals & RunSignal.WaitingInterrupt) !== 0,
			interruptEventPending: this.interruptEventPending,
			memoryWriteBlocked: (this.runSignals & RunSignal.MemoryBlocked) !== 0,
			memoryWriteBlockedAddress: this.memoryWriteBlockedAddress,
			pendingMemory: { ...this.pendingMemory },
			statusWord: this.cop0Words[COP0_STATUS],
			causeWord: this.cop0Words[COP0_CAUSE],
			epcWord: this.cop0Words[COP0_EPC],
			supervisorThreadAddress: this.supervisorThreadAddress,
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
		this.interruptEventPending = state.interruptEventPending;
		this.memoryWriteBlockedAddress = state.memoryWriteBlockedAddress;
		Object.assign(this.pendingMemory, state.pendingMemory);
		this.cop0Words[COP0_STATUS] = state.statusWord;
		this.cop0Words[COP0_CAUSE] = state.causeWord;
		this.cop0Words[COP0_EPC] = state.epcWord;
		this.supervisorThreadAddress = state.supervisorThreadAddress;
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
		heap.markRecord(this.supervisorThreadAddress);
		heap.markRecord(this.rootThread.address); heap.markRecord(this.activeThread.address); heap.markRecord(this.completionThread);
	}

}

// end normalized-body-acceptable
// end repeated-sequence-acceptable
