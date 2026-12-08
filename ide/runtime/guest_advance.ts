import { CpuRunKind } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionResult } from '../../machine/ts/machine/runtime/cpu_executor';
import type { FrameState } from '../../machine/ts/machine/runtime/frame/state';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';

export const enum GuestAdvance {
	/** The budget ran out, or the machine cannot advance (held, blocked, or halted without a wake-up). */
	Pending,
	/** A completion frame returned to its caller: the host call is over. */
	Returned,
	/** An execution hook stopped the run. */
	Stopped,
}

export function createGuestGrant(): FrameState {
	return {
		updateExecuted: false, cycleBudgetRemaining: 0, cycleBudgetGranted: 0,
		cycleCarryGranted: 0, activeCpuUsedCycles: 0, deferredAllocationCycles: 0,
	};
}

/** Advance the machine by at most `cycles` outside a frame, for a host that began a completion
 * call or waits for the guest. It composes the frame owner's two drivers (a running CPU and a
 * waiting one) and ends where a completion frame returns, so the frame below does not continue. */
export function advanceGuest(runtime: Runtime, grant: FrameState, cycles: number): GuestAdvance {
	const machine = runtime.machine, cpu = machine.cpu, scheduler = machine.scheduler, execution = runtime.cpuExecution;
	// Scheduled work still owes physical edges to the frame owner.
	if (scheduler.acceptedCpuCycles !== 0) return GuestAdvance.Pending;
	grant.cycleBudgetRemaining = cycles;
	grant.cycleBudgetGranted = cycles;
	for (;;) {
		if (machine.gxGpu.backendServiceBlocksMachine() || machine.systemController.cpuHeld()) return GuestAdvance.Pending;
		const before = scheduler.nowCycles;
		if (cpu.isHaltedUntilIrq()) {
			execution.runStoppedCpu(grant);
			if (cpu.isHaltedUntilIrq() && scheduler.nowCycles === before) return GuestAdvance.Pending;
			continue;
		}
		switch (execution.runWithBudget(grant, CpuRunKind.Direct)) {
			case CpuExecutionResult.Returned: return GuestAdvance.Returned;
			case CpuExecutionResult.ExecutionStopped: return GuestAdvance.Stopped;
			default: break;
		}
		if (!cpu.isHaltedUntilIrq()) return GuestAdvance.Pending;
	}
}
