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
		cycleCarryGranted: 0, activeCpuUsedCycles: 0,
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
		// A completion call can interrupt a scheduled frame. Its own grant can
		// reach VBlank while executing or waiting for an IRQ. The scheduler has
		// already published that tick; retire its frame just as the frame loop
		// does, without consuming the presentation or resuming the cart below.
		if (cpu.isHaltedUntilIrq()) {
			execution.runStoppedCpu(grant);
			if (runtime.vblank.tickCompleted) runtime.frameLoop.abandonFrameState();
			if (cpu.isHaltedUntilIrq() && scheduler.nowCycles === before) return GuestAdvance.Pending;
			continue;
		}
		const result = execution.runWithBudget(grant);
		if (runtime.vblank.tickCompleted) runtime.frameLoop.abandonFrameState();
		switch (result) {
			case CpuExecutionResult.Returned: return GuestAdvance.Returned;
			case CpuExecutionResult.ExecutionStopped: return GuestAdvance.Stopped;
			default: break;
		}
		if (!cpu.isHaltedUntilIrq()) return GuestAdvance.Pending;
	}
}
