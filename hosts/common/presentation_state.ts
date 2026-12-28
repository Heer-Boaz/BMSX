import {
	gxGpuDisplayModeScreenWidth,
	gxGpuVerticalVisibleLines,
} from 'bmsx-machine/machine/devices/gx/gpu_display';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { TickCompletion } from 'bmsx-machine/machine/scheduler/frame';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { PublishedGameFrame } from './image';

const enum PresentationIntent { None, Held, Partial, Latched, Commit }

export class RenderPresentationState {
	/** Machine position when a completed image was published, not each held UI repaint. */
	public readonly gameFrame: PublishedGameFrame = { presentationSequence: undefined, cycles: 0, videoTick: 0 };
	private presentationIntent = PresentationIntent.None;
	private readonly tickCompletionScratch: TickCompletion = {
		sequence: 0,
		remaining: 0,
		visualCommitted: true,
	};

	public get pending(): boolean {
		return this.presentationIntent !== PresentationIntent.None;
	}

	/** A drain or GPUREAD can execute both sides of VBlank. Retain the
	 * sealed prefix before the first write belonging to the next tick. */
	public latchBeforeService(presenter: VideoPresenter, runtime: Runtime, previousTick: number): number {
		const tick = runtime.frameScheduler.lastTickSequence;
		if (tick === previousTick && this.presentationIntent !== PresentationIntent.Commit) return previousTick;
		const output = runtime.machine.gxGpu.readDeviceOutput();
		if (output.commandBuffer.presentCommandCount === output.commandBuffer.commandCount) return previousTick;
		if (tick !== previousTick) this.syncAfterRuntimeUpdate(runtime, previousTick);
		if (this.presentationIntent === PresentationIntent.Commit) {
			presenter.submitScanout(output, true);
			runtime.machine.gxGpu.retirePresentedCommands();
			this.presentationIntent = PresentationIntent.Latched;
		}
		return tick;
	}

	private presentFrame(presenter: VideoPresenter, runtime: Runtime): void {
		const intent = this.presentationIntent;
		this.clearPresentation();
		const commitFrame = intent >= PresentationIntent.Latched;
		if (intent !== PresentationIntent.Latched) {
			presenter.submitScanout(runtime.machine.gxGpu.readDeviceOutput(), commitFrame);
			if (commitFrame) runtime.machine.gxGpu.retirePresentedCommands();
		}
		presenter.present();
		if (commitFrame) {
			this.gameFrame.presentationSequence = presenter.gameFrameSequence;
			this.gameFrame.cycles = runtime.machine.scheduler.currentNowCycles();
			this.gameFrame.videoTick = runtime.frameScheduler.lastTickSequence;
		}
	}

	private markPresentation(intent: PresentationIntent): void {
		if (intent > this.presentationIntent) this.presentationIntent = intent;
	}

	public requestHeldPresentation(): void {
		this.markPresentation(PresentationIntent.Held);
	}

	public requestRestoredPresentation(): void {
		this.markPresentation(PresentationIntent.Commit);
	}

	public beginHostFrame(): void {
		if (this.presentationIntent < PresentationIntent.Latched) this.clearPresentation();
	}

	public clearPresentation(): void {
		this.presentationIntent = PresentationIntent.None;
	}

	public reset(presenter: VideoPresenter | null, runtime: Runtime): void {
		this.gameFrame.presentationSequence = undefined;
		this.gameFrame.cycles = 0;
		this.gameFrame.videoTick = 0;
		this.clearPresentation();
		if (presenter === null) return; // An offscreen machine may not have produced a frame yet.
		const output = runtime.machine.gxGpu.readDeviceOutput();
		presenter.setScanoutSize(
			gxGpuDisplayModeScreenWidth(output.displayModeWord),
			gxGpuVerticalVisibleLines(
				output.verticalDisplayRangeWord,
				output.displayModeWord,
			),
		);
	}

	public syncAfterRuntimeUpdate(runtime: Runtime, previousTickSequence: number): void {
		let tickVisualCommitted = runtime.frameScheduler.lastTickVisualFrameCommitted;
		while (runtime.frameScheduler.consumeTickCompletion(this.tickCompletionScratch)) {
			if (this.tickCompletionScratch.visualCommitted) {
				tickVisualCommitted = true;
			}
		}
		if (runtime.frameScheduler.lastTickSequence !== previousTickSequence) {
			this.markPresentation(tickVisualCommitted ? PresentationIntent.Commit : PresentationIntent.Held);
		} else if (runtime.isDrawPending) {
			this.markPresentation(PresentationIntent.Partial);
		}
	}

	public presentPausedFrame(presenter: VideoPresenter, runtime: Runtime): void {
		runtime.frameScheduler.clearQueuedTime();
		this.presentFrame(presenter, runtime);
	}

	public presentPending(presenter: VideoPresenter, runtime: Runtime): boolean {
		if (!this.pending) return false;
		this.presentFrame(presenter, runtime);
		return true;
	}
}
