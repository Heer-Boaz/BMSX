import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { GPUBackend } from 'bmsx-machine/render/backend/backend';
import type { HostAudioOutput } from './audio_output';
import type { RenderPresentationState } from './presentation_state';
import type { HostFrameSession } from './frame_session';

export function syncAfterRuntimeUpdate(
	session: HostFrameSession,
	runtime: Runtime,
	audioOutput: HostAudioOutput,
	screen: RenderPresentationState,
	previousTickSequence: number,
): void {
	session.syncMachineOutput(runtime, audioOutput);
	screen.syncAfterRuntimeUpdate(runtime, previousTickSequence);
}

/** Serve the GX GPU's pending backend request: a command drain or a readback. */
export function serviceNextGxBackendRequest(runtime: Runtime, backend: GPUBackend): void {
	const gxGpu = runtime.machine.gxGpu;
	if (gxGpu.backendCommandDrainPending()) backend.executeGxGpuCommandDrain(gxGpu);
	else backend.executeGxGpuReadback(gxGpu);
	runtime.frameScheduler.synchronizeBackendService();
}

/** Runs the machine for one host frame. */
export type HostUpdate = (
	session: HostFrameSession,
	runtime: Runtime,
	presenter: VideoPresenter,
	audioOutput: HostAudioOutput,
	screen: RenderPresentationState,
	hostDeltaMs: number,
) => void;

export function executeHostUpdate(
	session: HostFrameSession,
	runtime: Runtime,
	presenter: VideoPresenter,
	audioOutput: HostAudioOutput,
	screen: RenderPresentationState,
	hostDeltaMs: number,
	devicesOnly = false,
): void {
	if (devicesOnly) {
		session.execution.consumeElapsedTime(0);
		executeHostLogicalTick(session, runtime, presenter, audioOutput, screen, true);
		return;
	}
	if (session.execution.frameStepPending) {
		session.execution.consumeElapsedTime(0);
		if (executeHostLogicalTick(session, runtime, presenter, audioOutput, screen)) {
			session.execution.finishFrameStep();
		}
		return;
	}
	if (session.execution.completesTick && !runtime.admitVideoBoundaryMutation()) {
		session.execution.consumeElapsedTime(0);
		executeHostLogicalTick(session, runtime, presenter, audioOutput, screen);
		return;
	}
	let previousTickSequence = runtime.frameScheduler.lastTickSequence;
	runtime.frameScheduler.run(session.execution.consumeElapsedTime(hostDeltaMs));
	const gxGpu = runtime.machine.gxGpu;
	while (gxGpu.backendServicePending()) {
		previousTickSequence = screen.latchBeforeService(presenter, runtime, previousTickSequence);
		serviceNextGxBackendRequest(runtime, presenter.backend);
		runtime.frameScheduler.run(0);
	}
	syncAfterRuntimeUpdate(
		session,
		runtime,
		audioOutput,
		screen,
		previousTickSequence,
	);
}

/** Executes one retained machine tick, servicing backend fences without advancing a second tick. */
export function executeHostLogicalTick(
	session: HostFrameSession,
	runtime: Runtime,
	presenter: VideoPresenter,
	audioOutput: HostAudioOutput,
	screen: RenderPresentationState,
	devicesOnly = false,
): boolean {
	let previousTickSequence = runtime.frameScheduler.lastTickSequence;
	let completed = devicesOnly
		? runtime.frameScheduler.runDevicesToNextLogicalTick(runtime.timing.cycleBudgetPerFrame)
		: runtime.frameScheduler.runToNextLogicalTick();
	const gxGpu = runtime.machine.gxGpu;
	while (gxGpu.backendServicePending()) {
		previousTickSequence = screen.latchBeforeService(presenter, runtime, previousTickSequence);
		serviceNextGxBackendRequest(runtime, presenter.backend);
		if (!completed) {
			completed = devicesOnly ? runtime.frameScheduler.runDevicesToNextLogicalTick(0) : runtime.frameScheduler.runToNextLogicalTick();
		}
	}
	syncAfterRuntimeUpdate(
		session,
		runtime,
		audioOutput,
		screen,
		previousTickSequence,
	);
	return completed;
}

