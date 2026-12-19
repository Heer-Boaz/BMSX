import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { HostAudioDevice } from '../../common/audio_device';
import { HostAudioOutput } from '../../common/audio_output';
import type { HostClock } from '../../common/clock';
import { HostExecutionControl } from '../../common/execution_control';
import type { FrameLoop } from '../../common/frame_loop';
import { HostFrameSession } from '../../common/frame_session';
import { HostFrameRunResult } from '../../common/host_frame';
import { HostOnScreenKeyboard } from '../../common/host_on_screen_keyboard';
import { HostOverlayMenu } from '../../common/host_overlay_menu';
import { HostKeyboardInteraction } from '../../common/input/host_keyboard_interaction';
import { Input } from '../../common/input/manager';
import { OnScreenKeyboard } from '../../common/input/on_screen_keyboard';
import { NATIVE_KEYBOARD_PAGES } from '../../common/input/on_screen_keyboard_keys';
import { ConsoleLogOutput } from '../../common/log';
import { initializeMachineRuntime, initializeMachineVideoPresenter } from '../../common/machine_runtime';
import { OffscreenVideoOutput } from '../../common/offscreen_video_output';
import { RenderPresentationState } from '../../common/presentation_state';
import { HostRewind } from '../../common/rewind';
import { RuntimeTaskQueue } from '../../common/runtime_task_queue';
import { SystemOutputLog } from '../../common/system_output_log';
import { HeadlessGPUBackend } from '../../../machine/ts/render/headless/backend';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { DiscardingAudioSink } from '../common/discarding_audio';
import { HeadlessCaptureCoordinator } from './capture';
import { RealtimeHeadlessClock, VirtualHeadlessClock } from './clock';
import { HostControlServer } from './control_server';
import type { HostControlSession } from './control_session';
import { RealtimeHeadlessFrameLoop, SteppedHeadlessFrameLoop, UnpacedHeadlessFrameLoop } from './frame_loop';
import { HeadlessInputHub } from './input';
import { InputTimeline } from './input_timeline';
import { captureDirectoryFor, type HeadlessMode, type HeadlessOptions } from './options';

/** One machine frame on the host's clock. */
export type HeadlessFrame = (currentTime: number) => HostFrameRunResult;

/** The host's clock and frame loop: stepped control advances only on request, live control and
 * the realtime player follow the wall clock, everything else runs unpaced on a virtual clock. */
export function createHeadlessFrames(mode: HeadlessMode, frameIntervalMs: number, realtime: boolean) {
	if (mode.kind === 'control' && mode.stepped) {
		const clock = new VirtualHeadlessClock();
		const frames = new SteppedHeadlessFrameLoop(clock, frameIntervalMs);
		return { clock, frames, stepped: frames as SteppedHeadlessFrameLoop | undefined };
	}
	if (realtime || mode.kind === 'control') {
		const clock = new RealtimeHeadlessClock();
		return { clock, frames: new RealtimeHeadlessFrameLoop(clock, frameIntervalMs), stepped: undefined };
	}
	const clock = new VirtualHeadlessClock();
	return { clock, frames: new UnpacedHeadlessFrameLoop(clock, frameIntervalMs), stepped: undefined };
}

/** The machine with the host services a headless Node host runs it with. */
export function createHeadlessMachine(systemRom: Uint8Array, cartridgeRom: Uint8Array, clock: HostClock) {
	const inputHub = new HeadlessInputHub();
	const input = new Input(clock, inputHub, -1);
	const videoOutput = new OffscreenVideoOutput(256, 212);
	const videoBackend = new HeadlessGPUBackend(256, 212, PSX_MACHINE_SPEC.gxGpuVramBytes);
	const runtime = initializeMachineRuntime(systemRom, cartridgeRom, PSX_MACHINE_SPEC, input);
	const presenter = initializeMachineVideoPresenter(runtime, videoOutput, videoBackend);
	const audioOutput = new HostAudioOutput(new HostAudioDevice(new DiscardingAudioSink()), runtime.machine.audioController, runtime.timing.ufpsScaled);
	const logOutput = new ConsoleLogOutput();
	const systemOutput = new SystemOutputLog();
	const runtimeTasks = new RuntimeTaskQueue(audioOutput, presenter);
	const presentation = new RenderPresentationState();
	const execution = new HostExecutionControl(audioOutput);
	const rewind = new HostRewind(runtime, presenter, presentation, runtimeTasks, audioOutput, logOutput);
	const frameSession = new HostFrameSession(runtime.timing.ufpsScaled, clock.now(), rewind, execution);
	const keyboardModel = new OnScreenKeyboard(input, NATIVE_KEYBOARD_PAGES);
	const keyboardInteraction = new HostKeyboardInteraction(input, keyboardModel, presenter, new HostOnScreenKeyboard(presenter, keyboardModel));
	const hostOverlayMenu = new HostOverlayMenu(presenter, runtime, input, rewind, execution, keyboardInteraction);
	return { inputHub, input, videoOutput, videoBackend, runtime, presenter, audioOutput, logOutput, systemOutput,
		runtimeTasks, presentation, execution, rewind, frameSession, hostOverlayMenu };
}

export type HeadlessMachine = ReturnType<typeof createHeadlessMachine>;

/** Power on: reset, boot the BIOS, and route the machine's audio and system output. */
export function bootHeadlessMachine(machine: HeadlessMachine): void {
	machine.runtime.resetForSystemBoot();
	machine.runtime.boot();
	machine.systemOutput.flush(machine.runtime, machine.logOutput);
	machine.audioOutput.device.select(machine.audioOutput);
}

/** Run frames until the TTL (default 1 s) or the user exits. */
export async function playHeadless(machine: HeadlessMachine, clock: HostClock, frames: FrameLoop, ttlMs: number, frame: HeadlessFrame): Promise<void> {
	const finished = Promise.withResolvers<void>();
	machine.runtime.frameScheduler.clearQueuedTime();
	const loop = frames.start(currentTime => {
		if (frame(currentTime) === HostFrameRunResult.ExitRequested) finished.resolve();
	});
	const timer = clock.scheduleOnce(ttlMs === 0 ? 1_000 : ttlMs, () => finished.resolve());
	try {
		await finished.promise;
	} finally {
		loop.stop();
		timer.cancel();
	}
}

/** Replay an input timeline and write its captures; it must finish within the TTL (default 60 s). */
export async function playHeadlessTimeline(machine: HeadlessMachine, clock: HostClock, frames: FrameLoop, options: HeadlessOptions,
	timelinePath: string, frame: HeadlessFrame): Promise<void> {
	const capture = new HeadlessCaptureCoordinator(machine.videoBackend, captureDirectoryFor(options, timelinePath), () => clock.now());
	console.log(`[headless:input] [capture] screenshots -> ${capture.outputDir}`);
	let completed = false;
	try {
		const timeline = await InputTimeline.load(timelinePath, options.frameIntervalMs, machine.videoBackend, machine.inputHub,
			machine.runtime, capture, message => console.log(`[headless:input] ${message}`));
		const finished = Promise.withResolvers<void>();
		machine.runtime.frameScheduler.clearQueuedTime();
		const loop = frames.start(currentTime => {
			if (frame(currentTime) === HostFrameRunResult.ExitRequested) finished.resolve();
		});
		const timer = clock.scheduleOnce(options.ttlMs === 0 ? 60_000 : options.ttlMs,
			() => finished.reject(new Error('Input timeline did not finish before TTL.')));
		try {
			await Promise.race([timeline.completion, finished.promise]);
		} finally {
			loop.stop();
			timer.cancel();
		}
		completed = true;
	} finally {
		await capture.flushWrites(completed);
		capture.dispose();
	}
	console.log('[headless] Input timeline completed.');
}

/** Directory for control captures of this process. */
export async function headlessControlCaptureDirectory(): Promise<string> {
	const directory = path.resolve('.bmsx/control/screenshots', String(process.pid));
	await fs.mkdir(directory, { recursive: true });
	return directory;
}

/** Serve host control on loopback until the controller quits, the TTL passes, or the process is told to stop. */
export async function serveHeadlessControl(machine: HeadlessMachine, clock: HostClock, frames: FrameLoop,
	stepped: SteppedHeadlessFrameLoop | undefined, port: number, ttlMs: number, control: HostControlSession,
	frame: HeadlessFrame, captureDirectory: string): Promise<void> {
	const finished = Promise.withResolvers<void>();
	const server = new HostControlServer(request => {
		const response = control.execute(request);
		if (stepped !== undefined && control.waitingForFrame) stepped.requestFrame();
		return response;
	}, () => control.disconnect(), finished.resolve);
	const listening = await server.listen(port);
	process.once('SIGINT', finished.resolve);
	process.once('SIGTERM', finished.resolve);
	const timer = ttlMs > 0 ? clock.scheduleOnce(ttlMs, () => finished.resolve()) : undefined;
	machine.runtime.frameScheduler.clearQueuedTime();
	const loop = frames.start(currentTime => {
		try {
			const result = frame(currentTime);
			control.afterFrame();
			if (result === HostFrameRunResult.ExitRequested) finished.resolve();
			else if (stepped !== undefined && control.waitingForFrame) stepped.requestFrame();
		} catch (error) {
			finished.reject(error);
		}
	});
	console.log(JSON.stringify({ hostControl: { port: listening, captureDirectory } }));
	try {
		await finished.promise;
	} finally {
		loop.stop();
		timer?.cancel();
		process.removeListener('SIGINT', finished.resolve);
		process.removeListener('SIGTERM', finished.resolve);
		control.dispose();
		await server.close();
	}
}
