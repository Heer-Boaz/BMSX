import type { HostAudioOutput } from 'bmsx-hosts/common/audio_output';
import { beginHostFrame, HostFrameAction, HostFrameRunResult, type HostFramePresentation, prepareHostUpdate, presentHostPresentation } from 'bmsx-hosts/common/host_frame';
import type { HostFrameSession } from 'bmsx-hosts/common/frame_session';
import { HostMenuInput } from 'bmsx-hosts/common/host_overlay_menu';
import type { Input } from 'bmsx-hosts/common/input/manager';
import { executeHostUpdate } from 'bmsx-hosts/common/machine_step';
import type { RenderPresentationState } from 'bmsx-hosts/common/presentation_state';
import type { SystemOutputLog } from 'bmsx-hosts/common/system_output_log';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import { IO_SYS_SUPERVISOR_FAULT_SEQUENCE } from 'bmsx-spec/bmsx/io';
import { didExecuteRuntimeDebuggerPlan, didFaultRuntimeDebuggerPlan, runtimeDebuggerExecutionIntent,
	willExecuteRuntimeDebuggerPlan } from '../runtime/debugger_state';
import { runBackgroundTasks } from '../common/background_tasks';
import { handleSupervisorFault } from './runtime_errors';
import type { StudioWorkbench } from './workbench';

/** Physical work only. Both hosts run this phase between input policy and presentation. */
export function advanceStudioFrame(
	session: HostFrameSession, runtime: Runtime, presenter: VideoPresenter, audioOutput: HostAudioOutput,
	systemOutput: SystemOutputLog, workbench: StudioWorkbench, screen: RenderPresentationState, hostDeltaMs: number,
	hostMenuInput = HostMenuInput.Inactive, menuPaused = false,
): HostFramePresentation {
	const logOutput = workbench.logOutput;
	workbench.frameNavigation.beforeHostFrame();
	workbench.debuggerExecution.beforeHostFrame();
	workbench.scenarioRuns.advance();
	screen.beginHostFrame();
	const collectHistory = !workbench.debugger.plans.controlActive;
	workbench.frame.collectingHistory = collectHistory;
	// Going back from rewind to the menu returns to the present under it.
	if (!menuPaused || session.rewind.active) {
		// Seek and recorded-frame stepping can execute inside service(), before the ordinary update.
		if (session.rewind.seeking || session.rewind.playing) workbench.guest.invalidate();
		session.rewind.service(collectHistory);
		if (!menuPaused && session.rewind.playing && !session.execution.executionBlocked() && workbench.fault.hostFrameFailure === undefined) {
			session.rewind.runPlayback(session.execution.consumeElapsedTime(hostDeltaMs));
			session.syncMachineOutput(runtime, audioOutput);
		}
	}
	if (workbench.debugger.stopPresentationPending) workbench.publishDebuggerStop();
	const runtimeReady = workbench.runtimeTasks.ready && workbench.fault.hostFrameFailure === undefined && !session.rewind.active
		&& !workbench.debugger.plans.controlSuspended && workbench.debugger.source.stop === undefined;
	let action: HostFrameAction;
	const executionIntent = runtimeDebuggerExecutionIntent(workbench.debugger);
	action = prepareHostUpdate(
		session,
		runtime,
		runtimeReady,
		hostMenuInput,
		executionIntent,
	);
	if (action === HostFrameAction.Execute) {
		if (workbench.debugger.plans.controlActive) willExecuteRuntimeDebuggerPlan(workbench.debugger);
		workbench.guest.invalidate();
		const tick = runtime.frameScheduler.lastTickSequence;
		executeHostUpdate(session, runtime, presenter, audioOutput, screen, hostDeltaMs, workbench.debugger.plans.devicesOnly);
		workbench.recording.current?.advance(runtime.frameScheduler.lastTickSequence - tick, runtime.timing.frameDurationMs);
		systemOutput.flush(runtime, logOutput, workbench.luaEvaluation.receiveOutput);
		workbench.frame.outputDrained = true;
		const supervisorFaultSequence = runtime.machine.memory.readMappedU32LE(
			IO_SYS_SUPERVISOR_FAULT_SEQUENCE,
		);
		if (supervisorFaultSequence !== workbench.fault.supervisorFaultSequence) {
			session.execution.finishFrameStep();
			workbench.fault.supervisorFaultSequence = supervisorFaultSequence;
			handleSupervisorFault(
				logOutput,
				workbench.fault,
				workbench.sources,
				runtime,
				workbench.guest,
			);
			if (workbench.debugger.plans.controlActive) {
				didFaultRuntimeDebuggerPlan(workbench.debugger);
			}
		} else if (workbench.debugger.plans.controlActive) {
			didExecuteRuntimeDebuggerPlan(workbench.debugger);
			// A call made under the user's pause leaves the game where it returned, not a video tick further.
			if (!workbench.debugger.plans.controlActive) session.execution.holdPauseInTick();
		}
		if (workbench.debugger.stopPresentationPending) workbench.publishDebuggerStop();
		action = HostFrameAction.PresentPending;
	}
	workbench.microtasks.flush();
	runBackgroundTasks(workbench.clock);
	return action;
}

/** A call/recovery checkpoint is admitted after presentation, before finite-operation receipts settle. */
export function finishStudioFrame(
	session: HostFrameSession, runtime: Runtime, presenter: VideoPresenter, input: Input, systemOutput: SystemOutputLog,
	workbench: StudioWorkbench, menuPaused = false, presented = true,
): void {
	if (presented && !menuPaused && workbench.runtimeTasks.ready && (runtime.history.checkpointPending
		|| workbench.frame.collectingHistory !== !workbench.debugger.plans.controlActive)) {
		try { session.rewind.service(!workbench.debugger.plans.controlActive); }
		catch (error) { session.execution.finishFrameStep(); workbench.failHostFrame(error); }
	}
	if (presented) workbench.recording.current?.present(presenter);
	input.setFrameDurationMs(runtime.timing.frameDurationMs);
	workbench.frameNavigation.afterHostFrame();
	workbench.debuggerExecution.afterHostFrame();
	workbench.inspection.afterHostFrame();
	if (!workbench.frame.outputDrained) systemOutput.flush(runtime, workbench.logOutput, workbench.luaEvaluation.receiveOutput);
	workbench.luaEvaluation.afterHostFrame();
	workbench.console.afterHostFrame();
	workbench.actorExecution.afterHostFrame();
	workbench.scenePositions.afterHostFrame();
}

/** A viewless Studio host uses the same physical phases, with its own explicit input/presentation policy. */
export function runStudioHostFrame(
	session: HostFrameSession, runtime: Runtime, presenter: VideoPresenter, input: Input,
	audioOutput: HostAudioOutput, systemOutput: SystemOutputLog, workbench: StudioWorkbench,
	screen: RenderPresentationState, currentTime: number,
): HostFrameRunResult {
	workbench.frame.outputDrained = false;
	let presented = false;
	try {
		const hostDeltaMs = beginHostFrame(session, input, workbench.logOutput, currentTime);
		workbench.play.advance(hostDeltaMs);
		const action = advanceStudioFrame(session, runtime, presenter, audioOutput, systemOutput, workbench, screen, hostDeltaMs);
		if (session.rewind.active || !workbench.runtimeTasks.ready) screen.requestHeldPresentation();
		presentHostPresentation(runtime, presenter, audioOutput, action, screen);
		presented = true;
	} catch (error) {
		session.execution.finishFrameStep();
		workbench.failHostFrame(error);
	}
	finishStudioFrame(session, runtime, presenter, input, systemOutput, workbench, false, presented);
	return HostFrameRunResult.Continue;
}
