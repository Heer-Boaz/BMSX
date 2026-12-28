// IMPORTANT: IMPORTS TO `bmsx/blabla` ARE NOT ALLOWED!!!!!! THIS WILL CAUSE PROBLEMS WITH .GLSL FILES BEING INCLUDED AND THE ROMPACKER CANNOT HANDLE THIS!!!!!
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { Input } from '../common/input/manager';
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
import type { HostMenuFrontendOptions, HostMenuValueOption } from '../common/host_overlay_menu';
import type {} from './input_trace_contract';

const audioState: BootAudioState = {
	sndcontext: null,
};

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

export type BrowserBootMedia = {
	systemRom: Uint8Array;
	cartridgeRom: Uint8Array | null;
};

export async function loadBrowserMedia(systemRomPath: string, defaultRom: string): Promise<BrowserBootMedia> {
	const romUrl = browserCartridgePath(defaultRom);
	const [systemRom, cartridgeRom] = await Promise.all([fetchBuffer(systemRomPath), fetchBuffer(romUrl)]);
	return { systemRom, cartridgeRom };
}

/** Loading and shader compilation overlap; each owns its line until it finishes. */
export async function prepareBrowserStartup<T>(debug: boolean, pendingMedia: Promise<T>): Promise<[T, BrowserStartup]> {
	const gamescreen = document.getElementById('gamescreen');
	if (!(gamescreen instanceof HTMLCanvasElement)) {
		throw new Error('#gamescreen must be a <canvas> to construct the browser host.');
	}
	const mediaStatus = document.getElementById('media-status');
	const videoStatus = document.getElementById('video-status');
	mediaStatus.textContent = 'Loading ROM...';
	videoStatus.hidden = false;
	const [media, videoBackend] = await Promise.all([
		pendingMedia.finally(() => mediaStatus.remove()),
		createBrowserBackend(gamescreen, PSX_MACHINE_SPEC.gxGpuVramBytes, () => {
			videoStatus.textContent = 'Compiling shaders...';
		}).finally(() => videoStatus.remove()),
	]);
	createAudioContext(audioState);
	const loading = document.getElementById('loading');
	if (debug) {
		armAudioUnlock();
	} else {
		loading.textContent = 'Press any key, button or touch screen to start...';
		document.getElementById('boot').className = 'ready';
		await waitForStart();
	}
	loading.textContent = 'Starting...';
	return [media, createBrowserStartup(gamescreen, videoBackend)];
}

/** The frame loop retains startup services, not the buffers used to install the ROMs. */
function createBrowserStartup(gamescreen: HTMLCanvasElement, videoBackend: GPUBackend): BrowserStartup {
	gamescreen.hidden = false;
	gamescreen.style.display = 'block';
	const clock = new BrowserHostClock();
	const onscreenGamepad = enableOnscreenGamepad
		? new BrowserOnscreenGamepad(clock, navigator.vibrate ? new BrowserVibration(clock, navigator) : null)
		: null;
	const controlView = onscreenGamepad
		? new BrowserOnscreenGamepadView(gamescreen.ownerDocument, window, onscreenGamepad)
		: null;
	const controls: HostMenuValueOption[] = [];
	if (onscreenGamepad) {
		controls.push({
			kind: 'value', label: 'TOUCH CONTROL',
			values: [{ label: 'D-PAD' }, { label: 'LEFT STICK' }],
			getIndex: () => onscreenGamepad.directionalMode === 'dpad' ? 0 : 1,
			setIndex: index => onscreenGamepad.setDirectionalMode(index === 0 ? 'dpad' : 'stick'),
		});
	}
	const videoOutput = new BrowserVideoOutput(gamescreen, controlView);
	videoOutput.refreshLayout();
	const display: HostMenuValueOption[] = [{
		kind: 'value', label: 'PICTURE',
		values: PICTURE_MODES,
		getIndex: () => videoOutput.picture,
		setIndex: index => videoOutput.setPicture(index),
	}];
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
	window.bmsxInputTrace?.setCommonGamepad(input.getPlayerInput(1).inputHandlers.gamepad);
	inputHub.setKeyboardCapture(input.shouldCaptureKey);
	return {
		machineModel: PSX_MACHINE_SPEC,
		input,
		browserInput: inputHub,
		clock,
		frames,
		audio: new WorkerStreamingAudioSink(audioState.sndcontext),
		videoOutput,
		controlView,
		videoBackend,
		logOutput: new ConsoleLogOutput(),
		menuOptions: { display, controls },
	};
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
	document.getElementById('boot').className = '';
	document.getElementById('gamescreen').style.display = 'none';
	document.getElementById('loading').textContent = error instanceof Error ? error.message : String(error);
}

export function browserCartridgePath(defaultRom: string): string {
	const romUrl = new URL(window.location.href).searchParams.get('rom') || defaultRom;
	if (!romUrl) throw new Error('Missing required URL parameter: ?rom=<path-to-rom>');
	return romUrl;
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

export async function fetchBuffer(url: string): Promise<Uint8Array> {
	const response = await fetch(url, { cache: 'no-cache' });
	if (!response.ok) {
		throw new Error(`Failed to fetch ROM from "${url}".`);
	}
	return new Uint8Array(await response.arrayBuffer());
}
