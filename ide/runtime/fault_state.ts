import {
	buildErrorStackString,
	formatRuntimeErrorLocation,
	sanitizeLuaErrorMessage,
} from './error_format';
import {
	buildLuaStackFrames,
	type SourceStackTraceFrame,
	type StackTraceFrame,
	type CapturedLuaStack,
} from './stack_trace';
import { blua32FunctionIndexAtAddress } from '../../toolchain/ts/rompack/blua32_image';
import type { ExecutionDomainId } from '../../machine/ts/spec/blua32/execution_domain';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import type { SuspendedGuestSession } from './suspended_guest';
import { GuestValueSnapshot, type ValueSnapshot } from './value_snapshot';
import { ValueSlots } from '../../machine/ts/machine/cpu/values/value_slots';
import type { Blua32SourceImage, RuntimeInstalledSourceState } from './sources';
import type { ResourceIdentity } from '../common/resource';
import {
	CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD,
	CPU_CAUSE_CODE_ADDRESS_ERROR_STORE,
	CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR,
	CPU_CAUSE_CODE_DATA_BUS_ERROR,
	CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE,
	CPU_CAUSE_CODE_MASK,
	CPU_CAUSE_CODE_TRAP,
} from '../../machine/ts/spec/blua32/cop0';
import { formatNumberAsHex } from '../../machine/ts/common/byte_hex_string';
import {
	IO_SYS_SUPERVISOR_FAULT_BAD_ADDRESS,
	IO_SYS_SUPERVISOR_FAULT_CAUSE,
	IO_SYS_SUPERVISOR_FAULT_DOMAIN,
	IO_SYS_SUPERVISOR_FAULT_EPC,
	IO_SYS_SUPERVISOR_FAULT_SEQUENCE,
} from '../../machine/ts/spec/bmsx/io';
import { readLatchedEntry } from '../../machine/ts/machine/cpu/frames/closure';
import { valuePayload } from '../../machine/ts/spec/blua32/value';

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
	readonly registers: readonly ValueSnapshot[];
	readonly tables: GuestValueSnapshot['tables'];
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

/** Retained diagnostics alone cannot stand in for a current architectural fault. */
export function hasActiveRuntimeFault(fault: RuntimeFaultState, runtime: Runtime): boolean {
	const cpu = runtime.machine.cpu;
	return fault.faultSnapshot !== null && (cpu.readCauseWord() & CPU_CAUSE_CODE_MASK) !== 0
		&& cpu.readExceptionReturnFrameDepth() >= 0;
}

function captureRuntimeCpuFaultFrames(
	sources: RuntimeInstalledSourceState,
	runtime: Runtime,
	frameDepth: number,
	lastExecutionDomainId: ExecutionDomainId,
	lastPc: number,
): RuntimeCpuFaultFrame[] {
	const cpu = runtime.machine.cpu;
	const memory = runtime.machine.memory;
	const frames = new Array<RuntimeCpuFaultFrame>(frameDepth);
	const snapshot = new GuestValueSnapshot(cpu.stringPool, cpu.gc);
	snapshot.begin();
	const slot = new ValueSlots(1);
	const binding = { codeAddress: 0, codeByteCount: 0, numParams: 0, maxStack: 0, flags: 0, constantBase: 0, constantCount: 0, poolCell: 0 };
	// Spend the bounded table/string preview budget at the fault site first.
	for (let frameIndex = frameDepth - 1; frameIndex >= 0; frameIndex--) {
		const executionDomainId = cpu.readFrameExecutionDomain(frameIndex);
		const image = executionDomainId === -1 ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridge;
		if (!image) {
			throw new Error('Active BLua32 frame has no tooling image.');
		}
		const functionAddress = cpu.readFrameFunctionAddress(frameIndex);
		const functionIndex = blua32FunctionIndexAtAddress(image.layout, functionAddress);
		// A load() function retains its original binding even if the BIOS
		// has since reused the record. ROM entries belong to the linked image.
		if (functionIndex < 0) {
			const fn = cpu.readThreadFrameFunction(cpu.activeThread.address, frameIndex);
			readLatchedEntry(memory, valuePayload(fn), binding);
		}
		const { codeAddress, codeByteCount } = functionIndex < 0 ? binding : image.layout.functions[functionIndex];
		const registerCount = cpu.getFrameRegisterCount(frameIndex);
		const registers = new Array<ValueSnapshot>(registerCount);
		for (let registerIndex = 0; registerIndex < registerCount; registerIndex += 1) {
			slot.set(0, cpu.readFrameRegister(frameIndex, registerIndex));
			registers[registerIndex] = snapshot.read(slot, 0);
		}
		const upvalueCount = cpu.getFrameUpvalueCount(frameIndex);
		const upvalues = new Array<ValueSnapshot>(upvalueCount);
		for (let upvalueIndex = 0; upvalueIndex < upvalueCount; upvalueIndex += 1) {
			slot.set(0, cpu.readFrameUpvalue(frameIndex, upvalueIndex));
			upvalues[upvalueIndex] = snapshot.read(slot, 0);
		}
		frames[frameIndex] = {
			executionDomainId,
			toolingImage: image,
			functionAddress,
			functionIndex,
			codeAddress,
			codeByteCount,
			tracePc: frameIndex + 1 < frameDepth && !cpu.readFrameReturnsToCompletionLatch(frameIndex + 1)
				? cpu.readFrameCallSitePc(frameIndex + 1)
				: lastExecutionDomainId === executionDomainId
					&& lastPc >= codeAddress
					&& lastPc < codeAddress + codeByteCount
					? lastPc
					: cpu.readFramePc(frameIndex),
			registers,
			tables: snapshot.tables,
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
	const cpu = runtime.machine.cpu;
	const memory = runtime.machine.memory;
	const causeWord = memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_CAUSE);
	const exceptionFunctionAddress = runtime.machine.executionAddressSpace.resolveSystemDomain().exceptionFunctionAddress;
	let exceptionFrameIndex = cpu.getFrameDepth() - 1;
	while (!cpu.isExceptionFrame(exceptionFrameIndex)
		|| cpu.isNonMaskableExceptionFrame(exceptionFrameIndex)
		|| cpu.readFrameFunctionAddress(exceptionFrameIndex) !== exceptionFunctionAddress) {
		exceptionFrameIndex -= 1;
	}
	const executionDomainId = (memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_DOMAIN) | 0) as ExecutionDomainId;
	const pc = memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_EPC);
	return recordCpuFault(fault, sources, runtime, session, exceptionFrameIndex, causeWord,
		executionDomainId, pc, memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_BAD_ADDRESS));
}

/** Between execution grants the physical exception frame already owns the fault.
 * Independent execution must not wait for the BIOS monitor to render/publish it. */
export function captureActiveRuntimeFault(sources: RuntimeInstalledSourceState, runtime: Runtime,
	session: SuspendedGuestSession): RuntimeGuestFault | undefined {
	const cpu = runtime.machine.cpu, cause = cpu.readCauseWord();
	if ((cause & CPU_CAUSE_CODE_MASK) === 0) return; // IRQ/NMI are not failed calls.
	const vector = runtime.machine.executionAddressSpace.resolveSystemDomain().exceptionFunctionAddress;
	for (let index = cpu.getFrameDepth() - 1; index >= 0; index--) {
		if (!cpu.isExceptionFrame(index) || cpu.isNonMaskableExceptionFrame(index) || cpu.readFrameFunctionAddress(index) !== vector) continue;
		const fault = createRuntimeFaultState();
		const stack = recordCpuFault(fault, sources, runtime, session, index, cause,
			(cpu.readExceptionDomainWord() | 0) as ExecutionDomainId, cpu.readEpcWord(), cpu.readBadAddressWord());
		return new RuntimeGuestFault(fault.faultSnapshot, stack);
	}
}

function recordCpuFault(fault: RuntimeFaultState, sources: RuntimeInstalledSourceState, runtime: Runtime,
	session: SuspendedGuestSession, exceptionFrameIndex: number, causeWord: number,
	executionDomainId: ExecutionDomainId, pc: number, badAddress: number): string {
	const cpu = runtime.machine.cpu, causeCode = causeWord & CPU_CAUSE_CODE_MASK;
	fault.lastCpuFaultExecutionDomainId = executionDomainId;
	fault.lastCpuFaultPc = pc;
	fault.lastCpuFaultSnapshot = captureRuntimeCpuFaultFrames(
		sources,
		runtime,
		exceptionFrameIndex,
		executionDomainId,
		pc,
	);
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
		case CPU_CAUSE_CODE_TRAP:
			name = 'Error';
			message = sanitizeLuaErrorMessage(
				session.formatValue(cpu.readFrameRegister(exceptionFrameIndex, 0)),
			);
			break;
		default:
			message = `Cause ${formatNumberAsHex(causeWord, 8)}.`;
			break;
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
