import {
	InstructionStepResult,
	type FrameState,
} from './state';
import { Runtime } from '../runtime';
import { CpuExecutionResult, settleAcceptedCpuTime } from '../cpu_executor';

export type FrameLoopStateSnapshot = {
	frameState: FrameState;
	frameActive: boolean;
};

export class FrameLoopState {
	public readonly frameState: FrameState = {
		updateExecuted: false,
		cycleBudgetRemaining: 0,
		cycleBudgetGranted: 0,
		cycleCarryGranted: 0,
		activeCpuUsedCycles: 0,
	};
	public frameActive = false;
	private readonly hostGrant: FrameState = {
		updateExecuted: false,
		cycleBudgetRemaining: 0,
		cycleBudgetGranted: 0,
		cycleCarryGranted: 0,
		activeCpuUsedCycles: 0,
	};

	/** The in-flight frame state while a frame is active, or null when idle. */
	public get currentFrameState(): FrameState | null {
		return this.frameActive ? this.frameState : null;
	}

	constructor(private readonly runtime: Runtime) {
	}

	public reset(): void {
		this.frameActive = false;
		const state = this.frameState;
		state.updateExecuted = false;
		state.cycleBudgetRemaining = 0;
		state.cycleBudgetGranted = 0;
		state.cycleCarryGranted = 0;
		state.activeCpuUsedCycles = 0;
	}

	public captureState(): FrameLoopStateSnapshot {
		return {
			frameState: { ...this.frameState },
			frameActive: this.frameActive,
		};
	}

	public restoreState(snapshot: FrameLoopStateSnapshot): void {
		this.reset();
		const state = this.frameState;
		state.updateExecuted = snapshot.frameState.updateExecuted;
		state.cycleBudgetRemaining = snapshot.frameState.cycleBudgetRemaining;
		state.cycleBudgetGranted = snapshot.frameState.cycleBudgetGranted;
		state.cycleCarryGranted = snapshot.frameState.cycleCarryGranted;
		state.activeCpuUsedCycles = snapshot.frameState.activeCpuUsedCycles;
		this.frameActive = snapshot.frameActive;
	}

	public resetFrameState(): void {
		const runtime = this.runtime;
		this.abandonFrameState();
		runtime.machine.cpu.clearHaltUntilIrq();
		runtime.frameScheduler.reset();
		this.reset();
		runtime.frameScheduler.resetTickTelemetry();
	}

	public beginFrameState(budget: number, carry: number): FrameState {
		const runtime = this.runtime;
		const state = this.frameState;
		state.updateExecuted = false;
		state.cycleBudgetRemaining = budget;
		state.cycleBudgetGranted = budget;
		state.cycleCarryGranted = carry;
		state.activeCpuUsedCycles = 0;
		runtime.vblank.beginTick();
		this.frameActive = true;
		return state;
	}

	public tickUpdate(): boolean {
		const runtime = this.runtime;
		if (this.consumeSystemReset()) {
			return true;
		}
		const previousFrameActive = this.frameActive;
		const previousRemaining = previousFrameActive ? this.frameState.cycleBudgetRemaining : -1;
		const frameScheduler = runtime.frameScheduler;
		const previousPendingEntry = runtime.pendingCall === 'entry';
		const previousSequence = frameScheduler.lastTickSequence;
		if (!this.prepareScheduledFrame()) {
			return false;
		}
		const executionStopped = this.runActiveFrameState();
		if (executionStopped) {
			return false;
		}
		if (this.frameActive
			&& (runtime.machine.cpu.isHaltedUntilIrq() || runtime.machine.systemController.cpuHeld())
			&& runtime.machine.scheduler.nextDeadline() === Number.MAX_SAFE_INTEGER) {
			// Cart parked waiting for an interrupt that nothing has scheduled: report
			// no progress so the scheduler yields the host slice instead of spinning.
			return false;
		}
		const nextFrameActive = this.frameActive;
		if (nextFrameActive !== previousFrameActive) {
			return true;
		}
		if (nextFrameActive && this.frameState.cycleBudgetRemaining !== previousRemaining) {
			return true;
		}
		const nextPendingCall = runtime.pendingCall;
		if ((nextPendingCall === 'entry') !== previousPendingEntry) {
			return true;
		}
		const nextSequence = frameScheduler.lastTickSequence;
		return nextSequence !== previousSequence;
	}

	public tickInstruction(): InstructionStepResult {
		const runtime = this.runtime;
		if (this.consumeSystemReset()) {
			return InstructionStepResult.Advanced;
		}
		const previousFrameActive = this.frameActive;
		const previousRemaining = previousFrameActive ? this.frameState.cycleBudgetRemaining : -1;
		const previousPendingEntry = runtime.pendingCall === 'entry';
		const previousSequence = runtime.frameScheduler.lastTickSequence;
		if (!this.prepareScheduledFrame()) {
			return InstructionStepResult.Blocked;
		}
		const result = this.runActiveFrameInstruction();
		if (result === InstructionStepResult.Executed
			|| result === InstructionStepResult.ExecutionStopped) {
			return result;
		}
		if (this.frameActive !== previousFrameActive
			|| (this.frameActive && this.frameState.cycleBudgetRemaining !== previousRemaining)
			|| ((runtime.pendingCall === 'entry') !== previousPendingEntry)
			|| runtime.frameScheduler.lastTickSequence !== previousSequence) {
			return InstructionStepResult.Advanced;
		}
		return result;
	}

	/** Advance by at most `cycles` outside the frame's budget, for a host that began a completion
	 * call or waits for the guest. It ends where a completion frame returns, so the frame below
	 * does not continue. A VBlank on the way retires the interrupted frame without presenting it.
	 * Clock owned by scheduled ticks, and a CPU the system controller holds, are the frame
	 * owner's: the host gets control back at once. */
	public advanceOutsideFrame(cycles: number): CpuExecutionResult {
		const runtime = this.runtime, cpu = runtime.machine.cpu, scheduler = runtime.machine.scheduler, grant = this.hostGrant;
		if (!runtime.admitExternalCpuMutation()) return CpuExecutionResult.Yielded;
		grant.cycleBudgetRemaining = cycles;
		grant.cycleBudgetGranted = cycles;
		for (;;) {
			if (runtime.machine.systemController.cpuHeld()) return CpuExecutionResult.Halted;
			const before = scheduler.nowCycles;
			const result = runtime.cpuExecution.run(grant);
			if (runtime.vblank.tickCompleted) this.abandonFrameState();
			if (result === CpuExecutionResult.Returned || result === CpuExecutionResult.ExecutionStopped
				|| !cpu.isHaltedUntilIrq() || scheduler.nowCycles === before) return result;
		}
	}

	public abandonFrameState(): void {
		this.frameActive = false;
		const runtime = this.runtime;
		runtime.vblank.abandonTick();
	}

	private consumeSystemReset(): boolean {
		const runtime = this.runtime;
		if (!runtime.machine.systemController.takeResetRequest()) {
			return false;
		}
		runtime.rebootSystem();
		return true;
	}

	private prepareScheduledFrame(): boolean {
		if (!this.frameActive) {
			return this.runtime.frameScheduler.startScheduledFrame();
		}
		if (this.runtime.machine.scheduler.acceptedCpuCycles !== 0) return true;
		if (this.frameState.cycleBudgetRemaining <= 0) {
			return this.runtime.frameScheduler.refillFrameBudget(this.frameState);
		}
		return true;
	}

	private runActiveFrameState(): boolean {
		const runtime = this.runtime;
		if (runtime.machine.scheduler.acceptedCpuCycles !== 0) {
			const tickCompleted = settleAcceptedCpuTime(runtime);
			this.finalizeUpdateSlice();
			if (tickCompleted || runtime.machine.scheduler.acceptedCpuCycles !== 0
				|| runtime.machine.gxGpu.backendServiceBlocksMachine()) return false;
		}
		const state = this.frameState;
		if (runtime.pendingCall === 'entry') {
			const executionStopped = this.runUpdatePhase();
			state.updateExecuted = runtime.pendingCall !== 'entry';
			this.finalizeUpdateSlice();
			return executionStopped;
		}
		this.finalizeUpdateSlice();
		return false;
	}

	private runActiveFrameInstruction(): InstructionStepResult {
		const runtime = this.runtime;
		if (runtime.machine.scheduler.acceptedCpuCycles !== 0) {
			settleAcceptedCpuTime(runtime);
			this.finalizeUpdateSlice();
			return InstructionStepResult.Advanced;
		}
		if (runtime.pendingCall !== 'entry') {
			this.finalizeUpdateSlice();
			return InstructionStepResult.Advanced;
		}
		const result = this.runUpdateInstruction();
		this.frameState.updateExecuted = runtime.pendingCall !== 'entry';
		this.finalizeUpdateSlice();
		return result;
	}

	private finalizeUpdateSlice(): void {
		const runtime = this.runtime;
		if (runtime.pendingCall === 'entry' && !runtime.vblank.tickCompleted) {
			return;
		}
		this.abandonFrameState();
	}

	private runUpdatePhase(): boolean {
		const runtime = this.runtime;
		const cpu = runtime.machine.cpu;
		while (true) {
			const result = runtime.cpuExecution.run(this.frameState);
			if (this.consumeSystemReset()) {
				return false;
			}
			// A completion call returned inside the frame: the cart below it continues.
			if (result === CpuExecutionResult.Returned) {
				continue;
			}
			if (result === CpuExecutionResult.Halted && !cpu.hasFrame()) {
				runtime.pendingCall = null;
				runtime.frameScheduler.clearQueuedTime();
				this.abandonFrameState();
				return false;
			}
			return result === CpuExecutionResult.ExecutionStopped;
		}
	}

	private runUpdateInstruction(): InstructionStepResult {
		const runtime = this.runtime;
		const state = this.frameState;
		const cpu = runtime.machine.cpu;
		if (cpu.isHaltedUntilIrq() || runtime.machine.systemController.cpuHeld()) {
			const previousRemaining = state.cycleBudgetRemaining;
			const tickCompleted = runtime.cpuExecution.runStoppedCpu(state);
			if (tickCompleted || cpu.isHaltedUntilIrq() || runtime.machine.systemController.cpuHeld()) {
				return tickCompleted || state.cycleBudgetRemaining !== previousRemaining
					? InstructionStepResult.Advanced
					: InstructionStepResult.Blocked;
			}
		}
		if (runtime.pendingCall !== 'entry') {
			return InstructionStepResult.Blocked;
		}
		const result = runtime.cpuExecution.runInstruction(state);
		if (!cpu.hasFrame()) {
			runtime.pendingCall = null;
			runtime.frameScheduler.clearQueuedTime();
			this.abandonFrameState();
		}
		return result;
	}
}
