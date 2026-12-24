import { HostFrameRunResult, startHostFrames } from '../common/host_frame';
import { HostAudioDevice } from '../common/audio_device';
import { createHostServices, createPresentedMachine } from '../common/host_machine';
import { HostOverlayMenu, HostOverlayOutcome } from '../common/host_overlay_menu';
import { OnScreenKeyboard } from '../common/input/on_screen_keyboard';
import { HostKeyboardInteraction } from '../common/input/host_keyboard_interaction';
import type { BrowserBootMedia, BrowserStartup } from './boot';
import { BrowserOnscreenKeyboard } from './onscreen_keyboard';
import { BrowserHostControls } from './host_controls';
import { BROWSER_KEYBOARD_PAGES } from './onscreen_keyboard_layout';
import { bindBrowserFullscreenShortcut } from './fullscreen';

declare const BMSX_BROWSER_DEBUG: boolean;

/** The machine with the host services the browser host runs it with: overlay menu, on-screen
 * keyboard, host controls and the fullscreen shortcut bound to the page. */
export function createBrowserMachine(startup: BrowserStartup, media: BrowserBootMedia) {
	const { input, browserInput, logOutput } = startup;
	const machine = createPresentedMachine(media.systemRom, media.cartridgeRom, startup.machineModel, input, startup.videoOutput, startup.videoBackend, true);
	const services = createHostServices(machine, new HostAudioDevice(startup.audio), logOutput);
	const { runtime, presenter } = machine;
	const { rewind, execution } = services;
	const keyboardModel = new OnScreenKeyboard(input, BROWSER_KEYBOARD_PAGES);
	const keyboardInteraction = new HostKeyboardInteraction(input, keyboardModel, presenter, undefined);
	const hostOverlayMenu = new HostOverlayMenu(presenter, runtime, input, rewind, execution, keyboardInteraction, startup.menuOptions);
	browserInput.setOnscreenKeyboard(new BrowserOnscreenKeyboard(document, keyboardModel, () => hostOverlayMenu.dismiss(HostOverlayOutcome.Cancel)));
	browserInput.setForegroundPointerCapture(keyboardInteraction.capturesPointer);
	browserInput.setHostControls(new BrowserHostControls(document, hostOverlayMenu.requestToggleKeyboard, hostOverlayMenu.requestToggleMenu));
	bindBrowserFullscreenShortcut(input, execution, logOutput);
	if (!BMSX_BROWSER_DEBUG) {
		window.addEventListener('beforeunload', event => {
			event.preventDefault();
			event.returnValue = 'Are you sure you want to exit this awesome game?';
		});
	}
	return { ...machine, ...services, hostOverlayMenu };
}

export type BrowserMachine = ReturnType<typeof createBrowserMachine>;

/** Poll input and run a frame per display frame until the user exits. */
export function runBrowserFrames(startup: BrowserStartup, machine: BrowserMachine, frame: (currentTime: number) => HostFrameRunResult): void {
	const loop = startHostFrames(machine.frameSession, machine.runtime, startup.clock, startup.frames, currentTime => {
		startup.browserInput.poll(currentTime);
		if (frame(currentTime) === HostFrameRunResult.ExitRequested) {
			window.close();
			if (window.closed) loop.stop();
		}
	});
}
