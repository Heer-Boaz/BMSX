import type { SuspendedGuestSession } from '../../../runtime/suspended_guest';
import type { Runtime } from '../../../../machine/ts/machine/runtime/runtime';
import { HistoryMode } from '../../../../machine/ts/machine/runtime/history/history';
import type { EditorTextModelService } from '../../../editor/model/model_service';
import type { Input } from '../../../../hosts/common/input/manager';
import { HostPauseReason, type HostExecutionControl } from '../../../../hosts/common/execution_control';
import type { RuntimeTaskQueue } from '../../../../hosts/common/runtime_task_queue';
import type { RuntimeSourceState } from '../../../runtime/sources';
import { hasActiveRuntimeFault, type RuntimeFaultState } from '../../../runtime/fault_state';
import type { RuntimeDebuggerState } from '../../../runtime/debugger_state';
import type { RuntimeDebuggerExecutionContext } from '../../../runtime/debugger_plans';
import { admitHotResume, buildBlua32Revision, type BuiltBlua32Revision, type HotResumeEvent } from '../../../runtime/hot_resume';
import { blua32MediaRequiresRebuild, prepareBlua32SourceBuildRequest } from '../../../runtime/lua_pipeline';
import type { WorkspaceRecord } from '../../../workspace/records';
import { applyAllWorkspaceSourceOverrides, applyLuaTextModelSources } from '../../../workspace/workspace';
import { captureLuaTextModelSources, type LuaTextModelSourceSnapshot } from '../working_copy/lua_sources';

export type HotResumeResult =
	| { readonly status: 'completed'; readonly applied: true }
	| { readonly status: 'rejected'; readonly applied: false; readonly phase: 'admission' | 'build' | 'relocation'; readonly error: unknown }
	| { readonly status: 'failed'; readonly applied: boolean; readonly error: unknown }
	| { readonly status: 'faulted'; readonly applied: boolean; readonly sequence: number }
	| { readonly status: 'cancelled'; readonly applied: boolean; readonly reason: 'interrupted' | 'machine-reset' | 'shutdown' | 'plan-discarded' };

export type HotResumeAdmissionResult =
	| { readonly status: 'accepted'; readonly mode: 'applied' | 'deferred' }
	| { readonly status: 'not-admitted'; readonly result: HotResumeResult };

export type HotResumeStatus = 'queued' | 'building' | 'waiting-for-vblank' | 'waiting-for-user' | 'installing' | 'initializing' | HotResumeResult['status'];

export interface HotResumeOperation {
	readonly id: number;
	readonly sourceSnapshots: readonly LuaTextModelSourceSnapshot[];
	readonly status: HotResumeStatus;
	readonly applied: boolean;
	readonly result: HotResumeResult | null;
	readonly admission: Promise<HotResumeAdmissionResult>;
	readonly completion: Promise<HotResumeResult>;
}

class PendingHotResume implements HotResumeOperation {
	public status: HotResumeStatus = 'queued';
	public applied = false;
	public result: HotResumeResult | null = null;
	public acceptance: 'applied' | 'deferred' | null = null;
	public admission!: Promise<HotResumeAdmissionResult>;
	public readonly boundaryWait = new AbortController();
	private resolveCompletion!: (result: HotResumeResult) => void;
	public readonly completion = new Promise<HotResumeResult>(resolve => { this.resolveCompletion = resolve; });

	private readonly onAbort = () => this.finish({ status: 'cancelled', applied: false, reason: 'interrupted' });
	public constructor(public readonly id: number, public readonly sourceSnapshots: readonly LuaTextModelSourceSnapshot[], private readonly signal?: AbortSignal) {
		signal?.addEventListener('abort', this.onAbort, { once: true });
	}
	public readonly isCurrent = (): boolean => this.result === null;

	public accept(mode: 'applied' | 'deferred'): void {
		// Once admitted, physical installation/init belongs to the workbench, not a transport.
		this.signal?.removeEventListener('abort', this.onAbort);
		this.acceptance = mode;
		if (mode === 'deferred') this.status = 'waiting-for-user';
	}

	public finish(result: HotResumeResult): void {
		// Fault results are final even if recovery later discards/returns the retained roots.
		if (this.result !== null) return;
		this.signal?.removeEventListener('abort', this.onAbort);
		this.result = result;
		this.status = result.status;
		this.boundaryWait.abort();
		this.resolveCompletion(result);
	}

	public readonly report = (event: HotResumeEvent): void => {
		if (this.result !== null) return;
		switch (event.kind) {
			case 'applied': this.applied = true; this.status = 'installing'; return;
			case 'initializing': this.status = 'initializing'; return;
			case 'completed': this.finish({ status: 'completed', applied: true }); return;
			case 'rejected': this.finish({ status: 'rejected', phase: 'relocation', applied: false, error: event.error }); return;
			case 'failed': this.finish({ status: 'failed', applied: this.applied, error: event.error }); return;
			case 'faulted': this.finish({ status: 'faulted', applied: this.applied, sequence: event.sequence }); return;
			case 'discarded': this.finish({ status: 'cancelled', applied: this.applied, reason: 'plan-discarded' }); return;
		}
	};
}

/** Owns source admission and request lifetime, never guest scheduling or command UI. */
export class HotResumeService {
	/** Actual installation, before any init calls; not request admission or completion. */
	private readonly applyListeners = new Set<() => void>();
	public onDidApply(listener: () => void): () => void {
		this.applyListeners.add(listener);
		return () => this.applyListeners.delete(listener);
	}
	private readonly pending = new Set<PendingHotResume>();
	private latest: HotResumeOperation | null = null;
	private closing = false;
	private serial = 0;
	private admissionTail = Promise.resolve();

	public constructor(
		private readonly models: EditorTextModelService,
		private readonly sources: RuntimeSourceState,
		private readonly guest: SuspendedGuestSession,
		private readonly fault: RuntimeFaultState,
		private readonly debuggerState: RuntimeDebuggerState,
		private readonly input: Input,
		private readonly runtime: Runtime,
		private readonly tasks: RuntimeTaskQueue,
		private readonly execution: HostExecutionControl,
		private readonly dirtyRecords: ReadonlyMap<string, WorkspaceRecord>,
	) {}

	public get acceptingRequests(): boolean { return !this.closing; }
	public get latestOperation(): HotResumeOperation | null { return this.latest; }

	public resume(context: RuntimeDebuggerExecutionContext = 'game', signal?: AbortSignal): HotResumeOperation {
		signal?.throwIfAborted();
		if (this.closing) throw new Error('Cannot Hot Resume after workbench shutdown has started.');
		// A tool's bounded init must not inherit free-running intent from a Game pane.
		if (context === 'workbench') this.execution.setPauseReason(HostPauseReason.Requested, true);
		const operation = new PendingHotResume(++this.serial, captureLuaTextModelSources(this.models, this.sources.catalog), signal);
		this.latest = operation;
		this.pending.add(operation);
		void operation.completion.then(() => this.pending.delete(operation));
		operation.admission = this.admissionTail.then(() => this.admit(operation, context));
		this.admissionTail = operation.admission.then(() => {});
		return operation;
	}

	private async admit(operation: PendingHotResume, context: RuntimeDebuggerExecutionContext): Promise<HotResumeAdmissionResult> {
		if (!operation.isCurrent()) return { status: 'not-admitted', result: operation.result! };
		let built: BuiltBlua32Revision | null = null;
		let baseMedia = this.sources.currentBlua32Media;
		const failed = (error: unknown) => operation.finish({ status: 'failed', applied: operation.applied, error });
		await this.tasks.schedule(async () => {
			if (!operation.isCurrent()) return;
			if (context === 'workbench' && this.debuggerState.plans.mutationActive && this.fault.faultSnapshot === null) {
				operation.finish({ status: 'rejected', applied: false, phase: 'admission',
					error: new Error('Finish the active runtime mutation before Hot Resume.') });
				return;
			}
			operation.status = 'building';
			try {
				await applyAllWorkspaceSourceOverrides(this.sources.catalog, this.dirtyRecords);
				if (!operation.isCurrent()) return;
				applyLuaTextModelSources(this.sources.catalog, operation.sourceSnapshots);
				baseMedia = this.sources.currentBlua32Media;
				built = blua32MediaRequiresRebuild(this.sources)
					? buildBlua32Revision(this.sources, this.runtime, prepareBlua32SourceBuildRequest(this.sources))
					: null;
			} catch (error) {
				operation.finish({ status: 'rejected', phase: 'build', applied: false, error });
				return;
			}
		}, failed);
		if (operation.isCurrent()) {
			const stoppedFrame = () => hasActiveRuntimeFault(this.fault, this.runtime) || this.debuggerState.source.stop !== undefined
				|| this.debuggerState.plans.controlSuspended;
			if (!this.runtime.admitVideoBoundaryMutation(stoppedFrame())) {
				if (this.runtime.history.mode === HistoryMode.Reviewing) {
					operation.finish({ status: 'rejected', applied: false, phase: 'admission',
						error: new Error('Hot Resume requires a completed video tick or a published debugger stop. Leave the unfinished history frame before installing an image.') });
				} else {
					operation.status = 'waiting-for-vblank';
					try {
						if (await this.runtime.waitForVideoBoundary(operation.boundaryWait.signal, stoppedFrame) === 'stopped') {
							operation.finish({ status: 'rejected', applied: false, phase: 'admission',
								error: new Error('Hot Resume requires a settled CPU and device frontier. The program is stopped with pending work; advance or restart the machine, then retry.') });
						}
					}
					catch (error) { if (operation.isCurrent()) failed(error); }
				}
			}
		}
		if (operation.isCurrent()) await this.tasks.schedule(() => {
			if (!operation.isCurrent()) return;
			if (this.sources.currentBlua32Media !== baseMedia) {
				operation.finish({ status: 'rejected', applied: false, phase: 'admission',
					error: new Error('The installed program changed while Hot Resume waited for vblank. Build the revision against the current program.') });
				return;
			}
			const admission = admitHotResume(this.sources, this.guest, this.fault, this.debuggerState,
				this.input, this.tasks, this.runtime, built, operation.isCurrent, event => {
					if (event.kind === 'applied') for (const listener of this.applyListeners) listener();
					operation.report(event);
				}, context);
			if (admission !== 'rejected') operation.accept(admission);
		}, failed);
		return operation.acceptance === null
			? { status: 'not-admitted', result: operation.result! }
			: { status: 'accepted', mode: operation.acceptance };
	}

	public cancelPending(reason: 'machine-reset' | 'shutdown'): void {
		this.latest = null;
		for (const operation of this.pending) operation.finish({ status: 'cancelled', applied: operation.applied, reason });
	}

	public failPending(error: unknown): void {
		for (const operation of this.pending) operation.finish({ status: 'failed', applied: operation.applied, error });
	}

	public shutdown(): Promise<void> {
		this.closing = true;
		this.cancelPending('shutdown');
		return this.admissionTail.then(() => this.tasks.join());
	}
}
