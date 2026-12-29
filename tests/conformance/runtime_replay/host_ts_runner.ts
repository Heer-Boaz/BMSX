import { createHostServices, createPresentedMachine } from 'bmsx-hosts/common/host_machine';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

import { HostPauseReason } from 'bmsx-hosts/common/execution_control';
import { runHostFrame } from 'bmsx-hosts/common/host_frame';
import { HostOverlayMenu, HostMenuExecution } from 'bmsx-hosts/common/host_overlay_menu';
import { HostOnScreenKeyboard } from 'bmsx-hosts/common/host_on_screen_keyboard';
import { HostKeyboardInteraction } from 'bmsx-hosts/common/input/host_keyboard_interaction';
import { OnScreenKeyboard } from 'bmsx-hosts/common/input/on_screen_keyboard';
import { hidKeyUsageForCode } from 'bmsx-hosts/common/input/hid_keys';
import { NATIVE_KEYBOARD_PAGES, ON_SCREEN_KEY_DEFINITIONS } from 'bmsx-hosts/common/input/on_screen_keyboard_keys';
import { type AudioOutputPuller as Puller } from 'bmsx-hosts/common/audio_output';
import { HostAudioDevice } from 'bmsx-hosts/common/audio_device';
import { Input } from 'bmsx-hosts/common/input/manager';
import { VirtualHeadlessClock } from 'bmsx-hosts/node/headless/clock';
import { HeadlessInputHub } from 'bmsx-hosts/node/headless/input';
import { OffscreenVideoOutput } from 'bmsx-hosts/common/offscreen_video_output';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { createInputControllerSnapshot, InputControllerGamepadAxis, InputControllerGamepadButtonBit, InputControllerSampleContext } from 'bmsx-machine/machine/devices/input/contracts';
import { FIX16_ONE } from 'bmsx-machine/machine/common/numeric';
import { IO_APU_ACTIVE_MASK, IO_SYS_SUPERVISOR_FAULT_SEQUENCE } from 'bmsx-spec/bmsx/io';
import { HistoryMode } from 'bmsx-machine/machine/runtime/history/history';
import { observeReplay } from './observation';
import { Host2DKind } from 'bmsx-machine/render/host_overlay/commands';

async function main(): Promise<void> {
	const [systemPath, cartPath, outputDirectory] = process.argv.slice(2);
	const clock = new VirtualHeadlessClock();
	const input = new Input(clock, new HeadlessInputHub(), -1);
	input.connectInputDevice({ id: 'gamepad:0', kind: 'gamepad', gamepadIndex: 0, label: 'CONFORMANCE PAD', vibrationInitialization: null, supportsVibration: false, setVibration() {} });
	const backend = new HeadlessGPUBackend(PSX_MACHINE_SPEC.gxGpuVramBytes);
	let vramCaptures = 0;
	let restores = 0;
	const captureVram = backend.captureGxGpuVramCheckpoint.bind(backend);
	backend.captureGxGpuVramCheckpoint = (gpu, image) => { vramCaptures += 1; captureVram(gpu, image); };
	const video = new OffscreenVideoOutput(256, 212);
	const machine = createPresentedMachine(readFileSync(systemPath), readFileSync(cartPath), PSX_MACHINE_SPEC, input, video, backend, false);
	const { runtime, presenter, presentation } = machine;
	runtime.onStateRestored = () => { restores += 1; };
	let puller: Puller | null = null;
	let audioFrames = 0;
	let audible = false;
	let suspensions = 0;
	const samples = new Int16Array(2048);
	const sink = {
		sampleRate: 48000,
		get active() { return puller !== null; },
		setRuntimeAudioPuller(value: Puller | null) { puller = value; },
		pumpRuntimeAudio() {
			if (!puller) return;
			const frames = puller(samples, 960);
			audioFrames += frames;
			for (let index = 0; index < frames * 2; index += 1) audible ||= samples[index] !== 0;
		},
		resume() {},
		suspend() { suspensions += 1; },
		setEmulationFrameTimeSec(_seconds: number) {},
	};
	const errors: string[] = [];
	const log = { log(level: number, message: string) { if (level === 3) errors.push(message); } };
	const { audioOutput, runtimeTasks: tasks, execution, rewind, frameSession: session, systemOutput: output } = createHostServices(machine, new HostAudioDevice(sink), log);
	const keyboardModel = new OnScreenKeyboard(input, NATIVE_KEYBOARD_PAGES);
	const keyboardView = new HostOnScreenKeyboard(presenter, keyboardModel);
	const keyboardInteraction = new HostKeyboardInteraction(input, keyboardModel, presenter, keyboardView);
	const menu = new HostOverlayMenu(presenter, runtime, input, rewind, execution, keyboardInteraction);
	const history = runtime.history;
	const frame = async () => {
		const publishedSequence = presenter.gameFrameSequence;
		clock.advance(runtime.timing.frameDurationMs);
		runHostFrame(session, runtime, presenter, input, audioOutput, output, log, presentation, menu, clock.now());
		await new Promise<void>(resolve => setImmediate(resolve));
		if (rewind.seeking && !rewind.playing) assert.equal(presenter.gameFrameSequence, publishedSequence, 'seek reconstruction must retain the published game image');
		assert.equal(runtime.machine.memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE), 0, 'real cart fault');
		assert.equal(errors.length, 0, errors.join('\n'));

	};
	const settle = async () => {
		for (let count = 0; count < 4000 && (!tasks.ready || rewind.seeking); count += 1) await frame();
		assert.equal(tasks.ready, true);
		assert.notEqual(history.mode, HistoryMode.Replaying, 'seek must finish');
	};
	let pressId = 1;
	const press = async (...keys: string[]) => {
		const id = pressId++;
		for (const key of keys) input.inputButton('gamepad:0', key, true, 1, clock.now() + 1, id);
		await frame();
		for (const key of keys) input.inputButton('gamepad:0', key, false, 0, clock.now() + 1, id);
		await frame();
	};
	const holdMenuChord = async () => {
		const id = pressId++;
		const initialMode = menu.executionMode;
		for (const key of ['select', 'start']) input.inputButton('gamepad:0', key, true, 1, clock.now() + 1, id);
		await frame();
		const deadline = clock.now() + 500;
		assert.equal(menu.executionMode, initialMode, 'host chord down never opens the menu or commits rewind');
		// Move over the game while holding the chord, including the first frame of rewind.
		const display = video.measureDisplay();
		let x = display.left + 1;
		while (clock.now() < deadline) {
			input.inputAxis2('pointer:0', 'pointer_position', x++, display.top + 1, clock.now());
			await frame();
			if (clock.now() < deadline) assert.equal(menu.executionMode, initialMode, 'short action remains deferred while the chord is held');
		}
		assert.equal(menu.executionMode, HostMenuExecution.Rewind, 'holding SELECT+START opens rewind, never the options page');
		const heldCycles = runtime.machine.scheduler.currentNowCycles();
		for (let count = 0; count < 5; count += 1) await frame();
		assert.equal(runtime.machine.scheduler.currentNowCycles(), heldCycles, 'held opening START neither retriggers nor commits');
		for (const key of ['select', 'start']) input.inputButton('gamepad:0', key, false, 0, clock.now() + 1, id);
		await frame();
		assert.equal(menu.executionMode, HostMenuExecution.Rewind, 'releasing a long chord does not open the menu or take over');
	};
	const timelineIcon = (imgid: string) => {
		menu.queueRenderCommands();
		const bar = presenter.hostOverlayQueue.consumeHostMenuFrame();
		for (let index = 0; index < bar.commandCount; index += 1) {
			if (bar.commandKinds[index] !== Host2DKind.Img) continue;
			const icon = bar.commandRefs[index] as import('bmsx-machine/render/shared/submissions').HostImageRenderSubmission;
			if (icon.imgid === imgid) return { x: icon.pos.x, y: icon.pos.y, color: icon.colorize };
		}
		throw new Error(`no timeline button ${imgid}`);
	};
	const clickTimeline = async (imgid: string, heldFrames = 1) => {
		const display = video.measureDisplay();
		input.inputAxis2('pointer:0', 'pointer_position', display.left + 1, display.top + 1, clock.now());
		await frame();
		const idle = timelineIcon(imgid);
		input.inputAxis2('pointer:0', 'pointer_position',
			display.left + (idle.x + 3) * display.width / presenter.viewportSize.x,
			display.top + (idle.y + 3) * display.height / presenter.viewportSize.y, clock.now());
		await frame();
		assert.notEqual(timelineIcon(imgid).color, idle.color, 'a button lights up under the pointer');
		snapshot(`hover-${imgid}`);
		input.inputAxis2('pointer:0', 'pointer_position', display.left + 1, display.top + 1, clock.now());
		await frame();
		assert.equal(timelineIcon(imgid).color, idle.color, 'and goes out when the pointer leaves');
		input.inputAxis2('pointer:0', 'pointer_position',
			display.left + (idle.x + 3) * display.width / presenter.viewportSize.x,
			display.top + (idle.y + 3) * display.height / presenter.viewportSize.y, clock.now());
		await frame();
		input.inputButton('pointer:0', 'pointer_primary', true, 1, clock.now(), pressId++);
		for (let index = 0; index < heldFrames; index += 1) await frame();
		input.inputButton('pointer:0', 'pointer_primary', false, 0, clock.now(), pressId++);
		await frame();
	};
	const openRewind = async () => {
		await press('select', 'start');
		await press('down');
		const id = pressId++;
		input.inputButton('gamepad:0', 'a', true, 1, clock.now() + 1, id);
		await frame();
		const heldCycles = runtime.machine.scheduler.currentNowCycles();
		for (let index = 0; index < 3; index += 1) await frame();
		assert.equal(runtime.machine.scheduler.currentNowCycles(), heldCycles, 'held accept must not activate the destination page');
		input.inputButton('gamepad:0', 'a', false, 0, clock.now() + 1, id);
		await frame();
	};
	const snapshot = (name: string) => {
		if (!outputDirectory) return;
		mkdirSync(outputDirectory, { recursive: true });
		writeFileSync(`${outputDirectory}/${name}.png`, PNG.sync.write({
			width: backend.framebufferWidth, height: backend.framebufferHeight,
			data: Buffer.from(backend.borrowPresentedPixels()),
		} as PNG));
	};
	const assertOptionsPause = async () => {
		await press('select', 'start');
		assert.equal(puller, null, 'quick menu suspends the audio transport');
		const pausedState = observeReplay(runtime);
		const pausedAudio = audioFrames;
		const pausedCaptures = vramCaptures;
		for (let index = 0; index < 10; index += 1) await frame();
		assert.deepEqual(observeReplay(runtime), pausedState, 'quick menu holds the machine boundary');
		assert.equal(audioFrames, pausedAudio, 'quick menu does not consume queued guest audio');
		assert.equal(vramCaptures, pausedCaptures, 'quick menu does not service history checkpoints');
		execution.setPauseReason(HostPauseReason.HostSuspended, true);
		await press('a');
		assert.equal(puller, null, 'closing the menu with CONTINUE retains an independent host mute');
		execution.setPauseReason(HostPauseReason.HostSuspended, false);
		await frame();
		await settle();
		assert.notEqual(puller, null, 'live audio reconnects after all pause owners release it');
	};
	runtime.boot();
	audioOutput.device.select(audioOutput);
	const tapKeys = async (...keys: string[]) => {
		const id = pressId++;
		for (const down of [true, false]) {
			for (const key of keys) input.inputButton('keyboard:0', key, down, +down, clock.now() + 1, id);
			await frame();
		}
	};
	await tapKeys('ControlRight', 'AltRight');
	assert.equal(menu.executionMode, HostMenuExecution.Paused);
	await tapKeys('ControlRight', 'AltRight');
	assert.equal(menu.executionMode, HostMenuExecution.Live);
	await press('select', 'start');
	assert.equal(menu.executionMode, HostMenuExecution.Paused);
	await press('select', 'start');
	assert.equal(menu.executionMode, HostMenuExecution.Live);
	// Only CONTINUE and the shortcut that opens the menu lead back to the game.
	await press('select', 'start');
	for (const key of ['Escape', 'KeyC', 'Backspace', 'Enter', 'NumpadEnter']) await tapKeys(key);
	await press('b'); await press('start');
	assert.equal(menu.executionMode, HostMenuExecution.Paused, 'no other button closes the menu');
	await press('a');
	assert.equal(menu.executionMode, HostMenuExecution.Live, 'CONTINUE closes the menu');

	// REBOOT CART asks first.
	const bootedCycles = runtime.machine.scheduler.currentNowCycles();
	await press('select', 'start');
	await press('up'); await press('up');
	await press('a'); snapshot('confirm');
	assert.equal(menu.executionMode, HostMenuExecution.Paused, 'one press does not reboot');
	await press('b');
	assert.equal(menu.executionMode, HostMenuExecution.Paused, 'B takes the question back, not the menu');
	await press('a'); await press('down'); await press('up'); await press('a');
	assert.equal(menu.executionMode, HostMenuExecution.Paused, 'choosing another row takes the question back');
	await press('select', 'start');
	assert.equal(menu.executionMode, HostMenuExecution.Live);
	assert.ok(runtime.machine.scheduler.currentNowCycles() >= bootedCycles, 'the cart was not rebooted');
	const guestInput = createInputControllerSnapshot();
	const menuKeyId = pressId++;
	input.inputButton('keyboard:0', 'F10', true, 1, clock.now() + 1, menuKeyId);
	for (let count = 0; count < 6; count += 1) {
		await frame();
		assert.equal(menu.executionMode, HostMenuExecution.Paused, 'F10 opens the menu once, however long it is held');
		input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext.Normal);
		assert.ok(guestInput.keyWords.every(word => word === 0), 'the guest never sees the menu key');
	}
	input.inputButton('keyboard:0', 'F10', false, 0, clock.now() + 1, menuKeyId);
	await frame();
	assert.equal(menu.executionMode, HostMenuExecution.Paused);

	// Submenus: A enters, B returns one page at a time.
	for (let count = 0; count < 4; count += 1) await press('down');
	await press('a'); snapshot('display-options');
	await press('a'); snapshot('crt-options');
	await press('down');
	const crtNoise = presenter.enable_noise;
	await press('right');
	assert.equal(presenter.enable_noise, !crtNoise, 'the CRT options have their own page under the display options');
	await press('left');
	assert.equal(presenter.enable_noise, crtNoise);
	assert.equal(presenter.crt_postprocessing_enabled, false, 'a part can be set while the filter is off');
	await press('up'); await press('right'); snapshot('crt-on');
	assert.equal(presenter.crt_postprocessing_enabled, true);
	await press('left');
	await press('b'); await press('b');
	assert.equal(menu.executionMode, HostMenuExecution.Paused, 'cancel returns to the root page');
	snapshot('options');

	// The controls page lists every device with its player; left and right choose another player.
	input.connectInputDevice({ id: 'gamepad:1', kind: 'gamepad', gamepadIndex: 1, label: 'SECOND PAD', vibrationInitialization: null, supportsVibration: false, setVibration() {} });
	const devicePlayers = () => input.playerDevices.map(device => device.playerIndex);
	const openControls = async () => {
		for (let count = 0; count < 3; count += 1) await press('down');
		await press('a');
	};
	assert.deepEqual(devicePlayers(), [1, 1, 2], 'the first pad joins the keyboard at player 1, the next pad takes a free player');
	await press('up'); await press('a'); snapshot('controls');
	await press('down');
	const heldId = pressId++;
	input.inputButton('gamepad:0', 'right', true, 1, clock.now() + 1, heldId);
	for (let count = 0; count < 40; count += 1) await frame();
	input.inputButton('gamepad:0', 'right', false, 0, clock.now() + 1, heldId);
	await frame();
	assert.deepEqual(devicePlayers(), [1, 2, 2], 'a pad that holds the direction moves itself once');
	await press('left');
	assert.deepEqual(devicePlayers(), [1, 1, 2], 'the moved pad still works the menu, and the selection followed it');
	await press('down'); await press('left');
	assert.deepEqual(devicePlayers(), [1, 1, 1], 'one player can have the keyboard and two pads');
	snapshot('controls-shared');

	// A button of the pad is assigned by pressing it.
	const source = () => input.gamepadPortRemaps[0].buttonSource(InputControllerGamepadButtonBit.A);
	await press('down'); await press('a');
	await press('a'); snapshot('remap');
	await press('x');
	assert.equal(source(), InputControllerGamepadButtonBit.X, 'the button that is pressed plays A');
	await press('a'); await tapKeys('Backspace');
	assert.equal(source(), InputControllerGamepadButtonBit.X, 'Backspace leaves the button as it was');
	await press('a'); await press('a');
	assert.equal(source(), InputControllerGamepadButtonBit.A);
	await tapKeys('F10');

	const pads = () => {
		input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext.Normal);
		return guestInput.pads.map(pad => pad.buttons);
	};
	const button = (pad: number, code: string, down: boolean) => input.inputButton(`gamepad:${pad}`, code, down, +down, clock.now() + 1, pressId++);
	const A = 1 << InputControllerGamepadButtonBit.A;
	button(0, 'a', true); button(1, 'a', true); await frame();
	assert.deepEqual(pads(), [A, 0, 0, 0], 'both pads play for player 1');
	button(0, 'a', false); await frame();
	assert.deepEqual(pads(), [A, 0, 0, 0], 'a button stays down while the other pad holds it');
	button(1, 'a', false); await frame();
	assert.deepEqual(pads(), [0, 0, 0, 0]);
	input.inputAxis2('gamepad:0', 'ls', -0.5, 0, clock.now() + 1);
	input.inputAxis2('gamepad:1', 'ls', 0.125, 0, clock.now() + 1);
	await frame(); pads();
	assert.equal(guestInput.pads[0].axesQ16[InputControllerGamepadAxis.LeftX] | 0, -FIX16_ONE / 2, 'the stick that is pushed furthest counts');
	input.inputAxis2('gamepad:0', 'ls', 0, 0, clock.now() + 1);
	input.inputAxis2('gamepad:1', 'ls', 0, 0, clock.now() + 1);
	button(0, 'a', true); button(1, 'b', true); await frame();
	input.disconnectInputDevice('gamepad:1'); await frame();
	assert.deepEqual(pads(), [A, 0, 0, 0], 'a pad that is unplugged takes only its own buttons with it');
	button(0, 'a', false); await frame();

	// The keyboard can play for player 3, who has no pad, while the host keeps its keys.
	await tapKeys('F10');
	await openControls();
	await press('right'); await press('right');
	assert.deepEqual(devicePlayers(), [3, 1]);
	await tapKeys('F10');
	assert.equal(menu.executionMode, HostMenuExecution.Live, 'F10 closes the menu');
	const playerKeysId = pressId++;
	for (const key of ['KeyX', 'ControlLeft']) input.inputButton('keyboard:0', key, true, 1, clock.now() + 1, playerKeysId);
	await frame();
	input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext.Normal);
	assert.ok(guestInput.keyWords.every(word => word === 0), 'keys that play a pad are not keyboard input');
	assert.deepEqual(guestInput.pads.map(pad => pad.buttons),
		[0, 0, (1 << InputControllerGamepadButtonBit.A) | (1 << InputControllerGamepadButtonBit.LeftTrigger), 0]);
	assert.equal(guestInput.pads[2].axesQ16[InputControllerGamepadAxis.LeftTrigger], FIX16_ONE);
	input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext.Supervisor);
	assert.ok(guestInput.keyWords.some(word => word !== 0), 'the supervisor always types on the keyboard');
	assert.equal(guestInput.pads[2].buttons, 0);
	for (const key of ['KeyX', 'ControlLeft']) input.inputButton('keyboard:0', key, false, 0, clock.now() + 1, playerKeysId);
	await frame();
	await tapKeys('F10');
	assert.equal(menu.executionMode, HostMenuExecution.Paused, 'the keyboard of another player still opens the menu');
	await openControls();
	await press('left'); await press('left');
	assert.deepEqual(devicePlayers(), [1, 1]);
	await tapKeys('F10');
	assert.equal(menu.executionMode, HostMenuExecution.Live);
	await assertOptionsPause();
	for (let count = 0; count < 75 && runtime.machine.memory.readIoU32(IO_APU_ACTIVE_MASK) !== 1 << 4; count += 1) await frame();
	assert.equal(runtime.machine.memory.readIoU32(IO_APU_ACTIVE_MASK), 1 << 4);
	rewind.service(false);
	rewind.service(true);
	const recordedUntil = history.latestCycles + runtime.timing.cpuHz * 3;
	for (let count = 0; count < 201 && history.latestCycles < recordedUntil; count += 1) await frame();
	assert.ok(history.latestCycles >= recordedUntil && history.checkpointCount >= 3);
	for (let i = 1; i < history.checkpointCount; ++i) {
		const gap = history.checkpointCycles(i) - history.checkpointCycles(i - 1);
		assert.ok(gap >= runtime.timing.cpuHz && gap < runtime.timing.cpuHz + 2 * runtime.timing.cycleBudgetPerFrame,
			'host captures at the first input boundary after one guest second');
	}
	assert.ok(audible && audioFrames > 48000, 'the guest voice produced real audio');
	snapshot('live');
	await press('select', 'x');
	assert.equal(menu.executionMode, HostMenuExecution.Live, 'keyboard is a live host view');
	// Over a game the physical keyboard works the on-screen keyboard, and only what that types reaches the cart.
	const cartKeys = () => {
		input.sampleInputControllerSnapshot(guestInput, InputControllerSampleContext.Normal);
		return [...guestInput.keyWords];
	};
	const noKeys = cartKeys().map(() => 0);
	const holdKey = (code: string, down: boolean) => input.inputButton('keyboard:0', code, down, +down, clock.now() + 1, pressId++);
	const cartKeysWhile = async (code: string) => {
		holdKey(code, true); await frame(); await frame();
		const keys = cartKeys();
		holdKey(code, false); await frame();
		return keys;
	};
	const firstKey = keyboardModel.selectedKey;
	for (const code of ['ArrowRight', 'KeyQ', 'Enter', 'ShiftLeft']) assert.deepEqual(await cartKeysWhile(code), noKeys, `the cart does not see ${code}`);
	assert.notEqual(keyboardModel.selectedKey, firstKey, 'the arrows choose a key');
	const typed = hidKeyUsageForCode(ON_SCREEN_KEY_DEFINITIONS[keyboardModel.selectedKey].code);
	assert.deepEqual(await cartKeysWhile('KeyX'), noKeys.map((_, word) => word === typed >>> 5 ? 1 << (typed & 31) : 0), 'A types the chosen key');
	holdKey('KeyQ', true); await frame();
	await tapKeys('F10');
	assert.deepEqual(cartKeys(), noKeys, 'a key that is still down after closing is not a press in the cart');
	holdKey('KeyQ', false); await frame();
	assert.notDeepEqual(await cartKeysWhile('KeyQ'), noKeys, 'the next press is');
	await press('select', 'x');
	snapshot('keyboard');
	await holdMenuChord();
	await holdMenuChord();
	await press('b'); await settle();
	assert.equal(menu.executionMode, HostMenuExecution.Live, 'east cancels rewind to ordinary live execution');
	await assertOptionsPause();
	await openRewind();
	const latest = history.latestCycles;
	const oldest = history.earliestCycles;
	const lastVideoTick = runtime.frameScheduler.lastTickSequence;
	const journalEnd = history.inputJournal.endSequence;
	for (let index = 0; index < 3; index += 1) {
		await press('lb'); await settle();
		assert.equal(runtime.frameScheduler.lastTickSequence, lastVideoTick - 1);
		const beforeForward = restores;
		await press('rb'); await settle();
		assert.equal(runtime.frameScheduler.lastTickSequence, lastVideoTick);
		assert.equal(runtime.machine.scheduler.currentNowCycles(), latest);
		assert.equal(restores, beforeForward, 'forward frame playback does not restore a checkpoint');
		assert.equal(history.inputJournal.endSequence, journalEnd);
		assert.equal(history.latestCycles, latest, 'frame stepping preserves the recorded future');
	}
	const capturesBeforeSeek = vramCaptures;
	await press('left');
	await settle();
	assert.equal(history.mode, HistoryMode.Reviewing);
	assert.equal(vramCaptures, capturesBeforeSeek, 'restoring a checkpoint does not capture discarded VRAM');
	const selected = runtime.machine.scheduler.currentNowCycles();
	assert.ok(selected <= latest - runtime.timing.cpuHz && selected > latest - runtime.timing.cpuHz * 1.03, 'Left seeks one emulated second, using input replay between checkpoints');
	assert.equal(history.latestCycles, latest, 'review retains future');
	const rewindAudioFrames = audioFrames;
	for (let index = 0; index < 5; index += 1) await frame();
	assert.equal(audioFrames, rewindAudioFrames, 'review delivers no stale or replay audio');
	assert.equal(runtime.machine.scheduler.currentNowCycles(), selected);
	snapshot('rewind');
	await press('right'); await settle();
	assert.ok(runtime.machine.scheduler.currentNowCycles() > selected, 'Right seeks forward without resuming gameplay');
	assert.equal(history.mode, HistoryMode.Reviewing);
	assert.equal(rewind.positionCycles, latest, 'Left/Right round trip preserves the selected coordinate');
	assert.equal(runtime.machine.scheduler.currentNowCycles(), latest, 'one Right returns to the recorded end without rounding drift');
	await press('right'); await settle();
	assert.equal(runtime.machine.scheduler.currentNowCycles(), latest, 'timeline includes the recorded end');
	for (let roundTrip = 0; roundTrip < 2; roundTrip += 1) {
		await press('left'); await settle();
		assert.equal(rewind.positionCycles, latest - runtime.timing.cpuHz, 'selected coordinate survives journal rounding');
		await press('right'); await settle();
		assert.equal(runtime.machine.scheduler.currentNowCycles(), latest, 'repeated round trips have no drift');
	}
	// Holding a direction uses the host repeat cadence and clamps at the oldest boundary.
	input.inputButton('gamepad:0', 'left', true, 1, clock.now() + 1, pressId++);
	for (let index = 0; index < 150 && rewind.positionCycles !== oldest; index += 1) await frame();
	input.inputButton('gamepad:0', 'left', false, 0, clock.now() + 1, pressId++);
	await frame(); await settle();
	assert.equal(runtime.machine.scheduler.currentNowCycles(), oldest);
	await press('left'); await settle();
	assert.equal(runtime.machine.scheduler.currentNowCycles(), oldest, 'holding at the range end never wraps');
	snapshot('oldest');
	// Replay uses the existing machine/journal, normal pacing, and a distinct toggle.
	const playbackEnd = history.latestCycles;
	const playbackSequence = history.inputJournal.endSequence;
	const playbackRestores = restores;
	const playbackCaptures = vramCaptures;
	const playbackAudio = audioFrames;
	audible = false;
	execution.setPauseReason(HostPauseReason.Requested, true);
	execution.setPauseReason(HostPauseReason.HostSuspended, true);
	input.inputButton('gamepad:0', 'x', true, 1, clock.now() + 1, pressId++);
	for (let index = 0; index < 3; index += 1) await frame();
	assert.ok(rewind.playing && !execution.userPaused && execution.paused, 'Play releases user pause, not independent host reasons');
	assert.equal(runtime.machine.scheduler.currentNowCycles(), oldest);
	execution.setPauseReason(HostPauseReason.HostSuspended, false);
	for (let index = 0; index < 21; index += 1) await frame();
	assert.equal(rewind.playing, true, 'held preview starts replay only once');
	const replayedCycles = runtime.machine.scheduler.currentNowCycles() - oldest;
	assert.ok(Math.abs(replayedCycles - runtime.timing.cpuHz * runtime.timing.frameDurationMs * 20 / 1000) <= runtime.timing.cycleBudgetPerFrame, 'replay obeys host/PCRTC pacing, not the fast seek budget');
	input.inputButton('gamepad:0', 'x', false, 0, clock.now() + 1, pressId++);
	await frame();
	assert.ok(audible && audioFrames > playbackAudio, 'paced replay delivers fresh nonzero emulated audio');
	snapshot('playing-before-pause');
	const playingPixels = backend.borrowPresentedPixels().slice(0, backend.framebufferWidth * (backend.framebufferHeight - 38) * 4);
	await press('x');
	assert.ok(playingPixels.every((value, index) => value === backend.borrowPresentedPixels()[index]), 'pause retains the presented game image');
	const previewPaused = runtime.machine.scheduler.currentNowCycles();
	const previewAudio = audioFrames;
	assert.ok(!rewind.playing && rewind.active && history.mode === HistoryMode.Reviewing);
	for (let index = 0; index < 8; index += 1) await frame();
	assert.equal(runtime.machine.scheduler.currentNowCycles(), previewPaused, 'preview pauses at the actual playback position');
	assert.equal(rewind.positionCycles, previewPaused, 'cursor follows actual playback, not its destination');
	assert.equal(audioFrames, previewAudio, 'paused replay drains no old audio');
	assert.equal(history.latestCycles, playbackEnd);
	assert.equal(history.inputJournal.endSequence, playbackSequence);
	assert.equal(restores, playbackRestores, 'Play/Pause never restores');
	assert.equal(vramCaptures, playbackCaptures, 'Play/Pause never captures');
	snapshot('playback-paused');
	clock.advance(600_000);
	await press('x');
	assert.ok(runtime.machine.scheduler.currentNowCycles() - previewPaused <= runtime.timing.cycleBudgetPerFrame * 2, 'Play discards paused wall time');
	for (let index = 0; index < 4000 && rewind.playing; index += 1) await frame();
	assert.equal(runtime.machine.scheduler.currentNowCycles(), playbackEnd, 'playback stops exactly at the recorded end');
	assert.ok(!rewind.playing && rewind.active, 'end of replay does not silently take live control');
	assert.equal(history.inputJournal.endSequence, playbackSequence);
	// B cancels the transport; it is not a navigation item in a second menu.
	await clickTimeline('timeline_now'); await settle();
	for (let index = 0; index < 12; index += 1) await frame();
	assert.equal(rewind.active, false);
	assert.equal(history.mode, HistoryMode.Recording);
	assert.ok(runtime.machine.scheduler.currentNowCycles() >= latest);
	assert.ok(audioFrames > rewindAudioFrames, 'live audio resumes after cancelling');

	await openRewind();
	await press('left'); await settle();
	await press('x');
	assert.equal(rewind.playing, true, 'preview activates recorded playback');
	for (let index = 0; index < 7; index += 1) await frame();
	await press('x');
	assert.equal(rewind.playing, false, 'preview pauses without accepting');
	const branchCycles = runtime.machine.scheduler.currentNowCycles();
	const branchEnd = history.latestCycles;
	await clickTimeline('timeline_continue', 5); await settle();
	for (let index = 0; index < 3; index += 1) await frame();
	assert.equal(history.mode, HistoryMode.Recording);
	assert.equal(rewind.active, false);
	assert.ok(history.latestCycles < branchEnd, 'accept branches from the selected position');
	assert.equal(history.checkpointCycles(history.checkpointCount - 1), branchCycles, 'takeover captures the exact paused playback position, not a nearby checkpoint');
	for (let index = 0; index < 20; index += 1) await frame();
	assert.ok(runtime.machine.scheduler.currentNowCycles() > branchCycles);
	snapshot('branched');

	// The transition lifecycle, not the destination keyboard, cancels a rewind session.
	await openRewind(); await press('left'); await settle();
	const beforeKeyboard = history.latestCycles;
	await press('select', 'x'); await settle();
	for (let index = 0; index < 12; index += 1) await frame();
	assert.equal(rewind.active, false);
	assert.ok(runtime.machine.scheduler.currentNowCycles() >= beforeKeyboard, 'rewind -> keyboard preserves the recorded future');
	await press('select', 'x');
	for (let index = 0; index < 60; index += 1) await frame();

	// Accept retains the selected target even while its old GPU readback is in flight.
	await openRewind();
	let releaseResume!: () => void;
	const resumeGate = new Promise<void>(resolve => { releaseResume = resolve; });
	const finishBeforeResume = backend.finishGxGpuReadbacks.bind(backend);
	backend.finishGxGpuReadbacks = async () => { await resumeGate; finishBeforeResume(); };
	await press('left');
	await press('x');
	assert.ok(rewind.playing && rewind.seeking, 'Play can be queued while a seek awaits a backend fence');
	await press('left');
	assert.equal(rewind.playing, false, 'a newer seek replaces queued playback');
	const intended = rewind.positionCycles;
	const intendedSequence = history.inputJournal.endAt(intended);
	const intendedBoundary = history.inputJournal.cycleAt(intendedSequence - 1);
	assert.equal(tasks.ready, false);
	await press('a');
	assert.equal(rewind.positionCycles, intended, 'accept must not replace the pending target with the recorded end');
	releaseResume();
	await settle();
	for (let index = 0; index < 4; index += 1) await frame();
	backend.finishGxGpuReadbacks = finishBeforeResume;
	assert.equal(history.mode, HistoryMode.Recording);
	assert.equal(history.checkpointCycles(history.checkpointCount - 1), intendedBoundary, 'live takeover captures the selected target, not an intermediate replay state');

	// A delayed backend readback and a tooling mutation share one operation queue.
	// This deliberately controls completion; the normal run above uses the real software backend.
	await openRewind();
	let release!: () => void;
	const gate = new Promise<void>(resolve => { release = resolve; });
	const finish = backend.finishGxGpuReadbacks.bind(backend);
	backend.finishGxGpuReadbacks = async () => { await gate; finish(); };
	rewind.stepCheckpoint(-1);
	await frame();
	assert.equal(tasks.ready, false);
	const heldCycles = runtime.machine.scheduler.currentNowCycles();
	let mutated = false;
	const mutation = tasks.schedule(() => {
		assert.notEqual(history.mode, HistoryMode.Disabled, 'queue admission does not mutate history');
		runtime.history.stop();
		mutated = true;
	}, error => { throw error; });
	for (let index = 0; index < 4; index += 1) await frame();
	assert.equal(mutated, false, 'mutation must wait for the submitted readback');
	assert.equal(runtime.machine.scheduler.currentNowCycles(), heldCycles);
	rewind.pauseSeek();
	release();
	await mutation;
	assert.equal(mutated, true);
	backend.finishGxGpuReadbacks = finish;
	await frame();
	assert.equal(rewind.active, false, 'mutation invalidates pending navigation');
	assert.equal(history.checkpointCount, 1, 'new revision starts a new history');
	assert.ok(suspensions >= 2, 'rewind transitions suspend audio transport');
	console.log('RUNTIME-HOST-REWIND:PASS');
	input.dispose();
	presenter.dispose();
}

main().catch(error => { console.error(error); process.exitCode = 1; });
