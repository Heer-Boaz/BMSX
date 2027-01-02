import { HostFrameRunResult, startHostFrames } from '../common/host_frame';
import { HostAudioDevice } from '../common/audio_device';
import { createHostServices, createPresentedMachine } from '../common/host_machine';
import { HostOverlayMenu, HostOverlayOutcome } from '../common/host_overlay_menu';
import { OnScreenKeyboard } from '../common/input/on_screen_keyboard';
import { HostKeyboardInteraction } from '../common/input/host_keyboard_interaction';
import type { InputControllerInputSource } from 'bmsx-machine/machine/devices/input/contracts';
import type { BrowserStartup } from './boot';
import type { BrowserBootMedia } from './media';
import { BrowserOnscreenKeyboard } from './onscreen_keyboard';
import { BrowserHostControls } from './host_controls';
import { HostSaves } from '../common/saves';
import { BrowserSaveStorage } from './save_storage';
import { BROWSER_KEYBOARD_PAGES } from './onscreen_keyboard_layout';
import { showBrowserRunFailure } from './run_failure';

declare const BMSX_BROWSER_DEBUG: boolean;

/** The machine with the host services the browser host runs it with: overlay menu, on-screen
 * keyboard and host controls bound to the page. `machineInput` is what the machine latches. */
export function createBrowserMachine(startup: BrowserStartup, media: BrowserBootMedia, cartridgePath: string, machineInput: InputControllerInputSource) {
	const { input, browserInput, logOutput } = startup;
	const machine = createPresentedMachine(media.systemRom, media.cartridgeRom, startup.machineModel, machineInput, startup.videoOutput, startup.videoBackend, true);
	const services = createHostServices(machine, new HostAudioDevice(startup.audio), logOutput);
	const { runtime, presenter, presentation } = machine;
	const { rewind, execution, frameSession, audioOutput } = services;
	const saves = new HostSaves(new BrowserSaveStorage(new URL(cartridgePath, window.location.href).pathname.split('/').pop()!), runtime, presenter, presentation, frameSession, audioOutput, logOutput);
	const keyboardModel = new OnScreenKeyboard(input, BROWSER_KEYBOARD_PAGES);
	const keyboardInteraction = new HostKeyboardInteraction(input, keyboardModel, presenter, undefined);
	const hostOverlayMenu = new HostOverlayMenu(presenter, runtime, input, rewind, execution, keyboardInteraction, startup.menuOptions, saves);
	browserInput.setOnscreenKeyboard(new BrowserOnscreenKeyboard(document, keyboardModel, () => hostOverlayMenu.dismiss(HostOverlayOutcome.Cancel)));
	browserInput.setForegroundPointerCapture(keyboardInteraction.capturesPointer);
	browserInput.setHostControls(new BrowserHostControls(document, hostOverlayMenu.requestToggleKeyboard, hostOverlayMenu.requestToggleMenu, hostOverlayMenu.requestToggleOnline));
	const { controlView } = startup;
	if (controlView !== null) input.onDidChangeEditingInputEnabled(() => controlView.setMenuOpen(hostOverlayMenu.exclusiveInput));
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
	// A frame that fails is the last one until the player has seen why and says to go on.
	const run = (): void => {
		const loop = startHostFrames(machine.frameSession, machine.runtime, startup.clock, startup.frames, currentTime => {
			try {
				startup.browserInput.poll(currentTime);
				if (frame(currentTime) === HostFrameRunResult.ExitRequested) {
					window.close();
					if (window.closed) loop.stop();
				}
			} catch (error) {
				loop.stop();
				showBrowserRunFailure(error, startup.browserInput, run);
			}
		});
	};
	run();
}
