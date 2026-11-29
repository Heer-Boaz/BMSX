import { RegisterJumpMode, ValueMoveKind } from '../../spec/blua32/instruction_format';
import { PendingMemoryKind, type PendingMemoryOperation } from './memory_operation';
import { valueAdd, valueSubtract, valueMultiply, valueDivide, valueFloorDivide, valueModulo, valuePower, valueNegate, integerOperand, } from './value_arithmetic';
import { numberToF32Bits } from '../../common/float32';
import { CART_ROM_BASE, CART_ROM_END, CART_ROM_SIZE, CPU_RESET_BANK_ADDRESS, CPU_RESET_BANK_END, CPU_IRQ_VECTOR_ADDRESS, CPU_CONTROL_RAM_END, CPU_INTERRUPTED_CONTEXT_ADDRESS, CPU_FIXED_STACK_BASE, CPU_FIXED_FRAME_ADDRESS, CPU_FIXED_FRAME_COUNT, CPU_FIXED_VALUE_ADDRESS, CPU_FIXED_VALUE_COUNT, CPU_FIXED_VALUE_END, DYNAMIC_RAM_BASE, HEAP_PAGE_SIZE, IO_WORD_SIZE, MAIN_RAM_SIZE, RAM_BASE, RUNTIME_MANAGEMENT_SIZE, RAM_RECORD_WORD_MASK, SYSTEM_ROM_BASE, SYSTEM_ROM_SIZE, THREAD_STACK_SLOT_BYTES, MAX_THREAD_VALUE_SLOTS } from '../../spec/bmsx/memory_map';
import { StringPool } from './string_pool';
import {
	NO_BLOCKED_MAPPED_WRITE,
	type MappedPageBinding,
	type MappedPageInvalidator,
	type Memory,
	type MemoryByteView,
	RamAperture,
} from '../memory/memory';
import {
	MAPPED_BUS_INSTRUCTION_FETCH,
	MAPPED_BUS_MASTER_CPU,
	mappedBusSignalsForCartridgeSlot,
	type MappedBusSignals,
} from '../memory/bus_signals';
import { readLE32 } from '../../common/endian';
import type { IrqController } from '../devices/irq/controller';
import type { DeviceScheduler } from '../scheduler/device';
import { BASE_CYCLES, isReservedOpcode, OPCODE_COUNT, OPCODE_USES_BX, OPCODE_USES_DISP, OPCODE_RK_OPERANDS, RK_OPERAND_B, RK_OPERAND_C, OpCode } from '../../spec/blua32/opcode';
import {
	cop0FieldImplemented, cop0ReadAsZero, cop0UserReadable,
	COP0_BAD_ADDRESS,
	COP0_CAUSE,
	COP0_EPC,
	COP0_EXEC, COP0_CONTEXT, COP0_RAM_END, COP0_SYSTEM_VECTOR, COP0_PREVIOUS_ACTIVE, COP0_EXCEPTION_TARGET, COP0_IRQ_VECTOR, COP0_CURRENT, COP0_EVENT_CYCLES, COP0_SVC_OPERANDS, COP0_WINDOW_REQUEST,
	COP0_STRING_INDEX_TABLE,
	CPU_EXCEPTION_TARGET_ADDRESS_MASK, CPU_EXCEPTION_TARGET_SOCKET_SHIFT, CPU_INTERRUPT_STATE_HALT,
	COP0_STATUS,
	CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD,
	CPU_CAUSE_CODE_ADDRESS_ERROR_STORE,
	CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR,
	CPU_CAUSE_CODE_DATA_BUS_ERROR,
	CPU_CAUSE_CODE_SYSCALL,
	CPU_CAUSE_CODE_REGISTER_WINDOW,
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
	CPU_STATUS_USER_MODE_CURRENT, CPU_STATUS_INHIBIT_RESET,
} from '../../spec/blua32/cop0';
import {
	BASE_OPERAND_A_BITS, BASE_OPERAND_BC_BITS, INSTRUCTION_BYTES, MAX_OPERAND_BITS,
	instructionBranchTarget, instructionBx, instructionLowB, instructionOpcode, instructionSignedBx, signExtend,
} from '../../spec/blua32/instruction_format';
import {
	BLUA32_CONSTANT_PAYLOAD_OFFSET,
	BLUA32_CONSTANT_RECORD_SIZE,
	BLUA32_CONSTANT_TAG_OFFSET,
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET,

	BLUA32_FUNCTION_RECORD_SIZE,


	BLUA32_IMAGE_CONSTANT_COUNT_OFFSET,
	BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET,
	BLUA32_IMAGE_HEADER_SIZE,
	BLUA32_IMAGE_MAGIC,
	BLUA32_IMAGE_MAGIC_OFFSET,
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
	executionImageBindingOffset,
	EXECUTION_IMAGE_BINDING_STRINGS_OFFSET,
} from '../../spec/blua32/execution_domain';
import { MEMORY_ACCESS_KIND_ALIGNMENT_MASKS, MEMORY_ACCESS_KIND_BYTE_SIZES, VALUE_MEMORY_SIZE, VALUE_MEMORY_TAG_OFFSET, MemoryAccessKind } from '../../spec/blua32/memory_access_kind';
import { luaFloatResultBits, luaShiftLeft, luaShiftRight, NumericOrder } from '../../spec/blua32/numeric';
import {
	MAPPED_PAGE_BYTE_MASK,
	MAPPED_PAGE_BYTE_SIZE,
	mappedPageDomainIndex, mappedPageAddressKey,
} from '../memory/mapped_page';
import {

	ValueTag,
	valueNil, valueInteger, valuePayload, valueFromTag,
	valueIsInteger, valueIsFloat, valueIsNumber, asInteger, asFloat, compareNumbers, valuesEqual,
	valueTag,
	type Value,
} from './value';
import { OPERAND_TRAP } from './errors';
import { ValueSlots } from './value_slots';
import {
	COMPILED_VERSION_MAX_PAGES,
	DECODED_PAGE_SHIFT,
	DECODED_PAGE_WORDS,
	DECODED_DEPENDENCY_PREDECESSOR_WORDS,
	DECODED_REFRESH_DECODE,
	DECODED_REFRESH_FUSION,
	createDecodedInstructionPage,
	codeFunctionWord,
	decodedDispatchCanFuse,
	decodedDispatchOp,
	decodedInstructionBaseCycles,
	admitsFunctionPc,
	findRomFunctionExtentAtPc,
	isRomInstructionHead,
	romFunctionVersionLane,
	RomFunctionLane,
	SCALAR_LOCAL_PC,
	readRomFunctionDirectory,
	readInstalledImageStrings,
	fixedRegisterExtent,
	DecodedDispatchOp,
	type Blua32ExecutionImage,
	type Blua32FunctionRecordLatch,
	type DecodedInstructionPage,
} from './execution_image';
import { FRAME_CONTROL_BYTES, FRAME_WINDOW_MASK, FrameField, frameExecutionBank, CallFrame } from './call_state';
import { CompiledCodeLookup } from './compiled_code_lookup';
import { Thread } from './thread';
import { ThreadField, THREAD_CONTROL_COUNT_MASK, THREAD_HEAP_BYTES } from './thread_record';
import {
	CpuExecutionBackend, CompiledBlockExit, COMPILED_BLOCK_THRESHOLD,
	compiledBlockSupports, compiledBlockEndsBlock, compiledBlockComparison, compiledBlockHasContinuation, compiledBlockAdmits,
	type CompiledBlockExitSite,
} from './compiled_block';
import { CompiledBlockPage, CompiledCodeCache, linkCompiledBlock } from './compiled_code_cache';
import { CompiledSourceGraph, SourceWord } from './compiled_source_graph';
import { compileJavaScriptRegion, type CompiledRegion, type CompiledRegionRunState } from './compiled_region';

// start repeated-sequence-acceptable -- Lua VM/table/register hot paths deliberately keep short copy/update sequences inline.
// start normalized-body-acceptable -- Specialized Lua VM accessors stay split so the fast paths avoid dispatch helpers.



// Main RAM owns language heap and stack records; this state is CPU latches only.
export type CpuRuntimeState = {
	executionCartridgeSlot: ExecutionDomainId;
	programExecutionDomainId: ExecutionDomainId;
	executionResidencyMask: ExecutionDomainMask;
	hardHalted: boolean;
	rootThreadAddress: number;
	activeThreadAddress: number;
	lastExecutionDomainId: ExecutionDomainId;
	lastPc: number;
	haltedUntilIrqFrameDepth: number;
	haltedUntilIrqThreadAddress: number;
	interruptEventPending: boolean;
	memoryWriteBlocked: boolean;
	memoryWriteBlockedAddress: number;
	pendingMemory: PendingMemoryOperation;
	statusWord: number;
	systemVectorWord: number;
	previousRootContextWord: number;
	previousActiveContextWord: number;
	causeWord: number;
	epcWord: number;
	badAddressWord: number;
	svcOperandsWord: number;
	windowRequestWord: number;
	stringIndexTableWord: number;
	exceptionDomainWord: number;
	nmiReturnCauseWord: number;
	nmiReturnEpcWord: number;
	nmiReturnBadAddressWord: number;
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
}

export const enum CpuRunKind { Idle, Direct, Scheduled }

/** Host-only configuration. Borrowed registers are read-only; never retain them or execute guest code. */
export type InstructionObserverBinding = {
	readonly points: readonly [ReadonlySet<number>, ReadonlySet<number>, ReadonlySet<number>];
	readonly observe: (domain: ExecutionDomainId, pc: number, registers: ValueSlots) => void;
};

export type ExecutionHook = (
	executionDomainId: ExecutionDomainId,
	pc: number,
) => boolean;

class RegisterExtentFault { constructor(readonly count: number) {} }
const RESERVED_INSTRUCTION_SIGNAL = Symbol('Reserved instruction');
const INSTRUCTION_ADDRESS_ERROR_SIGNAL = Symbol('Instruction address error');

export class CPU implements MappedPageInvalidator {
	/** Current runUntilDepth grant; consumed by the caller, not checkpoint state. */
	public instructionBudgetRemaining: number = 0;
	public lastPc: number = 0;
	public readonly rootThread: Thread;
	public activeThread: Thread;
	private unpublishedRomMask: ExecutionDomainMask = 0;
	private readonly threadBanks: readonly Thread[];
	private readonly irqThread: Thread;
	public readonly memory: Memory;

	public readonly stringPool: StringPool;
	private haltedUntilIrqFrameDepth = -1;
	private haltedUntilIrqThread = 0;
	private interruptEventPending = false;
	private memoryWriteBlocked = false;
	private memoryWriteBlockedAddress = 0;
	private deviceClock: DeviceScheduler | null = null;
	private readonly pendingMemory: PendingMemoryOperation = { kind: PendingMemoryKind.None, instructionPc: 0, nextPc: 0, address: 0, accessKind: MemoryAccessKind.Word, registerIndex: 0, wordCount: 0 };
	private currentInstructionPc = 0;
	private scalarRegisterTop: number | null = null;
	private lastExecutionDomainId: ExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	private hardHalted = false;
	private readonly cop0Words = new Uint32Array(COP0_STRING_INDEX_TABLE + 1);
	private exceptionDomainWord = 0;
	private nmiReturnCauseWord = 0;
	private nmiReturnEpcWord = 0;
	private nmiReturnBadAddressWord = 0;
	private nmiReturnExceptionDomainWord = 0;
	private nonMaskableInterruptPending = false;
	private systemResetInputHigh = false; // Board latch, serialized by SystemController.
	private yieldRequested = false;
	private threadSwitchRequested = false;
	private executionHook: ExecutionHook | null = null;
	private instructionObserver: InstructionObserverBinding | null = null;
	private executionHookDomainMask: ExecutionDomainMask = 0;
	private preMaskableInterruptExecutionHookDomainMask: ExecutionDomainMask = 0;
	private runUntilDepthEntry = this.runUntilDepthNormal;
	private compiledSourceGraph: CompiledSourceGraph | null = null;
	private readonly compiledCodeCache = new CompiledCodeCache();
	private readonly compiledRunState: CompiledRegionRunState = {
		remainingCycles: 0, registerTop: 0, effectiveAddress: 0,
	};
	private readonly executionImagesByDomain: Array<Blua32ExecutionImage | null> =
		new Array<Blua32ExecutionImage | null>(EXECUTION_DOMAIN_COUNT).fill(null);
	private systemImage!: Blua32ExecutionImage;
	private activeExecutionImage!: Blua32ExecutionImage;
	private activeExecutionDomainId: ExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	private programExecutionDomainId: ExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	private executionBusSignals: MappedBusSignals = MAPPED_BUS_MASTER_CPU;
	private readonly mappedPageBinding: MappedPageBinding = {
		key: 0,
		cacheable: false,
		readBytes: null,
		readByteOffset: 0,
		writeWatches: null,
		writeWatchIndex: 0,
	};
	private readonly functionRecordLatch: Blua32FunctionRecordLatch = {
		image: null!,

		functionAddress: 0,
		codeAddress: 0,

		maxStack: 0,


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
	private stateReplacementListeners: Set<() => void> | null = null;

	constructor(
		memory: Memory,
		private readonly irqController: IrqController,
		private readonly executionAddressSpace: ExecutionAddressSpace,
		// The interpreter is the default: on BMSX's high-level opcodes the
		// generated JavaScript costs more time, memory and warm-up than it saves.
		private readonly executionBackend = CpuExecutionBackend.Interpreter,
	) {
		this.memory = memory;
		memory.setRamBusEnd(DYNAMIC_RAM_BASE);
		this.cop0Words[COP0_STATUS] = CPU_STATUS_CART_ENTRY;
		this.stringPool = new StringPool(memory);
		this.rootThread = new Thread(memory);
		this.threadBanks = [this.rootThread, new Thread(memory), new Thread(memory)];
		this.irqThread = new Thread(memory);
		this.activeThread = this.rootThread;
		this.memory.attachMappedPageInvalidator(this);
	}

	private initializeResetBank(): void {
		const memory = this.memory, offset = CPU_RESET_BANK_ADDRESS - RAM_BASE, end = CPU_RESET_BANK_END - RAM_BASE;
		const frames = CPU_FIXED_FRAME_ADDRESS - RAM_BASE;
		const frameBytes = CPU_FIXED_FRAME_COUNT * FRAME_CONTROL_BYTES;
		const values = CPU_FIXED_VALUE_ADDRESS - RAM_BASE, valuesEnd = CPU_FIXED_VALUE_END - RAM_BASE;
		memory.ramData().fill(0, offset, end);
		memory.ramData().fill(0, frames, frames + frameBytes);
		memory.ramData().fill(0, values, valuesEnd);
		memory.invalidateRamWrite(offset, end - offset);
		memory.invalidateRamWrite(frames, frameBytes);
		memory.invalidateRamWrite(values, valuesEnd - values);
		memory.writeRamRecordPair(CPU_RESET_BANK_ADDRESS + ThreadField.StackBlock, CPU_FIXED_VALUE_ADDRESS, CPU_FIXED_VALUE_COUNT);
		memory.writeRamRecordWord(CPU_RESET_BANK_ADDRESS + ThreadField.FrameCapacity, CPU_FIXED_FRAME_COUNT);
		memory.writeRamRecordWord(CPU_RESET_BANK_ADDRESS + ThreadField.FrameBlock, CPU_FIXED_FRAME_ADDRESS);
		this.rootThread.bindAddress(CPU_RESET_BANK_ADDRESS);
		this.rootThread.bindStack();
		this.rootThread.reserveFrameViews(CPU_FIXED_FRAME_COUNT);
		memory.writeRamRecordPair(CPU_INTERRUPTED_CONTEXT_ADDRESS, 0, 0);
		memory.writeRamRecordWord(CPU_IRQ_VECTOR_ADDRESS, 0);
		this.irqThread.bindAddress(0);
		this.activeThread = this.rootThread;
	}

	private bindFixedIrqBank(): void {
		this.irqThread.bindAddress(CPU_RESET_BANK_ADDRESS);
		this.irqThread.bindStack();
		this.irqThread.reserveFrameViews(CPU_FIXED_FRAME_COUNT);
	}


	public reset(): void {
		if (this.fixedInterruptDefersReset()) throw new Error('System IRQ must retire before reset.');
		// Publish the last admitted execution context before detaching views.
		// A second reset in the board bank has not admitted another context.
		const previousRoot = this.rootThread.address;
		if (previousRoot !== 0 && previousRoot !== CPU_RESET_BANK_ADDRESS) {
			this.cop0Words[COP0_CONTEXT] = previousRoot;
			this.cop0Words[COP0_PREVIOUS_ACTIVE] = this.fixedInterruptActive()
				? this.memory.readRamRecordWord(CPU_INTERRUPTED_CONTEXT_ADDRESS) : this.activeThread.address;
		}
		this.compiledCodeCache.retireAll();
		const systemBoot = this.executionAddressSpace.resolveSystemDomain();
		const systemResetFunctionAddress = systemBoot.startupFunctionAddress;
		for (let index = 1; index < this.threadBanks.length; ++index) this.threadBanks[index].bindAddress(0);
		this.haltedUntilIrqFrameDepth = -1;
		this.haltedUntilIrqThread = 0;
		this.interruptEventPending = false;
		this.memoryWriteBlocked = false;
		this.memoryWriteBlockedAddress = 0;
		this.pendingMemory.kind = PendingMemoryKind.None;
		this.hardHalted = false;
		this.programExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
		this.cop0Words[COP0_STATUS] = CPU_STATUS_SYSTEM_ENTRY;
		this.cop0Words[COP0_CAUSE] = 0;
		this.cop0Words[COP0_EPC] = 0;
		this.cop0Words[COP0_BAD_ADDRESS] = 0;
		this.cop0Words[COP0_SVC_OPERANDS] = 0;
		this.cop0Words[COP0_WINDOW_REQUEST] = 0;
		this.cop0Words[COP0_STRING_INDEX_TABLE] = 0;
		this.exceptionDomainWord = 0;
		this.nmiReturnCauseWord = 0;
		this.nmiReturnEpcWord = 0;
		this.nmiReturnBadAddressWord = 0;
		this.nmiReturnExceptionDomainWord = 0;
		this.nonMaskableInterruptPending = false;
		this.yieldRequested = false;
		this.memory.clearMappedPageWriteWatches();
		this.initializeResetBank();
		this.executionImagesByDomain.fill(null);
		this.unpublishedRomMask = 0;
		const header = this.readExecutionImageHeader(systemBoot);
		this.systemImage = this.materializeExecutionImage(systemBoot, header, 0);
		this.executionImagesByDomain[SYSTEM_EXECUTION_DOMAIN_ID + 1] = this.systemImage;
		this.cop0Words[COP0_SYSTEM_VECTOR] = systemBoot.exceptionFunctionAddress;
		this.latchActiveExecutionImage(SYSTEM_EXECUTION_DOMAIN_ID, this.systemImage);
		if (!this.readFunctionRecordOnBus(this.systemImage, systemResetFunctionAddress, this.executionBusSignals)) {
			this.hardHalt();
			return;
		}
		this.enterDirectFrame();
	}


	private decodeConstantPool(
		executionDomainId: ExecutionDomainId,
		bytes: Uint8Array, byteOffset: number,
		constTags: Uint8Array, constWords: Uint32Array,
		stringBinding: number,
		constantStringSlots: Uint32Array,
	): void {
		let stringIndex = 0;
		for (let index = 0; index < constTags.length; index += 1) {
			const recordOffset = index * BLUA32_CONSTANT_RECORD_SIZE;
			const recordByteOffset = byteOffset + recordOffset;
			switch (readLE32(bytes, recordByteOffset + BLUA32_CONSTANT_TAG_OFFSET)) {
				case Blua32ConstantTag.Nil:
					constTags[index] = ValueTag.Nil;
					constWords[index] = 0;
					break;
				case Blua32ConstantTag.False:
					constTags[index] = ValueTag.False;
					constWords[index] = 0;
					break;
				case Blua32ConstantTag.True:
					constTags[index] = ValueTag.True;
					constWords[index] = 0;
					break;
				case Blua32ConstantTag.Integer:
					constTags[index] = ValueTag.Integer;
					constWords[index] = readLE32(bytes, recordByteOffset + BLUA32_CONSTANT_PAYLOAD_OFFSET); break;
				case Blua32ConstantTag.Float:
					constTags[index] = ValueTag.Float;
					constWords[index] = readLE32(bytes, recordByteOffset + BLUA32_CONSTANT_PAYLOAD_OFFSET); break;
				case Blua32ConstantTag.CodeFunction: {
					const address = readLE32(bytes, recordByteOffset + BLUA32_CONSTANT_PAYLOAD_OFFSET);
					const domain = address < CART_ROM_BASE ? SYSTEM_EXECUTION_DOMAIN_ID : executionDomainId;
					constTags[index] = ValueTag.CodeFunction;
					constWords[index] = codeFunctionWord(address, domain);
					break;
				}
				case Blua32ConstantTag.String: {
					if (stringBinding === 0) {
						constantStringSlots[stringIndex++] = index;
						constTags[index] = ValueTag.UnboundStringLiteral;
						break;
					}
					const id = this.memory.readRamRecordWord(stringBinding + 4 * stringIndex);
					constantStringSlots[stringIndex++] = index;
					constTags[index] = ValueTag.String;
					constWords[index] = id;
					break;
				}
				default:
					throw new Error('BLua32 constant tag is invalid.');
			}
		}
	}

	private readExecutionImageHeader(executionBoot: Blua32ExecutionBoot, previous: Blua32ExecutionImage | null = null) {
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
		if (constantCount > CART_ROM_SIZE / BLUA32_CONSTANT_RECORD_SIZE) {
			throw new Error('BLua32 constant table exceeds the ROM address window.');
		}
		const constantTableAddress = readLE32(bytes, byteOffset + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET);
		let constantBytes = bytes, constantOffset = 0;
		if (constantCount !== 0) {
			this.executionAddressSpace.bindReadOnlyView(executionBoot.executionDomainId, constantTableAddress,
				constantCount * BLUA32_CONSTANT_RECORD_SIZE, this.executionTableView);
			constantBytes = this.executionTableView.bytes;
			constantOffset = this.executionTableView.byteOffset;
		}
		const reused = previous !== null && previous.constantRecordBytes === constantBytes
			&& previous.constantRecordOffset === constantOffset && previous.constTags.length === constantCount ? previous : null;
		let stringCount = 0;
		if (reused !== null) {
			stringCount = reused.constantStringSlots.length;
		} else {
			for (let i = 0; i < constantCount; ++i) {
				const tag = readLE32(constantBytes, constantOffset + i * BLUA32_CONSTANT_RECORD_SIZE + BLUA32_CONSTANT_TAG_OFFSET);
				stringCount += +(tag === Blua32ConstantTag.String);
			}
		}
		if (stringCount > MAIN_RAM_SIZE / 4)
			throw new Error('BLua32 image bank extents exceed main RAM.');
		const romFunctions = readRomFunctionDirectory(this.memory, executionBoot.executionDomainId, this.executionReadView);
		return {
			constantBytes, constantOffset, constantCount, stringCount, reused,
			romFunctions,
		};
	}

	private materializeExecutionImage(
		executionBoot: Blua32ExecutionBoot,
		header: ReturnType<CPU['readExecutionImageHeader']>,
		stringBinding: number,
	): Blua32ExecutionImage {
		const executionDomainId = executionBoot.executionDomainId;
		const { constantBytes, constantOffset, constantCount, stringCount, reused } = header;
		let constWords: Uint32Array, constTags: Uint8Array, constantStringSlots: Uint32Array;
		if (reused === null) {
			const buffer = new ArrayBuffer(constantCount * 5);
			constWords = new Uint32Array(buffer, 0, constantCount);
			constTags = new Uint8Array(buffer, constantCount * 4, constantCount);
			constantStringSlots = new Uint32Array(stringCount);
			this.decodeConstantPool(executionDomainId, constantBytes, constantOffset, constTags, constWords,
				stringBinding, constantStringSlots);
		} else {
			// Only the String bindings belong to the restored guest state.
			// Literal words and tags still belong to the mounted ROM.
			({ constWords, constTags, constantStringSlots } = reused);
			for (let i = 0; i < constantStringSlots.length; ++i) {
				const id = stringBinding === 0 ? 0 : this.memory.readRamRecordWord(stringBinding + 4 * i);
				constTags[constantStringSlots[i]] = stringBinding === 0 ? ValueTag.UnboundStringLiteral : ValueTag.String;
				constWords[constantStringSlots[i]] = id;
			}
		}
		return {
			executionDomainId,
			irqFunctionAddress: executionBoot.irqFunctionAddress,
			constTags,
			constWords,
			constantRecordBytes: constantBytes,
			constantRecordOffset: constantOffset,
			constantStringSlots,
			romFunctions: header.romFunctions,
			decodedPages: new Map(),
			compiledCodeLookup: null,
		};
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
		const header = this.readExecutionImageHeader(executionBoot);
		const strings = readInstalledImageStrings(this.memory, executionDomainId,
			header.stringCount);
		if (strings === null) return null;
		const image = this.materializeExecutionImage(executionBoot, header, strings);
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

	private resumeFrameBank(): void {
		const frame = this.activeThread.currentFrame;
		if (frame === null) return;
		const domain = frame.savedExecutionBank;
		if (domain === this.activeExecutionDomainId && frame.executionImage === this.activeExecutionImage) return;
		const image = this.executionImageForDomain(domain);
		if (image !== frame.executionImage) {
			frame.executionImage = image!;
			frame.decodedPage = null;
			frame.compilationEntry = true;
		}
		this.latchActiveExecutionImage(domain, image);
	}

	public replaceExecutionImages(executionBoots: readonly Blua32ExecutionBoot[]): void {
		if (executionBoots.length === 0) return;
		if (this.fixedInterruptActive()) throw new Error('Fixed execution must retire before replacing code execution.');
		const images = executionBoots.map(boot => {
			const header = this.readExecutionImageHeader(boot);
			const strings = readInstalledImageStrings(this.memory, boot.executionDomainId,
				header.stringCount);
			if (strings === null) throw new Error('Replacement image requires an installed operand binding.');
			return this.materializeExecutionImage(boot, header, strings);
		});
		// The new images are only host views. The existing operands and the
		// firmware's binding descriptor do not change when code is republished.
		for (const thread of this.threadBanks) thread.dropParkedFrameViews();
		for (const image of images) {
			const domain = image.executionDomainId, imageIndex = domain + 1;
			const previous = this.executionImagesByDomain[imageIndex];
			this.executionImagesByDomain[imageIndex] = image;
			this.unpublishedRomMask &= ~executionDomainBit(domain);
			if (domain === SYSTEM_EXECUTION_DOMAIN_ID) this.systemImage = image;
			if (previous !== null) {
				for (const page of previous.decodedPages.values()) this.compiledCodeCache.retirePage(page);
				for (const thread of this.threadBanks) {
					if (thread.address === 0) continue;
					for (let frame = thread.firstFrame; frame !== null; frame = frame.next) {
						// A frame can fetch System code without changing its activation bank.
						if (frame.executionImage === previous) frame.executionImage = image;
						frame.decodedPage = null;
						frame.compilationEntry = true;
					}
				}
			}
			if (this.activeExecutionDomainId === domain) {
				this.latchActiveExecutionImage(domain, image);
				const frame = this.activeThread.currentFrame;
				if (frame !== null && frame.executionImage === null) frame.executionImage = image;
			}
		}
	}

	public isExecutionDomainResident(executionDomainId: ExecutionDomainId): boolean {
		return this.executionImagesByDomain[executionDomainId + 1] !== null;
	}

	private decodedPageForAddress(
		image: Blua32ExecutionImage,
		address: number, key: number, slot: number,
	): DecodedInstructionPage {
		const pages = image.decodedPages;
		const existing = pages.get(key);
		if (existing !== undefined) {
			return existing;
		}
		const binding = this.mappedPageBinding;
		this.memory.bindMappedPage(address, mappedBusSignalsForCartridgeSlot(slot) | MAPPED_BUS_INSTRUCTION_FETCH, binding);
		const page = createDecodedInstructionPage(binding);
		pages.set(binding.key, page);
		return page;
	}

	private invalidateDecodedWords(key: number, firstWord: number, endWord: number): void {
		const firstPredecessor = Math.max(0, firstWord - DECODED_DEPENDENCY_PREDECESSOR_WORDS);
		const predecessorEnd = Math.min(firstWord, DECODED_PAGE_WORDS);
		for (let index = 0; index < this.executionImagesByDomain.length; index += 1) {
			const image = this.executionImagesByDomain[index];
			if (image === null) {
				continue;
			}
			const page = image.decodedPages.get(key);
			if (page !== undefined) {
				this.compiledCodeCache.retirePage(page, firstWord, endWord);
				for (let word = firstPredecessor; word < predecessorEnd; ++word) {
					if ((page.refreshState[word] & DECODED_REFRESH_DECODE) !== 0) continue;
					const ownEnd = word + page.widths[word];
					if (ownEnd > firstWord) page.refreshState[word] = DECODED_REFRESH_DECODE;
					else if (ownEnd + 2 > firstWord && decodedDispatchCanFuse(page.ops[word])
						&& (page.compiledBlocks === null || page.compiledBlocks.entries[word] === null)) {
						page.refreshState[word] |= DECODED_REFRESH_FUSION;
					}
				}
				if (firstWord < DECODED_PAGE_WORDS) page.refreshState.fill(DECODED_REFRESH_DECODE, firstWord, endWord);
			}
		}
	}

	/** A borrowed bank, not retained across a Thread switch or fixed activation. */
	public bindThread(address: number, authored = false): Thread {
		let cached: Thread | undefined;
		if (address === this.rootThread.address) cached = this.rootThread;
		else if (address === CPU_RESET_BANK_ADDRESS) cached = this.irqThread;
		else {
			for (let i = 1; i < this.threadBanks.length; ++i) {
				const bank = this.threadBanks[i];
				if (bank.address === address) { cached = bank; break; }
			}
		}
		if (cached !== undefined) {
			// An inactive context's frame or Value backing can be edited in RAM.
			if (authored) this.bindPhysicalFrames(cached);
			return cached;
		}
		const bank = this.threadBanks[1] !== this.activeThread ? this.threadBanks[1] : this.threadBanks[2];
		bank.bindAddress(address);
		this.bindPhysicalFrames(bank);
		return bank;
	}
	public readThreadFrameDepth(address: number): number { return this.memory.readRamRecordWord(address + ThreadField.FrameDepth) & THREAD_CONTROL_COUNT_MASK; }
	public readThreadFrameAddress(address: number, index: number): number {
		return (this.memory.readRamRecordWord(address + ThreadField.FrameBlock) & RAM_RECORD_WORD_MASK) + index * FRAME_CONTROL_BYTES;
	}
	public readThreadFrameWord(address: number, index: number, field: FrameField): number {
		return this.memory.readRamRecordWord(this.readThreadFrameAddress(address, index) + field);
	}
	public readThreadRegister(address: number, frameIndex: number, registerIndex: number): Value {
		const frame = this.readThreadFrameAddress(address, frameIndex);
		const slot = (this.memory.readRamRecordWord(frame + FrameField.StackBase) & FRAME_WINDOW_MASK)
			+ (this.memory.readRamRecordWord(frame + FrameField.RegisterBase) & FRAME_WINDOW_MASK) + registerIndex;
		const block = this.memory.readRamRecordWord(address + ThreadField.StackBlock) & RAM_RECORD_WORD_MASK;
		const capacity = this.memory.readRamRecordWord(address + ThreadField.StackCapacity);
		return valueFromTag(this.memory.readRamRecordByte(block + capacity * 4 + slot), this.memory.readRamRecordWord(block + slot * 4));
	}
	public readThreadFrameExecutionDomain(address: number, index: number): ExecutionDomainId {
		return frameExecutionBank(this.readThreadFrameWord(address, index, FrameField.Flags));
	}
	public bindPhysicalFrames(thread: Thread): void {
		thread.bindFrameViews();
		for (let frame = thread.currentFrame; frame !== null; frame = frame.previous)
			frame.executionImage = this.executionImagesByDomain[frame.savedExecutionBank + 1]!;
	}

	public invalidateMappedWords(key: number, firstWord: number, endWord: number): void {
		this.invalidateDecodedWords(key, firstWord, endWord);
		if (firstWord < DECODED_DEPENDENCY_PREDECESSOR_WORDS && key >= MAPPED_PAGE_BYTE_SIZE) {
			this.invalidateDecodedWords(
				key - MAPPED_PAGE_BYTE_SIZE,
				DECODED_PAGE_WORDS + firstWord,
				DECODED_PAGE_WORDS + endWord,
			);
		}
	}

	public invalidateMappedRange(firstKey: number, endKey: number): void {
		const address = firstKey >>> 0, end = endKey >>> 0;
		const romReplaced = (address === SYSTEM_ROM_BASE && end === SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE)
			|| (address === CART_ROM_BASE && end === CART_ROM_END);
		if (romReplaced) {
			const resident = this.executionImagesByDomain[mappedPageDomainIndex(firstKey)];
			if (resident !== null && !resident.romFunctions.mappedCode)
				this.unpublishedRomMask |= executionDomainBit(resident.executionDomainId);
		}
		const invalidationStart = firstKey >= MAPPED_PAGE_BYTE_SIZE
			? firstKey - MAPPED_PAGE_BYTE_SIZE
			: 0;
		for (let imageIndex = 0; imageIndex < this.executionImagesByDomain.length; imageIndex += 1) {
			const image = this.executionImagesByDomain[imageIndex];
			if (image === null) {
				continue;
			}
			// A constant table can be in a different physical ROM from its header.
			if (romReplaced) image.constantRecordBytes = null;
			this.rebindDecodedRange(image.decodedPages, invalidationStart, endKey);
		}
	}

	private rebindDecodedRange(pages: Map<number, DecodedInstructionPage>, firstKey: number, endKey: number): void {
		for (const [key, page] of pages) {
			if (key >= firstKey && key < endKey) {
				this.compiledCodeCache.retirePage(page);
				this.memory.bindMappedPage(key >>> 0, mappedBusSignalsForCartridgeSlot(mappedPageDomainIndex(key) === 2 ? 1 : 0) | MAPPED_BUS_INSTRUCTION_FETCH, page);
				page.refreshState.fill(DECODED_REFRESH_DECODE);
			}
		}
	}

	private instructionImageForFrame(frame: CallFrame, pc: number): Blua32ExecutionImage {
		// A jump can execute System ROM without changing the caller's context,
		// cartridge chip select or privilege. Indexed operands follow the code.
		return pc < SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE ? this.systemImage : frame.executionImage;
	}

	private decodedPageForFrame(frame: CallFrame, pc: number): DecodedInstructionPage {
		const pageAddress = (pc & ~MAPPED_PAGE_BYTE_MASK) >>> 0;
		const cached = frame.decodedPage;
		if (cached !== null && cached.key === pageAddress) return cached;
		const slot = this.memory.cartridgeController.selectedSlot(this.executionBusSignals);
		const key = mappedPageAddressKey(pageAddress, slot);
		if (cached !== null && cached.key === key) {
			return cached;
		}
		const page = this.decodedPageForAddress(this.instructionImageForFrame(frame, pc), pageAddress, key, slot);
		frame.decodedPage = page;
		frame.compilationEntry = true;
		return page;
	}

	private decodeInstruction(
		frame: CallFrame,
		page: DecodedInstructionPage,
		pageOffset: number,
		pc: number,
		allowFusion: boolean,
	): boolean {
		const image = this.instructionImageForFrame(frame, pc);
		let instructionCacheable = page.cacheable;
		let bodyPage: DecodedInstructionPage | null = null;
		let width = 1;
		let op: number;
		let wideA = 0;
		let wideB = 0;
		let wideC = 0;
		let sourceWord: number;
		if (page.readBytes !== null) {
			sourceWord = readLE32(page.readBytes, page.readByteOffset + pageOffset * INSTRUCTION_BYTES);
		} else {
			const sequence = this.memory.readBusFaultSequence();
			sourceWord = this.memory.readMappedBusU32LE(pc, this.executionBusSignals | MAPPED_BUS_INSTRUCTION_FETCH);
			if (this.memory.readBusFaultSequence() !== sequence) {
				this.enterInstructionFetchException(frame, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
				return false;
			}
		}
		let bodyWord = sourceWord;
		op = instructionOpcode(sourceWord);
		let ext = sourceWord >>> 24;
		if (op === OpCode.WIDE) {
			width = 2;
			if (pageOffset === DECODED_PAGE_WORDS - 1) {
				bodyPage = this.decodedPageForFrame(frame, (pc + INSTRUCTION_BYTES) >>> 0);
				instructionCacheable = instructionCacheable && bodyPage.cacheable;
			}
			wideA = (sourceWord >>> 12) & 0x3f;
			wideB = instructionLowB(sourceWord);
			wideC = sourceWord & 0x3f;
			const bodySource = bodyPage ?? page;
			const bodyPc = (pc + INSTRUCTION_BYTES) >>> 0;
			if (bodySource.readBytes !== null) {
				bodyWord = readLE32(bodySource.readBytes, bodySource.readByteOffset + (bodyPc & MAPPED_PAGE_BYTE_MASK));
			} else {
				const sequence = this.memory.readBusFaultSequence();
				bodyWord = this.memory.readMappedBusU32LE(bodyPc, this.executionBusSignals | MAPPED_BUS_INSTRUCTION_FETCH);
				if (this.memory.readBusFaultSequence() !== sequence) {
					this.enterInstructionFetchException(frame, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
					return false;
				}
			}
			op = instructionOpcode(bodyWord);
			ext = bodyWord >>> 24;
		}
		const unchanged = page.widths[pageOffset] !== 0
			&& page.sourceWords[pageOffset] === sourceWord
			&& page.bodyWords[pageOffset] === bodyWord
			&& page.widths[pageOffset] === width;
		if (!unchanged) {
			const aLow = (bodyWord >>> 12) & 0x3f;
			const bLow = instructionLowB(bodyWord);
			const cLow = bodyWord & 0x3f;
			page.widths[pageOffset] = width;
			page.sourceWords[pageOffset] = sourceWord;
			page.bodyWords[pageOffset] = bodyWord;
			page.ops[pageOffset] = op;
			if (OPCODE_USES_DISP[op] !== 0) {
				page.a[pageOffset] = (wideA << MAX_OPERAND_BITS) | aLow;
				page.b[pageOffset] = (wideB << MAX_OPERAND_BITS) | bLow;
				page.c[pageOffset] = (wideC << MAX_OPERAND_BITS) | cLow;
				page.operandByte[pageOffset] = ext;
				if (page.c[pageOffset] > MemoryAccessKind.Value
					&& (op === OpCode.LOAD_MEM_D || op === OpCode.STORE_MEM_D)) {
					page.ops[pageOffset] = DecodedDispatchOp.ReservedInstruction;
				}
			} else if (OPCODE_USES_BX[op] !== 0) {
				page.a[pageOffset] = (wideA << MAX_OPERAND_BITS) | aLow;
				const bx = instructionBx(bodyWord, wideB);
				switch (op) {
					case OpCode.KSMI:
						page.sbx[pageOffset] = instructionSignedBx(bx, width);
						break;
					case OpCode.JMP:
					case OpCode.JAL:
					case OpCode.JMPIF:
					case OpCode.JMPIFNOT:
						page.bx[pageOffset] = instructionBranchTarget(pc, width, bx);
						break;
					default:
						page.bx[pageOffset] = bx;
						break;
				}
				if (op === OpCode.LOADK && (bx >= image.constWords.length || image.constTags[bx] === ValueTag.UnboundStringLiteral)) {
					page.ops[pageOffset] = DecodedDispatchOp.ReservedInstruction;
				}
			} else {
				page.a[pageOffset] = (wideA << BASE_OPERAND_A_BITS) | ((ext >>> 6) << MAX_OPERAND_BITS) | aLow;
				const rawB = (wideB << BASE_OPERAND_BC_BITS) | (((ext >>> 3) & 7) << MAX_OPERAND_BITS) | bLow;
				const rawC = (wideC << BASE_OPERAND_BC_BITS) | ((ext & 7) << MAX_OPERAND_BITS) | cLow;
				const rkOperands = OPCODE_RK_OPERANDS[op];
				page.b[pageOffset] = (rkOperands & RK_OPERAND_B) !== 0
					? signExtend(rawB, BASE_OPERAND_BC_BITS + ((width - 1) * MAX_OPERAND_BITS)) : rawB;
				page.c[pageOffset] = (rkOperands & RK_OPERAND_C) !== 0
					? signExtend(rawC, BASE_OPERAND_BC_BITS + ((width - 1) * MAX_OPERAND_BITS)) : rawC;
				if (isReservedOpcode(op)
					|| (op === OpCode.MOV && (rawC === 1 || rawC > ValueMoveKind.SetTopImmediate))
					|| (op === OpCode.JREG && rawC > RegisterJumpMode.Link)
					|| (rawC > MemoryAccessKind.Value && (op === OpCode.LOAD_MEM || op === OpCode.STORE_MEM))) {
					page.ops[pageOffset] = DecodedDispatchOp.ReservedInstruction;
				} else {
					const constantCount = image.constWords.length;
					if (-page.b[pageOffset] > constantCount || -page.c[pageOffset] > constantCount
						|| (page.b[pageOffset] < 0 && image.constTags[-1 - page.b[pageOffset]] === ValueTag.UnboundStringLiteral)
						|| (page.c[pageOffset] < 0 && image.constTags[-1 - page.c[pageOffset]] === ValueTag.UnboundStringLiteral)) {
						page.ops[pageOffset] = DecodedDispatchOp.ReservedInstruction;
					}
				}
				if (op === OpCode.MOV && rawC === ValueMoveKind.AddBase)
					page.b[pageOffset] = signExtend(rawB, BASE_OPERAND_BC_BITS + (width - 1) * MAX_OPERAND_BITS);
			}
			page.requiredSlots[pageOffset] = page.ops[pageOffset] === op
				? fixedRegisterExtent(op, page.a[pageOffset], page.b[pageOffset], page.c[pageOffset]) : 0;
		}
		page.dispatchOps[pageOffset] = page.ops[pageOffset];
		page.dispatchCycles[pageOffset] = decodedInstructionBaseCycles(page, pageOffset);
		page.refreshState[pageOffset] = instructionCacheable ? 0 : DECODED_REFRESH_DECODE;
		if (instructionCacheable && page.writeWatches !== null) {
			page.writeWatches.armWord(page.writeWatchIndex, pageOffset);
			if (width === 2 && bodyPage === null) page.writeWatches.armWord(page.writeWatchIndex, pageOffset + 1);
		}
		if (instructionCacheable && bodyPage !== null && bodyPage.writeWatches !== null) {
			bodyPage.writeWatches.armWord(bodyPage.writeWatchIndex, 0);
		}
		const observed = this.instructionObserver?.points[image.executionDomainId + 1];
		if (observed?.has(pc)) {
			page.dispatchOps[pageOffset] = DecodedDispatchOp.Observe;
			page.dispatchCycles[pageOffset] = 0;
			return true;
		}
		if (instructionCacheable && this.executionBackend === CpuExecutionBackend.JavaScript
			&& compiledBlockSupports(page.ops[pageOffset], page.c[pageOffset])) {
			if (page.compiledBlocks === null) page.compiledBlocks = new CompiledBlockPage();
			page.compiledBlocks.visits[pageOffset] = 0;
			page.dispatchOps[pageOffset] = DecodedDispatchOp.CompiledWarm;
			return true;
		}
		const fusionCandidate = decodedDispatchCanFuse(page.ops[pageOffset]);
		if (!allowFusion) {
			if (fusionCandidate && instructionCacheable) {
				page.refreshState[pageOffset] = DECODED_REFRESH_FUSION;
			}
			return true;
		}
		if (!fusionCandidate || !instructionCacheable) {
			return true;
		}
		const nextPc = (pc + width * INSTRUCTION_BYTES) >>> 0;
		const nextPageOffset = (nextPc & MAPPED_PAGE_BYTE_MASK) >>> 2;
		const samePage = nextPageOffset > pageOffset;
		if (observed?.has(nextPc) || (!samePage && this.instructionImageForFrame(frame, nextPc) !== image)) return true;
		const nextPage = samePage ? page : this.decodedPageForFrame(frame, nextPc);
		if (!nextPage.cacheable) {
			return true;
		}
		const nextRefreshState = nextPage.refreshState[nextPageOffset];
		if ((nextRefreshState & DECODED_REFRESH_DECODE) !== 0) {
			if (nextPageOffset === DECODED_PAGE_WORDS - 1) {
				page.refreshState[pageOffset] = DECODED_REFRESH_FUSION;
				return true;
			}
			// Lookahead may inspect only fully backed memory, never a faulting bus access.
			// The last-word exclusion above keeps a WIDE body in that same backing page.
			if (nextPage.readBytes === null) {
				return true;
			}
			if (!this.decodeInstruction(
				frame,
				nextPage,
				nextPageOffset,
				nextPc,
				false,
			)) {
				return false;
			}
			if ((nextPage.refreshState[nextPageOffset] & DECODED_REFRESH_DECODE) !== 0) {
				return true;
			}
		}
		page.dispatchOps[pageOffset] = decodedDispatchOp(
			page.ops[pageOffset],
			nextPage.ops[nextPageOffset],
		);
		return true;
	}

	private readFunctionRecord(
		image: Blua32ExecutionImage,
		address: number,
		busSignals: MappedBusSignals,
	): boolean {
		const latch = this.functionRecordLatch;
		latch.image = image;
		latch.functionAddress = address;
		latch.executionDomainId = image.executionDomainId;

		const directory = image.romFunctions;
		if (!directory.mappedCode) {
			if ((this.unpublishedRomMask & executionDomainBit(image.executionDomainId)) !== 0) return false;
			const lane = romFunctionVersionLane(directory, address);
			if (lane >= 0) {

				latch.codeAddress = directory.versions[lane + RomFunctionLane.FirstPc];
				latch.maxStack = directory.versions[lane + RomFunctionLane.MaxStack];

				return true;
			}
			if (((address - SYSTEM_ROM_BASE) >>> 0) < SYSTEM_ROM_SIZE || ((address - CART_ROM_BASE) >>> 0) < CART_ROM_SIZE) return false;
		}
		const view = this.executionReadView;
		if (this.memory.bindMappedReadView(address, BLUA32_FUNCTION_RECORD_SIZE, busSignals, view)) {

			const bytes = view.bytes;
			const recordByteOffset = view.byteOffset;
			latch.codeAddress = readLE32(
				bytes,
				recordByteOffset + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
			);
			latch.maxStack = readLE32(
				bytes,
				recordByteOffset + BLUA32_FUNCTION_MAX_STACK_OFFSET,
			);

			return admitsFunctionPc(image.romFunctions, address, latch.codeAddress);
		}
		const faultSequence = this.memory.readBusFaultSequence();
		latch.codeAddress = this.memory.readMappedBusU32LE(
			(address + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET) >>> 0,
			busSignals,
		);
		latch.maxStack = this.memory.readMappedBusU32LE(
			(address + BLUA32_FUNCTION_MAX_STACK_OFFSET) >>> 0,
			busSignals,
		);

		return this.memory.readBusFaultSequence() === faultSequence && admitsFunctionPc(image.romFunctions, address, latch.codeAddress);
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

	public systemResetInhibited(): boolean {
		return this.fixedInterruptDefersReset() || (this.cop0Words[COP0_STATUS] & CPU_STATUS_INHIBIT_RESET) !== 0;
	}

	public systemResetInput(): boolean {
		return this.systemResetInputHigh;
	}

	public setSystemResetInput(requested: boolean): void {
		this.systemResetInputHigh = requested;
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

	// The existing physical root address is the bank selector carried in snapshots.
	private resetBankSelected(): boolean {
		return this.activeThread.address === CPU_RESET_BANK_ADDRESS;
	}

	public fixedInterruptActive(): boolean {
		return this.activeThread === this.irqThread;
	}

	public fixedInterruptDefersReset(): boolean {
		return this.fixedInterruptActive() && !this.hardHalted;
	}

	private executingSystemRom(): boolean {
		return this.activeExecutionDomainId === SYSTEM_EXECUTION_DOMAIN_ID
			&& ((this.currentInstructionPc - SYSTEM_ROM_BASE) >>> 0) < SYSTEM_ROM_SIZE;
	}

	// The scalar and generated backends retire the same control write.
	private executeControlWrite(frame: CallFrame, source: number, field: number): void {
		if (this.isUserMode()) {
			this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			return;
		}
		if (source >= frame.registers.capacity()) { this.faultRegisterExtent(frame, source + 1); return; }
		const value = frame.registers.getPayload(source);
		switch (field) {
			case COP0_STATUS: {
				const previous = this.cop0Words[COP0_STATUS];
				this.cop0Words[COP0_STATUS] = value;
				if ((previous & ~value & CPU_STATUS_INHIBIT_RESET) !== 0 && this.systemResetInputHigh) this.requestYield();
				return;
			}
			case COP0_EPC:
			case COP0_STRING_INDEX_TABLE: this.cop0Words[field] = value; return;
			case COP0_EXEC: this.executeFunctionAddress(value); return;
			case COP0_CONTEXT: this.activateRootContext(value); return;
			case COP0_CURRENT: this.selectExecutionContext(frame, value); return;
			case COP0_RAM_END: this.selectRamEnd(frame, value); return;
			case COP0_SYSTEM_VECTOR:
			case COP0_IRQ_VECTOR: this.installSystemVector(frame, value, field); return;
			case COP0_EXCEPTION_TARGET: this.transferExceptionVector(frame, value); return;
			case COP0_PREVIOUS_ACTIVE:
			case COP0_BAD_ADDRESS:
			case COP0_WINDOW_REQUEST:
			case COP0_SVC_OPERANDS:
			case COP0_EVENT_CYCLES:
			case COP0_CAUSE: return;
			default: this.hardHalt(); return;
		}
	}

	private selectRamEnd(frame: CallFrame, address: number): void {
		if (!this.executingSystemRom()) {
			this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			return;
		}
		const end = (address & ~(HEAP_PAGE_SIZE - 1)) >>> 0;
		if (end < DYNAMIC_RAM_BASE || end > RAM_BASE + this.memory.ramByteCount() - RUNTIME_MANAGEMENT_SIZE) {
			this.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, address);
			return;
		}
		this.memory.setRamBusEnd(end);
		this.requestYield();
	}

	private selectExecutionContext(frame: CallFrame, address: number): void {
		if (!this.executingSystemRom() || this.resetBankSelected()) {
			this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			return;
		}
		if ((address & 3) !== 0 || address < this.memory.ramBusEnd()
			|| !this.memory.isRamRange(address, THREAD_HEAP_BYTES, true)) {
			this.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, address);
			return;
		}
		this.activeThread = this.bindThread(address, true);
		this.resumeFrameBank();
		this.threadSwitchRequested = this.yieldRequested = true;
	}

	private activateRootContext(address: number): void {
		const memory = this.memory;
		if (this.fixedInterruptActive() || !this.resetBankSelected() || this.isUserMode() || this.activeThread.frameDepth !== 1
			|| (address & 3) !== 0 || address < memory.ramBusEnd() || !memory.isRamRange(address, THREAD_HEAP_BYTES, true)) {
			this.hardHalt();
			return;
		}
		const stack = memory.readRamRecordWord(address + ThreadField.StackBlock);
		const values = memory.readRamRecordWord(address + ThreadField.StackCapacity);
		const frames = memory.readRamRecordWord(address + ThreadField.FrameBlock);
		const frameCount = memory.readRamRecordWord(address + ThreadField.FrameCapacity);
		if (memory.readRamRecordWord(address + ThreadField.FrameDepth) !== 1 || frameCount < 2 || frameCount > MAIN_RAM_SIZE / FRAME_CONTROL_BYTES || values > MAX_THREAD_VALUE_SLOTS
			|| ((stack | frames) & 3) !== 0 || stack < memory.ramBusEnd() || frames < memory.ramBusEnd()
			|| !memory.isRamRange(stack, values * THREAD_STACK_SLOT_BYTES, true)
			|| !memory.isRamRange(frames, frameCount * FRAME_CONTROL_BYTES, true)) {
			this.hardHalt();
			return;
		}
		const pc = memory.readRamRecordWord(frames + FrameField.Pc);
		const fn = memory.readRamRecordWord(frames + FrameField.Function);
		const flags = memory.readRamRecordWord(frames + FrameField.Flags);
		if (frameExecutionBank(flags) !== SYSTEM_EXECUTION_DOMAIN_ID || pc >= SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE
			|| !admitsFunctionPc(this.systemImage.romFunctions, fn, pc)) {
			this.hardHalt();
			return;
		}
		const image = this.systemImage;
		const binding = executionImageBindingOffset(SYSTEM_EXECUTION_DOMAIN_ID);
		const strings = memory.readRamRecordWord(binding + EXECUTION_IMAGE_BINDING_STRINGS_OFFSET), slots = image.constantStringSlots;
		for (let index = 0; index < slots.length; ++index) {
			const id = memory.readRamRecordWord(strings + 4 * index), slot = slots[index];
			image.constTags[slot] = ValueTag.String;
			image.constWords[slot] = id;
		}
		this.compiledCodeCache.retireAll();
		for (const page of image.decodedPages.values()) {
			page.widths.fill(0);
			page.refreshState.fill(DECODED_REFRESH_DECODE);
		}
		memory.writeRamRecordWord(CPU_RESET_BANK_ADDRESS + ThreadField.FrameDepth, 0);
		this.activeThread.stackTop = 0;
		this.bindFixedIrqBank();
		this.rootThread.bindAddress(address);
		this.bindPhysicalFrames(this.rootThread);
		this.cop0Words[COP0_CONTEXT] = 0;
		this.cop0Words[COP0_PREVIOUS_ACTIVE] = 0;
		this.requestYield();
	}

	private installSystemVector(frame: CallFrame, address: number, field: number): void {
		// Supervisor status alone is not authority: the cartridge vector also
		// executes with the current user bit clear.
		if (!this.executingSystemRom()) {
			this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			return;
		}
		const directory = this.systemImage.romFunctions;
		const lane = directory.mappedCode ? -1 : romFunctionVersionLane(directory, address);
		if (lane < 0
			|| directory.versions[lane + RomFunctionLane.FirstPc] >= directory.versions[lane + RomFunctionLane.EndPc]) {
			this.enterSynchronousAddressException(frame, (address & 3) !== 0
				? CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD : CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, address);
			return;
		}
		if (field === COP0_IRQ_VECTOR) this.memory.writeRamRecordWord(CPU_IRQ_VECTOR_ADDRESS, address);
		else this.cop0Words[COP0_SYSTEM_VECTOR] = address;
	}

	private transferExceptionVector(frame: CallFrame, target: number): void {
		if (!this.executingSystemRom()) {
			this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
			return;
		}
		if (!frame.isExceptionFrame) {
			this.hardHalt();
			return;
		}
		const address = target & CPU_EXCEPTION_TARGET_ADDRESS_MASK;
		const signals = mappedBusSignalsForCartridgeSlot(target >>> CPU_EXCEPTION_TARGET_SOCKET_SHIFT);
		if (!this.readFunctionRecordOnBus(this.systemImage, address, signals)) {
			this.hardHalt();
			return;
		}
		// Only the outer fixed exception can transfer into the retained frame bank.
		const resumesContext = this.fixedInterruptActive() && frame.previous === null;
		if (this.resetBankSelected() && this.functionRecordLatch.executionDomainId >= 0 && !resumesContext) {
			this.hardHalt();
			return;
		}
		const nmi = frame.isNonMaskableExceptionFrame;
		this.activeThread.leaveFrame();
		if (resumesContext) this.resumeInterruptedContext();
		this.enterDirectFrame(this.cop0Words[COP0_EPC], nmi);
	}

	private resumeInterruptedContext(): void {
		const context = this.memory.readRamRecordWord(CPU_INTERRUPTED_CONTEXT_ADDRESS);
		this.memory.writeRamRecordPair(CPU_INTERRUPTED_CONTEXT_ADDRESS, 0, 0);
		const thread = this.bindThread(context);
		if (thread.currentFrameViewMatches()) thread.bindStack(true);
		else this.bindPhysicalFrames(thread);
		this.activeThread = thread;
		this.threadSwitchRequested = this.yieldRequested = true;
	}

	private executeFunctionAddress(functionAddress: number): void {
		// Publish a receiving bank before a normal execution transfer.
		const fixed = this.fixedInterruptActive();
		if (!fixed && this.resetBankSelected()) { this.hardHalt(); return; }
		if (!this.readFunctionRecordOnBus(this.activeExecutionImage, functionAddress, MAPPED_BUS_MASTER_CPU)) {
			this.hardHalt();
			return;
		}
		const image = this.functionRecordLatch.image;
		if (fixed) {
			this.irqThread.discardFrames();
			this.resumeInterruptedContext();
		}
		this.activeThread.discardFrames();
		this.latchActiveExecutionImage(image.executionDomainId, image);
		this.programExecutionDomainId = image.executionDomainId;
		const cartridgeEntry = image.executionDomainId >= 0;
		this.cop0Words[COP0_STATUS] = cartridgeEntry ? CPU_STATUS_CART_ENTRY : CPU_STATUS_SYSTEM_ENTRY;
		this.haltedUntilIrqFrameDepth = -1;
		this.haltedUntilIrqThread = 0;
		this.interruptEventPending = false;
		this.memoryWriteBlocked = false;
		this.memoryWriteBlockedAddress = 0;
		this.pendingMemory.kind = PendingMemoryKind.None;
		this.hardHalted = false;
		this.yieldRequested = false;
		this.enterDirectFrame();
	}

	private faultRegisterExtent(frame: CallFrame, count: number): void {
		frame.pc = this.currentInstructionPc;
		this.cop0Words[COP0_BAD_ADDRESS] = frame.registerStackBase + count;
		this.cop0Words[COP0_WINDOW_REQUEST] = 0x80000000;
		this.enterException(this.systemImage, this.cop0Words[COP0_SYSTEM_VECTOR], CPU_CAUSE_CODE_REGISTER_WINDOW, this.currentInstructionPc);
	}

	public requestRegisterWindow(valueEnd: number, frameEnd: number): void {
		this.cop0Words[COP0_BAD_ADDRESS] = valueEnd;
		this.cop0Words[COP0_WINDOW_REQUEST] = frameEnd;
		this.enterException(this.systemImage, this.cop0Words[COP0_SYSTEM_VECTOR], CPU_CAUSE_CODE_REGISTER_WINDOW, this.activeThread.currentFrame!.pc);
	}

	public requestYield(): void {
		this.yieldRequested = true;
	}

	public setInstructionObserver(binding: InstructionObserverBinding | null): void {
		this.instructionObserver = binding;
		// Also invalidate predecessors: an old fused dispatch may cross a newly observed PC.
		for (const image of this.executionImagesByDomain) {
			if (image === null) continue;
			for (const page of image.decodedPages.values()) {
				this.compiledCodeCache.retirePage(page);
				page.refreshState.fill(DECODED_REFRESH_DECODE);
			}
		}
	}

	public setExecutionHook(
		hook: ExecutionHook | null,
		domainMask: ExecutionDomainMask,
		preMaskableInterruptDomainMask: ExecutionDomainMask,
	): void {
		this.executionHook = hook;
		this.executionHookDomainMask = domainMask;
		this.preMaskableInterruptExecutionHookDomainMask = preMaskableInterruptDomainMask;
		this.runUntilDepthEntry = hook === null
			? this.runUntilDepthNormal
			: this.runUntilDepthInstrumented;
	}

	public haltUntilIrq(): void {
		if (this.interruptEventPending) {
			this.interruptEventPending = false;
			return;
		}
		this.haltedUntilIrqFrameDepth = this.activeThread.frameDepth;
		this.haltedUntilIrqThread = this.activeThread.address;
		this.yieldRequested = false;
	}

	private hardHalt(): void {
		this.hardHalted = true;
		this.haltedUntilIrqFrameDepth = -1;
		this.haltedUntilIrqThread = 0;
		this.yieldRequested = false;
	}


	public clearHaltUntilIrq(): void {
		this.haltedUntilIrqFrameDepth = -1;
		this.haltedUntilIrqThread = 0;
		this.yieldRequested = false;
	}

	public isHaltedUntilIrq(): boolean {
		return this.haltedUntilIrqThread === this.activeThread.address && this.haltedUntilIrqFrameDepth === this.activeThread.frameDepth;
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

	public canAcceptMaskableInterruptLine(): boolean {
		return (this.cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) !== 0
			&& this.irqController.hasAssertedMaskableInterruptLine();
	}

	public hasFramesAbove(context: number, depth: number): boolean {
		return (this.fixedInterruptActive() && this.memory.readRamRecordWord(CPU_INTERRUPTED_CONTEXT_ADDRESS) === context)
			|| this.readThreadFrameDepth(context) > depth;
	}

	public peekPendingInterrupt(): AcceptedInterruptKind {
		if (this.fixedInterruptActive()) return AcceptedInterruptKind.None;
		if (this.nonMaskableInterruptPending) {
			return AcceptedInterruptKind.NonMaskable;
		}
		if (this.canAcceptMaskableInterruptLine()) {
			return AcceptedInterruptKind.Maskable;
		}
		return AcceptedInterruptKind.None;
	}

	public enterPendingInterrupt(): boolean {
		if (this.fixedInterruptActive() || this.pendingMemory.kind !== PendingMemoryKind.None) return false;
		if (this.nonMaskableInterruptPending) {
			this.nonMaskableInterruptPending = false;
			const hadHaltLatch = this.haltedUntilIrqFrameDepth >= 0;
			const returnCauseWord = this.cop0Words[COP0_CAUSE];
			const returnEpcWord = this.cop0Words[COP0_EPC];
			const returnBadAddressWord = this.cop0Words[COP0_BAD_ADDRESS];
			const returnExceptionDomainWord = this.exceptionDomainWord;
			this.clearHaltAfterAcceptedInterrupt();
			this.enterException(
				this.systemImage,
				this.cop0Words[COP0_SYSTEM_VECTOR],
				CPU_CAUSE_NMI,
				this.activeThread.currentFrame!.pc,
			);
			this.nmiReturnCauseWord = returnCauseWord;
			this.nmiReturnEpcWord = returnEpcWord;
			this.nmiReturnBadAddressWord = returnBadAddressWord;
			this.nmiReturnExceptionDomainWord = returnExceptionDomainWord;
			if (!hadHaltLatch) this.interruptEventPending = true;
			return true;
		}
		const enabledFlags = (this.cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) !== 0
			? this.irqController.enabledPendingFlags() : 0;
		if (enabledFlags !== 0) {
			const user = this.isUserMode(), canDetach = !this.resetBankSelected();
			const irqVector = user && canDetach ? this.memory.readRamRecordWord(CPU_IRQ_VECTOR_ADDRESS) : 0;
			const domain = user && irqVector === 0 ? this.programExecutionDomainId : SYSTEM_EXECUTION_DOMAIN_ID;
			const image = this.executionImageForDomain(domain)!;
			const vector = irqVector !== 0 ? irqVector : image.irqFunctionAddress;
			const epc = this.activeThread.currentFrame!.pc;
			const accepted = enabledFlags | (this.isHaltedUntilIrq() ? CPU_INTERRUPT_STATE_HALT : 0);
			if (this.haltedUntilIrqFrameDepth < 0) this.interruptEventPending = true;
			this.clearHaltAfterAcceptedInterrupt();
			this.latchExceptionEntry(CPU_CAUSE_IRQ, epc);
			if (!this.readFunctionRecordOnBus(image, vector, CPU.executionBusSignalsForDomain(domain))) {
				this.hardHalt();
				return true;
			}
			if (canDetach && (irqVector !== 0 || !user)) {
				this.memory.writeRamRecordPair(CPU_INTERRUPTED_CONTEXT_ADDRESS, this.activeThread.address, accepted);
				this.activeThread = this.irqThread;
			}
			this.enterDirectFrame(epc);
			return true;
		}
		return false;
	}

	private enterSynchronousException(interruptedFrame: CallFrame, causeWord: number): CallFrame | null {
		interruptedFrame.pc = this.currentInstructionPc;
		return this.enterException(this.systemImage, this.cop0Words[COP0_SYSTEM_VECTOR], causeWord, this.currentInstructionPc);
	}

	private enterSynchronousAddressException(interruptedFrame: CallFrame, causeWord: number, address: number): void {
		this.cop0Words[COP0_BAD_ADDRESS] = address >>> 0;
		this.enterSynchronousException(interruptedFrame, causeWord);
	}

	private enterInstructionFetchException(interruptedFrame: CallFrame, causeWord: number, pc: number): void {
		this.instructionBudgetRemaining -= 1;
		interruptedFrame.pc = pc;
		this.enterException(this.systemImage, this.cop0Words[COP0_SYSTEM_VECTOR], causeWord, pc);
	}

	private executeSupervisorCall(frame: CallFrame, source: number, window: number): void {
		const extent = source + Math.max(1, window);
		if (extent > frame.registers.capacity()) { this.faultRegisterExtent(frame, extent); return; }
		this.cop0Words[COP0_SVC_OPERANDS] = source | (window << 16);
		this.enterException(this.systemImage, this.cop0Words[COP0_SYSTEM_VECTOR], CPU_CAUSE_CODE_SYSCALL, frame.pc);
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
		frame.thread.leaveFrame();
		if (this.fixedInterruptActive() && this.irqThread.frameDepth === 0) this.resumeInterruptedContext();
		const caller = this.activeThread.currentFrame;
		this.resumeFrameBank();
		this.cop0Words[COP0_STATUS] = ((this.cop0Words[COP0_STATUS] & ~CPU_STATUS_RFE_RESTORE_MASK)
			| ((this.cop0Words[COP0_STATUS] >> 2) & CPU_STATUS_RFE_RESTORE_MASK)) >>> 0;
		if (caller) {
			caller.pc = returnPc;
			caller.compilationEntry = true;
		}
		if (returnFromNmi) {
			this.cop0Words[COP0_CAUSE] = this.nmiReturnCauseWord;
			this.cop0Words[COP0_EPC] = this.nmiReturnEpcWord;
			this.cop0Words[COP0_BAD_ADDRESS] = this.nmiReturnBadAddressWord;
			this.exceptionDomainWord = this.nmiReturnExceptionDomainWord;
		}
	}

	private enterException(
		vectorImage: Blua32ExecutionImage,
		functionAddress: number,
		causeWord: number,
		epcWord: number,
	): CallFrame | null {
		this.latchExceptionEntry(causeWord, epcWord);
		if (this.fixedInterruptActive()) {
			// A second synchronous fault cannot enter another detached context.
			this.hardHalt();
			return null;
		}
		if (vectorImage === this.systemImage && !this.resetBankSelected()) this.detachExceptionContext(0);
		return this.placeExceptionVector(vectorImage, functionAddress, causeWord === CPU_CAUSE_NMI, epcWord);
	}

	private detachExceptionContext(state: number): void {
		this.memory.writeRamRecordPair(CPU_INTERRUPTED_CONTEXT_ADDRESS, this.activeThread.address, state);
		this.activeThread = this.irqThread;
		this.threadSwitchRequested = this.yieldRequested = true;
	}

	private latchExceptionEntry(causeWord: number, epcWord: number): void {
		this.exceptionDomainWord = this.activeExecutionDomainId >>> 0;
		this.cop0Words[COP0_EPC] = epcWord >>> 0;
		this.cop0Words[COP0_CAUSE] = causeWord >>> 0;
		this.cop0Words[COP0_STATUS] = ((this.cop0Words[COP0_STATUS] & ~CPU_STATUS_MODE_STACK_MASK)
			| ((this.cop0Words[COP0_STATUS] << 2) & CPU_STATUS_MODE_STACK_MASK)) >>> 0;
		this.yieldRequested = false;
	}

	private placeExceptionVector(vectorImage: Blua32ExecutionImage, functionAddress: number, nmi: boolean, epcWord: number): CallFrame | null {
		if (!this.readFunctionRecordOnBus(vectorImage, functionAddress, CPU.executionBusSignalsForDomain(vectorImage.executionDomainId))) {
			this.hardHalt();
			return null;
		}
		return this.enterDirectFrame(epcWord, nmi);
	}


	// Direct machine entry binds the sampled Function and no capture environment.
	private enterDirectFrame(epcWord?: number, nmi = false): CallFrame | null {
		const entry = this.functionRecordLatch;
		const { functionAddress, codeAddress, maxStack, executionDomainId } = entry;
		const thread = this.activeThread, base = thread.stackTop;
		const capacity = Math.max(1, maxStack);
		const end = base + capacity;
		const exception = epcWord !== undefined, boardBank = thread.address === CPU_RESET_BANK_ADDRESS;
		const controls = exception ? 1 : 2;
		if (end > MAX_THREAD_VALUE_SLOTS || (boardBank
			? end > CPU_FIXED_VALUE_COUNT || thread.frameDepth + controls > CPU_FIXED_FRAME_COUNT
			: !thread.frameSpaceFits(end, controls))) {
			this.hardHalt();
			return null;
		}
		const image = entry.image!;
		const frame = thread.acquireFrame();
		frame.executionImage = image;
		frame.decodedPage = null;
		frame.initializeControl(functionAddress, codeAddress, epcWord ?? codeAddress, executionDomainId,
			0, base, capacity);
		if (epcWord !== undefined) frame.enterException(nmi);
		thread.stackTop = end;
		thread.enterFrame(frame);
		this.latchActiveExecutionImage(executionDomainId, image);
		return frame;
	}

	private clearHaltAfterAcceptedInterrupt(): void {
		this.haltedUntilIrqFrameDepth = -1;
		this.haltedUntilIrqThread = 0;
	}

	public getFrameDepth(): number {
		return this.activeThread.frameDepth;
	}

	private remainingDeviceCycles(): number {
		// Bare CPU execution supplies only an explicit clock horizon.
		return this.deviceClock === null
			? Math.max(0, this.instructionBudgetRemaining)
			: this.deviceClock.cyclesUntilDeadline();
	}

	public runUntilDepth(targetDepth: number, instructionBudget: number, target: number = this.rootThread.address,
		_kind = CpuRunKind.Direct, deviceClock: DeviceScheduler | null = null): RunResult {
		if (this.unpublishedRomMask !== 0) throw new Error('Installed ROM must be published before CPU execution.');
		this.deviceClock = deviceClock;
		try {
			for (;;) {
				const result = this.runUntilDepthEntry(this.activeThread.address === target ? targetDepth : 0, instructionBudget);
				if (!this.threadSwitchRequested) return result;
				this.threadSwitchRequested = false;
				this.yieldRequested = false;
				instructionBudget = this.instructionBudgetRemaining;
				if (instructionBudget <= 0) return RunResult.Yielded;
			}
		} finally {
			this.deviceClock = null;
		}
	}

	private runUntilDepthNormal(targetDepth: number, instructionBudget: number): RunResult {
		this.instructionBudgetRemaining = instructionBudget;
		const thread = this.activeThread, canInterrupt = !this.fixedInterruptActive();
		let scalarFrame: CallFrame | null = null, nextPc = 0;
		try {
			while (thread.frameDepth > targetDepth) {
				try {
					if (this.instructionBudgetRemaining > 0 && !this.memoryWriteBlocked && !this.hardHalted
						&& !this.yieldRequested && !this.isHaltedUntilIrq()) {
						this.resumePendingMemoryOperation();
					}
					while (scalarFrame !== null || thread.frameDepth > targetDepth) {
						if (this.hardHalted
							|| (this.haltedUntilIrqThread === this.activeThread.address && this.haltedUntilIrqFrameDepth === thread.frameDepth)
							|| this.memoryWriteBlocked) {
							return RunResult.Halted;
						}
						if (this.yieldRequested) {
							this.yieldRequested = false;
							return RunResult.Yielded;
						}
						if (this.instructionBudgetRemaining <= 0) {
							return RunResult.Yielded;
						}
						const frame = scalarFrame ?? thread.currentFrame!;
						const activation = frame.executionImage;
						if (activation !== null && this.activeExecutionImage !== activation) this.latchActiveExecutionImage(activation.executionDomainId, activation);
						if (canInterrupt && (this.nonMaskableInterruptPending || this.canAcceptMaskableInterruptLine())) {
								if (scalarFrame !== null) { this.publishScalarFrontier(scalarFrame, nextPc); scalarFrame = null; }
							this.enterPendingInterrupt();
							if (thread !== this.activeThread) {
								this.threadSwitchRequested = true;
								return RunResult.Yielded;
							}
							continue;
						}
						let pc = scalarFrame === null ? frame.pc : nextPc;
						if ((pc & (INSTRUCTION_BYTES - 1)) !== 0) {
							if (scalarFrame !== null) { this.publishScalarFrontier(scalarFrame, nextPc); scalarFrame = null; }
							this.cop0Words[COP0_BAD_ADDRESS] = pc;
							this.enterInstructionFetchException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, pc);
							continue;
						}
						if (activation === null || (this.resetBankSelected() && pc >= SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE)) {
							if (scalarFrame !== null) { this.publishScalarFrontier(scalarFrame, nextPc); scalarFrame = null; }
							this.cop0Words[COP0_BAD_ADDRESS] = pc;
							this.enterInstructionFetchException(frame, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
							continue;
						}
						const image = this.instructionImageForFrame(frame, pc);
						const page = this.decodedPageForFrame(frame, pc);
						for (;;) {
							const pageOffset = (pc & MAPPED_PAGE_BYTE_MASK) >>> 2;
							const refreshState = page.refreshState[pageOffset];
							let rewritten = false, cacheableFetch = true;
							if (refreshState !== 0) {
								rewritten = (refreshState & DECODED_REFRESH_DECODE) !== 0 && page.widths[pageOffset] !== 0;
								if (scalarFrame !== null) { this.publishScalarFrontier(scalarFrame, nextPc); scalarFrame = null; }
								if (!this.decodeInstruction(frame, page, pageOffset, pc, true)) break;
								cacheableFetch = (page.refreshState[pageOffset] & DECODED_REFRESH_DECODE) === 0;
							}
							const width = page.widths[pageOffset];
							const dispatchOp = page.dispatchOps[pageOffset];
							this.currentInstructionPc = pc;
							nextPc = (pc + width * INSTRUCTION_BYTES) >>> 0;
							if (SCALAR_LOCAL_PC[dispatchOp] || (dispatchOp === OpCode.MOV
								&& page.c[pageOffset] <= ValueMoveKind.SetTopImmediate)
								|| dispatchOp === OpCode.JREG
								|| dispatchOp === OpCode.JMP) {
								if (scalarFrame === null) this.scalarRegisterTop = frame.top;
								scalarFrame = frame;
							} else {
								if (scalarFrame === null) frame.pc = nextPc;
								else this.publishScalarFrontier(frame, nextPc);
								scalarFrame = null;
							}
							this.lastExecutionDomainId = image.executionDomainId;
							this.lastPc = (nextPc - INSTRUCTION_BYTES) >>> 0;
							this.instructionBudgetRemaining -= page.dispatchCycles[pageOffset];
							const result = this.executeInstruction(
								frame,
								image,
								page,
								pageOffset,
								dispatchOp,
								targetDepth,
								rewritten,
							);
							if (result !== undefined) nextPc = result;
							// Remain local only within the selected cacheable page.
							// An uncached bus fetch can itself raise a device edge.
							if (scalarFrame === null || !cacheableFetch || this.instructionBudgetRemaining <= 0
								|| ((pc ^ nextPc) & ~MAPPED_PAGE_BYTE_MASK) !== 0) break;
							pc = nextPc;
						}
					}
				} catch (error) {
					if (scalarFrame !== null) { this.publishScalarFrontier(scalarFrame, nextPc); scalarFrame = null; }
					this.handleRunLoopError(error);
				}
			}
			return RunResult.Halted;
		} finally {
			if (scalarFrame !== null) this.publishScalarFrontier(scalarFrame, nextPc);
		}
	}

	private publishScalarFrontier(frame: CallFrame, pc: number): void {
		frame.pc = pc;
		if (this.scalarRegisterTop !== frame.top) frame.top = this.scalarRegisterTop!;
		this.scalarRegisterTop = null;
	}

	private runUntilDepthInstrumented(targetDepth: number, instructionBudget: number): RunResult {
		this.instructionBudgetRemaining = instructionBudget;
		const thread = this.activeThread;
		const canInterrupt = !this.fixedInterruptActive();
		const executionHook = this.executionHook!;
		const executionDomainMask = this.executionHookDomainMask;
		const preMaskableInterruptExecutionDomainMask =
			this.preMaskableInterruptExecutionHookDomainMask;
		while (thread.frameDepth > targetDepth) {
			try {
				if (this.instructionBudgetRemaining > 0 && !this.memoryWriteBlocked && !this.hardHalted
					&& !this.yieldRequested && !this.isHaltedUntilIrq()) {
					this.resumePendingMemoryOperation();
				}
				while (thread.frameDepth > targetDepth) {
					if (this.hardHalted
						|| this.isHaltedUntilIrq() || this.memoryWriteBlocked) {
						return RunResult.Halted;
					}
					if (this.yieldRequested) {
						this.yieldRequested = false;
						return RunResult.Yielded;
					}
					if (this.instructionBudgetRemaining <= 0) {
						return RunResult.Yielded;
					}
					const frame = thread.currentFrame!;
					const activation = frame.executionImage;
					if (activation !== null && this.activeExecutionImage !== activation) this.latchActiveExecutionImage(activation.executionDomainId, activation);
					if (canInterrupt && this.nonMaskableInterruptPending) {
						this.enterPendingInterrupt();
						continue;
					}
					if (canInterrupt && this.canAcceptMaskableInterruptLine()) {
						const interruptedFrame = thread.currentFrame!;
						const domain = this.instructionImageForFrame(interruptedFrame, interruptedFrame.pc).executionDomainId;
						if ((preMaskableInterruptExecutionDomainMask & executionDomainBit(domain)) !== 0
							&& executionHook(domain, interruptedFrame.pc)) {
							return RunResult.ExecutionStopped;
						}
						this.enterPendingInterrupt();
						if (thread !== this.activeThread) {
							this.threadSwitchRequested = true;
							return RunResult.Yielded;
						}
						continue;
					}
					const pc = frame.pc;
					const domain = pc < SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE ? SYSTEM_EXECUTION_DOMAIN_ID : this.activeExecutionDomainId;
					if ((executionDomainMask & executionDomainBit(domain)) !== 0 && executionHook(domain, pc)) {
						return RunResult.ExecutionStopped;
					}
					if ((pc & (INSTRUCTION_BYTES - 1)) !== 0) {
						this.cop0Words[COP0_BAD_ADDRESS] = pc;
						this.enterInstructionFetchException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, pc);
						continue;
					}
					if (activation === null || (this.resetBankSelected() && pc >= SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE)) {
						this.cop0Words[COP0_BAD_ADDRESS] = pc;
						this.enterInstructionFetchException(frame, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
						continue;
					}
					const image = this.instructionImageForFrame(frame, pc);
					const page = this.decodedPageForFrame(frame, pc);
					const pageOffset = (pc & MAPPED_PAGE_BYTE_MASK) >>> 2;
					if ((page.refreshState[pageOffset] & DECODED_REFRESH_DECODE) !== 0
						&& !this.decodeInstruction(frame, page, pageOffset, pc, false)) {
						continue;
					}
					const width = page.widths[pageOffset];
					const op = page.dispatchOps[pageOffset] === DecodedDispatchOp.Observe
						? DecodedDispatchOp.Observe : page.ops[pageOffset];
					this.currentInstructionPc = pc;
					frame.pc = (pc + (width * INSTRUCTION_BYTES)) >>> 0;
					this.lastExecutionDomainId = image.executionDomainId;
					this.lastPc = (pc + ((width - 1) * INSTRUCTION_BYTES)) >>> 0;
					this.instructionBudgetRemaining -= page.dispatchCycles[pageOffset];
					this.executeInstruction(
						frame,
						image,
						page,
						pageOffset,
						op,
						targetDepth,
					);
				}
			} catch (error) {
				this.handleRunLoopError(error);
			}
		}
		return RunResult.Halted;
	}

	private handleRunLoopError(error: unknown): void {
		if (error === RESERVED_INSTRUCTION_SIGNAL) {
			this.enterSynchronousException(this.activeThread.currentFrame!, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
		} else if (error === INSTRUCTION_ADDRESS_ERROR_SIGNAL) {
			this.enterSynchronousException(this.activeThread.currentFrame!, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD);
		} else if (error instanceof RegisterExtentFault) {
			this.faultRegisterExtent(this.activeThread.currentFrame!, error.count);
		} else if (error === OPERAND_TRAP) {
			this.enterSynchronousException(this.activeThread.currentFrame!, CPU_CAUSE_CODE_TRAP);
		} else throw error;
	}

	private charge(cycles: number): void {
		this.instructionBudgetRemaining -= cycles;
	}

	private skipNextInstruction(frame: CallFrame): void {
		const pc = frame.pc;
		const page = this.decodedPageForFrame(frame, pc);
		const pageOffset = (pc & MAPPED_PAGE_BYTE_MASK) >>> 2;
		let width: number;
		if ((page.refreshState[pageOffset] & DECODED_REFRESH_DECODE) === 0) {
			width = page.widths[pageOffset];
		} else if (page.readBytes && pageOffset + 1 < DECODED_PAGE_WORDS) {
			const head = readLE32(page.readBytes, page.readByteOffset + pageOffset * INSTRUCTION_BYTES);
			width = instructionOpcode(head) === OpCode.WIDE ? 2 : 1;
		} else {
			if (!this.decodeInstruction(frame, page, pageOffset, pc, false)) return;
			width = page.widths[pageOffset];
		}
		frame.pc = (pc + width * INSTRUCTION_BYTES) >>> 0;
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
		return this.readThreadFrameWord(this.activeThread.address, frameIndex, FrameField.Function);
	}

	public readFramePc(frameIndex: number): number {
		return this.readThreadFrameWord(this.activeThread.address, frameIndex, FrameField.Pc);
	}

	public readFrameCallSitePc(childFrameIndex: number): number {
		return this.readThreadFrameWord(this.activeThread.address, childFrameIndex, FrameField.CallSite);
	}

	public get haltedUntilIrqThreadAddress(): number { return this.haltedUntilIrqThread; }


	public isExceptionFrame(frameIndex: number): boolean {
		return this.activeThread.frameAtDepth(frameIndex).isExceptionFrame;
	}

	/** Frame depth reached after all currently active exception roots return. */
	public readExceptionReturnFrameDepth(): number {
		let frame = this.activeThread.firstFrame;
		for (let frameIndex = 0; frameIndex < this.activeThread.frameDepth; frameIndex += 1, frame = frame!.next) {
			if (frame!.isExceptionFrame) return frameIndex;
		}
		return -1;
	}

	public isNonMaskableExceptionFrame(frameIndex: number): boolean {
		return this.activeThread.frameAtDepth(frameIndex).isNonMaskableExceptionFrame;
	}

	public getFrameRegisterCount(frameIndex: number): number {
		const address = this.readThreadFrameAddress(this.activeThread.address, frameIndex);
		const top = this.memory.readRamRecordWord(address + FrameField.Top) & FRAME_WINDOW_MASK;
		const base = this.memory.readRamRecordWord(address + FrameField.RegisterBase) & FRAME_WINDOW_MASK;
		return Math.max(top - base, 0);
	}

	public readFrameRegister(frameIndex: number, registerIndex: number): Value {
		return this.readThreadRegister(this.activeThread.address, frameIndex, registerIndex);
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

	public get stringIndexTableAddress(): number { return this.cop0Words[COP0_STRING_INDEX_TABLE]; }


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

	public writeFrameCallSitePc(childFrameIndex: number, pc: number): void {
		this.activeThread.frameAtDepth(childFrameIndex).callSitePc = pc;
	}


	private executeFusedNumericPair(
		frame: CallFrame,
		image: Blua32ExecutionImage,
		page: DecodedInstructionPage,
		pageOffset: number,
		op: DecodedDispatchOp,
	): void {
		const registers = frame.registers;
		const a = page.a[pageOffset];
		if (page.requiredSlots[pageOffset] > registers.capacity()) throw new RegisterExtentFault(page.requiredSlots[pageOffset]);
		const rkB = page.b[pageOffset];
		const rkC = page.c[pageOffset];
		const left = this.readRKValue(registers, image, rkB), right = this.readRKValue(registers, image, rkC);
		const isAddShl = op === DecodedDispatchOp.FusedAddShl;
		const firstResult = isAddShl ? valueAdd(left, right) : valueInteger(op === DecodedDispatchOp.FusedShlBxor
			? luaShiftLeft(integerOperand(left), integerOperand(right)) : luaShiftRight(integerOperand(left), integerOperand(right)));
		this.setRegisterValueFast(frame, registers, a, firstResult);
		if (this.instructionBudgetRemaining <= 0) {
			return;
		}
		const pc = frame.pc;
		const secondPageOffset = (pc & MAPPED_PAGE_BYTE_MASK) >>> 2;
		const secondPage = secondPageOffset > pageOffset ? page : this.decodedPageForFrame(frame, pc);
		if ((secondPage.refreshState[secondPageOffset] & DECODED_REFRESH_DECODE) !== 0) {
			if (!this.decodeInstruction(
				frame,
				secondPage,
				secondPageOffset,
				pc,
				false,
			)) {
				return;
			}
		}
		const width = secondPage.widths[secondPageOffset];
		this.currentInstructionPc = pc;
		frame.pc = (pc + width * INSTRUCTION_BYTES) >>> 0;
		this.lastExecutionDomainId = image.executionDomainId;
		this.lastPc = (pc + ((width - 1) * INSTRUCTION_BYTES)) >>> 0;
		this.instructionBudgetRemaining -= BASE_CYCLES[
			isAddShl ? OpCode.SHL : OpCode.BXOR
		];
		if (secondPage.requiredSlots[secondPageOffset] > registers.capacity()) throw new RegisterExtentFault(secondPage.requiredSlots[secondPageOffset]);
		const secondRkB = secondPage.b[secondPageOffset];
		const secondRkC = secondPage.c[secondPageOffset];
		const secondLeft = integerOperand(this.readRKValue(registers, image, secondRkB));
		const secondRight = integerOperand(this.readRKValue(registers, image, secondRkC));
		const secondResult = isAddShl ? luaShiftLeft(secondLeft, secondRight) : secondLeft ^ secondRight;
		this.setRegisterIntegerFast(frame, registers, secondPage.a[secondPageOffset], secondResult);
	}

	private dataAperture(address: number, bytes: number): RamAperture {
		return address < CPU_CONTROL_RAM_END && address + bytes > CPU_FIXED_FRAME_ADDRESS
			&& !this.isUserMode() && this.executingSystemRom()
			? RamAperture.SystemData : RamAperture.CpuData;
	}

	private executeMemoryLoad(frame: CallFrame, destination: number, kind: MemoryAccessKind, address: number): void {
		if ((address & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[kind]) !== 0) {
			this.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, address);
			return;
		}
		const aperture = this.dataAperture(address, MEMORY_ACCESS_KIND_BYTE_SIZES[kind]);
		if (kind === MemoryAccessKind.Value) {
			const offset = this.memory.readMappedValueOffset(address, aperture);
			if (offset === undefined) {
				this.enterSynchronousException(frame, CPU_CAUSE_CODE_DATA_BUS_ERROR);
				return;
			}
			const ram = this.memory.ramView;
			frame.registers.setEncoded(destination, ram.getUint8(offset + VALUE_MEMORY_TAG_OFFSET) as ValueTag, ram.getUint32(offset, true));
			this.bumpRegisterTop(frame, destination);
			return;
		}
		const faultSequence = this.memory.readBusFaultSequence();
		let payload: number;
		let tag: ValueTag = ValueTag.Integer;
		switch (kind) {
			case MemoryAccessKind.Word: payload = this.memory.readMappedWord(address, aperture); break;
			case MemoryAccessKind.U8: payload = this.memory.readMappedU8(address, aperture); break;
			case MemoryAccessKind.U16LE: payload = this.memory.readMappedU16LE(address, aperture); break;
			case MemoryAccessKind.U32LE: payload = this.memory.readMappedU32LE(address, undefined, aperture); break;
			case MemoryAccessKind.F32LE: tag = ValueTag.Float; payload = this.memory.readMappedU32LE(address, undefined, aperture); break;
			case MemoryAccessKind.F64LE: tag = ValueTag.Float; payload = luaFloatResultBits(this.memory.readMappedF64LE(address, aperture)); break;
		}
		if (this.memory.readBusFaultSequence() !== faultSequence) {
			this.enterSynchronousException(frame, CPU_CAUSE_CODE_DATA_BUS_ERROR);
			return;
		}
		frame.registers.setEncoded(destination, tag, payload);
		this.bumpRegisterTop(frame, destination);
	}

	private executeMemoryStore(frame: CallFrame, source: number, kind: MemoryAccessKind, address: number): void {
		if ((address & MEMORY_ACCESS_KIND_ALIGNMENT_MASKS[kind]) !== 0) {
			this.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, address);
			return;
		}
		if (kind === MemoryAccessKind.Value) {
			const registers = frame.registers;
			if (!this.memory.writeMappedValue(address, registers.getPayload(source), registers.getTag(source), this.dataAperture(address, VALUE_MEMORY_SIZE)))
				this.enterSynchronousException(frame, CPU_CAUSE_CODE_DATA_BUS_ERROR);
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
		if (source >= frame.registers.capacity()) { this.faultRegisterExtent(frame, source + 1); return; }
		const faultSequence = this.memory.readBusFaultSequence();
		const aperture = this.dataAperture(address, MEMORY_ACCESS_KIND_BYTE_SIZES[kind]);
		switch (kind) {
			case MemoryAccessKind.Word: this.memory.writeMappedWord(address, frame.registers.getPayload(source), aperture); break;
			case MemoryAccessKind.U8: this.memory.writeMappedU8(address, frame.registers.getPayload(source), aperture); break;
			case MemoryAccessKind.U16LE: this.memory.writeMappedU16LE(address, frame.registers.getPayload(source), aperture); break;
			case MemoryAccessKind.U32LE: this.memory.writeMappedU32LE(address, frame.registers.getPayload(source), undefined, aperture); break;
			case MemoryAccessKind.F32LE: {
				const value = frame.registers.get(source);
				if (!valueIsNumber(value)) throw OPERAND_TRAP;
				this.memory.writeMappedU32LE(address, valueIsFloat(value) ? valuePayload(value) : numberToF32Bits(asInteger(value)), undefined, aperture); break;
			}
			case MemoryAccessKind.F64LE: {
				const value = frame.registers.get(source);
				if (!valueIsNumber(value)) throw OPERAND_TRAP;
				this.memory.writeMappedF64LE(address, valueIsInteger(value) ? asInteger(value) : asFloat(value), aperture); break;
			}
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
		if (valueCount !== 0 && valueBase + valueCount > frame.registers.capacity()) {
			this.faultRegisterExtent(frame, valueBase + valueCount);
			return;
		}
		this.charge(valueCount);
		const faultSequence = this.memory.readBusFaultSequence();
		const aperture = this.dataAperture(addr, valueCount * IO_WORD_SIZE);
		let writeAddr = addr;
		for (let offset = 0; offset < valueCount; offset += 1) {
			this.memory.writeMappedWord(writeAddr, frame.registers.getPayload(valueBase + offset), aperture);
			if (this.memory.readBusFaultSequence() !== faultSequence) {
				this.enterSynchronousException(frame, CPU_CAUSE_CODE_DATA_BUS_ERROR);
				return;
			}
			writeAddr = (writeAddr + 4) >>> 0;
		}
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

	private prepareCompiledRegion(frame: CallFrame, image: Blua32ExecutionImage, page: DecodedInstructionPage, word: number): void {
		const pc = this.currentInstructionPc;
		const pagePc = (pc & ~MAPPED_PAGE_BYTE_MASK) >>> 0;
		const slot = this.memory.cartridgeController.selectedSlot(this.executionBusSignals);
		const romView = this.executionReadView, domain = image.executionDomainId;
		const directory = image.romFunctions;
		const selectedImage = domain === SYSTEM_EXECUTION_DOMAIN_ID || domain === slot;
		const verified = !directory.mappedCode && (domain === SYSTEM_EXECUTION_DOMAIN_ID
			? (pc - SYSTEM_ROM_BASE) >>> 0 < SYSTEM_ROM_SIZE
			: (pc - CART_ROM_BASE) >>> 0 < CART_ROM_SIZE);
		if (verified && (!selectedImage || !isRomInstructionHead(directory, pc))) return;
		// Raw branches do not change the frame. ROM bounds follow the PC.
		const version = verified ? findRomFunctionExtentAtPc(directory, pc)
			: directory.mappedCode ? romFunctionVersionLane(directory, frame.functionAddress) : -1;
		const pages = [page];
		let basePc = pagePc, firstWord = 0, endWord = DECODED_PAGE_WORDS;
		let bounded = false, finalWordStartsInstruction = false;
		if (version >= 0 && selectedImage) {
			const start = directory.versions[version + RomFunctionLane.FirstPc];
			const end = directory.versions[version + RomFunctionLane.EndPc];
			const firstPage = (start & ~MAPPED_PAGE_BYTE_MASK) >>> 0;
			const bodyPages = ((((end - 1) & ~MAPPED_PAGE_BYTE_MASK) >>> 0) - firstPage) / MAPPED_PAGE_BYTE_SIZE + 1;
			if (verified || (pc >= start && pc < end && bodyPages > 1 && bodyPages <= COMPILED_VERSION_MAX_PAGES
				&& this.memory.bindRomByteView(end - INSTRUCTION_BYTES, INSTRUCTION_BYTES, slot, romView))) {
				bounded = true;
				basePc = bodyPages <= COMPILED_VERSION_MAX_PAGES ? firstPage : pagePc;
				let endPc = Math.min(end, basePc + COMPILED_VERSION_MAX_PAGES * MAPPED_PAGE_BYTE_SIZE);
				// Cut before the prefix when a bounded window would cut a WIDE in half.
				if (endPc < end && !isRomInstructionHead(directory, endPc)) endPc -= INSTRUCTION_BYTES;
				finalWordStartsInstruction = verified ? isRomInstructionHead(directory, endPc - INSTRUCTION_BYTES)
					: instructionOpcode(readLE32(romView.bytes, romView.byteOffset)) !== OpCode.WIDE;
				firstWord = (Math.max(start, basePc) - basePc) / INSTRUCTION_BYTES;
				endWord = (endPc - basePc) / INSTRUCTION_BYTES;
				for (let address = basePc, index = 0; address < endPc; address += MAPPED_PAGE_BYTE_SIZE, ++index) {
					if (address === pagePc) pages[index] = page;
					else pages[index] = this.decodedPageForAddress(image, address, mappedPageAddressKey(address, slot), slot);
				}
			}
		}
		if (verified && !bounded) return;
		const mayLookAhead = bounded || page.readBytes !== null;
		const watchesWrites = page.writeWatches !== null;
		const pcAt = (index: number) => (basePc + index * INSTRUCTION_BYTES) >>> 0;
		const pageAt = (index: number) => pages[index >>> DECODED_PAGE_SHIFT];
		const wordAt = (index: number) => index & (DECODED_PAGE_WORDS - 1);
		const contains = (index: number) => index >= firstWord && index < endWord;
		const canDecode = (index: number) => mayLookAhead && (index + 1 < endWord || finalWordStartsInstruction);
		const graph = this.compiledSourceGraph ??= new CompiledSourceGraph();
		graph.begin(basePc, firstWord, endWord);
		if (!verified) graph.indexOwners(pages);
		const merged = new Set<CompiledRegion>();
		const entryIndex = (pc - basePc) / INSTRUCTION_BYTES;
		graph.enqueue(pc, true, true);
		for (let next = 0; next < graph.pendingCount; ++next) {
			const cursor = graph.pending[next], start = pcAt(cursor), sourcePage = pageAt(cursor), sourceWord = wordAt(cursor);
			// Immutable windows may link to another published entry without
			// replacing the other window and its continuation roots.
			if (verified && sourcePage.compiledBlocks?.entries[sourceWord]) continue;
			const ownerWord = verified ? 0 : graph.owners[cursor];
			const owner = ownerWord === 0 ? null : sourcePage.compiledBlocks!.entries[ownerWord - 1]!.region;
			if (owner !== null && !merged.has(owner)) {
				merged.add(owner); graph.enqueue(start, true);
				for (const block of owner.entries) {
					const index = pages.indexOf(block.page);
					if (index < 0) continue;
					const entry = index * DECODED_PAGE_WORDS + block.firstWord;
					if (!contains(entry)) continue;
					graph.enqueue(pcAt(entry), true, true);
				}
			}
			if ((sourcePage.refreshState[sourceWord] & DECODED_REFRESH_DECODE) !== 0) {
				if (!canDecode(cursor)) continue;
				if (!this.decodeInstruction(frame, sourcePage, sourceWord, start, false)) return;
			}
			const op = sourcePage.ops[sourceWord];
			if ((sourcePage.refreshState[sourceWord] & DECODED_REFRESH_DECODE) !== 0
				|| sourcePage.dispatchOps[sourceWord] === DecodedDispatchOp.Observe
				|| !compiledBlockSupports(op, sourcePage.c[sourceWord])) continue;
			if (!(graph.flags[cursor] & SourceWord.Root) && watchesWrites && sourcePage.compiledBlocks!.visits[sourceWord] + 1 < COMPILED_BLOCK_THRESHOLD) continue;
			const width = sourcePage.widths[sourceWord], successor = cursor + width, successorPc = pcAt(successor);
			if (bounded && successor > endWord) continue;
			graph.flags[cursor] |= SourceWord.Available;
			if (compiledBlockComparison(op)) {
				if (mayLookAhead && contains(successor)) {
					const nextPage = pageAt(successor), nextWord = wordAt(successor);
					if ((nextPage.refreshState[nextWord] & DECODED_REFRESH_DECODE) !== 0 && canDecode(successor)
						&& !this.decodeInstruction(frame, nextPage, nextWord, successorPc, false)) return;
					const skipWidth = nextPage.widths[nextWord];
					if ((nextPage.refreshState[nextWord] & DECODED_REFRESH_DECODE) === 0 && successor + skipWidth <= endWord) {
						graph.skipWidths[cursor] = skipWidth;
						graph.enqueue(pcAt(successor + skipWidth), true);
						if (nextPage === sourcePage && nextPage.ops[nextWord] === OpCode.JMP
							&& nextPage.dispatchOps[nextWord] !== DecodedDispatchOp.Observe) {
							// The fused edge does not need an independent JMP entry.
							graph.enqueue(nextPage.bx[nextWord], true);
							continue;
						}
					}
				}
				graph.enqueue(successorPc, true);
			} else if (op === OpCode.JMP || op === OpCode.JAL || op === OpCode.JMPIF || op === OpCode.JMPIFNOT) {
				graph.enqueue(sourcePage.bx[sourceWord], true);
				if (op === OpCode.JMPIF || op === OpCode.JMPIFNOT) graph.enqueue(successorPc, true);
			} else if (!compiledBlockEndsBlock(op, sourcePage.b[sourceWord])) {
				graph.enqueue(successorPc, sourceWord + width >= DECODED_PAGE_WORDS);
			} else if (compiledBlockHasContinuation(op, sourcePage.b[sourceWord])) graph.enqueue(successorPc, true);
		}
		if (!(graph.flags[entryIndex] & SourceWord.Available)) { page.dispatchOps[word] = page.ops[word]; return; }
		const plans = graph.plan(pages);
		const region = compileJavaScriptRegion(plans, image, this.memory, this.cop0Words);
		if (!this.compiledCodeCache.install(region, merged)) {
			page.dispatchOps[word] = page.ops[word];
			return;
		}
		if (image.compiledCodeLookup === null) image.compiledCodeLookup = new CompiledCodeLookup();
		for (let entry = 0; entry < region.entries.length; ++entry) {
			const block = region.entries[entry], sourcePage = block.page;
			sourcePage.dispatchCycles[block.firstWord] = BASE_CYCLES[sourcePage.ops[block.firstWord]];
			sourcePage.refreshState[block.firstWord] &= ~DECODED_REFRESH_FUSION;
			if (entry === 0 || region.entries[entry - 1].page !== sourcePage) {
				const sourcePc = (plans[entry].pc & ~MAPPED_PAGE_BYTE_MASK) >>> 0;
				image.compiledCodeLookup.install(sourcePc, slot, sourcePage);
			}
		}
	}

	private executeCompiledBlock(frame: CallFrame, image: Blua32ExecutionImage, page: DecodedInstructionPage, word: number, targetDepth: number, rewritten: boolean): number | undefined {
		const cache = page.compiledBlocks!;
		if (page.dispatchOps[word] === DecodedDispatchOp.CompiledWarm) {
			if (cache.visits[word] < COMPILED_BLOCK_THRESHOLD) ++cache.visits[word];
			if (frame.compilationEntry && cache.visits[word] === COMPILED_BLOCK_THRESHOLD) {
				this.prepareCompiledRegion(frame, image, page, word);
			}
		}
		const thread = this.activeThread;
		let block = cache.entries[word];
		if (block === null || thread.stackRequiresScalar()) {
			frame.compilationEntry = rewritten || compiledBlockEndsBlock(page.ops[word], page.b[word]);
			return this.executeInstruction(frame, image, page, word, page.ops[word], targetDepth);
		}
		// The first instruction was admitted with positive budget and charged by
		// dispatch. Execute its bounded segment and return the complete charge.
		let remaining = this.instructionBudgetRemaining + page.dispatchCycles[word];
		if (!compiledBlockAdmits(block, frame, remaining)) {
			frame.compilationEntry = rewritten || compiledBlockEndsBlock(page.ops[word], page.b[word]);
			return this.executeInstruction(frame, image, page, word, page.ops[word], targetDepth);
		}
		for (;;) {
			const registers = frame.registers;
			let current = block;
			let registerTop = frame.top;
			let exit: CompiledBlockExitSite;
			const run = this.compiledRunState;
			for (;;) {
				run.remainingCycles = remaining; run.registerTop = registerTop;
				exit = current.region.exits[current.region.execute(registers, image.constWords, current.page, frame, current.entry, run)];
				remaining = run.remainingCycles; registerTop = run.registerTop;
				if (exit.exit !== CompiledBlockExit.Continue) break;
				const target = exit.linkedBlock;
				if (target === null) break;
				if (!compiledBlockAdmits(target, frame, remaining)) break;
				current = target;
			}
			this.instructionBudgetRemaining = remaining;
			frame.pc = exit.nextPc;
			frame.compilationEntry = true;
			frame.top = registerTop;
			this.currentInstructionPc = exit.currentPc;
			this.lastExecutionDomainId = image.executionDomainId;
			this.lastPc = exit.lastPc;
			let redispatch = false;
			switch (exit.exit) {
				case CompiledBlockExit.Continue: break;
				case CompiledBlockExit.IndirectJump: frame.pc = run.effectiveAddress; break;
				case CompiledBlockExit.InstructionAddressFault:
					this.enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, run.effectiveAddress);
					redispatch = true; break;
				case CompiledBlockExit.InvalidConstant:
				case CompiledBlockExit.ReservedInstruction:
					this.enterSynchronousException(frame, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
					redispatch = true; break;
				case CompiledBlockExit.Halt: this.haltUntilIrq(); redispatch = true; break;
				case CompiledBlockExit.ControlFault:
					if (exit.page.ops[exit.exitWord] === OpCode.MFC0 && exit.exitB === COP0_EVENT_CYCLES)
						this.setRegisterIntegerFast(frame, registers, exit.exitA, this.remainingDeviceCycles());
					else if (this.isUserMode()) this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
					else this.hardHalt();
					redispatch = true; break;
				case CompiledBlockExit.WriteControl:
					this.executeControlWrite(frame, exit.exitA, exit.exitB); redispatch = true; break;
				case CompiledBlockExit.SupervisorCall:
					this.executeSupervisorCall(frame, exit.exitA, exit.exitB); redispatch = true; break;
				case CompiledBlockExit.ExceptionReturn: this.returnFromException(frame); redispatch = true; break;
				case CompiledBlockExit.SkipInstruction: this.skipNextInstruction(frame); redispatch = true; break;
				case CompiledBlockExit.InvalidOperand: throw OPERAND_TRAP;
				case CompiledBlockExit.ReadMemory:
				case CompiledBlockExit.WriteMemory:
				case CompiledBlockExit.WriteWords: {
					const address = run.effectiveAddress;
					if (exit.exit === CompiledBlockExit.ReadMemory) this.executeMemoryLoad(frame, exit.exitA, exit.exitC, address);
					else if (exit.exit === CompiledBlockExit.WriteWords) this.executeWordStores(frame, address, exit.exitA, exit.exitC);
					else this.executeMemoryStore(frame, exit.exitA, exit.exitC, address);
					redispatch = true; break;
				}
			}
			// Device operations may change execution control. Consume those
			// boundaries in the ordinary CPU loop, without re-running the opcode.
			if (redispatch && (this.hardHalted || this.yieldRequested || this.threadSwitchRequested || this.memoryWriteBlocked
				|| this.nonMaskableInterruptPending || ((this.cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) !== 0
					&& this.irqController.hasAssertedMaskableInterruptLine()))) return;
			// Warm continuations, including cross-page calls, keep the
			// same generated execution loop. No recursive block or opcode dispatch.
			remaining = this.instructionBudgetRemaining;
			if (thread.frameDepth <= targetDepth || remaining <= 0 || thread.stackRequiresScalar()
				|| (this.haltedUntilIrqThread === this.activeThread.address && this.haltedUntilIrqFrameDepth === thread.frameDepth)) return;
			frame = thread.currentFrame!;
			const pc = frame.pc;
			if (this.instructionImageForFrame(frame, pc) !== image) return;
			if ((pc & (INSTRUCTION_BYTES - 1)) !== 0) return;
			const lookup = image.compiledCodeLookup;
			if (lookup === null) return;
			const nextPage = lookup.find(pc, this.memory.cartridgeController.selectedSlot(this.executionBusSignals));
			if (nextPage === null) return;
			const nextCache = nextPage.compiledBlocks;
			if (nextCache === null) return;
			const next = nextCache.entries[(pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES];
			if (next === null) return;
			if (!compiledBlockAdmits(next, frame, remaining)) return;
			// Only shared-memory system code entering the selectable cartridge
			// window needs a fresh chip-select lookup on each traversal.
			if (pc === exit.nextPc && exit.exit === CompiledBlockExit.Continue && exit.linkedBlock === null
				&& (image.executionDomainId !== SYSTEM_EXECUTION_DOMAIN_ID
					|| pc < CART_ROM_BASE || exit.currentPc >= CART_ROM_BASE)) linkCompiledBlock(exit, next);
			block = next;
		}
	}

	private executeInstruction(
		frame: CallFrame,
		image: Blua32ExecutionImage,
		page: DecodedInstructionPage,
		pageOffset: number,
		op: number,
		targetDepth: number,
		rewritten = false,
	): number | undefined {
		const registers = frame.registers;
		const a = page.a[pageOffset];
		if (op < OPCODE_COUNT && page.requiredSlots[pageOffset] > registers.capacity()) {
			switch (op) {
				// Mode and selector faults precede these register operands.
				case OpCode.MFC0: case OpCode.MTC0: break;
				// F64LE bills its format before it reads a register.
				case OpCode.LOAD_MEM: case OpCode.STORE_MEM: case OpCode.LOAD_MEM_D: case OpCode.STORE_MEM_D:
					if (page.c[pageOffset] === MemoryAccessKind.F64LE) this.instructionBudgetRemaining -= 2;
					throw new RegisterExtentFault(page.requiredSlots[pageOffset]);
				default: throw new RegisterExtentFault(page.requiredSlots[pageOffset]);
			}
		}
		switch (op) {
				case DecodedDispatchOp.CompiledWarm:
				case DecodedDispatchOp.Compiled:
					return this.executeCompiledBlock(frame, image, page, pageOffset, targetDepth, rewritten);
				case DecodedDispatchOp.Observe:
					frame.compilationEntry = rewritten || compiledBlockEndsBlock(page.ops[pageOffset], page.b[pageOffset]);
					this.instructionObserver!.observe(image.executionDomainId, this.currentInstructionPc, registers);
					// Observe has zero base cost; execute and charge the original instruction once.
					this.instructionBudgetRemaining -= decodedInstructionBaseCycles(page, pageOffset);
					return this.executeInstruction(frame, image, page, pageOffset, page.ops[pageOffset], targetDepth);
				case DecodedDispatchOp.FusedShlBxor:
				case DecodedDispatchOp.FusedShrBxor:
				case DecodedDispatchOp.FusedAddShl:
					if (frame.thread.stackRequiresScalar()) {
						this.executeInstruction(frame, image, page, pageOffset, page.ops[pageOffset], targetDepth);
						return;
					}
					this.executeFusedNumericPair(frame, image, page, pageOffset, op);
					return;
				case OpCode.WIDE:
					this.hardHalt();
					return;
				case DecodedDispatchOp.ReservedInstruction:
					this.enterSynchronousException(frame, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
					return;
				case OpCode.MOV: {
					const kind = page.c[pageOffset], b = page.b[pageOffset];
					if (kind === ValueMoveKind.Copy) this.copyRegisterFast(frame, registers, a, b);
					else if (kind === ValueMoveKind.Tag) this.setRegisterIntegerFast(frame, registers, a, registers.getTag(b));
					else if (kind === ValueMoveKind.Payload) this.setRegisterIntegerFast(frame, registers, a, registers.getPayload(b));
					else if (kind === ValueMoveKind.FloatFromBits) this.setRegisterValueFast(frame, registers, a, valueFromTag(ValueTag.Float, registers.getPayload(b))); else if (kind === ValueMoveKind.ReadTop)
						this.setRegisterIntegerFast(frame, registers, a, Math.max(this.scalarRegisterTop ?? frame.top, 0));
					else if (kind === ValueMoveKind.ReadBase) this.setRegisterIntegerFast(frame, registers, a, frame.registerBase);
					else if (kind === ValueMoveKind.ReadIndexed || kind === ValueMoveKind.WriteIndexed) {
						const reading = kind === ValueMoveKind.ReadIndexed, index = registers.getPayload(reading ? b : a);
						if (index >= registers.capacity()) throw RESERVED_INSTRUCTION_SIGNAL;
						this.copyRegisterFast(frame, registers, reading ? a : index, reading ? index : b);
					} else if (kind === ValueMoveKind.SetBase || kind === ValueMoveKind.AddBase) {
						const oldBase = frame.registerBase;
						const base = kind === ValueMoveKind.SetBase ? registers.getPayload(b) : (oldBase + b) >>> 0;
						const capacity = frame.stackCapacity;
						if (base > capacity) throw RESERVED_INSTRUCTION_SIGNAL;
						frame.setRegisterBase(base, capacity);
						// The live prefix remains relative to the enclosing frame.
						if (this.scalarRegisterTop !== null) this.scalarRegisterTop += oldBase - base;
						frame.compilationEntry = true;
					} else if (kind === ValueMoveKind.SetTopImmediate || kind === ValueMoveKind.SetTop) {
						const top = kind === ValueMoveKind.SetTopImmediate ? a : registers.getPayload(b);
						if (top > registers.capacity()) throw RESERVED_INSTRUCTION_SIGNAL;
						if (this.scalarRegisterTop === null) frame.top = top;
						else this.scalarRegisterTop = top;
					} else this.enterSynchronousException(frame, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
					return;
				}
				case OpCode.LOADK: {
					this.setRegisterConstantFast(frame, registers, a, image, page.bx[pageOffset]);
					return;
				}
				case OpCode.KNIL:
					this.setRegisterNilFast(frame, registers, a);
					return;
				case OpCode.KFALSE:
					this.setRegisterBoolFast(frame, registers, a, false);
					return;
				case OpCode.KTRUE:
					this.setRegisterBoolFast(frame, registers, a, true);
					return;
				case OpCode.K0:
					this.setRegisterIntegerFast(frame, registers, a, 0);
					return;
				case OpCode.K1:
					this.setRegisterIntegerFast(frame, registers, a, 1);
					return;
				case OpCode.KSMI:
					this.setRegisterIntegerFast(frame, registers, a, page.sbx[pageOffset]);
					return;
				case OpCode.LOADNIL: {
					const b = page.b[pageOffset];
					registers.clear(b, a);
					this.charge(b);
					if (b !== 0) this.bumpRegisterTop(frame, a + b - 1);
					return;
				}
				case OpCode.HALT: this.haltUntilIrq(); return;
				case OpCode.RESERVED_36: case OpCode.RESERVED_38: case OpCode.RESERVED_37: case OpCode.RESERVED_39: case OpCode.RESERVED_2F: case OpCode.RESERVED_30: case OpCode.RESERVED_2C: case OpCode.RESERVED_2D: case OpCode.RESERVED_2E: case OpCode.RESERVED_1D: case OpCode.RESERVED_0E: case OpCode.RESERVED_3A: case OpCode.RESERVED_3C: case OpCode.RESERVED_3E:
				case OpCode.RESERVED_21: case OpCode.RESERVED_0A: case OpCode.RESERVED_0F: case OpCode.RESERVED_3B: case OpCode.RESERVED_3D:
					throw RESERVED_INSTRUCTION_SIGNAL;
				case OpCode.SVC:
					this.executeSupervisorCall(frame, a, page.b[pageOffset]);
					return;
				case OpCode.JREG: {
					const mode = page.c[pageOffset];
					const target = registers.getPayload(a);
					if ((target & (INSTRUCTION_BYTES - 1)) !== 0) {
						this.cop0Words[COP0_BAD_ADDRESS] = target;
						throw INSTRUCTION_ADDRESS_ERROR_SIGNAL;
					}
					const local = this.scalarRegisterTop !== null;
					if (mode === RegisterJumpMode.Link) {
						const returnPc = local ? this.currentInstructionPc + page.widths[pageOffset] * INSTRUCTION_BYTES : frame.pc;
						this.setRegisterIntegerFast(frame, registers, page.b[pageOffset], returnPc);
					}
					if (local) return target;
					frame.pc = target;
					return;
				}
				case OpCode.ADD:
					this.setRegisterValueFast(frame, registers, a, valueAdd(this.readRKValue(registers, image, page.b[pageOffset]), this.readRKValue(registers, image, page.c[pageOffset]))); return;
				case OpCode.SUB:
					this.setRegisterValueFast(frame, registers, a, valueSubtract(this.readRKValue(registers, image, page.b[pageOffset]), this.readRKValue(registers, image, page.c[pageOffset]))); return;
				case OpCode.MUL:
					this.setRegisterValueFast(frame, registers, a, valueMultiply(this.readRKValue(registers, image, page.b[pageOffset]), this.readRKValue(registers, image, page.c[pageOffset]))); return;
				case OpCode.DIV:
					this.setRegisterValueFast(frame, registers, a, valueDivide(this.readRKValue(registers, image, page.b[pageOffset]), this.readRKValue(registers, image, page.c[pageOffset]))); return;
				case OpCode.MOD:
					this.setRegisterValueFast(frame, registers, a, valueModulo(this.readRKValue(registers, image, page.b[pageOffset]), this.readRKValue(registers, image, page.c[pageOffset]))); return;
				case OpCode.FLOORDIV:
					this.setRegisterValueFast(frame, registers, a, valueFloorDivide(this.readRKValue(registers, image, page.b[pageOffset]), this.readRKValue(registers, image, page.c[pageOffset]))); return;
				case OpCode.POW:
					this.setRegisterValueFast(frame, registers, a, valuePower(this.readRKValue(registers, image, page.b[pageOffset]), this.readRKValue(registers, image, page.c[pageOffset]))); return;
				case OpCode.BAND: {
					const left = integerOperand(this.readRKValue(registers, image, page.b[pageOffset])), right = integerOperand(this.readRKValue(registers, image, page.c[pageOffset]));
					this.setRegisterIntegerFast(frame, registers, a, left & right); return;
				}
				case OpCode.BOR: {
					const left = integerOperand(this.readRKValue(registers, image, page.b[pageOffset])), right = integerOperand(this.readRKValue(registers, image, page.c[pageOffset]));
					this.setRegisterIntegerFast(frame, registers, a, left | right); return;
				}
				case OpCode.BXOR: {
					const left = integerOperand(this.readRKValue(registers, image, page.b[pageOffset])), right = integerOperand(this.readRKValue(registers, image, page.c[pageOffset]));
					this.setRegisterIntegerFast(frame, registers, a, left ^ right); return;
				}
				case OpCode.SHL: {
					const left = integerOperand(this.readRKValue(registers, image, page.b[pageOffset])), right = integerOperand(this.readRKValue(registers, image, page.c[pageOffset]));
					this.setRegisterIntegerFast(frame, registers, a, luaShiftLeft(left, right)); return;
				}
				case OpCode.SHR: {
					const left = integerOperand(this.readRKValue(registers, image, page.b[pageOffset])), right = integerOperand(this.readRKValue(registers, image, page.c[pageOffset]));
					this.setRegisterIntegerFast(frame, registers, a, luaShiftRight(left, right)); return;
				}
				case OpCode.UNM: {
					this.setRegisterValueFast(frame, registers, a, valueNegate(registers.get(page.b[pageOffset])));
					return;
				}
				case OpCode.NOT:
					this.setRegisterBoolFast(
						frame,
						registers,
						a,
						!registers.isTruthy(page.b[pageOffset]),
					);
					return;
				case OpCode.BNOT: {
					const value = integerOperand(registers.get(page.b[pageOffset]));
					this.setRegisterIntegerFast(frame, registers, a, ~value);
					return;
				}
				case OpCode.EQ: {
					const rkB = page.b[pageOffset];
					const rkC = page.c[pageOffset];
					const eq = valuesEqual(this.readRKValue(registers, image, rkB), this.readRKValue(registers, image, rkC));
					if (eq !== (a !== 0)) {
						this.skipNextInstruction(frame);
					}
					return;
				}
				case OpCode.LT: {
					const left = this.readRKValue(registers, image, page.b[pageOffset]), right = this.readRKValue(registers, image, page.c[pageOffset]);
					let ok = false;
					if (valueIsNumber(left) && valueIsNumber(right)) ok = compareNumbers(left, right) === NumericOrder.Less;
					if (ok !== (a !== 0)) this.skipNextInstruction(frame); return;
				}

				case OpCode.MFC0: {
					const field = page.b[pageOffset];
					if (!cop0UserReadable(field) && this.isUserMode()) {
						this.enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
						return;
					}
					if (!cop0FieldImplemented(field)) { this.hardHalt(); return; }
					if (a >= registers.capacity()) { this.faultRegisterExtent(frame, a + 1); return; }
					const value = field === COP0_CURRENT ? frame.thread.address : field === COP0_EVENT_CYCLES ? this.remainingDeviceCycles()
						: field === COP0_RAM_END ? this.memory.ramBusEnd()
						: cop0ReadAsZero(field) ? 0 : this.cop0Words[field];
					this.setRegisterIntegerFast(frame, registers, a, value);
					return;
				}
				case OpCode.MTC0:
					this.executeControlWrite(frame, a, page.b[pageOffset]);
					return;
				case OpCode.RFE:
					this.returnFromException(frame);
					return;
				case OpCode.LOADKR: {
					const constantIndex = registers.getPayload(page.b[pageOffset]);
					if (constantIndex >= image.constTags.length || image.constTags[constantIndex] === ValueTag.UnboundStringLiteral) {
						throw RESERVED_INSTRUCTION_SIGNAL;
					}
					this.setRegisterConstantFast(
						frame,
						registers,
						a,
						image,
						constantIndex,
					);
					return;
				}

				case OpCode.LE: {
					const left = this.readRKValue(registers, image, page.b[pageOffset]), right = this.readRKValue(registers, image, page.c[pageOffset]);
					let ok = false;
					if (valueIsNumber(left) && valueIsNumber(right)) ok = compareNumbers(left, right) <= NumericOrder.Equal;
					if (ok !== (a !== 0)) this.skipNextInstruction(frame); return;
				}

				case OpCode.JMP: {
					const successor = page.bx[pageOffset];
					if (this.scalarRegisterTop !== null) return successor;
					frame.pc = successor;
					return;
				}
				case OpCode.JMPIF:
				case OpCode.JMPIFNOT: {
					if (registers.isTruthy(a) !== (op === OpCode.JMPIF)) return;
					const target = page.bx[pageOffset];
					if (this.scalarRegisterTop !== null) return target;
					frame.pc = target;
					return;
				}
				case OpCode.JAL: {
					const local = this.scalarRegisterTop !== null;
					const returnPc = local ? this.currentInstructionPc + page.widths[pageOffset] * INSTRUCTION_BYTES : frame.pc;
					this.setRegisterIntegerFast(frame, registers, a, returnPc);
					const target = page.bx[pageOffset];
					if (local) return target;
					frame.pc = target;
					return;
				}
				case OpCode.STORE_MEM_WORDS_D:
				case OpCode.STORE_MEM_WORDS:
				case OpCode.LOAD_MEM_D:
				case OpCode.STORE_MEM_D:
				case OpCode.LOAD_MEM:
				case OpCode.STORE_MEM: {
					const b = page.b[pageOffset], c = page.c[pageOffset];
					const base = b < 0 ? image.constWords[-1 - b] : registers.getPayload(b);
					const addr = op === OpCode.LOAD_MEM_D || op === OpCode.STORE_MEM_D || op === OpCode.STORE_MEM_WORDS_D
						? (base + (page.operandByte[pageOffset] << 2)) >>> 0 : base;
					if (op === OpCode.STORE_MEM_WORDS || op === OpCode.STORE_MEM_WORDS_D) {
						this.executeWordStores(frame, addr, a, c);
					} else {
						if (c === MemoryAccessKind.F64LE) this.instructionBudgetRemaining -= 2;
						if (op === OpCode.LOAD_MEM_D || op === OpCode.LOAD_MEM) this.executeMemoryLoad(frame, a, c, addr);
						else this.executeMemoryStore(frame, a, c, addr);
					}
					return;
				}
		}
	}



	private bumpRegisterTop(frame: CallFrame, index: number): void {
		const nextTop = index + 1;
		if (this.scalarRegisterTop !== null) this.scalarRegisterTop = Math.max(this.scalarRegisterTop, nextTop);
		else if (nextTop > frame.top) {
			frame.top = nextTop;
		}
	}

	private copyRegisterFast(frame: CallFrame, registers: ValueSlots, dst: number, src: number): void {
		registers.copySlot(dst, src);
		this.bumpRegisterTop(frame, dst);
	}

	private setRegisterNilFast(frame: CallFrame, registers: ValueSlots, index: number): void {
		registers.setNil(index);
		this.bumpRegisterTop(frame, index);
	}

	private setRegisterBoolFast(frame: CallFrame, registers: ValueSlots, index: number, value: boolean): void {
		registers.setBoolean(index, value);
		this.bumpRegisterTop(frame, index);
	}

	private setRegisterValueFast(frame: CallFrame, registers: ValueSlots, index: number, value: Value): void {
		registers.set(index, value); this.bumpRegisterTop(frame, index);
	}

	private setRegisterIntegerFast(frame: CallFrame, registers: ValueSlots, index: number, value: number): void {
		registers.setInteger(index, value);
		this.bumpRegisterTop(frame, index);
	}

	private setRegisterConstantFast(
		frame: CallFrame,
		registers: ValueSlots,
		registerIndex: number,
		image: Blua32ExecutionImage,
		constantIndex: number,
	): void {
		registers.setEncoded(
			registerIndex,
			image.constTags[constantIndex],
			image.constWords[constantIndex],
		);
		this.bumpRegisterTop(frame, registerIndex);
	}


	private readRKValue(registers: ValueSlots, image: Blua32ExecutionImage, rk: number): Value {
		return rk < 0 ? valueFromTag(image.constTags[-1 - rk], image.constWords[-1 - rk]) : registers.get(rk);
	}

	public captureRuntimeState(): CpuRuntimeState {
		let executionResidencyMask = 0;
		for (let index = 0; index < this.executionImagesByDomain.length; index += 1) {
			const image = this.executionImagesByDomain[index];
			if (image !== null) {
				executionResidencyMask |= 1 << index;
			}
		}
		return {
			executionCartridgeSlot: this.activeExecutionDomainId,
			programExecutionDomainId: this.programExecutionDomainId,
			executionResidencyMask,
			hardHalted: this.hardHalted,
			rootThreadAddress: this.rootThread.address,
			activeThreadAddress: this.activeThread.address,
			lastExecutionDomainId: this.lastExecutionDomainId,
			lastPc: this.lastPc,
			haltedUntilIrqFrameDepth: this.haltedUntilIrqFrameDepth,
			haltedUntilIrqThreadAddress: this.haltedUntilIrqThread,
			interruptEventPending: this.interruptEventPending,
			memoryWriteBlocked: this.memoryWriteBlocked,
			memoryWriteBlockedAddress: this.memoryWriteBlockedAddress,
			pendingMemory: { ...this.pendingMemory },
			statusWord: this.cop0Words[COP0_STATUS],
			systemVectorWord: this.cop0Words[COP0_SYSTEM_VECTOR],
			previousRootContextWord: this.cop0Words[COP0_CONTEXT],
			previousActiveContextWord: this.cop0Words[COP0_PREVIOUS_ACTIVE],
			causeWord: this.cop0Words[COP0_CAUSE],
			epcWord: this.cop0Words[COP0_EPC],
			badAddressWord: this.cop0Words[COP0_BAD_ADDRESS],
			svcOperandsWord: this.cop0Words[COP0_SVC_OPERANDS],
			windowRequestWord: this.cop0Words[COP0_WINDOW_REQUEST],
			stringIndexTableWord: this.cop0Words[COP0_STRING_INDEX_TABLE],
			exceptionDomainWord: this.exceptionDomainWord,
			nmiReturnCauseWord: this.nmiReturnCauseWord,
			nmiReturnEpcWord: this.nmiReturnEpcWord,
			nmiReturnBadAddressWord: this.nmiReturnBadAddressWord,
			nmiReturnExceptionDomainWord: this.nmiReturnExceptionDomainWord,
			nonMaskableInterruptPending: this.nonMaskableInterruptPending,
			yieldRequested: this.yieldRequested,
		};
	}

	/** Bulk restore replaces the state behind host observations, rather than replaying RAM stores. */
	public onStateReplaced(listener: () => void): void {
		(this.stateReplacementListeners ??= new Set()).add(listener);
	}

	public restoreRuntimeState(state: CpuRuntimeState): void {
		this.compiledCodeCache.retireAll();
		if (this.stateReplacementListeners !== null)
			for (const listener of this.stateReplacementListeners) listener();
		for (const bank of this.threadBanks) {
			bank.bindAddress(0);
			bank.dropParkedFrameViews();
		}
		this.memory.clearMappedPageWriteWatches();
		const boardBank = state.rootThreadAddress === CPU_RESET_BANK_ADDRESS;
		for (let index = 0; index < this.executionImagesByDomain.length; index += 1) {
			if ((state.executionResidencyMask & (1 << index)) !== 0) {
				const boot = this.executionAddressSpace.resolveDomain((index - 1) as ExecutionDomainId)!;
				const header = this.readExecutionImageHeader(boot, this.executionImagesByDomain[index]);
				const binding = executionImageBindingOffset(boot.executionDomainId);
				const strings = boardBank ? 0 : this.memory.readRamRecordWord(binding + EXECUTION_IMAGE_BINDING_STRINGS_OFFSET);
				this.executionImagesByDomain[index] = this.materializeExecutionImage(boot, header, strings);
			} else this.executionImagesByDomain[index] = null;
		}
		this.systemImage = this.executionImagesByDomain[SYSTEM_EXECUTION_DOMAIN_ID + 1]!;
		const executionImage = this.executionImagesByDomain[state.executionCartridgeSlot + 1];
		this.latchActiveExecutionImage(state.executionCartridgeSlot, executionImage);

		this.rootThread.bindAddress(state.rootThreadAddress);
		this.bindPhysicalFrames(this.rootThread);
		this.activeThread = this.rootThread;
		this.activeThread = this.bindThread(state.activeThreadAddress);
		if (!boardBank) {
			this.bindFixedIrqBank();
			if (this.fixedInterruptActive()) this.bindPhysicalFrames(this.irqThread);
		} else {
			this.irqThread.bindAddress(0);
			this.irqThread.dropParkedFrameViews();
		}
		if (this.activeThread.currentFrame !== null) this.activeThread.currentFrame.executionImage = this.activeExecutionImage;
		this.threadSwitchRequested = false;
		this.programExecutionDomainId = state.programExecutionDomainId;
		this.lastExecutionDomainId = state.lastExecutionDomainId;
		this.lastPc = state.lastPc;
		this.haltedUntilIrqFrameDepth = state.haltedUntilIrqFrameDepth;
		this.haltedUntilIrqThread = state.haltedUntilIrqThreadAddress;
		this.interruptEventPending = state.interruptEventPending;
		this.memoryWriteBlocked = state.memoryWriteBlocked;
		this.memoryWriteBlockedAddress = state.memoryWriteBlockedAddress;
		Object.assign(this.pendingMemory, state.pendingMemory);
		this.cop0Words[COP0_STATUS] = state.statusWord;
		this.cop0Words[COP0_SYSTEM_VECTOR] = state.systemVectorWord;
		this.cop0Words[COP0_CONTEXT] = state.previousRootContextWord;
		this.cop0Words[COP0_PREVIOUS_ACTIVE] = state.previousActiveContextWord;
		this.cop0Words[COP0_CAUSE] = state.causeWord;
		this.cop0Words[COP0_EPC] = state.epcWord;
		this.cop0Words[COP0_BAD_ADDRESS] = state.badAddressWord;
		this.cop0Words[COP0_SVC_OPERANDS] = state.svcOperandsWord;
		this.cop0Words[COP0_WINDOW_REQUEST] = state.windowRequestWord;
		this.cop0Words[COP0_STRING_INDEX_TABLE] = state.stringIndexTableWord;
		this.exceptionDomainWord = state.exceptionDomainWord;
		this.nmiReturnCauseWord = state.nmiReturnCauseWord;
		this.nmiReturnEpcWord = state.nmiReturnEpcWord;
		this.nmiReturnBadAddressWord = state.nmiReturnBadAddressWord;
		this.nmiReturnExceptionDomainWord = state.nmiReturnExceptionDomainWord;
		this.nonMaskableInterruptPending = state.nonMaskableInterruptPending;
		this.yieldRequested = state.yieldRequested;
		this.hardHalted = state.hardHalted;
	}

}

// end normalized-body-acceptable
// end repeated-sequence-acceptable
