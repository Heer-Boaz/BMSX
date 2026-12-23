import type { HostAudioOutput } from 'bmsx-hosts/common/audio_output';
import type { HostAudioDevice } from 'bmsx-hosts/common/audio_device';
import { HostExecutionControl, HostPauseReason } from 'bmsx-hosts/common/execution_control';
import { executeHostUpdate } from 'bmsx-hosts/common/machine_step';
import type { HostFrameSession } from 'bmsx-hosts/common/frame_session';
import type { LogOutput } from 'bmsx-hosts/common/log';
import type { HostRewind } from 'bmsx-hosts/common/rewind';
import type { RuntimeTaskQueue } from 'bmsx-hosts/common/runtime_task_queue';
import { createHostServices } from 'bmsx-hosts/common/host_machine';
import type { SystemOutputLog } from 'bmsx-hosts/common/system_output_log';
import { RuntimeRestoreOrigin } from 'bmsx-machine/machine/runtime/save_state';
import type { BuiltFixtureProgram } from '../testing/fixture_media';
import { createRuntimeFaultState, hasActiveRuntimeFault, readSupervisorFaultReport } from '../runtime/fault_state';
import { createSourceExecutionState, runtimeDebuggerExecutionIntent, willExecuteRuntimeDebuggerPlan, didExecuteRuntimeDebuggerPlan,
	didFaultRuntimeDebuggerPlan, discardRuntimeDebuggerPlans, type SourceExecutionState } from '../runtime/debugger_state';
import { RuntimeDebuggerExecution } from '../runtime/debugger_execution';
import { RuntimeConsole } from '../runtime/console';
import { RuntimeFrameNavigation } from '../runtime/frame_navigation';
import { TestDebuggerSources } from '../testing/debugger_sources';
import { type Blua32InstalledMedia } from '../runtime/sources';
import { generateUuid } from '../common/uuid';
import { RuntimeTransport } from '../runtime/transport';
import { SuspendedGuestSession } from '../runtime/suspended_guest';
import { PlayEvidence } from './services/play/evidence';
import { PlayFixture, type PlayFixtureBudgets } from '../testing/play_fixture';
import type { PlaySession, PlaySessionFailure, PlaySessionState } from './services/play/session';
import type { OffscreenMachine } from '../common/offscreen_machine';
import type { PlayInput } from './services/play/input';
import { RuntimeInstructionObservers } from '../runtime/instruction_observers';
import { ActorRenderFrames } from './contrib/actor_lab/render_frames';
import { ActorExecutionService } from './contrib/actor_lab/execution';

/** Physical play lifetime, not a retained passing case or a second implementation of the machine loop. */
export class PlayRuntimeSession implements PlaySession {
	public readonly fixture: PlayFixture;
	public readonly evidence: PlayEvidence;
	public readonly guest: SuspendedGuestSession;
	public readonly audio: HostAudioOutput;
	public readonly execution: HostExecutionControl;
	public readonly tasks: RuntimeTaskQueue;
	public readonly rewind: HostRewind;
	public readonly frameSession: HostFrameSession;
	public readonly frames;
	public readonly debugger: SourceExecutionState;
	public readonly debugSources: TestDebuggerSources;
	public readonly navigation: RuntimeFrameNavigation;
	public readonly transport: RuntimeTransport;
	public readonly debuggerExecution: RuntimeDebuggerExecution<SourceExecutionState>;
	public readonly actorFrames: ActorRenderFrames;
	private readonly instructionObservers: RuntimeInstructionObservers;
	public readonly actorExecution: ActorExecutionService;
	public readonly currentBlua32Media: Blua32InstalledMedia;
	private readonly fault = createRuntimeFaultState();
	public failure: PlaySessionFailure | undefined;
	private readonly systemOutput: SystemOutputLog;
	private stopRequested = false;
	private closing = false;
	private closeOperation: Promise<void> | undefined;

	public constructor(public readonly target: OffscreenMachine<PlayInput>, public readonly program: BuiltFixtureProgram,
		device: HostAudioDevice,
		private readonly log: LogOutput, budgets?: PlayFixtureBudgets) {
		const runtime = target.runtime;
		this.frames = target.frameOutput;
		this.guest = new SuspendedGuestSession(runtime);
		({ audioOutput: this.audio, execution: this.execution, runtimeTasks: this.tasks, rewind: this.rewind, frameSession: this.frameSession,
			systemOutput: this.systemOutput } = createHostServices(target, device, 0, log));
		this.execution.setPauseReason(HostPauseReason.AwaitingLaunch, true);
		this.currentBlua32Media = program.sourceMedia;
		this.instructionObservers = new RuntimeInstructionObservers(runtime.machine.cpu);
		this.actorFrames = new ActorRenderFrames(runtime, this, this.guest, this.instructionObservers);
		this.debugSources = new TestDebuggerSources(generateUuid(), program, () => {
			if (this.ready) this.debugger.source.install(this.currentBlua32Media, this.debugSources.pcs);
		});
		this.debugger = createSourceExecutionState(runtime, this.currentBlua32Media, this.debugSources.pcs);
		this.navigation = new RuntimeFrameNavigation(runtime, this.execution, this.rewind, this.tasks, this.debugger, this.fault, this.guest);
		this.debuggerExecution = new RuntimeDebuggerExecution(runtime, this.debugger, this.execution, this.rewind,
			this.tasks, this.fault, this.guest, this.navigation);
		this.actorExecution = new ActorExecutionService(runtime, this, this.guest, this.debugger, this.fault, this.tasks, this.execution,
			new RuntimeConsole(runtime, this.debugger, this.fault, this.tasks, this.execution, this.rewind, this.navigation));
		this.transport = new RuntimeTransport(runtime, this.execution, this.rewind, this.navigation, control => this.ready && this.tasks.ready
			&& !this.execution.frameStepPending && (control === 'requested-pause' || this.debugger.source.stop === undefined)
			&& !this.debugger.plans.controlActive,
			() => this.debugger.source.stop !== undefined || this.debugger.plans.controlSuspended || hasActiveRuntimeFault(this.fault, runtime));
		this.evidence = new PlayEvidence(runtime, () => this.fixture.readContext());
		this.fixture = new PlayFixture(target, target.input.fixture, program, this.evidence, budgets);
		runtime.onStateRestored = origin => {
			this.evidence.didRestore();
			this.debuggerExecution.didReset();
			this.actorExecution.didReplaceMachine();
			discardRuntimeDebuggerPlans(this.debugger);
			this.navigation.didRestore(origin);
			this.guest.invalidate(origin === RuntimeRestoreOrigin.HistorySeek ? 'history-restored' : 'heap-replaced');
			this.debugger.source.reset();
		};
		runtime.history.onWillEndReview = () => this.guest.willEndHistoryReview();
	}
	public get input(): PlayInput { return this.target.input; }
	public get state(): PlaySessionState {
		return this.fixture.state === 'closed' ? 'closed' : this.closing ? 'closing' : this.failure !== undefined ? 'faulted' : this.fixture.state;
	}
	public get ready(): boolean { return this.state === 'ready' && !this.stopRequested; }

	/** Host entry calls once after physical input routing. Admission time is never gameplay elapsed time. */
	public advance(hostDeltaMs: number): void {
		if (this.closing || this.failure !== undefined || this.fixture.state === 'closed') return;
		try {
			if (this.tasks.failure !== undefined) throw this.tasks.failure.error;
			if (!this.tasks.ready) {
				this.frameSession.deferUpdate(this.target.runtime, hostDeltaMs);
				return;
			}
			if (this.stopRequested) {
				this.stopRequested = false;
				this.guest.invalidate();
				this.rewind.service(false);
				this.navigation.dispose();
				this.debuggerExecution.dispose();
				void this.actorExecution.shutdown();
				discardRuntimeDebuggerPlans(this.debugger);
				this.debugger.source.reset();
				this.target.runtime.machine.cpu.setExecutionHook(null, 0, 0);
				this.fixture.stop();
			}
			if (this.fixture.admitting) {
				this.guest.invalidate();
				for (let grant = 0; grant < 16 && this.fixture.admitting; grant++) {
					this.fixture.advance();
					if (this.fixture.state !== 'initializing') this.evidence.drain();
				}
				if (this.fixture.state === 'ready') {
					this.target.input.interactive = true;
					this.target.runtime.frameScheduler.clearQueuedTime();
					this.execution.setPauseReason(HostPauseReason.AwaitingLaunch, false);
					this.audio.restart(this.target.runtime.timing.ufpsScaled);
					this.debugger.source.install(this.currentBlua32Media, this.debugSources.pcs);
				}
			} else if (this.fixture.state === 'ready') this.advancePlay(hostDeltaMs);
			this.systemOutput.flush(this.target.runtime, this.log);
			this.navigation.afterHostFrame();
			this.debuggerExecution.afterHostFrame();
			this.actorExecution.afterHostFrame();
		} catch (error) {
			this.quarantine({ kind: 'host', error });
		}
	}

	private advancePlay(hostDeltaMs: number): void {
		const runtime = this.target.runtime, presentation = this.target.presentation;
		this.navigation.beforeHostFrame();
		this.debuggerExecution.beforeHostFrame();
		const existingFault = readSupervisorFaultReport(runtime);
		if (existingFault !== undefined) {
			this.quarantine({ kind: 'machine', message: existingFault, cycles: runtime.machine.scheduler.currentNowCycles(), videoTick: runtime.frameScheduler.lastTickSequence });
			return;
		}
		presentation.beginHostFrame();
		if (this.rewind.seeking || this.rewind.playing) this.guest.invalidate();
		const collectHistory = !this.debugger.plans.controlActive;
		this.rewind.service(collectHistory);
		let executed = false;
		if (this.rewind.playing && !this.execution.executionBlocked()) {
			this.rewind.runPlayback(this.execution.consumeElapsedTime(hostDeltaMs));
			this.frameSession.syncMachineOutput(runtime, this.audio);
		}
		if (this.tasks.ready && !this.rewind.active && !this.execution.executionBlocked(runtimeDebuggerExecutionIntent(this.debugger))
			&& !this.debugger.plans.controlSuspended && this.debugger.source.stop === undefined) {
			if (this.debugger.plans.controlActive) willExecuteRuntimeDebuggerPlan(this.debugger);
			this.guest.invalidate();
			executeHostUpdate(this.frameSession, runtime, this.target.presenter, this.audio, presentation, hostDeltaMs, this.debugger.plans.devicesOnly);
			executed = true;
			this.debugger.source.didExecute();
		} else this.frameSession.deferUpdate(runtime, hostDeltaMs);
		const fault = readSupervisorFaultReport(runtime);
		if (fault !== undefined) {
			this.quarantine({ kind: 'machine', message: fault, cycles: runtime.machine.scheduler.currentNowCycles(), videoTick: runtime.frameScheduler.lastTickSequence });
		} else if (executed && this.debugger.plans.controlActive) didExecuteRuntimeDebuggerPlan(this.debugger);
		this.target.present();
		if (!this.rewind.active) this.evidence.drain();
		if (this.tasks.ready && (runtime.history.checkpointPending || collectHistory !== !this.debugger.plans.controlActive)) {
			this.rewind.service(!this.debugger.plans.controlActive);
		}
	}
	private quarantine(failure: PlaySessionFailure): void {
		this.failure = failure;
		if (failure.kind === 'machine' && this.debugger.plans.controlActive) didFaultRuntimeDebuggerPlan(this.debugger);
		this.navigation.didFault(failure.kind === 'host' ? 'host' : 'guest', failure.kind === 'host' ? String(failure.error) : failure.message);
		this.debuggerExecution.didFault(failure.kind === 'host' ? 'host' : 'guest', failure.kind === 'host' ? String(failure.error) : failure.message);
		this.execution.finishFrameStep();
		this.execution.setPauseReason(HostPauseReason.AwaitingLaunch, true);
		this.target.input.interactive = false;
		this.guest.invalidate();
	}

	/** Explicit Stop runs bounded cleanup. A quarantined fault is retained, never unwound into invented cleanup. */
	public stop(): void {
		if (this.closing || this.failure !== undefined || this.fixture.state === 'closed' || this.fixture.state === 'failed' || this.fixture.state === 'stopped') return;
		this.stopRequested = true;
		this.execution.setPauseReason(HostPauseReason.AwaitingLaunch, true);
		this.target.input.interactive = false;
	}

	/** Forced lifetime close admits no more guest work and releases the target only after owned callbacks finish. */
	public dispose(): Promise<void> {
		if (this.closeOperation !== undefined) return this.closeOperation;
		this.transport.retire();
		this.closing = true;
		this.execution.setPauseReason(HostPauseReason.AwaitingLaunch, true);
		this.target.input.interactive = false;
		this.target.input.dispose();
		this.audio.dispose();
		this.guest.invalidate('heap-replaced');
		this.navigation.dispose();
		this.debuggerExecution.dispose();
		const actorsDrained = this.actorExecution.shutdown();
		discardRuntimeDebuggerPlans(this.debugger);
		this.evidence.dispose();
		this.actorFrames.dispose(); this.instructionObservers.dispose();
		this.closeOperation = this.close(actorsDrained);
		return this.closeOperation;
	}
	private async close(actorsDrained: Promise<void>): Promise<void> {
		await actorsDrained;
		await this.tasks.join();
		await this.target.backend.finishGxGpuReadbacks();
		this.target.runtime.history.stop();
		this.target.runtime.onStateRestored = undefined;
		this.target.runtime.history.onWillEndReview = undefined;
		this.debugSources.dispose();
		this.fixture.dispose();
	}
}
