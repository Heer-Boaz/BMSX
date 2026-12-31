import { parseCartridgePackage } from 'bmsx-spec/rompack/image';
import { runHostFrame } from '../common/host_frame';
import { executeHostUpdate } from '../common/machine_step';
import { completeBrowserBoot, prepareBrowserStartup, showBrowserBootError } from './boot';
import { createBrowserMachine, runBrowserFrames } from './machine';
import { browserCartridgePath, type BrowserBootMedia } from './media';
import { Input } from '../common/input/manager';
import { ControlSource, HOST_QUICK_LOAD_BUTTON, HOST_QUICK_SAVE_BUTTON } from '../common/input/shortcuts';

declare const BMSX_BROWSER_DEBUG: boolean;

export async function runBrowserPlayer(pendingMedia: Promise<BrowserBootMedia>): Promise<void> {
	try {
		const [media, startup] = await prepareBrowserStartup(BMSX_BROWSER_DEBUG, pendingMedia);
		const machine = createBrowserMachine(startup, media, browserCartridgePath(document.body.dataset.defaultRom));
		startup.controlView?.showButtons(parseCartridgePackage(media.cartridgeRom).manifest.buttons);
		const { runtime, presenter, audioOutput, systemOutput, presentation, frameSession, hostOverlayMenu } = machine;
		// In Studio one of these opens the editor.
		const shortcuts = startup.input.getGlobalShortcutRegistry();
		for (let playerIndex = 1; playerIndex <= Input.PLAYERS_MAX; playerIndex += 1) {
			shortcuts.registerControlShortcut(playerIndex, HOST_QUICK_SAVE_BUTTON, { kind: 'press', onPressed: hostOverlayMenu.requestQuickSave }, ControlSource.Gamepad);
			shortcuts.registerControlShortcut(playerIndex, HOST_QUICK_LOAD_BUTTON, { kind: 'press', onPressed: hostOverlayMenu.requestQuickLoad }, ControlSource.Gamepad);
		}
		runtime.resetForSystemBoot();
		runtime.boot();
		systemOutput.flush(runtime, startup.logOutput);
		audioOutput.device.select(audioOutput);
		runBrowserFrames(startup, machine, currentTime => runHostFrame(frameSession, runtime, presenter, startup.input, audioOutput,
			systemOutput, startup.logOutput, presentation, hostOverlayMenu, executeHostUpdate, currentTime));
		completeBrowserBoot();
	} catch (error) {
		showBrowserBootError(error);
	}
}
