import { CART_EXECUTION_DOMAIN_ID, SYSTEM_EXECUTION_DOMAIN_ID } from 'bmsx-spec/blua32/execution_domain';
import { IO_SYS_STATUS, SYS_STATUS_SUPERVISOR_ACTIVE } from 'bmsx-spec/bmsx/io';
import { HostPauseReason, type HostExecutionControl } from 'bmsx-hosts/common/execution_control';
import type { HostRewind } from 'bmsx-hosts/common/rewind';
import type { RuntimeTaskQueue } from 'bmsx-hosts/common/runtime_task_queue';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { resumeRuntimeDebugger, RuntimeDebuggerResumeMode, type SourceExecutionState } from './debugger_state';
import { hasActiveRuntimeFault, type RuntimeFaultState } from './fault_state';
import { RuntimeFrameNavigation } from './frame_navigation';
import type { SuspendedGuestSession } from './suspended_guest';

/**
 * pending: a launch or another machine task has yet to finish. bios: the cart has not loaded its modules yet, or
 * the monitor owns the console. faulted: the monitor has reported the cart's fault. stopped: at a debugger stop.
 */
export type ConsoleState = 'failed' | 'pending' | 'reviewing' | 'faulted' | 'stopped' | 'bios' | 'cart';

/** One physical console: what it is doing, and the jobs that take turns on it. */
export class RuntimeConsole {
	public readonly navigation: RuntimeFrameNavigation;
	private lastJob: Promise<unknown> = Promise.resolve();
	private frame: PromiseWithResolvers<void> | undefined;
	public constructor(
		private readonly runtime: Runtime,
		private readonly debuggerState: SourceExecutionState,
		private readonly fault: RuntimeFaultState,
		private readonly tasks: RuntimeTaskQueue,
		private readonly execution: HostExecutionControl,
		private readonly rewind: HostRewind,
		guest: SuspendedGuestSession,
	) {
		this.navigation = new RuntimeFrameNavigation(runtime, execution, rewind, tasks, debuggerState, fault, guest, this);
	}

	public get state(): ConsoleState {
		const { fault, tasks, execution } = this;
		if (this.failure !== undefined) return 'failed';
		if (!tasks.mutationReady) return 'pending';
		// No task is left to end this launch: it was rejected.
		if (execution.launchPending) return 'failed';
		if (this.rewind.active) return 'reviewing';
		if (fault.faultSnapshot !== null) return 'faulted';
		if (this.debuggerState.source.stop !== undefined) return 'stopped';
		return this.cartRuns ? 'cart' : 'bios';
	}
	private get cartRuns(): boolean {
		const { cpu, memory, executionAddressSpace } = this.runtime.machine;
		if (cpu.activeThread.address === cpu.supervisorThreadAddress || (memory.readIoU32(IO_SYS_STATUS) & SYS_STATUS_SUPERVISOR_ACTIVE) !== 0) return false;
		// The program is the bottom frame. A cart's startup function loads its modules and tail-calls the entry module.
		let program = 0;
		cpu.forEachThreadFrame(cpu.rootThread.address, (index, frame) => { if (index === 0) program = frame.code; });
		return executionAddressSpace.domainIdOf(program) === CART_EXECUTION_DOMAIN_ID
			&& program !== executionAddressSpace.resolveDomain(CART_EXECUTION_DOMAIN_ID)!.startupFunctionAddress;
	}
	/** A guest call, debugger run or history move holds the machine. After Continue the game just plays on. */
	public get occupied(): boolean {
		const { plans, source, executionContext } = this.debuggerState;
		return plans.controlActive || source.stepping || executionContext === 'workbench'
			|| this.navigation.active !== undefined || this.rewind.seeking || this.rewind.playing;
	}
	/** Nothing in the host keeps the machine from running: no task, launch, host pause or failure. */
	public get ready(): boolean {
		return this.tasks.ready && !this.execution.frameStepBlocked && this.fault.hostFrameFailure === undefined;
	}
	/** The machine is live and nothing holds it: a call or the BIOS Terminal can take it. */
	public get idle(): boolean {
		switch (this.state) {
			case 'faulted': case 'stopped': case 'bios': case 'cart': return !this.occupied;
			default: return false;
		}
	}
	/** Guest functions can be called in the cart. */
	public get callable(): boolean {
		return this.idle && (this.state === 'cart' || this.state === 'stopped' && this.runtime.machine.cpu.activeExecutionDomain() !== SYSTEM_EXECUTION_DOMAIN_ID);
	}

	/** Why the host's own work ended. Only a reboot recovers from it. */
	public get failure(): string | undefined {
		return this.tasks.failure !== undefined ? String(this.tasks.failure.error)
			: this.fault.hostFrameFailure !== undefined ? 'host-frame-failed' : undefined;
	}
	/** No task or GPU work is left: an operation can report its result. */
	public get settled(): boolean {
		const { gxGpu } = this.runtime.machine;
		return this.tasks.ready && !gxGpu.backendServicePending() && !gxGpu.backendServiceBlocksMachine();
	}
	/** The debugger or the workbench holds the running code. */
	public get paused(): boolean { return this.debuggerState.source.stop !== undefined || this.debuggerState.plans.controlSuspended; }
	/** The machine is published where it stands, also mid-frame. */
	public get held(): boolean { return this.paused || hasActiveRuntimeFault(this.fault, this.runtime); }
	/** The transport can change the pause. A call has its own pause, and a frame step ends by itself. */
	public get pausable(): boolean {
		if (!this.tasks.ready || this.debuggerState.plans.controlActive || this.navigation.active !== undefined) return false;
		return this.state !== 'failed' && this.state !== 'faulted';
	}

	/** The call that the workbench started can be paused and continued. */
	public get callControllable(): boolean { return this.tasks.ready && this.debuggerState.plans.workbenchControlActive; }
	public setCallPaused(paused: boolean): void {
		if (!paused && this.debuggerState.source.stop !== undefined) resumeRuntimeDebugger(this.debuggerState, RuntimeDebuggerResumeMode.Continue);
		else this.debuggerState.plans.setControlSuspended(paused);
		if (!paused) this.execution.requestExecution(false);
	}

	/** Runs a job after the earlier ones and the machine's pending tasks. A reboot takes no turn: it ends the running job. */
	public run<T>(signal: AbortSignal, job: () => T | Promise<T>): Promise<T> {
		const result = this.lastJob.then(() => this.tasks.join()).then(() => { signal.throwIfAborted(); return job(); });
		this.lastJob = result.catch(() => {});
		return result;
	}

	/** Waits for the BIOS to hand over the console. A paused console plays on for it, then is paused as before. */
	public async started(signal: AbortSignal): Promise<void> {
		const { userPaused } = this.execution;
		let revision: number | undefined;
		while (!this.occupied && this.state === 'bios') {
			if (this.execution.executionBlocked() && this.navigation.canStep(1)) {
				await this.navigation.step(1, 1, signal).completion;
				revision = this.execution.revision;
			} else await (this.frame ??= Promise.withResolvers()).promise;
			signal.throwIfAborted();
		}
		if (!userPaused && revision === this.execution.revision) this.execution.setPauseReason(HostPauseReason.Requested, false);
	}
	public afterHostFrame(): void {
		this.frame?.resolve();
		this.frame = undefined;
	}
}
