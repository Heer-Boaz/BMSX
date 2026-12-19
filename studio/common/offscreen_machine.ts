import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { InputControllerInputSource } from 'bmsx-machine/machine/devices/input/contracts';
import type { MachineModelSpec } from 'bmsx-spec/bmsx/model';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import { createPresentedMachine } from 'bmsx-hosts/common/host_machine';
import { serviceNextGxBackendRequest } from 'bmsx-hosts/common/machine_step';
import { OffscreenVideoOutput } from 'bmsx-hosts/common/offscreen_video_output';
import type { RenderPresentationState } from 'bmsx-hosts/common/presentation_state';
import { FrameBitmap } from './frame_bitmap';

/** Owns an independently clocked machine and its offscreen output, with no test or UI policy. */
export class OffscreenMachine<TInput extends InputControllerInputSource> {
	public readonly runtime: Runtime;
	public readonly presenter: VideoPresenter;
	public readonly presentation: RenderPresentationState;
	public readonly backend: HeadlessGPUBackend;
	private frames: FrameBitmap | undefined;

	public constructor(
		systemRom: Uint8Array,
		cartridgeRom: Uint8Array | null,
		machineModel: MachineModelSpec,
		public readonly input: TInput,
	) {
		this.backend = new HeadlessGPUBackend(256, 212, machineModel.gxGpuVramBytes);
		({ runtime: this.runtime, presenter: this.presenter, presentation: this.presentation }
			= createPresentedMachine(systemRom, cartridgeRom, machineModel, input, new OffscreenVideoOutput(256, 212), this.backend));
		this.presenter.crt_postprocessing_enabled = false;
		this.runtime.boot();
	}

	/** Subscribe before admission; only subsequent completed frames are published. */
	public get frameOutput(): FrameBitmap {
		if (this.frames === undefined) this.frames = new FrameBitmap();
		return this.frames;
	}

	public serviceBackend(): void {
		const gpu = this.runtime.machine.gxGpu;
		if (gpu.backendServicePending()) serviceNextGxBackendRequest(this.runtime, this.backend);
		else if (this.runtime.machine.systemController.cpuHeld() && gpu.readDeviceOutput().commandBuffer.commandCount !== 0) {
			// Supervisor quiescence also retires completed draws when no frame is being presented.
			this.backend.executeGxGpuCommandDrain(gpu);
			this.runtime.frameScheduler.synchronizeBackendService();
		}
	}

	public advanceGame(cycles: number): boolean {
		const runtime = this.runtime;
		this.serviceBackend();
		const before = runtime.frameScheduler.lastTickSequence;
		let completed = runtime.frameScheduler.runCyclesToNextLogicalTick(cycles);
		while (runtime.machine.gxGpu.backendServicePending()) {
			this.serviceBackend();
			if (!completed) {
				completed = runtime.frameScheduler.runCyclesToNextLogicalTick(0);
			}
		}
		this.presentation.syncAfterRuntimeUpdate(runtime, before);
		runtime.machine.audioController.synchronizeOutput().clear();
		return completed;
	}

	public present(): boolean {
		if (!this.presentation.pending || this.runtime.machine.gxGpu.backendServiceBlocksMachine()) return false;
		const runtime = this.runtime;
		this.serviceBackend();
		const before = this.presentation.gameFrame.presentationSequence;
		const presented = this.presentation.presentPending(this.presenter, runtime, runtime.machine.scheduler.nowCycles / runtime.timing.cpuCyclesPerMillisecond, 0);
		if (this.frames !== undefined && this.presentation.gameFrame.presentationSequence !== before) {
			const frame = this.backend.latestPresentedFrame!;
			this.frames.publish(this.backend.borrowPresentedPixels(), frame.width, frame.height, this.presentation.gameFrame);
		}
		return presented;
	}

	/** Reset the installed console without reallocating its memory or video backend. */
	public reboot(): void {
		this.runtime.rebootSystem();
		this.presentation.reset(this.presenter, this.runtime);
		this.frames?.dispose();
	}

	public dispose(): void {
		this.runtime.machine.cpu.setExecutionHook(null, 0, 0);
		this.frames?.dispose();
		this.presenter.dispose();
	}
}
