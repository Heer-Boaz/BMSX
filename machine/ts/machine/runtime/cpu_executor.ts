import { CpuRunKind, RunResult } from '../cpu/cpu';
import { GX_GPU_SERVICE_RUNTIME_EDGE_MASK, GX_GPU_SERVICE_TIMING_PUBLISHED } from '../devices/gx/gpu';
import { DEVICE_SERVICE_GPU } from '../scheduler/device';
import {
	InstructionStepResult,
	type FrameState,
} from './frame/state';
import type { Runtime } from './runtime';

export const MAX_CPU_SLICE_CYCLES = 0x7fffffff;

export const enum CpuExecutionResult {
	Halted,
	Yielded,
	ExecutionStopped,
	/** A completion frame returned to a live caller (RunResult.Returned): the host call is over. */
	Returned,
}

const enum ClockRun { Devices, RetiredCpu, RetainedCpu }

const enum CpuSliceResult {
	Blocked,
	Advanced,
	InstructionYielded,
	InstructionHalted,
	ParkedAllocation,
	ExecutionStopped,
	Halted,
	Returned,
}

export class CpuExecutionState {
	constructor(private readonly runtime: Runtime) {
	}

	public runStoppedCpu(state: FrameState): boolean {
		const runtime = this.runtime;
		const machine = runtime.machine;
		const cpu = machine.cpu;
		if (cpu.allocationParked()) return false;
		const gxGpu = machine.gxGpu;
		let tickCompleted = runDueRuntimeTimers(runtime);
		if (gxGpu.backendServiceBlocksMachine()) {
			return tickCompleted;
		}
		if (!cpu.isHaltedUntilIrq() && !machine.systemController.cpuHeld() && !machine.dmaController.cpuBusHeld()) {
			return tickCompleted;
		}
		const scheduler = machine.scheduler;
		while (true) {
			if (!machine.systemController.cpuHeld() && !machine.dmaController.cpuBusHeld() && cpu.enterPendingInterrupt()) {
				return tickCompleted;
			}
			if (!cpu.isHaltedUntilIrq() && !machine.systemController.cpuHeld() && !machine.dmaController.cpuBusHeld()) {
				return tickCompleted;
			}
			if (tickCompleted) {
				return true;
			}
			if (state.cycleBudgetRemaining > 0) {
				const nextDeadline = scheduler.nextDeadline();
				if (nextDeadline === Number.MAX_SAFE_INTEGER) {
					// Parked with no interrupt scheduled to wake the CPU: yield without
					// burning the CPU instruction budget. A parked CPU executes nothing,
					// so it must not draw down the per-frame budget; the host resumes on
					// a later tick once an interrupt is scheduled.
					return tickCompleted;
				}
				const cyclesToTarget = nextDeadline - scheduler.nowCycles;
				if (cyclesToTarget <= 0) {
					tickCompleted = runDueRuntimeTimers(runtime);
					if (gxGpu.backendServiceBlocksMachine()) {
						return tickCompleted;
					}
					continue;
				}
				let idleCycles = cyclesToTarget < state.cycleBudgetRemaining ? cyclesToTarget : state.cycleBudgetRemaining;
				if (idleCycles > MAX_CPU_SLICE_CYCLES) idleCycles = MAX_CPU_SLICE_CYCLES;
				state.cycleBudgetRemaining -= idleCycles;
				tickCompleted = advanceRuntimeTime(runtime, idleCycles);
				if (gxGpu.backendServiceBlocksMachine()) {
					return tickCompleted;
				}
				continue;
			}
			return true;
		}
	}

	/** Runs until the budget, a halt, an execution stop or the return of a completion frame. A
	 * host that began a completion call passes CpuRunKind.Direct: its allocations are settled
	 * inside the run instead of parking for the frame owner. */
	public runWithBudget(state: FrameState, kind = CpuRunKind.Scheduled): CpuExecutionResult {
		let result = CpuExecutionResult.Yielded;
		const cpu = this.runtime.machine.cpu;
		let running = true;
		while (running) {
			switch (this.runSlice(state, MAX_CPU_SLICE_CYCLES, kind)) {
				case CpuSliceResult.Advanced:
					continue;
				case CpuSliceResult.InstructionYielded:
					result = CpuExecutionResult.Yielded;
					continue;
				case CpuSliceResult.InstructionHalted:
					result = CpuExecutionResult.Halted;
					if (cpu.isMemoryWriteBlocked()) {
						continue;
					}
					running = false;
					continue;
				case CpuSliceResult.ExecutionStopped:
					result = CpuExecutionResult.ExecutionStopped;
					running = false;
					continue;
				case CpuSliceResult.Returned:
					result = CpuExecutionResult.Returned;
					running = false;
					continue;
				case CpuSliceResult.Halted:
					result = CpuExecutionResult.Halted;
					running = false;
					continue;
				case CpuSliceResult.ParkedAllocation:
				case CpuSliceResult.Blocked:
					running = false;
					continue;
			}
		}
		return result;
	}

	public runInstruction(state: FrameState): InstructionStepResult {
		const result = this.runSlice(state, 1);
		switch (result) {
			case CpuSliceResult.Advanced:
				return InstructionStepResult.Advanced;
			case CpuSliceResult.InstructionYielded:
			case CpuSliceResult.InstructionHalted:
			case CpuSliceResult.Returned:
				return InstructionStepResult.Executed;
			case CpuSliceResult.ExecutionStopped:
				return InstructionStepResult.ExecutionStopped;
			case CpuSliceResult.ParkedAllocation:
			case CpuSliceResult.Blocked:
			case CpuSliceResult.Halted:
				return InstructionStepResult.Blocked;
		}
	}

	private runSlice(
		state: FrameState,
		maximumCpuCycles: number,
		kind = CpuRunKind.Scheduled,
	): CpuSliceResult {
		const runtime = this.runtime;
		const scheduler = runtime.machine.scheduler;
		const cpu = runtime.machine.cpu;
		if (cpu.allocationParked()) {
			if (!cpu.allocationReady()) return CpuSliceResult.ParkedAllocation;
			const deferred = state.deferredAllocationCycles;
			cpu.instructionBudgetRemaining = 0;
			scheduler.beginCpuSlice(deferred);
			try {
				cpu.resumeAllocation();
			} finally {
				scheduler.endCpuSlice();
			}
			const consumed = deferred - cpu.instructionBudgetRemaining;
			if (cpu.allocationParked()) {
				state.deferredAllocationCycles = consumed;
				return CpuSliceResult.ParkedAllocation;
			}
			state.deferredAllocationCycles = 0;
			state.cycleBudgetRemaining -= consumed;
			state.activeCpuUsedCycles += consumed;
			scheduler.acceptedCpuCycles = consumed;
			settleTime(runtime, scheduler.nowCycles + consumed, ClockRun.RetiredCpu);
			return cpu.hasFrame() ? CpuSliceResult.InstructionYielded : CpuSliceResult.InstructionHalted;
		}
		let advanced = scheduler.hasDueTimer();
		let tickCompleted = runDueRuntimeTimers(runtime);
		while (state.cycleBudgetRemaining > 0
			&& !tickCompleted
			&& !runtime.machine.gxGpu.backendServiceBlocksMachine()
			&& !runtime.machine.systemController.cpuHeld()) {
			if (cpu.isMemoryWriteBlocked() || runtime.machine.dmaController.cpuBusHeld()) {
				const nextDeadline = scheduler.nextDeadline();
				const deadlineBudget = nextDeadline - scheduler.nowCycles;
				if (deadlineBudget <= 0) {
					advanced = scheduler.hasDueTimer() || advanced;
					tickCompleted = runDueRuntimeTimers(runtime);
					continue;
				}
				// Device-ready edges release blocked MMIO stores. Advance to scheduled
				// hardware events here; never poll readiness or retry the instruction.
				let waitCycles = deadlineBudget < state.cycleBudgetRemaining ? deadlineBudget : state.cycleBudgetRemaining;
				if (waitCycles > MAX_CPU_SLICE_CYCLES) waitCycles = MAX_CPU_SLICE_CYCLES;
				state.cycleBudgetRemaining -= waitCycles;
				state.activeCpuUsedCycles += waitCycles;
				advanced = true;
				tickCompleted = advanceRuntimeTime(runtime, waitCycles);
				continue;
			}
			let sliceBudget = (state.cycleBudgetRemaining > maximumCpuCycles ? maximumCpuCycles : state.cycleBudgetRemaining) | 0;
			const nextDeadline = scheduler.nextDeadline();
			if (nextDeadline !== Number.MAX_SAFE_INTEGER) {
				const deadlineBudget = nextDeadline - scheduler.nowCycles;
				if (deadlineBudget <= 0) {
					advanced = scheduler.hasDueTimer() || advanced;
					tickCompleted = runDueRuntimeTimers(runtime);
					continue;
				}
				if (deadlineBudget < sliceBudget) {
					sliceBudget = deadlineBudget | 0;
				}
			}
			const result = scheduler.runCpuSlice(sliceBudget, kind);
			const consumed = sliceBudget - cpu.instructionBudgetRemaining;
			if (result === RunResult.ParkedAllocation) {
				state.deferredAllocationCycles = consumed;
				return CpuSliceResult.ParkedAllocation;
			}
			if (consumed > 0) {
				// Device timers publish this frame's remainder at the VBlank edge.
				state.cycleBudgetRemaining -= consumed;
				state.activeCpuUsedCycles += consumed;
				advanced = true;
				if (consumed > sliceBudget) {
					scheduler.acceptedCpuCycles = consumed;
					tickCompleted = settleTime(runtime, scheduler.nowCycles + consumed, ClockRun.RetiredCpu);
				} else {
					tickCompleted = advanceRuntimeTime(runtime, consumed);
				}
			}
			if (result === RunResult.ExecutionStopped) {
				return CpuSliceResult.ExecutionStopped;
			}
			// The boundary frame of a host call returned (LuaJIT's ->vm_return to a C frame):
			// the caller of this driver decides whether the frame below continues.
			if (result === RunResult.Returned) {
				return CpuSliceResult.Returned;
			}
			if (cpu.isMemoryWriteBlocked()) {
				if (consumed > 0) {
					return result === RunResult.Halted
						? CpuSliceResult.InstructionHalted
						: CpuSliceResult.InstructionYielded;
				}
				continue;
			}
			if (consumed > 0) {
				return result === RunResult.Halted
					? CpuSliceResult.InstructionHalted
					: CpuSliceResult.InstructionYielded;
			}
			if (cpu.isHaltedUntilIrq() || result === RunResult.Halted) {
				return advanced ? CpuSliceResult.Advanced : CpuSliceResult.Halted;
			}
			throw new Error('CPU yielded without consuming cycles.');
		}
		return advanced ? CpuSliceResult.Advanced : CpuSliceResult.Blocked;
	}
}

function settleTime(runtime: Runtime, targetCycle: number, run: ClockRun): boolean {
	const scheduler = runtime.machine.scheduler;
	let tickCompleted = runDueRuntimeTimers(runtime);
	// Device edges retire in absolute clock order, regardless of how much
	// time an instruction accepted before the next device deadline.
	while (scheduler.nowCycles < targetCycle) {
		if (run === ClockRun.RetainedCpu && runtime.machine.gxGpu.backendServiceBlocksMachine()) break;
		if (run !== ClockRun.Devices && tickCompleted) {
			// At VBlank the beam publishes the exact spacing to its next
			// VBlank. The CPU cannot write beam timing during settlement.
			const interval = runtime.timing.cycleBudgetPerFrame;
			if (interval > 0 && targetCycle - scheduler.nowCycles >= interval) break;
		}
		scheduler.advanceTo(Math.min(scheduler.nextDeadline(), targetCycle));
		tickCompleted = runDueRuntimeTimers(runtime);
	}
	return tickCompleted;
}

export function advanceRuntimeTime(runtime: Runtime, cycles: number): boolean {
	return settleTime(runtime, runtime.machine.scheduler.nowCycles + cycles, ClockRun.Devices);
}

export function settleAcceptedCpuTime(runtime: Runtime): boolean {
	const scheduler = runtime.machine.scheduler;
	return settleTime(runtime, scheduler.nowCycles + scheduler.acceptedCpuCycles, ClockRun.RetainedCpu);
}

export function runDueRuntimeTimers(runtime: Runtime): boolean {
	const scheduler = runtime.machine.scheduler;
	while (scheduler.hasDueTimer()) {
		const deviceKind = scheduler.popDueTimer();
		const serviceResult = runtime.machine.runDeviceService(deviceKind);
		if (deviceKind === DEVICE_SERVICE_GPU) {
			if ((serviceResult & GX_GPU_SERVICE_TIMING_PUBLISHED) !== 0) {
				runtime.applyPublishedGxGpuPcrtcTiming(runtime.machine.gxGpu.readDeviceOutput().pcrtcTiming);
			}
			runtime.vblank.handleGpuRuntimeEdge(serviceResult & GX_GPU_SERVICE_RUNTIME_EDGE_MASK);
		}
	}
	return runtime.vblank.tickCompleted;
}
