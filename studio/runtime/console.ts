import { CART_EXECUTION_DOMAIN_ID, SYSTEM_EXECUTION_DOMAIN_ID } from 'bmsx-spec/blua32/execution_domain';
import { IO_SYS_STATUS, SYS_STATUS_SUPERVISOR_ACTIVE } from 'bmsx-spec/bmsx/io';
import { HostPauseReason, type HostExecutionControl } from 'bmsx-hosts/common/execution_control';
import type { HostRewind } from 'bmsx-hosts/common/rewind';
import type { RuntimeTaskQueue } from 'bmsx-hosts/common/runtime_task_queue';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { SourceExecutionState } from './debugger_state';
import type { RuntimeFaultState } from './fault_state';
import type { RuntimeFrameNavigation } from './frame_navigation';

/**
 * pending: a launch or another machine task has yet to finish. bios: the cart has not loaded its modules yet, or
 * the monitor owns the console. faulted: the monitor has reported the cart's fault. stopped: at a debugger stop.
 */
export type ConsoleState = 'failed' | 'pending' | 'reviewing' | 'faulted' | 'stopped' | 'bios' | 'cart';

/** One physical console: what it is doing, and the jobs that take turns on it. */
export class RuntimeConsole {
	private lastJob: Promise<unknown> = Promise.resolve();
	private frame: PromiseWithResolvers<void> | undefined;
	public constructor(
		private readonly runtime: Runtime,
		private readonly debuggerState: SourceExecutionState,
		private readonly fault: RuntimeFaultState,
		private readonly tasks: RuntimeTaskQueue,
		private readonly execution: HostExecutionControl,
		private readonly rewind: HostRewind,
		private readonly navigation: RuntimeFrameNavigation,
	) {}

	public get state(): ConsoleState {
		const { fault, tasks, execution } = this;
		if (fault.hostFrameFailure !== undefined || tasks.failure !== undefined) return 'failed';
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
	/** A guest call, debugger run or frame step holds the CPU. */
	public get occupied(): boolean {
		return this.debuggerState.plans.controlActive || this.debuggerState.executionContext !== undefined || this.execution.frameStepPending;
	}
	/** Guest functions can be called in the cart. */
	public get callable(): boolean {
		return !this.occupied && (this.state === 'cart' || this.state === 'stopped' && this.runtime.machine.cpu.activeExecutionDomain() !== SYSTEM_EXECUTION_DOMAIN_ID);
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
