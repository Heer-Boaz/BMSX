import { serviceNextGxBackendRequest } from './machine_step';
import { clamp } from 'bmsx-common/clamp';
import { HistoryMode, HistorySeekResult, type HistoryOptions } from 'bmsx-machine/machine/runtime/history/history';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { HostAudioOutput } from './audio_output';
import { LogLevel, type LogOutput } from './log';
import type { RenderPresentationState } from './presentation_state';
import { RuntimeTaskKind, type RuntimeTaskQueue } from './runtime_task_queue';

const enum RewindRequest { None, Seek, Resume, Pause, Play, Step }
const REPLAY_CYCLE_GRANT = 16384;
const REPLAY_WORK_MS = 8;
const CHECKPOINT_CAPACITY = 64;
const INPUT_JOURNAL_CAPACITY = 4096;

/** Host operations/output policy. The runtime owns checkpoints and input replay. */
export class HostRewind {
	/** Advances only when a caller changes navigation intent. */
	public revision = 0;
	public active = false;
	public stopped = false;
	private enabled = true;
	private request = RewindRequest.None;
	private requestedCycles = 0;
	private seekIsCurrent: (() => boolean) | undefined;
	private afterSeek = RewindRequest.None;
	private playbackActive = false;
	private playbackTimeResetPending = false;
	private presentationPending = false;
	private stepTargetTick = 0;
	private readonly options: HistoryOptions;

	public constructor(
		private readonly runtime: Runtime,
		private readonly presenter: VideoPresenter,
		private readonly presentation: RenderPresentationState,
		public readonly tasks: RuntimeTaskQueue,
		private readonly audioOutput: HostAudioOutput,
		private readonly logOutput: LogOutput,
	) {
		const resident = presenter.backend.type !== 'headless';
		this.options = {
			checkpointCapacity: CHECKPOINT_CAPACITY,
			inputCapacity: INPUT_JOURNAL_CAPACITY,
			checkpointIntervalCycles: runtime.timing.cpuHz,
			// WebGL/WebGPU keep one packed 2 MiB image per slot on the GPU.
			bankBudget: (resident ? 192 : 112) << 20,
			residentVideo: resident,
			background: resident,
		};
	}

	public get available(): boolean { return this.enabled && this.runtime.history.checkpointCount !== 0; }

	/** Off while something else owns the runtime's history. Turning it off ends its recording. */
	public setEnabled(enabled: boolean): void {
		if (!enabled) this.end();
		this.enabled = enabled;
	}

	private end(): void {
		const history = this.runtime.history;
		if (history.mode !== HistoryMode.Disabled) {
			history.stop();
			this.presenter.backend.releaseGxGpuVramCheckpoints();
		}
		this.active = false;
		this.request = RewindRequest.None;
		this.afterSeek = RewindRequest.None;
		this.playbackActive = false;
		this.presentationPending = false;
		this.stepTargetTick = 0;
		this.stopped = false;
		this.audioOutput.muteRewind(false);
	}
	public get seeking(): boolean { return this.request === RewindRequest.Seek || this.request === RewindRequest.Step || (this.request !== RewindRequest.Pause && !this.playbackActive && this.runtime.history.mode === HistoryMode.Replaying); }
	public get playing(): boolean { return this.request !== RewindRequest.Pause && (this.playbackActive || this.request === RewindRequest.Play || this.afterSeek === RewindRequest.Play); }
	public get audioMuted(): boolean { return this.active && !this.playbackActive; }
	public get positionCycles(): number {
		if (this.playbackActive) return this.runtime.machine.scheduler.currentNowCycles();
		return this.active ? this.requestedCycles : this.runtime.history.latestCycles;
	}

	/** Adjacent recorded video boundary, never an estimate from nominal frame time. */
	public frameStepCycles(direction: -1 | 1, count = 1): number {
		const history = this.runtime.history;
		const journal = history.inputJournal;
		const sequence = journal.endAt(this.positionCycles) + (direction < 0 ? -1 - count : count - 1);
		if (sequence < journal.firstSequence) return history.earliestCycles;
		if (sequence >= journal.endSequence) return history.latestCycles;
		return journal.cycleAt(sequence);
	}

	public stepFrame(direction: -1 | 1): void {
		this.revision += 1;
		const cycles = this.frameStepCycles(direction);
		if (direction < 0) this.seekTo(cycles);
		else {
			// Continue retained input from the current reviewed frame. Restoring the
			// same checkpoint for every forward click would replay seconds of work.
			this.requestedCycles = cycles;
			this.request = RewindRequest.Step;
			this.afterSeek = RewindRequest.None;
			this.playbackActive = false;
			this.presentationPending = false;
			this.stopped = false;
			this.audioOutput.muteRewind(true);
		}
	}

	public stepCheckpoint(direction: number): void {
		const history = this.runtime.history;
		const position = this.positionCycles;
		if (direction < 0) {
			for (let index = history.checkpointCount - 1; index >= 0; index -= 1) {
				const cycles = history.checkpointCycles(index);
				if (cycles < position) { this.seekTo(cycles); return; }
			}
		} else {
			for (let index = 0; index < history.checkpointCount; index += 1) {
				const cycles = history.checkpointCycles(index);
				if (cycles > position) { this.seekTo(cycles); return; }
			}
		}
	}

	public seekTo(cycles: number, isCurrent?: () => boolean): void {
		this.revision += 1;
		const history = this.runtime.history;
		this.requestedCycles = clamp(cycles, history.earliestCycles, history.latestCycles);
		this.seekIsCurrent = isCurrent;
		this.request = RewindRequest.Seek;
		this.afterSeek = RewindRequest.None;
		this.playbackActive = false;
		this.presentationPending = false;
		this.stepTargetTick = 0;
		this.active = true;
		this.stopped = false;
		this.audioOutput.muteRewind(true);
	}

	public returnToPresent(isCurrent?: () => boolean): void {
		if (!this.active) return;
		this.seekTo(this.runtime.history.latestCycles, isCurrent);
		this.afterSeek = RewindRequest.Resume;
	}

	public resumeHere(): void {
		this.revision += 1;
		if (this.seeking) this.afterSeek = RewindRequest.Resume;
		else this.request = RewindRequest.Resume;
	}
	public pauseSeek(): void {
		this.revision += 1;
		this.request = RewindRequest.Pause;
		this.afterSeek = RewindRequest.None;
	}

	public togglePlayback(): void {
		this.revision += 1;
		if (this.playing) this.pauseSeek();
		else if (this.seeking) this.afterSeek = RewindRequest.Play;
		else if (!this.active) {
			this.seekTo(this.runtime.history.latestCycles);
			this.afterSeek = RewindRequest.Play;
		} else this.request = RewindRequest.Play;
	}

	private readonly onError = (error: unknown): void => {
		this.logOutput.log(LogLevel.Error, error instanceof Error ? error.message : String(error));
	};

	private readonly restore = async (): Promise<void> => {
		// Finish callbacks that reference old machine state; discarded VRAM needs no download.
		await this.presenter.backend.finishGxGpuReadbacks();
		// Navigation may change while the submitted readback completes. Only the
		// latest user intent is applied, after all old callbacks have finished.
		if (this.request === RewindRequest.Seek && (this.seekIsCurrent === undefined || this.seekIsCurrent())) {
			const video = this.runtime.history.beginSeek(this.requestedCycles);
			if (!video) return;
			this.presenter.backend.restoreGxGpuVramCheckpoint(video);
			this.request = RewindRequest.None;
			this.presentationPending = this.runtime.history.mode === HistoryMode.Reviewing;
		}
	};

	/** Frame-entry command service; also called after presentation for a newly pending checkpoint. */
	public service(collect: boolean): void {
		if (!this.tasks.ready || !this.enabled) return;
		const runtime = this.runtime;
		const history = runtime.history;
		if (!collect) {
			this.end();
			return;
		}
		if (history.mode === HistoryMode.Disabled) {
			this.active = false;
			this.request = RewindRequest.None;
			this.afterSeek = RewindRequest.None;
			this.playbackActive = false;
			this.presentationPending = false;
			this.stepTargetTick = 0;
			this.stopped = false;
			this.audioOutput.muteRewind(false);
			history.start(this.options);
		}
		const gpu = runtime.machine.gxGpu;
		while (gpu.backendServicePending()) {
			serviceNextGxBackendRequest(runtime, this.presenter.backend);
		}
		if (gpu.backendServiceBlocksMachine()) return;
		switch (this.request) {
			case RewindRequest.Seek:
				void this.tasks.schedule(this.restore, this.onError, RuntimeTaskKind.History);
				return;
			case RewindRequest.Resume:
				this.request = RewindRequest.None;
				this.stepTargetTick = 0;
				if (history.mode !== HistoryMode.Recording) history.resumeRecording();
				this.active = false;
				this.afterSeek = RewindRequest.None;
				this.playbackActive = false;
				this.audioOutput.muteRewind(false);
				break;
			case RewindRequest.Play:
				this.request = RewindRequest.None;
				this.stepTargetTick = 0;
				history.beginPlayback();
				this.playbackActive = history.mode === HistoryMode.Replaying;
				this.playbackTimeResetPending = true;
				this.requestedCycles = runtime.machine.scheduler.currentNowCycles();
				this.stopped = false;
				this.audioOutput.muteRewind(this.audioMuted);
				return;
			case RewindRequest.Step:
				this.request = RewindRequest.None;
				this.stepTargetTick = runtime.frameScheduler.lastTickSequence + 1;
				history.beginPlayback();
				break;
			case RewindRequest.Pause:
				this.request = RewindRequest.None;
				this.stepTargetTick = 0;
				if (history.mode === HistoryMode.Recording) {
					this.active = false;
				} else {
					history.cancelSeek();
					history.targetCycles = runtime.machine.scheduler.currentNowCycles();
					this.requestedCycles = history.targetCycles;
					this.presentationPending = true;
				}
				this.afterSeek = RewindRequest.None;
				this.playbackActive = false;
				this.audioOutput.muteRewind(this.audioMuted);
				break;
			case RewindRequest.None:
				break;
		}
		if (history.checkpointPending) {
			const video = history.beginCapture();
			if (!video) return;
			this.presenter.backend.captureGxGpuVramCheckpoint(gpu, video);
			history.captureCpu();
			history.finishCapture();
			return;
		}
		if (!this.active || this.playbackActive) return;
		if (history.mode === HistoryMode.Replaying) {
			const deadline = performance.now() + REPLAY_WORK_MS;
			while (history.mode === HistoryMode.Replaying) {
				let result = history.advanceSeek(REPLAY_CYCLE_GRANT);
				while (gpu.backendServicePending()) {
					serviceNextGxBackendRequest(runtime, this.presenter.backend);
				}
				if (this.stepTargetTick !== 0 && runtime.frameScheduler.lastTickSequence === this.stepTargetTick) {
					history.cancelSeek();
					history.targetCycles = this.requestedCycles;
					this.stepTargetTick = 0;
					result = HistorySeekResult.Complete;
				}
				if (result === HistorySeekResult.Stopped) {
					history.cancelSeek();
					history.targetCycles = runtime.machine.scheduler.currentNowCycles();
					this.requestedCycles = history.targetCycles;
					this.stopped = true;
					this.stepTargetTick = 0;
					this.afterSeek = RewindRequest.None;
				}
				if (result === HistorySeekResult.Complete || result === HistorySeekResult.Stopped) this.presentationPending = true;
				if (gpu.backendServiceBlocksMachine() || performance.now() >= deadline) break;
			}
			runtime.machine.audioController.synchronizeOutput().clear();
			runtime.machine.systemDebugTransmit.clearOutput();
			// Reconstruction updates machine VRAM, never the displayed game image.
			runtime.frameScheduler.clearPendingTickCompletion();
		}
		if (this.presentationPending && !gpu.backendServiceBlocksMachine()) {
			this.presentation.requestRestoredPresentation();
			this.presentationPending = false;
		}
		if (history.mode === HistoryMode.Reviewing && !this.presentationPending && this.afterSeek !== RewindRequest.None) {
			this.request = this.afterSeek;
			this.afterSeek = RewindRequest.None;
		}
	}

	/** Normal paced execution of recorded input, separate from fast seek reconstruction. */
	public runPlayback(hostDeltaMs: number): void {
		if (!this.playbackActive || !this.tasks.ready) return;
		if (this.playbackTimeResetPending) {
			this.playbackTimeResetPending = false;
			hostDeltaMs = 0;
		}
		const runtime = this.runtime;
		const history = runtime.history;
		const gpu = runtime.machine.gxGpu;
		let previousTick = runtime.frameScheduler.lastTickSequence;
		history.advancePlayback(hostDeltaMs);
		while (gpu.backendServicePending()) {
			previousTick = this.presentation.latchBeforeService(this.presenter, runtime, previousTick);
			serviceNextGxBackendRequest(runtime, this.presenter.backend);
			history.advancePlayback(0);
		}
		this.presentation.syncAfterRuntimeUpdate(runtime, previousTick);
		this.requestedCycles = runtime.machine.scheduler.currentNowCycles();
		if (history.mode === HistoryMode.Reviewing) {
			this.playbackActive = false;
			this.audioOutput.muteRewind(true);
		}
	}
}
