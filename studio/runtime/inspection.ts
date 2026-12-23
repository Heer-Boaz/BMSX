import { generateUuid } from '../common/uuid';
import type { RuntimeDebuggerExecution } from './debugger_execution';
import type { RuntimeFrameNavigation } from './frame_navigation';
import { HostPauseReason, type HostExecutionControl } from 'bmsx-hosts/common/execution_control';
import type { HostRewind } from 'bmsx-hosts/common/rewind';
import type { RuntimeTaskQueue } from 'bmsx-hosts/common/runtime_task_queue';
import type { GameImageCapture } from 'bmsx-hosts/common/image';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { ResourceDomain } from '../common/resource';
import { DisposableStore } from '../common/lifecycle';
import { runtimeDebuggerExecutionIntent, runtimeDebuggerExecutionRequested, RuntimeDebuggerStopReason, type RuntimeDebuggerState } from './debugger_state';
import { hasActiveRuntimeFault, type RuntimeFaultState } from './fault_state';
import type { Blua32Image, RuntimeSourceState } from './sources';
import type { SuspendedGuestSession } from './suspended_guest';
import { InspectionValues } from './inspection_values';
import { RuntimeAudioInspection } from './audio_inspection';
export type { InspectedEntry, InspectedValue } from './inspection_values';
import { buildLuaStackFrames, readRuntimeStackFrames, type RuntimeStackFrame, type RuntimeStackTraceFrame } from './stack_trace';
import { runtimeLuaFrameScopes, type RuntimeLuaFrameScope } from './lua_inspection';

type InspectedFrameScope = { readonly kind: RuntimeLuaFrameScope['kind']; readonly status: RuntimeLuaFrameScope['status']; readonly reference?: string; readonly count?: number };
type InspectedFrame = RuntimeStackTraceFrame & { readonly reference: string; readonly domain: ResourceDomain };
export type InspectionScope = {
	readonly domain: ResourceDomain;
	readonly status: 'available' | 'not-loaded' | 'symbols-unavailable';
	readonly reference?: string;
	readonly count?: number;
};
/** A physical authoring target, not the currently visible pane or selected source. */
export class RuntimeInspectionService {
	public readonly target = generateUuid();
	private readonly pauseWaiters = new Set<() => void>();
	public readonly audio: RuntimeAudioInspection;
	public constructor(
		private readonly runtime: Runtime,
		private readonly sources: RuntimeSourceState,
		private readonly guest: SuspendedGuestSession,
		private readonly debuggerState: RuntimeDebuggerState,
		private readonly execution: HostExecutionControl,
		private readonly tasks: RuntimeTaskQueue,
		private readonly rewind: HostRewind,
		private readonly fault: RuntimeFaultState,
		private readonly navigation: RuntimeFrameNavigation,
		private readonly debuggerExecution: RuntimeDebuggerExecution,
	) {
		this.audio = new RuntimeAudioInspection(runtime, sources);
	}

	public get canInspect(): boolean {
		return this.tasks.ready && this.suspended;
	}

	/** A debugger, fault or control stop publishes the machine where it stands, also mid-frame. */
	private get stoppedFrame(): boolean {
		return hasActiveRuntimeFault(this.fault, this.runtime) || this.debuggerState.source.stop !== undefined || this.debuggerState.plans.controlSuspended;
	}

	private get suspended(): boolean {
		return (!this.runtime.frameLoop.frameActive || this.stoppedFrame)
			&& !this.runtime.machine.scheduler.isCpuSliceActive()
			&& this.debuggerExecution.active === undefined && this.navigation.active === undefined && !this.execution.launchPending && !this.execution.frameStepPending
			&& !this.rewind.seeking && !this.rewind.playing && this.fault.hostFrameFailure === undefined
			&& (this.rewind.active || this.debuggerState.source.stop !== undefined || this.debuggerState.plans.controlSuspended
				|| this.execution.executionBlocked(runtimeDebuggerExecutionIntent(this.debuggerState)));
	}

	public status() {
		const stop = this.debuggerState.source.stop !== undefined ? {
			reason: this.debuggerState.source.stop!.reason === RuntimeDebuggerStopReason.Breakpoint ? 'breakpoint' as const : 'step' as const,
			domain: this.debuggerState.source.stop!.domain, pc: this.debuggerState.source.stop!.pc, inlineDepth: this.debuggerState.source.stop!.inlineDepth,
		} : undefined;
		const fault = this.fault.faultSnapshot;
		return { target: this.target, role: 'authoring' as const,
			activeCartridge: this.runtime.machine.cpu.activeExecutionDomain(),
			cycles: this.runtime.machine.scheduler.currentNowCycles(), videoTick: this.runtime.frameScheduler.lastTickSequence,
			paused: this.execution.paused, userPaused: this.execution.userPaused, debuggerStopped: this.debuggerState.source.stop !== undefined,
			stop, fault: fault === null ? undefined : { message: fault.message, resource: fault.resource, line: fault.line, column: fault.column },
			hostFrameFailure: this.fault.hostFrameFailure,
			operationActive: this.debuggerExecution.active !== undefined || this.navigation.active !== undefined || !this.tasks.ready || this.debuggerState.plans.controlActive,
			history: this.navigation.historyState(),
			rewindActive: this.rewind.active, canInspect: this.canInspect };
	}

	/** A debugger, navigation, launch, frame step or control plan owns the machine; transport waits for it. */
	private get machineOperationActive(): boolean {
		return this.debuggerExecution.active !== undefined || this.navigation.active !== undefined || !this.tasks.ready
			|| this.execution.launchPending || this.execution.frameStepPending
			|| this.debuggerState.plans.controlActive || runtimeDebuggerExecutionRequested(this.debuggerState);
	}

	/**
	 * Requests the user pause and returns its published stop. The guest runs to the end of the active
	 * video frame, or to an earlier debugger, fault or control stop. Does not resume a debugger, cancel
	 * a guest call or change any other pause reason.
	 */
	public async pause(signal: AbortSignal): Promise<ReturnType<RuntimeInspectionService['status']>> {
		if (this.machineOperationActive || this.rewind.active) {
			throw new Error('Finish or interrupt the active machine operation before pausing for inspection.');
		}
		signal.throwIfAborted();
		this.execution.setPauseReason(HostPauseReason.Requested, true);
		if (!this.pauseSettled) await new Promise<void>((resolve, reject) => {
			const settle = () => { if (this.pauseSettled) { detach(); resolve(); } };
			const abort = () => { detach(); reject(signal.reason); };
			const detach = () => { this.pauseWaiters.delete(settle); signal.removeEventListener('abort', abort); };
			this.pauseWaiters.add(settle);
			signal.addEventListener('abort', abort, { once: true });
		});
		return this.status();
	}

	/**
	 * Play from the current live position, as the transport's Play does. Returns once execution is
	 * requested, not when gameplay reaches some point. Leaves other pause reasons in place; a debugger
	 * stop, guest fault or history review needs its own explicit action.
	 */
	public resume(signal: AbortSignal): ReturnType<RuntimeInspectionService['status']> {
		signal.throwIfAborted();
		if (this.machineOperationActive) throw new Error('Finish or interrupt the active machine operation before resuming.');
		if (this.rewind.active) throw new Error('The target is reviewing history; finish the review before resuming live play.');
		if (this.debuggerState.source.stop !== undefined || this.debuggerState.plans.controlSuspended) {
			throw new Error('The target is at a debugger stop; continue it with the debugger instead.');
		}
		if (hasActiveRuntimeFault(this.fault, this.runtime) || this.fault.hostFrameFailure !== undefined) {
			throw new Error('The target stopped on a fault; reboot it before resuming.');
		}
		this.execution.requestExecution(true);
		return this.status();
	}

	/** The requested pause holds at a completed video tick, with its history checkpoint taken, or an earlier published stop; a resume also ends the wait. */
	private get pauseSettled(): boolean {
		return (this.tasks.ready || this.tasks.failure !== undefined) && (!this.execution.userPaused || this.stoppedFrame || this.runtime.admitVideoBoundaryMutation());
	}

	/** Settles pause requests once the host frame has published its stop. */
	public afterHostFrame(): void {
		for (const settle of this.pauseWaiters) settle();
	}

	/** Observe the same stopped target after its pending history readback, without borrowing its heap. */
	public async capture(capture: GameImageCapture, signal: AbortSignal) {
		signal.throwIfAborted();
		this.runtime.machine.cpu.requirePublishedState();
		if (!this.suspended || !this.tasks.mutationReady) throw new Error('Game capture requires a paused, idle target.');
		if (!this.tasks.ready) {
			let invalidated = false;
			const unbind = this.guest.onDidInvalidate(() => { invalidated = true; });
			try { await this.tasks.join(); } finally { unbind(); }
			signal.throwIfAborted();
			if (invalidated) throw new Error('Target changed before capture. Request an image of the new stopped state.');
			if (!this.canInspect) throw new Error('Game capture requires a paused, idle target.');
		}
		// No yield between the observation and the host's synchronous GPU-copy
		// admission. Later resets wait for owned pixels, not for PNG encoding.
		const observation = this.status();
		const image = await capture.capture(signal);
		return { observation, ...image };
	}

	/** Explicit inspection can await already admitted GPU/history work, never poll or resume. */
	public async openAfterTasks(signal: AbortSignal): Promise<RuntimeInspection> {
		await this.tasks.join();
		signal.throwIfAborted();
		return this.open();
	}

	public open(): RuntimeInspection {
		this.runtime.machine.cpu.requirePublishedState();
		if (!this.canInspect) throw new Error('Runtime inspection requires a paused, idle target.');
		return new RuntimeInspection(this, this.sources, this.guest, this.runtime);
	}
}

/** Lazy, stop-scoped guest borrows. This is neither a heap copy nor an evaluator. */
export class RuntimeInspection {
	public readonly id = generateUuid();
	public readonly state: ReturnType<RuntimeInspectionService['status']>;
	public readonly scopes: InspectionScope[] = [];
	/** Domain readers share this lifetime/alias registry and requireSuspended() before borrowing. */
	public readonly lifetime = new DisposableStore();
	public readonly values: InspectionValues;
	private readonly frames = new Map<string, { physical: RuntimeStackFrame; thread: number; frameIndex: number; trace: InspectedFrame; scopes?: readonly InspectedFrameScope[] }>();
	private stack: InspectedFrame[] | undefined;
	private readonly unbind: () => void;

	public constructor(private readonly owner: RuntimeInspectionService, public readonly sources: RuntimeSourceState,
		public readonly guest: SuspendedGuestSession, private readonly runtime: Runtime) {
		this.state = owner.status();
		this.values = this.lifetime.add(new InspectionValues(this.id, guest));
		this.unbind = guest.onDidInvalidate(() => this.dispose());
		this.addScope(-1, sources.currentBlua32Media.system);
		const slot = this.state.activeCartridge;
		if (slot !== -1) this.addScope(slot, sources.currentBlua32Media.cartridge);
	}

	public readStack(start: number, count: number) {
		this.requireSuspended();
		if (this.stack === undefined) {
			const physical = readRuntimeStackFrames(this.runtime.machine.cpu, this.sources);
			this.stack = buildLuaStackFrames(physical).frames
				.map((frame, index): InspectedFrame => {
					const location = physical[frame.physicalFrameIndex];
					const reference = `${this.id}/frame/${index}`;
					const trace = { ...frame, reference, domain: location.executionDomainId };
					this.frames.set(reference, { physical: location, thread: this.runtime.machine.cpu.activeThread.address, frameIndex: frame.physicalFrameIndex, trace });
					return trace;
				});
		}
		return { inspection: this.id, origin: 'current-cpu' as const, source: 'installed' as const,
			start, total: this.stack.length, frames: this.stack.slice(start, start + count) };
	}

	public stackFrame(reference: string): RuntimeStackTraceFrame {
		this.requireSuspended();
		const frame = this.frames.get(reference);
		if (frame === undefined) throw new Error('Frame reference does not belong to this inspection.');
		return frame.trace;
	}

	public frameScopes(reference: string) {
		this.requireSuspended();
		const frame = this.frames.get(reference);
		if (frame === undefined) throw new Error('Frame reference does not belong to this inspection.');
		if (frame.scopes === undefined) {
			frame.scopes = runtimeLuaFrameScopes(frame.physical, frame.trace.inlineDepth).map(scope => {
				if (scope.status !== 'available') return { kind: scope.kind, status: scope.status };
				return { kind: scope.kind, status: scope.status, count: scope.bindings.length,
					reference: this.values.frame(scope.kind, frame.thread, frame.frameIndex, scope.bindings) };
			});
		}
		return { inspection: this.id, frame: reference, scopes: frame.scopes };
	}

	private addScope(domain: ResourceDomain, image: Blua32Image | null): void {
		if (image === null || image.symbols === null) {
			this.scopes.push({ domain, status: image === null ? 'not-loaded' : 'symbols-unavailable' });
			return;
		}
		const names = image.globalRegisterFileByName;
		const reference = this.values.globals(names);
		this.scopes.push({ domain, status: 'available', reference, count: names.size });
	}

	public requireSuspended(): void {
		if (this.lifetime.isDisposed) throw new Error('Inspection expired. Open a new inspection of the current stopped target.');
		this.runtime.machine.cpu.requirePublishedState();
		if (!this.owner.canInspect) {
			this.dispose();
			throw new Error('Target is no longer available for suspended inspection.');
		}
	}

	public read(reference: string, start: number, count: number) {
		this.requireSuspended();
		return this.values.read(reference, start, count);
	}

	public dispose(): void {
		this.unbind();
		this.lifetime.dispose();
		this.frames.clear(); this.stack = undefined;
	}
}
