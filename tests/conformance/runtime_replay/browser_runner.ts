import { HostAudioDevice } from '../../../hosts/common/audio_device';
import { HostExecutionControl } from '../../../hosts/common/execution_control';
import { testWebGpuReadbackLifetime } from './browser_gpu_readbacks';
import { createWebGPUBackend } from '../../../hosts/browser/backend';
import { BrowserVideoOutput } from '../../../hosts/browser/video_output';
import { HostAudioOutput, type AudioOutputPuller } from '../../../hosts/common/audio_output';
import { runHostFrame } from '../../../hosts/common/host_frame';
import { HostFrameSession } from '../../../hosts/common/frame_session';
import { HostOverlayMenu, HostMenuExecution } from '../../../hosts/common/host_overlay_menu';
import { HostOnScreenKeyboard } from '../../../hosts/common/host_on_screen_keyboard';
import { HostKeyboardInteraction } from '../../../hosts/common/input/host_keyboard_interaction';
import { OnScreenKeyboard } from '../../../hosts/common/input/on_screen_keyboard';
import { NATIVE_KEYBOARD_PAGES } from '../../../hosts/common/input/on_screen_keyboard_keys';
import { Input } from '../../../hosts/common/input/manager';
import { initializeMachineRuntime, initializeMachineVideoPresenter } from '../../../hosts/common/machine_runtime';
import { RenderPresentationState } from '../../../hosts/common/presentation_state';
import { HostRewind } from '../../../hosts/common/rewind';
import { RuntimeTaskQueue } from '../../../hosts/common/runtime_task_queue';
import { SystemOutputLog } from '../../../hosts/common/system_output_log';
import { VirtualHeadlessClock } from '../../../hosts/node/headless/clock';
import { HeadlessInputHub } from '../../../hosts/node/headless/input';
import { encodeBinary } from '../../../machine/ts/common/serializer/binencoder';
import { captureRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { HistoryMode } from '../../../machine/ts/machine/runtime/history/history';
import { IO_SYS_SUPERVISOR_FAULT_SEQUENCE } from '../../../machine/ts/spec/bmsx/io';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';

import { preparedCodes } from '../../helpers/cpu_execution';
function require(condition: boolean, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

/** Real browser backend and host loop; virtual time/input only make the test repeatable. */
export async function runBrowserRewindConformance(canvas: HTMLCanvasElement) {
	const bios = new Uint8Array(await (await fetch('/bios.rom')).arrayBuffer());
	const cart = new Uint8Array(await (await fetch('/cart.rom')).arrayBuffer());
	const clock = new VirtualHeadlessClock();
	const input = new Input(clock, new HeadlessInputHub(), -1);
	const runtime = initializeMachineRuntime(bios, [cart, null], PSX_MACHINE_SPEC, input);
	const adapter = await navigator.gpu.requestAdapter();
	const backend = await createWebGPUBackend(canvas, adapter, PSX_MACHINE_SPEC.gxGpuVramBytes);
	const errors: string[] = [];
	backend.device.addEventListener('uncapturederror', event => errors.push(event.error.message));
	const display = new BrowserVideoOutput(canvas, null, 'fit');
	const presenter = initializeMachineVideoPresenter(runtime, display, backend);
	display.refreshLayout();
	presenter.crt_postprocessing_enabled = false;
	let puller: AudioOutputPuller | null = null;
	let audioFrames = 0;
	let audible = false;
	const samples = new Int16Array(2048);
	const audioOutput = new HostAudioOutput(new HostAudioDevice({
		setRuntimeAudioPuller(value) { puller = value; },
		pumpRuntimeAudio() {
			if (!puller) return;
			const frames = puller(samples, 960, 48000);
			audioFrames += frames;
			for (let index = 0; index < frames * 2; index += 1) audible ||= samples[index] !== 0;
		},
		resume() {}, suspend() {}, setEmulationFrameTimeSec() {},
	}), runtime.machine.audioController, runtime.timing.ufpsScaled);
	const log = { log(level: number, message: string) { if (level === 3) errors.push(message); } };
	const tasks = new RuntimeTaskQueue(audioOutput, presenter);
	const presentation = new RenderPresentationState();
	const execution = new HostExecutionControl(audioOutput);
	const rewind = new HostRewind(runtime, presenter, presentation, tasks, audioOutput, log);
	const session = new HostFrameSession(runtime.timing.ufpsScaled, clock.now(), rewind, execution);
	const keyboardModel = new OnScreenKeyboard(input, NATIVE_KEYBOARD_PAGES);
	const keyboardView = new HostOnScreenKeyboard(presenter, keyboardModel);
	const keyboardInteraction = new HostKeyboardInteraction(input, keyboardModel, presenter, keyboardView);
	const menu = new HostOverlayMenu(presenter, runtime, input, rewind, execution, keyboardInteraction);
	const output = new SystemOutputLog();
	const history = runtime.history;
	let hostFrames = 0;
	let verifyRetention = true;
	let retentionWarmed = false;
	let retentionFrames = 0;
	let checkpointEvictions = 0;
	let previousOldest = 0;
	let minimumSpanCycles = runtime.timing.cpuHz * 36;
	const frame = async () => {
		display.prepareFrame();
		const publishedSequence = presenter.gameFrameSequence;
		clock.advance(runtime.timing.frameDurationMs);
		runHostFrame(session, runtime, presenter, input, audioOutput, output, log, presentation, menu, clock.now());
		display.finishFrame();
		hostFrames += 1;
		await new Promise<void>(resolve => setTimeout(resolve, 0));
		if (rewind.seeking && !rewind.playing) require(presenter.gameFrameSequence === publishedSequence, 'seek reconstruction must retain the published game image');
		require(runtime.machine.memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE) === 0, 'real cart fault');
		require(errors.length === 0, errors.join('\n'));
		if (verifyRetention && history.mode !== HistoryMode.Disabled) {
			require(history.checkpointCount <= 6, 'history storage remains bounded to six checkpoint slots');
			require(history.inputJournal.storageBytes === 4096 * 176, 'input journal keeps its fixed storage bound');
			require(history.inputJournal.endSequence - history.inputJournal.firstSequence <= 4096, 'input-record count remains bounded');
			if (history.checkpointCount === 6) retentionWarmed = true;
			if (retentionWarmed) {
				const span = history.latestCycles - history.earliestCycles;
				require(history.checkpointCount === 6, 'recording and review retain all six warmed checkpoint slots');
				require(span >= runtime.timing.cpuHz * 30, 'every warmed frame retains at least thirty emulated seconds, including checkpoint eviction');
				minimumSpanCycles = Math.min(minimumSpanCycles, span);
				retentionFrames += 1;
				if (history.earliestCycles !== previousOldest) checkpointEvictions += 1;
			}
			previousOldest = history.earliestCycles;
		}
	};
	const settle = async () => {
		for (let count = 0; count < 8000 && (!tasks.ready || rewind.seeking); count += 1) await frame();
		require(tasks.ready && history.mode !== HistoryMode.Replaying, 'asynchronous seek must complete');
	};
	let pressId = 1;
	const press = async (...keys: string[]) => {
		const id = pressId++;
		for (const key of keys) input.inputButton('keyboard:0', key, true, 1, clock.now(), id);
		await frame();
		for (const key of keys) input.inputButton('keyboard:0', key, false, 0, clock.now(), id);
		await frame();
	};
	const holdKeyboardMenuChord = async () => {
		const id = pressId++;
		for (const key of ['ControlRight', 'AltRight']) input.inputButton('keyboard:0', key, true, 1, clock.now(), id);
		await frame();
		const deadline = clock.now() + 500;
		const modeOnDown = menu.executionMode;
		require(modeOnDown === HostMenuExecution.Live, 'physical keyboard chord down is not an immediate menu action');
		while (clock.now() < deadline) {
			await frame();
			const modeDuringHold = menu.executionMode;
			if (clock.now() < deadline) require(modeDuringHold === HostMenuExecution.Live, 'keyboard hold must not briefly open options');
		}
		require(menu.executionMode === HostMenuExecution.Rewind, 'physical keyboard uses the same hold-to-rewind command');
		for (const key of ['ControlRight', 'AltRight']) input.inputButton('keyboard:0', key, false, 0, clock.now(), id);
		await frame();
		require(menu.executionMode === HostMenuExecution.Rewind, 'physical keyboard long release never opens menu');
		await press('Escape'); await settle();
	};
	const openRewind = async () => {
		await press('ControlRight', 'AltRight');
		for (let index = 0; index < 3; index += 1) await press('ArrowUp');
		await press('Enter');
	};
	runtime.boot();
	audioOutput.device.select(audioOutput);
	for (let count = 0; count < 12000 && history.latestCycles < runtime.timing.cpuHz * 68; count += 1) await frame();
	require(history.latestCycles >= runtime.timing.cpuHz * 68, 'continuous gameplay runs beyond sixty emulated seconds');
	require(history.checkpointCount === 6 && checkpointEvictions >= 5, 'continuous six-slot collection repeatedly evicts old checkpoints');
	// Capture a real journal boundary between checkpoints. A host frame may
	// have executed farther than this last completed guest video boundary.
	const referenceCycles = history.latestCycles;
	require(referenceCycles > history.checkpointCycles(5) + runtime.timing.cpuHz / 4, 'the reference lies between checkpoints');
	rewind.seekTo(referenceCycles); await settle();
	require(runtime.machine.scheduler.currentNowCycles() === referenceCycles, 'reference seek reaches the exact recorded boundary');
	await backend.captureGxGpuVramSnapshot(runtime.machine.gxGpu);
	const oldReference = captureRuntimeSaveState(runtime);
	const expectedReferenceCpu = encodeBinary(oldReference.cpuState);
	const expectedReferenceMachine = encodeBinary(oldReference.machineState.machine);
	rewind.returnToPresent(); await settle(); await frame();
	require(!rewind.active, 'capturing the reference rejoins the retained end without branching');
	for (let count = 0; count < 8000 && history.latestCycles < referenceCycles + runtime.timing.cpuHz * 32; count += 1) await frame();
	const referenceAgeSeconds = (history.latestCycles - referenceCycles) / runtime.timing.cpuHz;
	require(referenceAgeSeconds >= 32, 'the reference is more than thirty emulated seconds old');
	require(history.inputJournal.endSequence > 4096, 'the physical input-record ring has wrapped');
	require(referenceCycles > history.earliestCycles, 'the noncheckpoint reference remains in retained history');
	const referenceFuture = history.latestCycles;
	rewind.seekTo(referenceCycles); await settle();
	await backend.captureGxGpuVramSnapshot(runtime.machine.gxGpu);
	const replayedReference = captureRuntimeSaveState(runtime);
	require(replayedReference.machineState.schedulerNowCycles === referenceCycles, 'old-reference replay reaches the exact recorded cycle');
	require(replayedReference.machineState.frameScheduler.lastTickSequence === oldReference.machineState.frameScheduler.lastTickSequence, 'old-reference replay reaches the exact video tick');
	const actualReferenceCpu = encodeBinary(replayedReference.cpuState);
	const actualReferenceMachine = encodeBinary(replayedReference.machineState.machine);
	require(actualReferenceCpu.length === expectedReferenceCpu.length && actualReferenceCpu.every((byte, index) => byte === expectedReferenceCpu[index]), 'thirty-two-second replay reproduces the complete CPU state');
	require(actualReferenceMachine.length === expectedReferenceMachine.length && actualReferenceMachine.every((byte, index) => byte === expectedReferenceMachine[index]), 'thirty-two-second replay reproduces every device, RAM, VRAM and APU field');
	require(replayedReference.pendingEntryCall === oldReference.pendingEntryCall, 'old-reference replay preserves pending entry-call state');
	require(history.latestCycles === referenceFuture, 'old-reference verification preserves the recorded future');
	rewind.returnToPresent(); await settle(); await frame();
	require(!rewind.active, 'old-reference verification returns to live recording');
	require(audible && audioFrames > 48000, 'ordinary play produces real audio');
	await holdKeyboardMenuChord();
	await openRewind();
	const latest = history.latestCycles;
	const checkpoint = history.earliestCycles;
	await press('ArrowLeft'); await settle();
	const selected = runtime.machine.scheduler.currentNowCycles();
	require(history.mode === HistoryMode.Reviewing && selected < latest, 'Left keyboard binding previews recorded time');
	await press('ArrowRight'); await settle();
	require(runtime.machine.scheduler.currentNowCycles() === latest && rewind.positionCycles === latest, 'Left/Right round trip returns exactly to the recorded end');
	// The slider uses screen-space pointer input, not a test-only seek command.
	const clickTimeline = async (viewportX: number) => {
		const bounds = canvas.getBoundingClientRect();
		const x = bounds.left + viewportX * bounds.width / presenter.viewportSize.x;
		const y = bounds.top + (presenter.viewportSize.y - 23) * bounds.height / presenter.viewportSize.y;
		const pointerId = input.getPlayerInput(1).inputHandlers.pointer!.deviceId;
		input.inputAxis2(pointerId, 'pointer_position', x, y, clock.now());
		input.inputButton(pointerId, 'pointer_primary', true, 1, clock.now(), pressId++);
		await frame();
		input.inputButton(pointerId, 'pointer_primary', false, 0, clock.now(), pressId++);
		await frame(); await settle();
	};
	await clickTimeline(presenter.viewportSize.x - 12);
	require(runtime.machine.scheduler.currentNowCycles() === latest, 'the right track endpoint is clickable and reaches the recorded end');
	await clickTimeline(12);
	require(runtime.machine.scheduler.currentNowCycles() === checkpoint, 'pointer selects the oldest timeline boundary');
	await backend.captureGxGpuVramSnapshot(runtime.machine.gxGpu);
	const expectedVram = runtime.machine.gxGpu.readVramSnapshotBytes().slice();
	require(expectedVram.some(byte => byte !== 0), 'checkpoint contains real rendered pixels');
	const reviewAudio = audioFrames;
	for (let index = 0; index < 5; index += 1) await frame();
	require(audioFrames === reviewAudio, 'review must suppress abandoned and replay audio');
	await press('Escape'); await settle();
	for (let index = 0; index < 12; index += 1) await frame();
	require(!rewind.active && runtime.machine.scheduler.currentNowCycles() >= latest, 'B cancels and rejoins live recording');
	require(audioFrames > reviewAudio, 'return resumes live audio');
	await openRewind();
	const branchEnd = history.latestCycles;
	await clickTimeline(12);
	require(runtime.machine.scheduler.currentNowCycles() === checkpoint, 'cancelling retains the old checkpoint');
	await backend.captureGxGpuVramSnapshot(runtime.machine.gxGpu);
	const actualVram = runtime.machine.gxGpu.readVramSnapshotBytes();
	require(actualVram.every((byte, index) => byte === expectedVram[index]), 'asynchronous restore preserves every VRAM byte');
	verifyRetention = false; // Accept deliberately branches; its shorter new history has not warmed yet.
	await press('Enter'); await settle();
	for (let index = 0; index < 20; index += 1) await frame();
	require(!rewind.active && history.latestCycles < branchEnd, 'accept branches instead of returning to the future');
	// Leave a representative multi-second transport preview for visual inspection.
	const previewEnd = history.latestCycles + runtime.timing.cpuHz * 7;
	for (let count = 0; count < 4000 && history.latestCycles < previewEnd; count += 1) await frame();
	const image = runtime.machine.cpu.activeThread.currentFrame!.executionImage;
	let generatedBlocks = 0;
	for (const page of preparedCodes(image)) if (page.compiledBlocks !== null) {
		for (const block of page.compiledBlocks.entries) if (block !== null) ++generatedBlocks;
	}
	require(generatedBlocks === 0, 'the unconfigured browser Runtime interprets the running game');
	await openRewind(); await press('ArrowLeft'); await settle();
	await testWebGpuReadbackLifetime(runtime, backend);
	await backend.device.queue.onSubmittedWorkDone();
	require(errors.length === 0, errors.join('\n'));
	return { backend: backend.type, generatedBlocks, hostFrames, checkpoint, latest, audioFrames, vramBytes: expectedVram.length,
		referenceAgeSeconds, minimumSpanSeconds: minimumSpanCycles / runtime.timing.cpuHz, retentionFrames, checkpointEvictions };
}
