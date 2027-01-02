// IMPORTANT: IMPORTS TO `bmsx/blabla` ARE NOT ALLOWED!!!!!! THIS WILL CAUSE PROBLEMS WITH .GLSL FILES BEING INCLUDED AND THE ROMPACKER CANNOT HANDLE THIS!!!!!
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { Input } from '../common/input/manager';
import type { GamepadRemap } from '../common/input/gamepad_remap';
import type { KeyboardRemap } from '../common/input/keyboard_remap';
import { BrowserVibration } from './vibration';
import { HOST_SUPERVISOR_KEY_CODE } from '../common/input/shortcuts';
import { WorkerStreamingAudioSink } from './worker_audio';
import { BrowserInputHub } from './input';
import { ConsoleLogOutput } from '../common/log';
import { BrowserOnscreenGamepad } from './onscreen_gamepad';
import { BrowserOnscreenGamepadView } from './onscreen_gamepad_view';
import { BrowserHostClock } from './timing';
import { BrowserFrameLoop } from './frame_loop';
import { BrowserVideoOutput, PICTURE_MODES } from './video_output';
import { createAudioContext, resumeAudio, type BootAudioState } from './boot_audio';
import { createBrowserBackend } from './backend';
import type { HostAudioSink } from '../common/audio_output';
import type { LogOutput } from '../common/log';
import type { GPUBackend } from 'bmsx-machine/render/backend/backend';
import type { HostMenuChoice, HostMenuFrontendOptions, HostMenuSettings } from '../common/host_overlay_menu';
import type {} from './input_trace_contract';

const audioState: BootAudioState = {
	sndcontext: null,
};

const VOLUMES = ['OFF', '25%', '50%', '75%', '100%'] as const;

let startingGamepadIndex = -1;
let enableOnscreenGamepad = false;

export interface BrowserStartup {
	machineModel: typeof PSX_MACHINE_SPEC;
	input: Input;
	browserInput: BrowserInputHub;
	clock: BrowserHostClock;
	audio: HostAudioSink;
	frames: BrowserFrameLoop;
	videoOutput: BrowserVideoOutput;
	controlView: BrowserOnscreenGamepadView | null;
	videoBackend: GPUBackend;
	logOutput: LogOutput;
	menuOptions: HostMenuFrontendOptions;
}

/** What the start page asks of the player. */
export const START_TEXT = 'Press any key, button or touch screen to start...';

/** Loading and shader compilation overlap. Both move the bar. `startText` asks the player to begin. */
export async function prepareBrowserStartup<T>(debug: boolean, pendingMedia: Promise<T>, startText: string, online: boolean): Promise<[T, BrowserStartup]> {
	const gamescreen = document.getElementById('gamescreen');
	if (!(gamescreen instanceof HTMLCanvasElement)) {
		throw new Error('#gamescreen must be a <canvas> to construct the browser host.');
	}
	const loading = document.getElementById('loading');
	const [media, videoBackend] = await Promise.all([
		pendingMedia.then(loaded => {
			loading.textContent = 'Compiling shaders...';
			return loaded;
		}),
		createBrowserBackend(gamescreen, PSX_MACHINE_SPEC.gxGpuVramBytes),
	]);
	(document.getElementById('boot-progress') as HTMLProgressElement).value = 1;
	createAudioContext(audioState);
	if (debug) {
		armAudioUnlock();
	} else {
		loading.textContent = startText;
		document.getElementById('boot').className = 'ready';
		await waitForStart();
	}
	loading.textContent = 'Starting...';
	return [media, createBrowserStartup(gamescreen, videoBackend, online)];
}

/** The frame loop retains startup services, not the buffers used to install the ROMs. */
function createBrowserStartup(gamescreen: HTMLCanvasElement, videoBackend: GPUBackend, online: boolean): BrowserStartup {
	gamescreen.hidden = false;
	gamescreen.style.display = 'block';
	const clock = new BrowserHostClock();
	const onscreenGamepad = enableOnscreenGamepad
		? new BrowserOnscreenGamepad(clock, navigator.vibrate ? new BrowserVibration(clock, navigator) : null)
		: null;
	const controlView = onscreenGamepad
		? new BrowserOnscreenGamepadView(gamescreen.ownerDocument, window, onscreenGamepad, online)
		: null;
	const touch: HostMenuChoice | null = onscreenGamepad ? {
		setting: 'touch',
		values: ['D-PAD', 'STICK'],
		getIndex: () => onscreenGamepad.directionalMode === 'dpad' ? 0 : 1,
		setIndex: index => onscreenGamepad.setDirectionalMode(index === 0 ? 'dpad' : 'stick'),
	} : null;
	const videoOutput = new BrowserVideoOutput(gamescreen, controlView);
	videoOutput.refreshLayout();
	// A phone shows the page as large as it gets.
	const screen: HostMenuChoice | null = document.fullscreenEnabled && onscreenGamepad === null ? {
		values: ['WINDOW', 'FULL'],
		getIndex: () => document.fullscreenElement === null ? 0 : 1,
		// Not every browser takes a gamepad's word for it; the picture then stays as it is.
		setIndex: index => void (index === 0 ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}),
	} : null;
	const overscan: HostMenuChoice = {
		setting: 'picture',
		values: PICTURE_MODES.map(({ label }) => label),
		getIndex: () => videoOutput.picture,
		setIndex: index => videoOutput.setPicture(index),
	};
	const audio = new WorkerStreamingAudioSink(audioState.sndcontext);
	let volume = VOLUMES.length - 1;
	const sound: HostMenuChoice = {
		setting: 'volume',
		values: VOLUMES,
		getIndex: () => volume,
		setIndex: index => {
			volume = index;
			audio.setVolume(index / (VOLUMES.length - 1));
		},
	};
	const frames = new BrowserFrameLoop(videoOutput);
	const inputHub = new BrowserInputHub(
		gamescreen,
		document.getElementById('player-surface'),
		clock,
		onscreenGamepad,
		HOST_SUPERVISOR_KEY_CODE,
	);
	if (window.bmsxInputTrace) {
		window.bmsxInputTrace.setController(onscreenGamepad);
		inputHub.setTraceObserver(window.bmsxInputTrace);
	}
	const input = new Input(
		clock,
		inputHub,
		onscreenGamepad ? onscreenGamepad.gamepadIndex : startingGamepadIndex,
	);
	const storage = openStorage();
	if (storage !== null) rememberButtons(input, storage);
	window.bmsxInputTrace?.setCommonGamepad(input.getPlayerInput(1).inputHandlers.gamepad);
	inputHub.setKeyboardCapture(input.shouldCaptureKey);
	return {
		machineModel: PSX_MACHINE_SPEC,
		input,
		browserInput: inputHub,
		clock,
		frames,
		audio,
		videoOutput,
		controlView,
		videoBackend,
		logOutput: new ConsoleLogOutput(),
		menuOptions: { settings: storage === null ? null : storedSettings(storage), sound, screen, overscan, touch, online: null,
			// A page closes itself only as an installed app, and not on iOS, which alone knows `standalone`.
			canExit: window.matchMedia('(display-mode: standalone)').matches && !('standalone' in navigator) },
	};
}

/** The games of a site share its storage, so what the player sets holds for all of them. */
function openStorage(): Storage | null {
	try {
		return window.localStorage;
	} catch {
		// The visitor blocks storage: the game runs, and forgets the settings.
		return null;
	}
}

function storedSettings(storage: Storage): HostMenuSettings {
	return {
		load: setting => {
			const saved = storage.getItem(`bmsx.setting.${setting}`);
			return saved === null ? null : Number(saved);
		},
		save: (setting, index) => storage.setItem(`bmsx.setting.${setting}`, String(index)),
	};
}

/** The buttons belong to the device, whichever player it plays for. */
function rememberButtons(input: Input, storage: Storage): void {
	const remember = (key: string, remap: GamepadRemap | KeyboardRemap, table: Uint8Array): void => {
		const saved = storage.getItem(key);
		if (saved !== null) remap.restore(JSON.parse(saved));
		remap.onChange = () => storage.setItem(key, JSON.stringify([...table]));
	};
	const { remap } = input.keyboardInput;
	remember('bmsx.keyboard', remap, remap.usages);
	input.onGamepadConnected = ({ device, remap }) => remember(`bmsx.gamepad.${device.model}`, remap, remap.targets);
	for (const { gamepad } of input.playerDevices) if (gamepad !== null) input.onGamepadConnected(gamepad);
}

export function completeBrowserBoot(): void {
	document.getElementById('boot').remove();
	document.body.classList.add('game-started');
	window.bmsxInputTrace?.setStatus('Spel gestart');
}

export function showBrowserBootError(error: unknown): void {
	window.bmsxInputTrace?.bootError(error);
	console.error(error);
	document.body.classList.add('boot-error');
	document.getElementById('gamescreen').style.display = 'none';
	const failure = (document.getElementById('boot-failure') as HTMLTemplateElement).content;
	failure.getElementById('boot-failure-reason').textContent = error instanceof Error ? error.message : String(error);
	// Replaces the bar and its line, so work that is still pending cannot write over the message.
	const boot = document.getElementById('boot');
	boot.replaceChildren(failure);
	// A new start takes a new gesture, as the first one did. Only this screen
	// listens for the touch: the input trace lies over it and is read by touch.
	const retry = (): void => window.location.reload();
	boot.addEventListener('touchend', retry);
	document.body.addEventListener('keyup', retry);
}

function waitForStart(): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		let animationFrameId = 0;

		const cleanup = (): void => {
			document.body.removeEventListener('keyup', onUserInteraction);
			document.body.removeEventListener('touchend', onUserInteraction);
			window.cancelAnimationFrame(animationFrameId);
		};
		const pollGamepads = (): void => {
			try {
				for (const gamepad of navigator.getGamepads()) {
					if (!gamepad) {
						continue;
					}
					if (gamepad.buttons.some(button => button.pressed)
						|| gamepad.axes.some(axis => Math.abs(axis) > 0.5)) {
						startingGamepadIndex = gamepad.index;
						armAudioUnlock();
						cleanup();
						resolve();
						return;
					}
				}
				animationFrameId = window.requestAnimationFrame(pollGamepads);
			} catch (error) {
				cleanup();
				reject(error);
			}
		};
		const onUserInteraction = (event: UIEvent): void => {
			cleanup();
			void resumeAudio(audioState).then(() => {
				if (event.type === 'touchend') {
					enableOnscreenGamepad = true;
				}
				resolve();
			}, reject);
		};

		document.body.addEventListener('keyup', onUserInteraction, { passive: false });
		document.body.addEventListener('touchend', onUserInteraction, { passive: false });
		if (navigator.getGamepads) {
			animationFrameId = window.requestAnimationFrame(pollGamepads);
		}
	});
}

function armAudioUnlock(): void {
	const cleanup = (): void => {
		document.removeEventListener('keyup', unlockAudio, true);
		document.removeEventListener('touchend', unlockAudio, true);
		document.removeEventListener('click', unlockAudio, true);
	};
	const unlockAudio = (): void => {
		cleanup();
		void resumeAudio(audioState);
	};
	document.addEventListener('keyup', unlockAudio, true);
	document.addEventListener('touchend', unlockAudio, true);
	document.addEventListener('click', unlockAudio, true);
}
