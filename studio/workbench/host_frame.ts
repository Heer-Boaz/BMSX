import { HostPauseReason } from 'bmsx-hosts/common/execution_control';
import type { HostAudioOutput } from 'bmsx-hosts/common/audio_output';
import { beginHostFrame, HostFrameAction, HostFrameRunResult, type HostFramePresentation, presentHostPresentation } from 'bmsx-hosts/common/host_frame';
import { type HostFrameSession } from 'bmsx-hosts/common/frame_session';
import type { HostOverlayMenu } from 'bmsx-hosts/common/host_overlay_menu';
import type { Input } from 'bmsx-hosts/common/input/manager';
import type { LogOutput } from 'bmsx-hosts/common/log';
import type { RenderPresentationState } from 'bmsx-hosts/common/presentation_state';
import type { SystemOutputLog } from 'bmsx-hosts/common/system_output_log';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { RuntimeIdeState } from './state';
import * as workbenchMode from './mode';
import { advanceStudioFrame, finishStudioFrame } from './frame';

function runWorkbenchOverlay(
	ide: RuntimeIdeState,
	screen: RenderPresentationState,
	hostDeltaMs: number,
): void {
	workbenchMode.tickIDE(ide, hostDeltaMs / 1000);
	screen.requestHeldPresentation();
}

function presentWorkbenchFrame(
	runtime: Runtime,
	presenter: VideoPresenter,
	audioOutput: HostAudioOutput,
	ide: RuntimeIdeState,
	action: HostFramePresentation,
	screen: RenderPresentationState,
): void {
	if (
		action === HostFrameAction.PresentPending
		&& !screen.pending
	) {
		return;
	}
	if (action === HostFrameAction.PresentPending) {
		workbenchMode.tickIDEDraw(ide);
	}
	presentHostPresentation(
		runtime,
		presenter,
		audioOutput,
		action,
		screen,
	);
}

function presentWorkbenchError(
	runtime: Runtime,
	presenter: VideoPresenter,
	audioOutput: HostAudioOutput,
	ide: RuntimeIdeState,
	screen: RenderPresentationState,
	hostDeltaMs: number,
): void {
	if (!ide.overlayRenderer.active) {
		return;
	}
	runWorkbenchOverlay(ide, screen, hostDeltaMs);
	presentWorkbenchFrame(
		runtime,
		presenter,
		audioOutput,
		ide,
		HostFrameAction.PresentPending,
		screen,
	);
}

export function runWorkbenchHostFrame(
	session: HostFrameSession,
	runtime: Runtime,
	presenter: VideoPresenter,
	input: Input,
	audioOutput: HostAudioOutput,
	systemOutput: SystemOutputLog,
	logOutput: LogOutput,
	ide: RuntimeIdeState,
	screen: RenderPresentationState,
	hostOverlayMenu: HostOverlayMenu,
	currentTime: number,
): HostFrameRunResult {
	let hostDeltaMs = 0;
	ide.frame.outputDrained = false;
	let presented = false;
	try {
		hostDeltaMs = beginHostFrame(
			session,
			input,
			logOutput,
			currentTime,
		);
		hostOverlayMenu.tickInput();
		workbenchMode.tickIdeInput(ide, input);
		input.guestInputRecipient = ide.editor.guestInputRecipient;
		const play = ide.play.current?.session;
		if (play !== undefined) {
			play.execution.setPauseReason(HostPauseReason.HostSuspended, !ide.editor.isActive);
		}
		ide.play.advance(hostDeltaMs);
		let action = advanceStudioFrame(session, runtime, presenter, audioOutput, systemOutput, ide, screen, hostDeltaMs);
		if (ide.overlayRenderer.active) {
			runWorkbenchOverlay(ide, screen, hostDeltaMs);
			ide.microtasks.flush();
			action = HostFrameAction.PresentPending;
		}
		if (hostOverlayMenu.queueFrameOverlayCommands(session.hostFps)
			|| session.rewind.active || !ide.runtimeTasks.ready) screen.requestHeldPresentation();
		presentWorkbenchFrame(
			runtime,
			presenter,
			audioOutput,
			ide,
			action,
			screen,
		);

		presented = true;
	} catch (error) {
		session.execution.finishFrameStep();
		ide.failHostFrame(error);
		presentWorkbenchError(
			runtime,
			presenter,
			audioOutput,
			ide,
			screen,
			hostDeltaMs,
		);
	}
	finishStudioFrame(session, runtime, presenter, input, systemOutput, ide, presented);
	return HostFrameRunResult.Continue;
}
