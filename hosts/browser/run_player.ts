import { parseCartridgePackage } from 'bmsx-spec/rompack/image';
import { runHostFrame } from '../common/host_frame';
import { HostMenuExecution } from '../common/host_overlay_menu';
import { completeBrowserBoot, prepareBrowserStartup, showBrowserBootError } from './boot';
import { createBrowserMachine, runBrowserFrames } from './machine';
import { browserCartridgePath, type BrowserBootMedia } from './media';
import { HostNetplay } from '../common/netplay/host';
import { NetplayInput } from '../common/netplay/input';
import { BrowserOnline } from './netplay_online';
import { Input } from '../common/input/manager';
import { ControlSource, HOST_QUICK_LOAD_BUTTON, HOST_QUICK_SAVE_BUTTON } from '../common/input/shortcuts';

declare const BMSX_BROWSER_DEBUG: boolean;

export async function runBrowserPlayer(pendingMedia: Promise<BrowserBootMedia>): Promise<void> {
	try {
		const [media, startup] = await prepareBrowserStartup(BMSX_BROWSER_DEBUG, pendingMedia);
		const machineInput = new NetplayInput(startup.input);
		// Where players find each other. Without it there is nobody to play with.
		const signal = new URLSearchParams(window.location.search).get('signal') ?? document.body.dataset.netplaySignal;
		const online = signal === undefined ? null : new BrowserOnline(signal);
		if (online !== null) {
			const main = startup.menuOptions.main;
			startup.menuOptions = { ...startup.menuOptions, get main() { return [...main, ...online.commands]; } };
		}
		const machine = createBrowserMachine(startup, media, browserCartridgePath(document.body.dataset.defaultRom), machineInput);
		startup.controlView?.showButtons(parseCartridgePackage(media.cartridgeRom).manifest.buttons);
		const { runtime, presenter, audioOutput, systemOutput, presentation, frameSession, hostOverlayMenu } = machine;
		const netplay = new HostNetplay(runtime, presenter, presentation, machineInput, frameSession, audioOutput, startup.logOutput,
			text => hostOverlayMenu.showNotice(text));
		online?.start(netplay, text => hostOverlayMenu.showNotice(text));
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
		runBrowserFrames(startup, machine, currentTime => {
			netplay.pause(hostOverlayMenu.executionMode === HostMenuExecution.Paused);
			return runHostFrame(frameSession, runtime, presenter, startup.input, audioOutput,
				systemOutput, startup.logOutput, presentation, hostOverlayMenu, netplay.update, currentTime);
		});
		completeBrowserBoot();
	} catch (error) {
		showBrowserBootError(error);
	}
}
