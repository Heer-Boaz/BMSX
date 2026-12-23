import type { HostAudioOutput } from 'bmsx-hosts/common/audio_output';
import { beginHostFrame, executeHostMenuAction, HostFrameAction, HostFrameRunResult, prepareHostUpdate, presentHostPresentation } from 'bmsx-hosts/common/host_frame';
import { type HostFrameSession } from 'bmsx-hosts/common/frame_session';
import { syncAfterRuntimeUpdate } from 'bmsx-hosts/common/machine_step';
import { HostMenuInput, type HostOverlayMenu } from 'bmsx-hosts/common/host_overlay_menu';
import type { Input } from 'bmsx-hosts/common/input/manager';
import type { LogOutput } from 'bmsx-hosts/common/log';
import type { RenderPresentationState } from 'bmsx-hosts/common/presentation_state';
import type { SystemOutputLog } from 'bmsx-hosts/common/system_output_log';
import { InstructionStepResult } from 'bmsx-machine/machine/runtime/frame/state';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { CpuProfilerSession } from './cpu_profiler';

export function runCpuProfileHostFrame(
	frameSession: HostFrameSession,
	runtime: Runtime,
	presenter: VideoPresenter,
	input: Input,
	audioOutput: HostAudioOutput,
	systemOutput: SystemOutputLog,
	logOutput: LogOutput,
	screen: RenderPresentationState,
	hostOverlayMenu: HostOverlayMenu,
	session: CpuProfilerSession,
	currentTime: number,
): HostFrameRunResult {
	const hostDeltaMs = beginHostFrame(
		frameSession,
		input,
		logOutput,
		currentTime,
	);
	const hostMenuInput = hostOverlayMenu.tickInput();
	if (hostMenuInput === HostMenuInput.ExitGame) {
		return HostFrameRunResult.ExitRequested;
	}
	if (executeHostMenuAction(
		hostMenuInput,
		frameSession,
		screen,
		runtime,
		presenter,
		input,
		audioOutput,
		systemOutput,
		logOutput,
	)) {
		return HostFrameRunResult.Continue;
	}
	screen.clearPresentation();
	let action = prepareHostUpdate(
		frameSession,
		runtime,
		hostDeltaMs,
		frameSession.rewind.tasks.ready,
		hostMenuInput,
	);
	if (action === HostFrameAction.Execute) {
		const previousTickSequence = runtime.frameScheduler.lastTickSequence;
		let stepDeltaMs = frameSession.execution.consumeElapsedTime(hostDeltaMs);
		const cpu = runtime.machine.cpu;
		while (true) {
			// The word the step issues: the running frame stands in front of it.
			const top = cpu.getFrameDepth() - 1;
			const domain = top < 0 ? 0 : cpu.readFrameExecutionDomain(top), pc = top < 0 ? 0 : cpu.readFramePc(top);
			const result = runtime.frameScheduler.stepInstruction(stepDeltaMs);
			stepDeltaMs = 0;
			if (result === InstructionStepResult.Executed) {
				session.recordInstruction(domain, pc);
				continue;
			}
			if (result === InstructionStepResult.Advanced) {
				continue;
			}
			const gxGpu = runtime.machine.gxGpu;
			if (!gxGpu.backendServicePending()) {
				break;
			}
			if (gxGpu.backendCommandDrainPending()) {
				presenter.backend.executeGxGpuCommandDrain(gxGpu);
			} else {
				presenter.backend.executeGxGpuReadback(gxGpu);
			}
		}
		syncAfterRuntimeUpdate(
			frameSession,
			runtime,
			audioOutput,
			screen,
			previousTickSequence,
		);
		action = HostFrameAction.PresentPending;
	}
	if (hostOverlayMenu.queueFrameOverlayCommands(frameSession.hostFps)) screen.requestHeldPresentation();
	presentHostPresentation(
		frameSession,
		runtime,
		presenter,
		audioOutput,
		action,
		screen,
		hostDeltaMs,
	);
	input.setFrameDurationMs(runtime.timing.frameDurationMs);
	systemOutput.flush(runtime, logOutput);
	return HostFrameRunResult.Continue;
}
