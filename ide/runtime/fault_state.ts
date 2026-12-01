import { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import { readStockThreadError, StockThreadField, STOCK_CURRENT_THREAD_ADDRESS, STOCK_MONITOR_THREAD_ADDRESS } from '../../toolchain/ts/firmware/stock_thread';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { isNil } from '../../machine/ts/machine/cpu/value';
import { stockTables } from '../../toolchain/ts/firmware/stock_tables';
import {
	buildErrorStackString,
	formatRuntimeErrorLocation,
	sanitizeLuaErrorMessage,
} from './error_format';
import {
	buildLuaStackFrames, readSoftwareStack, type RuntimeStackFrame,
	type SourceStackTraceFrame,
	type StackTraceFrame,
	type CapturedLuaStack,
} from './stack_trace';
import type { ExecutionDomainId } from '../../machine/ts/spec/blua32/execution_domain';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import type { SuspendedGuestSession } from './suspended_guest';
import { GuestValueSnapshot, type ValueSnapshot } from './value_snapshot';
import { ManagedRecords } from '../../toolchain/ts/firmware/stock_managed';
import { blua32DebugValueAtPc, blua32SlotLiveAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import type { Blua32SourceImage, RuntimeInstalledSourceState } from './sources';
import type { ResourceIdentity } from '../common/resource';
import {
	COP0_EBACKING, COP0_ECAPACITY, COP0_EBASIS, CPU_CAUSE_CODE_REGISTER_WINDOW,
	CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD,
	CPU_CAUSE_CODE_ADDRESS_ERROR_STORE,
	CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR,
	CPU_CAUSE_CODE_DATA_BUS_ERROR,
	CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE,
	CPU_CAUSE_CODE_MASK,
	CPU_CAUSE_CODE_TRAP, CPU_CAUSE_CODE_SYSCALL,
} from '../../machine/ts/spec/blua32/cop0';
import { formatNumberAsHex } from '../../machine/ts/common/byte_hex_string';
import {
	IO_SYS_SUPERVISOR_FAULT_BAD_ADDRESS,
	IO_SYS_SUPERVISOR_FAULT_CAUSE,
	IO_SYS_SUPERVISOR_FAULT_DOMAIN,
	IO_SYS_SUPERVISOR_FAULT_EPC,
	IO_SYS_SUPERVISOR_FAULT_SEQUENCE,
} from '../../machine/ts/spec/bmsx/io';


type RuntimeErrorLocation = {
	resource: ResourceIdentity | undefined;
	line: number;
	column: number;
};

export type RuntimeErrorDetails = {
	luaStack: ReadonlyArray<StackTraceFrame>;
	sources: CapturedLuaStack['sources'];
};

export type FaultSnapshot = {
	message: string;
	resource: ResourceIdentity | undefined;
	line: number;
	column: number;
	details: RuntimeErrorDetails;
};

/** A failed guest operation, with installed-source evidence rather than a host
 * JavaScript throw site. Used by independently scheduled execution owners. */
export class RuntimeGuestFault extends Error {
	public constructor(public readonly snapshot: FaultSnapshot, stack: string) {
		super(snapshot.resource === undefined ? snapshot.message
			: `${formatRuntimeErrorLocation(snapshot.resource.path, snapshot.line, snapshot.column)}: ${snapshot.message}`);
		this.stack = stack;
	}
}

export type RuntimeCpuFaultFrame = {
	readonly executionDomainId: ExecutionDomainId;
	readonly toolingImage: Blua32SourceImage;
	readonly functionAddress: number;
	readonly functionIndex: number;
	readonly codeAddress: number;
	readonly codeByteCount: number;
	readonly tracePc: number;
	readonly registerWords: Uint32Array;
	readonly locals: readonly (ValueSnapshot | null)[];
	readonly outers: readonly (ValueSnapshot | null)[];
	readonly objects: GuestValueSnapshot['objects'];
	readonly upvalues: readonly ValueSnapshot[];
};

export type RuntimeFaultState = {
	supervisorFaultSequence: number;
	lastLuaCallStack: StackTraceFrame[];
	lastCpuFaultSnapshot: RuntimeCpuFaultFrame[];
	lastCpuFaultExecutionDomainId: ExecutionDomainId;
	lastCpuFaultPc: number;
	faultSnapshot: FaultSnapshot;
	faultOverlayNeedsFlush: boolean;
	/** Original host diagnostic, never a guest stack. Cleared only by accepted recovery. */
	hostFrameFailure: string | undefined;
};

export function createRuntimeFaultState(): RuntimeFaultState {
	return {
		supervisorFaultSequence: 0,
		lastLuaCallStack: [],
		lastCpuFaultSnapshot: [],
		lastCpuFaultExecutionDomainId: -1,
		lastCpuFaultPc: 0,
		faultSnapshot: null,
		faultOverlayNeedsFlush: false,
		hostFrameFailure: undefined,
	};
}

function firstSourceStackFrame(
	frames: ReadonlyArray<StackTraceFrame>,
): SourceStackTraceFrame | null {
	for (let index = 0; index < frames.length; index += 1) {
		const frame = frames[index];
		if (frame.kind === 'source') {
			return frame;
		}
	}
	return null;
}

export function clearFaultSnapshot(fault: RuntimeFaultState): void {
	fault.faultSnapshot = null;
	fault.lastLuaCallStack = [];
	fault.lastCpuFaultSnapshot = [];
	fault.lastCpuFaultExecutionDomainId = -1;
	fault.lastCpuFaultPc = 0;
	fault.faultOverlayNeedsFlush = false;
}

function captureRuntimeCpuFaultFrames(
	physical: readonly RuntimeStackFrame[], runtime: Runtime, guest: SuspendedGuestSession, wordEnd: number,
): RuntimeCpuFaultFrame[] {
	const cpu = runtime.machine.cpu;
	const frames = new Array<RuntimeCpuFaultFrame>(physical.length);
	const snapshot = new GuestValueSnapshot(new StringPool(cpu.memory), stockTables(cpu.memory), new ManagedRecords(cpu.memory));
	snapshot.begin();
	// Spend the bounded table/string preview budget at the fault site first.
	for (let frameIndex = physical.length - 1; frameIndex >= 0; frameIndex--) {
		const frame = physical[frameIndex];
		const { executionDomainId, toolingImage: image, functionIndex, functionAddress } = frame;
		const fn = image.layout.functions[functionIndex];
		const { codeAddress, codeByteCount } = fn;
		const registerWords = new Uint32Array(Math.min(fn.maxStack, (wordEnd - frame.words) / 4));
		for (let index = 0; index < registerWords.length; ++index) registerWords[index] = cpu.memory.readRamRecordWord(frame.words + index * 4);
		const metadata = image.symbols?.metadata;
		const locals = metadata === undefined ? [] : metadata.localSlotsByFunction[functionIndex].map(local => {
			const location = blua32DebugValueAtPc(local.valueLocations, codeAddress, frame.tracePc);
			return location === undefined ? null : snapshot.readValue(guest.frameValue(frame, location, local.scalarType));
		});
		const closure = guest.frameCallable(frame);
		const binding = guest.functionLocation(closure);
		const upvalueCount = metadata !== undefined && functionIndex >= 0 && binding?.address === image.layout.functions[functionIndex].address && binding.domain === executionDomainId
			? image.layout.functions[functionIndex].upvalues.length : 0;
		const upvalues = new Array<ValueSnapshot>(upvalueCount);
		for (let upvalueIndex = 0; upvalueIndex < upvalueCount; upvalueIndex += 1) {
			const declaration = metadata.lexicalDeclarations[metadata.upvalueBindingsByFunction[functionIndex][upvalueIndex]];
			upvalues[upvalueIndex] = snapshot.readValue(guest.readCapture(closure, upvalueIndex, declaration.scalarType));
		}
		const outers = metadata === undefined ? [] : metadata.outerBindingsByFunction[functionIndex].map(outer => {
			if (outer.location === null || !blua32SlotLiveAtPc(outer.liveWordRanges, codeAddress, frame.tracePc)) return null;
			if (!outer.location.inStack) return upvalues[outer.location.index];
			const location = blua32DebugValueAtPc(outer.valueLocations, codeAddress, frame.tracePc);
			return location === undefined ? null : snapshot.readValue(guest.frameValue(frame, location, metadata.lexicalDeclarations[outer.declarationIndex].scalarType));
		});
		frames[frameIndex] = {
			executionDomainId,
			toolingImage: image,
			functionAddress,
			functionIndex,
			codeAddress,
			codeByteCount,
			tracePc: frame.tracePc,
			registerWords,
			locals, outers,
			objects: snapshot.objects,
			upvalues,
		};
	}
	return frames;
}

/** Physical fault-latch report for targets without authoring source/stack state. */
export function readSupervisorFaultReport(runtime: Runtime): string | undefined {
	const memory = runtime.machine.memory;
	if (memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_SEQUENCE) === 0) return undefined;
	return `Machine fault: domain ${memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_DOMAIN) | 0}, `
		+ `cause ${formatNumberAsHex(memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_CAUSE), 8)}, `
		+ `PC ${formatNumberAsHex(memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_EPC), 8)}, `
		+ `address ${formatNumberAsHex(memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_BAD_ADDRESS), 8)}.`;
}

export function recordSupervisorFault(
	fault: RuntimeFaultState,
	sources: RuntimeInstalledSourceState,
	runtime: Runtime,
	session: SuspendedGuestSession,
): string {
	const memory = runtime.machine.memory;
	const causeWord = memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_CAUSE);
	const executionDomainId = (memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_DOMAIN) | 0) as ExecutionDomainId;
	const pc = memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_EPC);
	return recordCpuFault(fault, sources, runtime, session, causeWord,
		executionDomainId, pc, memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_BAD_ADDRESS));
}

/** A trap, window fault or SVC may return normally. Only firmware admission
 * to the supervisor fault path turns it into a failed offscreen operation. */
export function captureActiveRuntimeFault(sources: RuntimeInstalledSourceState, runtime: Runtime,
	session: SuspendedGuestSession): RuntimeGuestFault | undefined {
	if (runtime.machine.memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_CAUSE) === 0) return;
	const fault = createRuntimeFaultState();
	const stack = recordSupervisorFault(fault, sources, runtime, session);
	return new RuntimeGuestFault(fault.faultSnapshot, stack);
}

function recordCpuFault(fault: RuntimeFaultState, sources: RuntimeInstalledSourceState, runtime: Runtime,
	session: SuspendedGuestSession, causeWord: number,
	executionDomainId: ExecutionDomainId, pc: number, badAddress: number): string {
	const cpu = runtime.machine.cpu, causeCode = causeWord & CPU_CAUSE_CODE_MASK;
	fault.lastCpuFaultExecutionDomainId = executionDomainId;
	fault.lastCpuFaultPc = pc;
	const memory = cpu.memory;
	const monitor = memory.readRamRecordWord(STOCK_MONITOR_THREAD_ADDRESS);
	const interrupted = monitor === 0 ? 0 : memory.readRamRecordWord(monitor + StockThreadField.Resumer);
	let backing: number, capacity: number, basis: number;
	if (interrupted !== 0) {
		backing = memory.readRamRecordWord(interrupted + StockThreadField.Backing);
		capacity = memory.readRamRecordWord(interrupted + StockThreadField.Capacity);
		basis = memory.readRamRecordWord(interrupted + StockThreadField.Basis);
	} else {
		const control = cpu.controlWords;
		backing = control[COP0_EBACKING]; capacity = control[COP0_ECAPACITY]; basis = control[COP0_EBASIS];
	}
	const thread = interrupted !== 0 ? interrupted : memory.readRamRecordWord(STOCK_CURRENT_THREAD_ADDRESS);
	const diagnostic = thread === 0 ? undefined : readStockThreadError(memory, thread);
	const tracePc = causeCode === CPU_CAUSE_CODE_SYSCALL ? pc - INSTRUCTION_BYTES : pc;
	const physical = readSoftwareStack(memory, sources.currentBlua32Media, executionDomainId, tracePc, backing, capacity, basis);
	fault.lastCpuFaultSnapshot = captureRuntimeCpuFaultFrames(physical, runtime, session, backing + capacity * 4);
	const stack = buildLuaStackFrames(fault.lastCpuFaultSnapshot);
	fault.lastLuaCallStack = stack.frames;
	let name = 'CPU exception';
	let message: string;
	switch (causeCode) {
		case CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD:
			message = `Address error load at ${formatNumberAsHex(badAddress, 8)}.`;
			break;
		case CPU_CAUSE_CODE_ADDRESS_ERROR_STORE:
			message = `Address error store at ${formatNumberAsHex(badAddress, 8)}.`;
			break;
		case CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR:
			message = 'Instruction bus error.';
			break;
		case CPU_CAUSE_CODE_DATA_BUS_ERROR:
			message = 'Data bus error.';
			break;
		case CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE:
			message = 'Coprocessor unusable.';
			break;
		case CPU_CAUSE_CODE_REGISTER_WINDOW:
			message = `Register window requires ${badAddress} slots.`;
			break;
		case CPU_CAUSE_CODE_TRAP:
			message = 'CPU trap.';
			break;
		default:
			message = `Cause ${formatNumberAsHex(causeWord, 8)}.`;
			break;
	}
	if (diagnostic !== undefined && !isNil(diagnostic)) {
		name = 'Error'; message = sanitizeLuaErrorMessage(session.formatValue(diagnostic));
	}
	const sourceFrame = firstSourceStackFrame(fault.lastLuaCallStack);
	let location: RuntimeErrorLocation;
	if (sourceFrame) {
		location = {
			resource: sourceFrame.resource,
			line: sourceFrame.line,
			column: sourceFrame.column,
		};
	} else {
		location = {
			resource: undefined,
			line: 0,
			column: 0,
		};
	}
	const details: RuntimeErrorDetails = { luaStack: stack.frames, sources: stack.sources };
	const stackText = buildErrorStackString(name, message, details.luaStack);
	fault.faultSnapshot = {
		message,
		resource: location.resource,
		line: location.line,
		column: location.column,
		details,
	};
	fault.faultOverlayNeedsFlush = true;
	return stackText;
}
