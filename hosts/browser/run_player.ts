import { parseCartridgePackage } from 'bmsx-spec/rompack/image';
import { runHostFrame } from '../common/host_frame';
import { HostMenuExecution } from '../common/host_overlay_menu';
import { completeBrowserBoot, prepareBrowserStartup, showBrowserBootError, START_TEXT } from './boot';
import { createBrowserMachine, runBrowserFrames } from './machine';
import { browserCartridgePath, type BrowserBootMedia } from './media';
import { HostNetplay } from '../common/netplay/host';
import { NetplayInput } from '../common/netplay/input';
import { BrowserOnline, hostsRoom } from './netplay_online';
import { showBrowserRunFailure } from './run_failure';
import type { NetplayConfig } from './netplay_rtc_link';
import { Input } from '../common/input/manager';
import { ControlSource, HOST_QUICK_LOAD_BUTTON, HOST_QUICK_SAVE_BUTTON } from '../common/input/shortcuts';

declare const BMSX_BROWSER_DEBUG: boolean;

/** Where players find each other stands beside the BIOS, for every game of a site. A site without it has nobody to play with. */
async function loadNetplayConfig(): Promise<NetplayConfig | null> {
	const response = await fetch(new URL('../netplay.json', new URL(document.body.dataset.systemRom!, window.location.href)));
	const config = response.ok ? await response.json() as Partial<NetplayConfig> : {};
	return config.signal === undefined ? null : { signal: config.signal, iceServers: config.iceServers ?? [] };
}

export async function runBrowserPlayer(pendingMedia: Promise<BrowserBootMedia>): Promise<void> {
	const pendingNetplay = loadNetplayConfig();
	const room = new URL(window.location.href).searchParams.get('room');
	try {
		const [media, startup] = await prepareBrowserStartup(BMSX_BROWSER_DEBUG, pendingMedia,
			room === null || hostsRoom(room) ? START_TEXT : 'Press any key, button or touch screen to join the online game...');
		// What fails outside a frame, in its own time, is shown like a frame that fails: nothing goes wrong unseen.
		const failed = (error: unknown): void => showBrowserRunFailure(error, startup.browserInput, () => {});
		window.addEventListener('error', event => failed(event.error ?? event.message));
		window.addEventListener('unhandledrejection', event => failed(event.reason));
		const machineInput = new NetplayInput(startup.input);
		startup.input.seating = machineInput;
		const config = await pendingNetplay;
		const online = config === null ? null : new BrowserOnline(config);
		if (online !== null) startup.menuOptions = { ...startup.menuOptions, get online() { return online.rows; } };
		const machine = createBrowserMachine(startup, media, browserCartridgePath(document.body.dataset.defaultRom), machineInput);
		startup.controlView?.showButtons(parseCartridgePackage(media.cartridgeRom).manifest.buttons);
		const { runtime, presenter, audioOutput, systemOutput, presentation, frameSession, hostOverlayMenu } = machine;
		const netplay = new HostNetplay(runtime, presenter, presentation, machineInput, frameSession, audioOutput, startup.logOutput,
			text => hostOverlayMenu.showNotice(text),
			() => startup.input.playerDevices.reduce((players, device) => Math.max(players, device.playerIndex), 1));
		online?.start(netplay, hostOverlayMenu);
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
